"""Exercise private workspace contracts with independent browser sessions and no network."""
from contextlib import asynccontextmanager
from io import BytesIO
import secrets

from docx import Document
from httpx import ASGITransport, AsyncClient
import pytest
from sqlalchemy import update

from app import chapters, model
from app.access import Access, COOKIE, digest
from app.config import Settings
from app.main import create_app
from app.outline import offline
from app.schemas import Section

pytestmark = pytest.mark.anyio
REAL_STREAM = model.stream_chat
BASE = "http://127.0.0.1:8100/api/v1/"


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def workspace(tmp_path, monkeypatch):
    async def fast(facts):
        yield "".join(offline(facts))

    async def draft(report, number):
        return [Section(heading=h, text=f"第{number}章的{h}需要结合现有外部资料复核，当前示例仅用于测试。")
                for h in report.tree.chapters[number-1].items]

    async def forbidden(*args, **kwargs):
        raise AssertionError("普通工作台不得访问模型")

    monkeypatch.setattr(model, "mock_stream", fast)
    monkeypatch.setattr(chapters, "simulate", draft)
    monkeypatch.setattr(model, "stream_chat", forbidden)
    code = secrets.token_urlsafe(24)
    a = Access(secrets.token_hex(32), digest(code), secrets.token_hex(32))
    cfg = Settings(tmp_path/"test.db", "", "", False, "")
    app = create_app(cfg, access=a)
    async with app.router.lifespan_context(app):
        yield app, a, code


@asynccontextmanager
async def browser(workspace, login=True):
    app, access, code = workspace
    async with AsyncClient(base_url=BASE, transport=ASGITransport(app=app), headers={
        "x-proxy-secret": access.proxy_secret, "origin": BASE.split("/api/")[0]}) as c:
        if login:
            r = await c.post("auth/login", json={"code": code})
            assert r.status_code == 200 and r.json() == {"authenticated": True}
        yield c


def error(r, status):
    assert r.status_code == status
    assert set(r.json()) == {"error"} and set(r.json()["error"]) == {"code", "message"}


async def start(c):
    r = await c.post("reports", json={"description": "标题：学习笔记，文体：报告。"})
    assert r.status_code == 201
    return "reports/"+r.json()["id"], r.json()


async def outline(c, path, report):
    body = {"facts": report["facts"], "version": 0, "updated_at": report["updated_at"]}
    r = await c.post(path+"/generate", json=body)
    assert r.status_code == 200 and "event: done" in r.text
    assert (await c.post(path+"/confirm", json={"version": 1})).status_code == 200


async def book(c):
    import asyncio
    path, report = await start(c)
    await outline(c, path, report)
    assert (await c.post(path+"/chapters/generate", json={"version": 1})).status_code == 202
    for _ in range(100):
        v = (await c.get(path+"/chapters")).json()
        if v["job"]["state"] == "completed":
            return path, v
        await asyncio.sleep(.01)
    pytest.fail("未完成")


async def test_unauthenticated_routes_and_proxy_boundary(workspace):
    async with browser(workspace, login=False) as c:
        assert (await c.get("auth/me")).json() == {"authenticated": False, "trial_report_id":None}
        for path in ["reports", "resume", "reports/unknown/chapters", "reports/unknown/exports/id/download"]:
            error(await c.get(path), 401)
        error(await c.post("reports", json={"description":"x"}), 401)
        error(await c.get("auth/me", headers={"x-proxy-secret":"not-a-proxy"}), 403)
        error(await c.get("auth/me", headers={"origin":"https://example.invalid"}), 403)
        error(await c.get("auth/me", headers={"sec-fetch-site":"cross-site"}), 403)
        error(await c.post("auth/login", json={"code":"test", "owner":"x"}), 422)
        assert (await c.post("auth/logout", json={"all": True})).json() == {"authenticated": False}


async def test_session_rotation_revoke_one_and_all(workspace):
    async with browser(workspace) as a, browser(workspace) as b:
        first = a.cookies.get(COOKIE)
        r = await a.post("auth/login", json={"code":workspace[2]})
        assert "httponly" in r.headers["set-cookie"].lower() and "samesite=strict" in r.headers["set-cookie"].lower()
        assert a.cookies.get(COOKIE) != first
        error(await a.get("reports", headers={"cookie":f"{COOKIE}={first}"}), 401)
        assert (await a.post("auth/logout", json={})).status_code == 200
        error(await a.get("reports"), 401)
        assert (await b.get("auth/me")).json()["authenticated"]
        assert (await a.post("auth/login", json={"code":workspace[2]})).status_code == 200
        assert (await b.post("auth/logout", json={"all": True})).status_code == 200
        error(await a.get("reports"), 401)
        error(await b.get("reports"), 401)


async def test_limit_expiry_and_no_plaintext_sessions(workspace):
    async with browser(workspace, login=False) as c:
        for _ in range(6):
            error(await c.post("auth/login", json={"code":"bad"}), 401)
        error(await c.post("auth/login", json={"code":workspace[2]}), 429)
        sessions = workspace[0].state.store.sessions
        with sessions.store.engine.begin() as db:
            db.execute(update(sessions.attempts).values(start=0))
        assert (await c.post("auth/login", json={"code":workspace[2]})).status_code == 200
        with sessions.store.engine.begin() as db:
            row = db.execute(sessions.table.select()).one()
            assert row.digest != c.cookies.get(COOKIE)
            db.execute(update(sessions.table).values(expires_at=0))
        error(await c.get("reports"), 401)


async def test_cross_device_draft_staleness_and_position(workspace):
    async with browser(workspace) as a, browser(workspace) as b:
        path, old = await start(a)
        assert old["created_at"] and (await b.get("resume")).json() == {"position": None}
        pos = {"version": 0, "page": "facts", "chapter": None}
        assert (await a.put(path+"/position",json=pos)).status_code == 200
        edit = {"version":0, "updated_at":old["updated_at"], "facts":{**old["facts"],"name":"跨设备草稿"}}
        new = (await a.put(path+"/facts", json=edit)).raise_for_status().json()
        assert new["updated_at"] != old["updated_at"] and new["name"] == "跨设备草稿"
        assert (await b.get(path)).json() == new
        assert (await b.get("resume")).json()["position"]["report_id"] == old["id"]
        error(await b.put(path+"/facts",json=edit),409)
        error(await b.post(path+"/generate",json={"version":0,"facts":old["facts"]}),409)
        error(await b.post(path+"/generate",json=edit),409)
        await outline(b,path,new)
        error(await a.put(path+"/position",json=pos),409)
        error(await a.put(path+"/facts",json=edit),409)
        error(await b.put(path+"/position",json={"version":1,"page":"chapter"}),422)
        error(await b.put(path+"/position",json={"version":1,"page":"chapter","chapter":10}),422)
        before = (await b.get(path)).json()
        r = await a.put(path+"/position", json={"version":1,"page":"chapter","chapter":4})
        assert (await b.get("resume")).json() == r.json()
        item = (await b.get("reports")).json()[0]
        assert item["position"]["chapter"] == 4 and item["updated_at"] == before["updated_at"]
        assert "description" not in item and "tree" not in item

async def test_edit_history_conflict_adoption_export(workspace):
    async with browser(workspace) as a, browser(workspace) as b:
        path, v = await book(a)
        progress = (await b.get("reports")).json()[0]["chapter_progress"]
        assert progress["job_state"] == "completed" and progress["states"] == ["completed"]*9
        for n in range(1, 8):
            r = await a.post(f"{path}/chapters/{n}/adopt",
                             json={"version":1,"revision":1,"method":"confirm"})
        assert r.json()["progress"]["adopted"] == 7
        stamp = {"version":1, "revisions":[1]*9}
        old = (await a.post(path+"/exports", json=stamp)).raise_for_status().json()
        url = path+"/chapters/4"
        draft = v["chapters"][3]["draft"]
        texts = [s["text"] for s in draft["content"]]
        payload = {"version":1, "revision":1, "texts":texts}
        same = (await a.put(url, json=payload)).raise_for_status().json()
        assert same["progress"]["adopted"] == 7 and same["chapters"][3]["revision"] == 1
        texts[0] += "作者手工核对了第四章的实施计划，预计六个月，待进一步确认。"
        changed = (await b.put(url, json=payload)).raise_for_status().json()
        assert changed["progress"]["adopted"] == 6 and changed["progress"]["total"] == 9
        edited = changed["chapters"][3]["draft"]
        assert edited["revision"] == 2 and edited["edited"] and edited["mode"] == "mock"
        assert edited["content"][0]["warnings"] and edited["adopted_at"] is None
        assert edited["content"][1:] == draft["content"][1:]
        assert [x["revision"] for x in changed["chapters"]] == [1,1,1,2,1,1,1,1,1]
        history = (await a.get(url+"/versions")).json()
        assert len(history) == 2 and history[1]["content"] == draft["content"] and history[1]["adopted_at"]
        error(await a.put(url, json=payload),409)
        error(await a.post(url+"/adopt",json={"version":1,"revision":1,"method":"confirm"}),409)
        error(await b.get(path+"/exports/"+old["id"]+"/download"),409)
        error(await b.post(path+"/exports", json=stamp),409)
        stamp["revisions"][3] = 2
        newest = (await a.post(path+"/exports",json=stamp)).raise_for_status().json()
        doc = Document(BytesIO((await b.get(path+"/exports/"+newest["id"]+"/download")).raise_for_status().content))
        assert texts[0] in [p.text for p in doc.paragraphs] and "离线模拟" in doc.paragraphs[2].text
        assert (await a.get(path+"/chapters")).json()["progress"]["adopted"] == 6


async def test_reject_invalid_edits_and_new_owner(workspace):
    async with browser(workspace) as c:
        path, v = await book(c)
        url = path+"/chapters/1"
        texts = [s["text"] for s in v["chapters"][0]["draft"]["content"]]
        payload = {"version":1,"revision":1,"texts":texts}
        for invalid in [texts[:-1], texts+["用来验证多余的一节不会进入报告，原始章节仍然存在。"],
                        ["小"]+texts[1:],["a"*1801]+texts[1:],[texts[0]+"\x00"]+texts[1:]]:
            error(await c.put(url,json={**payload,"texts":invalid}),422)
        error(await c.put(url,json={**payload,"edited":False}),422)
        assert (await c.get(url+"/versions")).json()[0]["revision"] == 1
        store = workspace[0].state.store
        foreign = store.create("separate-user", "需要隔离的另一份测试文稿")
        target = "reports/"+foreign.id
        error(await c.get(target),404)
        error(await c.put(target+"/position",json={"version":0,"page":"facts"}),404)
        error(await c.put(target+"/facts",json={"version":0,"updated_at":foreign.updated_at,"facts":{}}),404)
        error(await c.put(target+"/chapters/1",json=payload),404)
        assert len((await c.get("reports")).json()) == 1
        assert (await c.get("resume")).json()["position"] is None
        assert (await c.get("/static/index.html")).status_code != 200


async def test_workspace_browser_has_no_paid_route(workspace):
    async with browser(workspace) as c:
        path, report = await start(c)
        error(await c.post(path+"/generate",json={"version":0, "facts":report["facts"],
            "updated_at":report["updated_at"],"mode":"real","approve":True}),403)
        await outline(c, path, report)
        error(await c.post(path+"/chapters/generate",json={"version":1,"mode":"real","approve":True}),403)
        error(await c.post(path+"/chapters/9/retry",json={"version":1,"revision":1,"retries":0,
            "replace":True,"mode":"real","approve":True}),403)
        assert (await c.get(path+"/chapters")).json()["job"] is None
        assert not (await c.get("health")).json()["real_enabled"]


async def test_one_chapter_failure_and_retry(workspace,monkeypatch):
    original = chapters.simulate

    async def fail_fourth(report, n):
        if n == 4:
            raise ValueError
        return await original(report,n)

    async def wait(c, path):
        import asyncio
        for _ in range(100):
            v = (await c.get(path+"/chapters")).json()
            if v["job"]["state"] in ("partial", "completed"):
                return v
            await asyncio.sleep(.01)
        pytest.fail("任务未结束")

    async with browser(workspace) as c:
        path, report = await start(c)
        await outline(c, path, report)
        monkeypatch.setattr(chapters,"simulate",fail_fourth)
        (await c.post(path+"/chapters/generate",json={"version":1})).raise_for_status()
        first = await wait(c,path)
        assert first["progress"]["completed"] == 8
        summary = (await c.get("reports")).json()[0]["chapter_progress"]
        assert summary["states"][3]=="failed" and summary["job_state"]=="partial" and not summary["current"]
        monkeypatch.setattr(chapters,"simulate",original)
        (await c.post(path+"/chapters/4/retry",json={"version":1,"revision":0,"retries":0})).raise_for_status()
        second = await wait(c,path)
        assert second["progress"]["completed"] == 9 and second["job"]["numbers"] == [4]
        for idx in [0,1,2,4,5,6,7,8]:
            assert first["chapters"][idx] == second["chapters"][idx]

async def test_isolated_trial_only_once_and_no_previous_text(workspace, tmp_path, monkeypatch):
    import asyncio
    import json
    from types import SimpleNamespace
    from app.schemas import Problem

    _, access, code = workspace
    sample = "标题：学习笔记，文体：报告。"
    local = Settings(tmp_path/"trial.db","test","https://example.invalid/v1",True,
                     "not-a-credential",chapter_sample=sample,retries=1)
    attempts, reservations = [], []

    async def simulate_provider(settings, instruction, context, metrics):
        attempts.append(json.loads(context))
        if len(attempts) == 1:
            raise Problem("UPSTREAM","模拟服务暂时不可用。",502)
        yield json.dumps({"paragraphs":[f"针对【待补充】事项，建议在下一阶段核查{h}所需依据并复核结论。"
                                         for h in attempts[-1]["本章要点"]]})

    monkeypatch.setattr(model,"stream_chat",simulate_provider)
    app = create_app(local,access=access)
    async with app.router.lifespan_context(app):
        async with browser((app,access,code)) as c:
            path,v = await book(c)
            rid = path.split("/")[-1]
            auth = dict(mode="real",approve=True,version=1,revision=1,retries=0,replace=True)
            url = path+"/chapters/9/retry"
            error(await c.post(url,json=auth),403)
            app.state.trial = SimpleNamespace(report_id=rid, reserve=lambda store, author, report:
                                                reservations.append((author,report)))
            assert (await c.get("auth/me")).json()["trial_report_id"] == rid
            for extra in ({"approve":False},{"replace":False},{"revision":2},{"retries":1},{"version":2}):
                error(await c.post(url,json={**auth,**extra}),403)
            error(await c.post(path+"/chapters/8/retry",json=auth),403)
            error(await c.post("reports/other/chapters/9/retry",json=auth),403)
            error(await c.post(path+"/chapters/generate",json={"version":1,"mode":"real","approve":True}),403)
            assert not attempts and not reservations
            assert (await c.post(url,json=auth)).status_code==202
            error(await c.post(url,json=auth),403)
            assert (await c.get("auth/me")).json()["trial_report_id"] is None
            for _ in range(150):
                view=(await c.get(path+"/chapters")).json()
                if view["job"]["state"]=="completed":
                    break
                await asyncio.sleep(.01)
            assert view["job"]["state"]=="completed" and view["job"]["numbers"]==[9]
            assert view["chapters"][:8]==v["chapters"][:8] and view["chapters"][8]["revision"]==2
            assert len(attempts)==2 and attempts[0]==attempts[1]
            assert reservations==[(access.owner,rid)]
            assert set(attempts[0])=={"写作字段","完整大纲","此前已生成的章标题","本章","本章要点","段落数","输出结构"}
            assert all(s["text"] not in str(attempts[0]) for chapter in v["chapters"]
                       for s in chapter["draft"]["content"])
            error(await c.post(url,json=auth),403)
            assert len(attempts)==2


async def test_key_lifecycle_and_session_boundary(workspace):
    key = secrets.token_urlsafe(32)
    put = {"key": key, "provider": "OpenAI"}
    async with browser(workspace, False) as anon:
        error(await anon.put("model/connection", json=put), 401)
    async with browser(workspace) as a, browser(workspace) as b:
        for bad in ({"provider": "unknown"}, {"key": "short"}, {"base": "https://example.invalid"}):
            res = await a.put("model/connection", json={**put, **bad})
            error(res, 422)
            assert key not in res.text
        result = await a.put("model/connection", json=put)
        assert result.status_code == 200 and key not in result.text
        assert set(result.json()) == {"id", "provider", "model"}
        mine = await a.get("auth/me")
        assert key not in mine.text and mine.json()["connection"] == result.json()
        assert "connection" not in (await b.get("auth/me")).json()
        path, report = await start(a)
        payload = dict(facts=report["facts"], updated_at=report["updated_at"], version=0,
                       mode="real", approve=True, connection_id=result.json()["id"])
        error(await b.post(path+"/generate", json=payload), 403)
        error(await a.post(path+"/generate", json={**payload, "approve": False}), 403)
        assert (await a.delete("model/connection")).status_code == 204
        error(await a.post(path+"/generate", json=payload), 403)
        for client in (a, b):
            (await client.put("model/connection", json=put)).raise_for_status()
        await a.post("auth/logout", json={"all": True})
        assert not workspace[0].state.keys.entries


@pytest.mark.parametrize("provider,genre", [("OpenAI", "文章"), ("DeepSeek", "报告")])
async def test_personal_provider_full_book(workspace, monkeypatch, provider, genre):
    import asyncio
    import httpx
    import json
    from app.outline import extract
    from app.connections import PROVIDERS

    key = secrets.token_urlsafe(32)
    brief = f"标题：夜晚的书店，文体：{genre}，请关注读者的真实体验。"
    requests = []

    def reply(request):
        assert str(request.url) == PROVIDERS[provider][0] + "/chat/completions"
        assert request.headers["authorization"] == "Bearer " + key
        body = json.loads(request.content)
        assert body["model"] == PROVIDERS[provider][1]
        assert key not in request.content.decode()
        context = json.loads(body["messages"][1]["content"])
        assert context["原始需求"] == brief
        requests.append(context)
        if "本章" not in context:
            output = "".join(offline(extract(brief)))
        else:
            assert body["response_format"] == {"type":"json_object"}
            output = json.dumps({"paragraphs":[f"夜色落在书店的橱窗上，读者放慢脚步，看见了关于{h}的故事。"
                                               for h in context["本章要点"]]})
        line = json.dumps({"choices":[{"delta":{"content":output},"finish_reason":"stop"}]})
        return httpx.Response(200, text=f"data: {line}\n\ndata: [DONE]\n\n")

    # Use the actual streaming adapter, replacing only the external transport.
    monkeypatch.setattr(model, "stream_chat", REAL_STREAM)
    monkeypatch.setattr(model.httpx, "AsyncClient", lambda **kw:
                       AsyncClient(transport=httpx.MockTransport(reply), **kw))
    async with browser(workspace) as c:
        info = (await c.put("model/connection", json={"key":key,"provider":provider})).json()
        report = (await c.post("reports", json={"description":brief})).json()
        path = "reports/"+report["id"]
        auth = dict(mode="real", approve=True, connection_id=info["id"])
        resp = await c.post(path+"/generate", json={**auth, "version":0, "updated_at":report["updated_at"],
                                                   "facts":report["facts"]})
        assert "event: done" in resp.text and key not in resp.text
        route = path+"/chapters/generate"
        payload = {**auth, "version":1}
        error(await c.post(route, json=payload), 409)
        await c.post(path+"/confirm", json={"version":1})
        error(await c.post(route, json={**payload,"approve":False}), 403)
        assert len(requests) == 1
        assert (await c.post(route, json=payload)).status_code == 202
        async def wait():
            for _ in range(300):
                result = await c.get(path+"/chapters")
                assert key not in result.text
                if result.json()["job"]["state"] == "completed":
                    return result.json()
                await asyncio.sleep(.01)
            pytest.fail("模型任务未完成")
        view = await wait()
        assert len(requests) == 10 and all(ch["draft"]["mode"] == "real" for ch in view["chapters"])
        res = await c.post(path+"/chapters/3/retry", json={**payload,"revision":1,"retries":0,"replace":True})
        assert res.status_code == 202
        view = await wait()
        assert len(requests) == 11 and view["chapters"][2]["revision"] == 2
        from pathlib import Path
        assert key.encode() not in Path(workspace[0].state.store.engine.url.database).read_bytes()


async def test_revoking_connection_stops_paid_retry(workspace, monkeypatch):
    from app.schemas import Problem
    attempts = []

    async def provider(config, instruction, context, metrics):
        attempts.append(1)
        workspace[0].state.keys.reset()
        raise Problem("UPSTREAM", "Unavailable")
        yield ""

    monkeypatch.setattr(model, "stream_chat", provider)
    async with browser(workspace) as c:
        link = await c.put("model/connection", json={"provider":"OpenAI", "key":secrets.token_urlsafe(32)})
        path, report = await start(c)
        body = dict(facts=report["facts"], version=0, updated_at=report["updated_at"],
                    mode="real", connection_id=link.json()["id"], approve=True)
        result = await c.post(path+"/generate", json=body)
        assert "event: error" in result.text and "KEY_EXPIRED" in result.text
        assert attempts == [1]
        assert (await c.get(path)).json()["tree"] is None
