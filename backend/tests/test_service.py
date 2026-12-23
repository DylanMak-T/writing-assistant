import asyncio
import json
from dataclasses import replace

import httpx
import pytest

from app import model
from app.config import Settings
from app.main import create_app
from app.outline import offline
from app.schemas import Facts, Generate
from app.store import Store

pytestmark = pytest.mark.anyio
URL = "http://127.0.0.1/api/v1/"
TEXT = "".join(offline(Facts()))


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def cfg(tmp_path):
    return Settings(tmp_path/"test.db", "fixture", "https://example.invalid/v1", True, "test-only")


@pytest.fixture
async def api(cfg, monkeypatch):
    async def no_external(*args, **kwargs):
        raise AssertionError("禁止联网")
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", no_external)
    app = create_app(cfg)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=URL) as client:
            yield client


async def create(client):
    r = await client.post("reports", json={"description": "标题：阅读习惯调查，读者和篇幅未定。"})
    assert r.status_code == 201
    obj = r.json()
    return "reports/"+obj["id"], {"version": 0, "facts": obj["facts"], "preview": obj["preview"]}


def frames(response):
    assert response.headers["content-type"].startswith("text/event-stream")
    events = []
    for block in response.text.strip().split("\n\n"):
        head, data = block.split("\n")
        events.append((head.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    assert events[-1][0] in {"done","error"}
    assert all(event=="chunk" for event,_ in events[:-1])
    return events


def fake_provider(monkeypatch, *outputs):
    calls = []
    async def stream(settings, facts, metrics):
        out = outputs[len(calls)]
        calls.append(facts)
        metrics.request_id="req_test"
        if isinstance(out, Exception):
            raise out
        yield out
    monkeypatch.setattr(model, "provider", stream)
    return calls


async def test_errors_and_isolation(api):
    for text in ["", "a"*2001]:
        bad = await api.post("reports", json={"description": text})
        assert bad.status_code == 422 and set(bad.json()) == {"error"}
        assert set(bad.json()["error"]) == {"message", "code"}
    path, req = await create(api)
    assert (await api.get(path+"/outline.md")).status_code == 409
    assert (await api.post(path+"/confirm",json={"version":0})).status_code==409
    assert len((await api.get("reports")).json())==1
    assert (await api.get(path,headers={"Origin":"https://example.invalid"})).status_code==403
    api.cookies.clear()
    assert (await api.get("reports")).json()==[]
    assert (await api.get(path)).status_code==404
    assert (await api.post(path+"/generate",json=req)).status_code==404
    assert (await api.get(path+"/outline.md")).status_code==404
    assert (await api.post(path+"/confirm",json={"version":0})).status_code==404


async def test_generate_edit_confirm_and_download(api, cfg):
    path, req = await create(api)
    req["facts"]["genre"]="报告"
    end=frames(await api.post(path+"/generate",json=req))
    assert len(end)>9
    draft=end[-1][1]
    assert draft["facts"]["genre"]=="报告" and draft["mode"]=="mock" and not draft["calls"]
    assert len(draft["tree"]["chapters"])==9 and draft["state"]=="draft"
    assert (await api.post(path+"/generate",json=req)).status_code==409
    change=dict(version=1,replace=True,**draft["tree"])
    change["chapters"][0]["title"]="概述与背景"
    edited=(await api.put(path+"/outline",json=change)).json()
    assert edited["version"]==2
    assert (await api.put(path+"/outline",json=change)).status_code==409
    assert (await api.post(path+"/confirm",json={"version":1})).status_code==409
    locked=(await api.post(path+"/confirm",json={"version":2})).json()
    assert locked["confirmed_at"] and locked["state"]=="confirmed"
    assert (await api.post(path+"/confirm",json={"version":2})).json()["confirmed_at"]==locked["confirmed_at"]
    md=await api.get(path+"/outline.md")
    assert md.text.count("\n## 第")==9 and "概述与背景" in md.text and "离线模拟" in md.text
    assert "报告" in md.text and "attachment;" in md.headers["content-disposition"]
    app=create_app(cfg)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url=URL,cookies=api.cookies) as other:
            restored=(await other.get(path)).json()
            assert restored==locked


async def test_real_consent(api,monkeypatch):
    path, req = await create(api)
    calls=fake_provider(monkeypatch,TEXT)
    for bad in [dict(mode="real"),dict(mode="real",approve=True,preview="不匹配")]:
        assert (await api.post(path+"/generate",json={**req,**bad})).status_code==403
    assert not calls
    assert (await api.get(path)).json()["state"]=="ready"


async def test_unconfigured(cfg):
    assert not replace(cfg,approved=False).enabled
    assert not replace(cfg,key="").enabled
    app=create_app(replace(cfg,key=""))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url=URL) as c:
            path, req = await create(c)
            result=await c.post(path+"/generate",json={**req,"mode":"real","approve":True})
            assert result.status_code==403 and result.json()["error"]["code"]=="MODEL_DISABLED"


@pytest.mark.parametrize("failure,code,attempts",[
    (RuntimeError("private problem"),"MODEL_INIT",1),
    (httpx.ReadTimeout("private problem"),"TIMEOUT",2),
    (model.Problem("RATE_LIMIT","稍后重试"),"RATE_LIMIT",2),
    (model.Problem("MODEL_AUTH","授权无效"),"MODEL_AUTH",1),
    ("# 缺章","INVALID_OUTLINE",2)])
async def test_stream_error(api,monkeypatch,failure,code,attempts):
    path,req=await create(api)
    calls=fake_provider(monkeypatch,failure,failure)
    response=await api.post(path+"/generate",json={**req,"mode":"real","approve":True})
    event, data=frames(response)[-1]
    assert event=="error" and data["error"]["code"]==code and "private problem" not in response.text
    saved=(await api.get(path)).json()
    assert saved["state"]=="failed" and not saved["tree"]
    assert len(calls)==len(saved["calls"])==attempts


async def test_retry_then_quantity_issue_requires_edit(api,monkeypatch):
    path,req=await create(api)
    calls=fake_provider(monkeypatch,"bad",TEXT+"## 附加一\n## 附加二\n## 附加三\n")
    r=await api.post(path+"/generate",json={**req,"mode":"real","approve":True})
    data=frames(r)[-1][1]
    assert data["issues"]==[9] and len(calls)==2
    assert [c["outcome"] for c in data["calls"]]==["INVALID_OUTLINE","count_issue"]
    assert (await api.post(path+"/confirm",json={"version":1})).status_code==409
    assert (await api.get(path+"/outline.md")).status_code==409
    data["tree"]["chapters"][-1]["items"].pop()
    assert (await api.put(path+"/outline",json={**data["tree"],"replace":True,"version":1})).status_code==200
    assert (await api.post(path+"/confirm",json={"version":2})).status_code==200


async def test_interruption_and_recovery(cfg):
    db=Store(cfg.db)
    rec=db.create("test","音乐欣赏笔记")
    req=Generate(version=0,facts=rec.facts)
    db.start("test",rec.id,req)
    with pytest.raises(model.Problem,match="CONFLICT"):
        db.start("test",rec.id,req)
    db.engine.dispose()
    db=Store(cfg.db)
    rec=db.get("test",rec.id)
    assert rec.error=="INTERRUPTED" and rec.state=="failed" and not rec.calls
    db.engine.dispose()


async def test_concurrent_generate(api,monkeypatch):
    path,req=await create(api)
    started, finish = asyncio.Event(),asyncio.Event()
    async def hold(facts):
        started.set()
        await finish.wait()
        yield TEXT
    monkeypatch.setattr(model,"mock_stream",hold)
    task=asyncio.create_task(api.post(path+"/generate",json=req))
    await asyncio.wait_for(started.wait(),timeout=2)
    other=await api.post(path+"/generate",json=req)
    finish.set()
    assert other.status_code==409 and frames(await task)[-1][0]=="done"


async def test_failed_retry_keeps_last_version(api, monkeypatch):
    path,req=await create(api)
    fake_provider(monkeypatch,TEXT,RuntimeError("not logged"))
    body={**req,"mode":"real","approve":True}
    first=frames(await api.post(path+"/generate",json=body))[-1][1]
    await api.post(path+"/confirm",json={"version":1})
    body.update(version=1,replace=True)
    assert frames(await api.post(path+"/generate",json=body))[-1][0]=="error"
    saved=(await api.get(path)).json()
    assert saved["tree"]==first["tree"] and saved["version"]==1 and saved["confirmed_at"]


async def test_http_contract_no_free_text(api, monkeypatch):
    sent=[]
    def transport(request):
        body=json.loads(request.content)
        sent.append(body)
        chunks=[{"id":"example", "choices":[{"delta":{"content":TEXT}}]},
                {"usage":{"prompt_tokens":12,"completion_tokens":34},"choices":[]}]
        return httpx.Response(200,text="".join("data: "+json.dumps(c)+"\n\n" for c in chunks)+"data: [DONE]\n\n")
    client=httpx.AsyncClient
    monkeypatch.setattr(model.httpx,"AsyncClient",lambda **kw:client(transport=httpx.MockTransport(transport),**kw))
    path,req=await create(api)
    req["facts"]["name"]="内部编号P123"
    req["facts"]["audience"]="保密读者"
    req.update(mode="real",approve=True)
    denied=await api.post(path+"/generate",json=req)
    assert denied.status_code==403 and denied.json()["error"]["code"]=="CONSENT_REQUIRED"
    assert sent==[]
    req["preview"]=(await api.post("preview",json=req["facts"])).json()["text"]
    event,r=frames(await api.post(path+"/generate",json=req))[-1]
    assert event=="done"
    assert sent[0]["messages"][-1]["content"]==req["preview"]
    assert "保密读者" not in str(sent) and "P123" not in str(sent)
    assert r["calls"][0]["input_tokens"]==12 and r["calls"][0]["output_tokens"]==34
    assert r["calls"][0]["request_id"]=="example"


async def test_http_cutoff_no_partial_save(api,monkeypatch):
    def transport(request):
        return httpx.Response(200,text="data: "+json.dumps({"choices":[{"delta":{"content":TEXT}}]})+"\n\n")
    client=httpx.AsyncClient
    monkeypatch.setattr(model.httpx,"AsyncClient",lambda **kw:client(transport=httpx.MockTransport(transport),**kw))
    path,req=await create(api)
    event,fail=frames(await api.post(path+"/generate",json={**req,"mode":"real","approve":True}))[-1]
    assert event=="error" and fail["error"]["code"]=="DISCONNECTED"
    assert not (await api.get(path)).json()["tree"]


@pytest.mark.parametrize("base", ["https://example.invalid/v1", "https://API.example.invalid./v1"])
async def test_public_route_unavailable_in_regular_app(monkeypatch, base):
    for k,v in {"MODEL_APPROVED":"true","MODEL_BASE_URL":base, "MODEL_NAME":"sample-model",
                "MODEL_API_KEY":"test-only","UNUSED_API_KEY":"test-only"}.items():
        monkeypatch.setenv(k,v)
    assert not Settings.load().enabled


async def test_isolated_smoke_allows_one_fixed_brief_once(monkeypatch, cfg):
    fixed = "标题：阅读习惯调查，读者和篇幅未定。"
    calls=fake_provider(monkeypatch,TEXT)
    app=create_app(replace(cfg,only_samples=(fixed,)))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url=URL) as c:
            path,req=await create(c)
            body={**req,"mode":"real","approve":True}
            different=(await c.post("reports",json={"description":"非授权的输入"})).json()
            changed={**body,"facts":{**body["facts"],"style":"私有输入"}}
            for target,data in (("reports/"+different["id"],body), (path,changed)):
                denied=await c.post(target+"/generate",json=data)
                assert denied.status_code==403 and denied.json()["error"]["code"]=="SAMPLE_ONLY"
            assert not calls
            assert frames(await c.post(path+"/generate",json=body))[-1][0]=="done"
            path2,req2=await create(c)
            duplicate=await c.post(path2+"/generate",json={**req2,"mode":"real","approve":True})
            assert duplicate.status_code==403 and len(calls)==1


@pytest.mark.parametrize("status,text,code",[
    (404,"model_not_found","MODEL_UNAVAILABLE_404"),
    (402,"no credit","MODEL_BALANCE_402"),
    (400,"unknown parameter","MODEL_PARAMETER_400"),
    (307,"moved","MODEL_REDIRECT"),
])
async def test_rejected_response_is_classified_without_echo(status,text,code):
    fault=await model.rejected(httpx.Response(status,text=text+" full response suppressed"))
    assert fault.code==code and "suppressed" not in str(fault.body())
