import asyncio
import json

import httpx
import pytest

from app import chapters, model
from app.config import Settings
from app.main import create_app
from app.outline import extract, offline, parse
from app.schemas import ChapterStart, ChapterResult, Generate, Problem
from app.store import Store

pytestmark = pytest.mark.anyio
SAMPLE = "标题：社区阅读调查，文体：报告，语言风格：自然，篇幅：2000 字。"
URL = "http://127.0.0.1/api/v1/"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def config(tmp_path):
    return Settings(tmp_path/"test.db","test","https://example.invalid/v1",True,"fixture",
                    chapter_sample=SAMPLE)


@pytest.fixture
async def api(config, monkeypatch):
    async def forbidden(*args, **kwargs):
        raise AssertionError("测试不得联网")
    monkeypatch.setattr(httpx.AsyncHTTPTransport,"handle_async_request",forbidden)
    async def rapid(facts):
        yield "".join(offline(facts))
    monkeypatch.setattr(model,"mock_stream",rapid)
    app=create_app(config)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url=URL) as c:
            yield c


async def setup(c, confirm=True, sample=SAMPLE):
    obj=(await c.post("reports",json={"description":sample})).json()
    path="reports/"+obj["id"]
    events=await c.post(path+"/generate",json={"facts":obj["facts"],"version":0})
    assert "event: done" in events.text
    if confirm:
        assert (await c.post(path+"/confirm",json={"version":1})).status_code==200
    return path


async def submit(c, path, route="generate", status=202, **fields):
    res=await c.post(path+"/chapters/"+route,json={"version":1,**fields})
    assert res.status_code==status, res.text[:120]
    if status>=400:
        assert set(res.json())=={"error"}
    return res.json()


async def wait_job(c, path, job):
    async with asyncio.timeout(9):
        while True:
            current=(await c.get(path+"/jobs/"+job["id"])).json()
            if current["state"] not in ("queued","running"):
                return current,(await c.get(path+"/chapters")).json()
            await asyncio.sleep(.01)


def fast(monkeypatch,fail=()):
    seen=[]
    async def simulate(report,n):
        seen.append(n)
        await asyncio.sleep(.002)
        if n in fail:
            raise Problem("TIMEOUT","不暴露错误细节")
        return [chapters.Section(heading=h,text=f"第{n}章围绕{h}核对实际情况和写作范围，缺失信息待补充。")
                for h in report.tree.chapters[n-1].items]
    monkeypatch.setattr(chapters,"simulate",simulate)
    return seen


async def test_chapter_order_failure_retry_and_summary(api,monkeypatch):
    path=await setup(api,False)
    await submit(api,path,status=409)
    await api.post(path+"/confirm",json={"version":1})
    await submit(api,path,status=409,version=0)
    seen=fast(monkeypatch,{4})
    job,snap=await wait_job(api,path,await submit(api,path))
    assert seen==list(range(1,10)) and job["state"]=="partial"
    assert job["results"][3]["error"]=="TIMEOUT"
    assert snap["progress"]["label"]=="内容生成中（1 章失败）"
    assert snap["progress"]["completed"]==8 and snap["chapters"][3]["draft"] is None
    assert (await api.get("reports")).json()[0]["chapter_progress"]==snap["progress"]
    await submit(api,path,"4/adopt",409,revision=1,method="confirm")
    await submit(api,path,status=409)
    retried=fast(monkeypatch)
    args=dict(retries=0,revision=0)
    job,repaired=await wait_job(api,path,await submit(api,path,"4/retry",**args))
    assert retried==[4] and job["state"]=="completed" and job["numbers"]==[4]
    assert repaired["progress"]["completed"]==9 and repaired["progress"]["label"]=="内容已生成"
    assert repaired["chapters"][3]["retries"]==1
    assert all(a==b for a,b in zip(snap["chapters"],repaired["chapters"]) if a["number"]!=4)
    await submit(api,path,"4/retry",409,**args)
    await submit(api,path,"10/retry",422,**args)


async def test_adoption_versions_unmodified_next_and_failed_rewrite(api,monkeypatch):
    path=await setup(api)
    fast(monkeypatch)
    await wait_job(api,path,await submit(api,path))
    for n in range(1,8):
        await submit(api,path,f"{n}/adopt",200,revision=1,method="confirm" if n<7 else "next")
    first=await submit(api,path,"7/adopt",200,revision=1,method="confirm")
    assert first["chapters"][6]["draft"]["method"]=="next"
    assert first["progress"]["adopted"]==7 and first["progress"]["adoption_percent"]==77.78
    await submit(api,path,"4/retry",409,revision=1,retries=0)
    fast(monkeypatch,{4})
    _,failed=await wait_job(api,path,await submit(api,path,"4/retry",revision=1,retries=0,replace=True))
    assert failed["chapters"][3]["draft"]==first["chapters"][3]["draft"]
    assert failed["progress"]["adopted"]==7
    fast(monkeypatch)
    _,ok=await wait_job(api,path,await submit(api,path,"4/retry",revision=1,retries=1,replace=True))
    assert ok["progress"]["adopted"]==6 and ok["progress"]["adoption_percent"]==66.67
    await submit(api,path,"4/adopt",409,revision=1,method="confirm")
    versions=(await api.get(path+"/chapters/4/versions")).json()
    assert [v["revision"] for v in versions]==[2,1]
    assert versions[1]["adopted_at"] and not versions[0]["adopted_at"]
    again=await submit(api,path,"4/adopt",200,revision=2,method="confirm")
    assert again["progress"]["adopted"]==7
    original=(await api.get(path)).json()
    edit=await api.put(path+"/outline",json={"version":1,"replace":True,**original["tree"]})
    assert edit.status_code==200 and edit.json()["chapter_progress"] is None
    assert (await api.get(path+"/chapters")).json()["chapters"]==[]
    await submit(api,path,status=409,version=2)


async def test_busy_job_and_owner_isolation(api,monkeypatch):
    path=await setup(api)
    started,go=asyncio.Event(),asyncio.Event()
    orig=chapters.simulate
    async def hold(report,n):
        started.set()
        await go.wait()
        return await orig(report,n)
    monkeypatch.setattr(chapters,"simulate",hold)
    job=await submit(api,path)
    await asyncio.wait_for(started.wait(),timeout=2)
    view=(await api.get(path)).json()
    assert view["chapter_progress"]["current"]==1
    await submit(api,path,status=409)
    await submit(api,path,"resume",409)
    assert (await api.put(path+"/outline",json={"version":1,"replace":True,**view["tree"]})).status_code==409
    assert (await api.post(path+"/generate",json={"version":1,"replace":True,"facts":view["facts"]})).status_code==409
    api.cookies.clear()
    for end in ("/jobs/"+job["id"],"/chapters","/chapters/1/versions"):
        assert (await api.get(path+end)).status_code==404
    await submit(api,path,status=404)
    await submit(api,path,"1/retry",404,revision=0,retries=0)
    await submit(api,path,"1/adopt",404,revision=1,method="next")
    go.set()


async def test_restart_never_replays_finished_chapters(config):
    store=Store(config.db)
    rec=store.create("owner",SAMPLE)
    store.start("owner",rec.id,Generate(version=0,facts=rec.facts))
    tree=parse("".join(offline(rec.facts)))
    store.save("owner",rec.id,0,rec.facts,tree,"mock",None,calls=[])
    store.confirm("owner",rec.id,1)
    req=ChapterStart(version=1)
    job=store.chapters.submit("owner",rec.id,req,"generate",None,None)
    for n in range(1,5):
        store.chapters.begin_chapter("owner",job,n)
        if n!=4:
            store.chapters.finish_chapter("owner",job,ChapterResult(number=n,error=None,elapsed_ms=10,calls=[]),
                                         await chapters.simulate(store.get("owner",rec.id),n))
    original=store.chapters.read("owner",rec.id)
    store.engine.dispose()
    store=Store(config.db)
    snapshot=store.chapters.read("owner",rec.id)
    assert snapshot.chapters[:3]==original.chapters[:3]
    assert snapshot.job.state=="interrupted" and snapshot.chapters[3].error=="INTERRUPTED"
    assert snapshot.chapters[4].state=="pending"
    job=store.chapters.submit("owner",rec.id,req,"resume",None,None)
    assert job.numbers==[4,5,6,7,8,9]
    await chapters.run_job(store,"owner",job,config)
    snap=store.chapters.read("owner",rec.id)
    assert snap.progress.completed==9 and snap.chapters[:3]==original.chapters[:3]
    store.engine.dispose()


def mock_chat(monkeypatch):
    contexts=[]
    async def stream(settings,instruction,context,metrics):
        data=json.loads(context)
        contexts.append(data)
        metrics.input_tokens=123
        metrics.output_tokens=456
        yield json.dumps({"paragraphs":[f"这是测试私有正文，禁止放入其他章节请求。围绕{h}继续核对后再判断。"
                                        for h in data["本章要点"]]})
    monkeypatch.setattr(model,"stream_chat",stream)
    return contexts


async def test_sample_guard_context_and_maximum_one_run(api,monkeypatch):
    sent=mock_chat(monkeypatch)
    path=await setup(api,sample=SAMPLE+"私有内容")
    real=dict(mode="real",approve=True)
    await submit(api,path,status=403,**real)
    path=await setup(api)
    await submit(api,path,status=403,mode="real")
    assert not sent
    job,snap=await wait_job(api,path,await submit(api,path,**real))
    assert len(sent)==9 and snap["progress"]["completed"]==9
    for idx,ctx in enumerate(sent):
        assert "测试私有正文" not in str(ctx)
        assert len(ctx["完整大纲"])==9 and len(ctx["此前已生成的章标题"])==idx
        assert ctx["本章要点"]==snap["chapters"][idx]["items"]
        assert len(job["results"][idx]["calls"])==1
    await submit(api,path,"4/retry",403,revision=1,retries=0,replace=True,**real)
    await submit(api,await setup(api),status=403,**real)
    assert len(sent)==9


@pytest.mark.parametrize("defect",["not-json","extra","missing","duplicate","source","quantity","too-short"])
async def test_body_validator(defect):
    facts=extract(SAMPLE)
    items=["写作范围","语言风格","研究依据"]
    paragraphs=["本段用于检验章节完整性，具体外部资料需进一步补充和核对。"+item for item in items]
    obj={"paragraphs":paragraphs}
    if defect=="extra": obj["answer"]="多余字段"
    if defect=="missing": paragraphs.pop()
    if defect=="duplicate": paragraphs[1]=paragraphs[0]
    if defect=="source": paragraphs[0]+="据《想象中的文稿》第七页。"
    if defect=="quantity": paragraphs[0]+="预计花费457万元。"
    if defect=="too-short": paragraphs[0]="短"
    with pytest.raises(ValueError):
        chapters.decode("bad" if defect=="not-json" else json.dumps(obj),items,facts)


async def test_invalid_or_interrupted_response_bounded(api,monkeypatch):
    path=await setup(api)
    sent=mock_chat(monkeypatch)
    original=model.stream_chat
    async def stream(*args):
        if len(sent)<4:
            sent.append(None)
            yield "not-json"
        else:
            async for r in original(*args):
                yield r
    monkeypatch.setattr(model,"stream_chat",stream)
    job,snap=await wait_job(api,path,await submit(api,path,mode="real",approve=True))
    assert job["state"]=="partial" and snap["progress"]["completed"]==7
    assert all(r["error"]=="INVALID_CHAPTER" and len(r["calls"])==2 for r in job["results"][:2])


@pytest.mark.parametrize("quantity",["未来二十年","正负百分之十","持续六个月"])
async def test_unsupported_chinese_numbers_in_drafts(quantity):
    sentence="文中提及的数量与期限尚未核实，暂时写作"+quantity+"。"
    old=chapters.Section(heading="评价依据",text=sentence)
    assert old.warnings and old.text==sentence
    with pytest.raises(ValueError):
        chapters.decode(json.dumps({"paragraphs":[sentence+s for s in ("甲","乙","丙")]}),
                        ["甲","乙","丙"],extract(SAMPLE))


async def test_json_contract_only_for_chapters(config,monkeypatch):
    payloads=[]
    def fake(request):
        payloads.append(json.loads(request.content))
        return httpx.Response(200,text="data: [DONE]\n\n")
    cls=httpx.AsyncClient
    monkeypatch.setattr(model.httpx,"AsyncClient",lambda **kw:cls(transport=httpx.MockTransport(fake),**kw))
    async for _ in model.stream_chat(config,"测试","样例",model.Usage()):
        pytest.fail("unexpected content")
    assert payloads[0]["response_format"]=={"type":"json_object"}


async def test_article_draft_uses_selected_template(api):
    path = await setup(api, sample="标题：散步随笔，文体：文章，读者：新手，风格：轻松，目的：练习观察。")
    job, snap = await wait_job(api, path, await submit(api, path))
    assert job["state"] == "completed"
    assert [snap["chapters"][i]["title"] for i in (0, 8)] == ["开篇", "收束"]
    content = snap["chapters"][0]["draft"]["content"]
    for section, term in zip(content, ("新手", "练习观察", "轻松"), strict=True):
        assert term in section["text"]
