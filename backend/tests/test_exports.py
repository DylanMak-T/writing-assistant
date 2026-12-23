"""Exercise export through the same owner cookies and job APIs as chapter creation."""
from io import BytesIO
import sqlite3
from urllib.parse import unquote
from zipfile import ZipFile

from docx import Document
import pytest

from app import chapters, exports, word
from app.outline import NUMBERS
from app.schemas import Section
from test_chapters import anyio_backend, api, config, fast, setup, submit, wait_job

pytestmark = pytest.mark.anyio
STAMP = {"version": 1, "revisions": [1] * 9}


async def prepare(api, monkeypatch, fail=()):
    path = await setup(api)
    fast(monkeypatch, fail)
    _, snap = await wait_job(api, path, await submit(api, path))
    return path, snap


async def generate(api, path, stamp=STAMP):
    res = await api.post(path + "/exports", json=stamp)
    assert res.status_code == 201
    item = res.json()
    assert item["report_id"] == path.split("/")[-1]
    assert item["version"] == stamp["version"] and item["revisions"] == stamp["revisions"]
    assert item["format"] == "docx" and "owner_id" not in item and "sha256" not in item
    return item, path + "/exports/" + item["id"] + "/download"


def error(res, status):
    assert res.status_code == status
    obj = res.json()
    assert set(obj) == {"error"} and set(obj["error"]) == {"code", "message"}
    return obj["error"]["code"]


def verify(data, snap):
    with ZipFile(BytesIO(data)) as archive:
        assert archive.testzip() is None
        assert b"PAGE" in archive.read("word/footer1.xml")
        assert not any(b'TargetMode="External"' in archive.read(n)
                       for n in archive.namelist() if n.endswith(".rels"))
    doc = Document(BytesIO(data))
    expected = []
    for ch in snap["chapters"]:
        i = ch["number"]
        expected.append(("Heading 1", f"第{NUMBERS[i-1]}章　{ch['title']}"))
        for j, s in enumerate(ch["draft"]["content"], 1):
            expected += [("Heading 2", f"{i}.{j}　{s['heading']}"), ("Normal", s["text"])]
    assert doc.paragraphs[0].style.name == "Title"
    assert "模拟" in doc.paragraphs[2].text
    assert [(p.style.name, p.text) for p in doc.paragraphs[3:]] == expected
    assert doc.styles["Normal"].element.xpath(".//w:rFonts/@w:eastAsia")
    return doc


async def test_download_full_text_event_and_no_implicit_adoption(api, monkeypatch, config):
    path, snap = await prepare(api, monkeypatch)
    item, href = await generate(api, path)
    response = await api.get(href)
    assert response.status_code == 200 and response.headers["content-type"] == word.MIME
    assert response.headers["cache-control"] == "no-store"
    attachment = response.headers["content-disposition"]
    assert attachment.startswith("attachment;") and item["filename"] in unquote(attachment)
    assert "社区阅读调查" in item["filename"]
    assert len(response.content) == item["size"]
    verify(response.content, snap)
    assert (await api.get(path + "/chapters")).json() == snap
    assert snap["progress"]["adopted"] == 0
    with sqlite3.connect(config.db) as db:
        row = db.execute("select format,characters,state from report_exports").fetchone()
    total = sum(len(s["text"]) for c in snap["chapters"] for s in c["draft"]["content"])
    assert row == ("docx", total, "ready") and total == item["characters"]


async def test_author_and_report_rechecked_at_download(api, monkeypatch):
    path, _ = await prepare(api, monkeypatch)
    item, href = await generate(api, path)
    another = await setup(api)
    error(await api.get(href.replace(path, another)), 404)
    error(await api.get("/exports/" + item["id"] + ".docx"), 404)
    error(await api.post(path + "/exports", json=STAMP,
                         headers={"Origin": "http://other.invalid"}), 403)
    api.cookies.clear()
    for res in (await api.get(href), await api.post(path + "/exports", json=STAMP)):
        assert error(res, 404) == "NOT_FOUND"


async def test_new_revision_stales_link_and_old_input(api, monkeypatch):
    path, snap = await prepare(api, monkeypatch)
    _, href = await generate(api, path)

    async def newer(report, n):
        return [Section(heading=h, text="该节为专用于验证章节重写和导出更新的新版正文，请再次核实。" + h)
                for h in report.tree.chapters[n-1].items]
    monkeypatch.setattr(chapters, "simulate", newer)
    job = await submit(api, path, "9/retry", revision=1, retries=0, replace=True)
    _, after = await wait_job(api, path, job)
    assert after["chapters"][:8] == snap["chapters"][:8]
    error(await api.get(href), 409)
    error(await api.post(path + "/exports", json=STAMP), 409)
    _, fresh = await generate(api, path, {"version": 1, "revisions": [1]*8 + [2]})
    doc = verify((await api.get(fresh)).content, after)
    assert "新版正文" in doc.paragraphs[-1].text


async def test_edit_outline_invalidates_download_and_retains_old_files(api, monkeypatch, config):
    path, _ = await prepare(api, monkeypatch)
    item, href = await generate(api, path)
    body = (await api.get(path)).json()["tree"]
    body["chapters"][3]["title"] = "修订技术方案"
    assert (await api.put(path + "/outline", json=dict(body, version=1, replace=True))).is_success
    error(await api.get(href), 409)
    error(await api.post(path + "/exports", json=STAMP), 409)
    assert (config.db.parent/"exports"/(item["id"]+".docx")).exists()


async def test_no_partial_or_failed_reports(api, monkeypatch):
    path = await setup(api, False)
    error(await api.post(path + "/exports", json=STAMP), 409)
    await api.post(path + "/confirm", json={"version": 1})
    error(await api.post(path + "/exports", json=STAMP), 409)
    fast(monkeypatch, {4})
    job = await submit(api, path)
    error(await api.post(path + "/exports", json=STAMP), 409)
    await wait_job(api, path, job)
    assert error(await api.post(path + "/exports", json=STAMP), 409) == "EXPORT_NOT_READY"


@pytest.mark.parametrize("fields", [
    {"format": "pdf"}, {"version": True}, {"revisions": [1]*8}, {"revisions": [1]*10},
    {"revisions": [1]*8 + [0]}, {"revisions": [1]*8 + ["1"]}, {"filename": "other.docx"},
])
async def test_invalid_stamp(api, fields):
    res = await api.post("reports/x/exports", json={**STAMP, **fields})
    assert error(res, 422) == "INVALID_INPUT"


@pytest.mark.parametrize("problem", ["missing", "tampered", "symlink"])
async def test_private_storage_integrity(api, monkeypatch, config, problem):
    path, _ = await prepare(api, monkeypatch)
    item, href = await generate(api, path)
    f = config.db.parent/"exports"/(item["id"]+".docx")
    assert f.stat().st_mode & 0o077 == 0
    if problem == "tampered":
        f.write_bytes(b"x" * item["size"])
    elif problem == "symlink":
        target = f.rename(config.db.parent/"original.docx")
        f.symlink_to(target)
    else:
        f.unlink()
    assert error(await api.get(href), 409) == "EXPORT_UNAVAILABLE"


async def test_publication_failure_is_atomic(api, monkeypatch, config):
    def fail(*args):
        raise OSError("internal-detail")
    path, _ = await prepare(api, monkeypatch)
    monkeypatch.setattr(exports.os, "link", fail)
    res = await api.post(path + "/exports", json=STAMP)
    error(res, 500)
    assert "internal-detail" not in res.text
    assert not list((config.db.parent/"exports").iterdir())
    with sqlite3.connect(config.db) as db:
        assert db.execute("select count(*) from report_exports").fetchone()[0] == 0


async def test_interleaved_rewrite_never_publishes_stale_snapshot(api, monkeypatch, config):
    path, _ = await prepare(api, monkeypatch)
    original = word.build
    def change(report, snap):
        data = original(report, snap)
        with sqlite3.connect(config.db) as db:
            db.execute("update chapters set state='running' where number=3")
        return data
    monkeypatch.setattr(word, "build", change)
    error(await api.post(path + "/exports", json=STAMP), 409)
    assert not list((config.db.parent/"exports").iterdir())


async def test_custom_titles_full_range_and_literal_markup(api, monkeypatch):
    path = await setup(api, False, "标题：../虚构/试验<甲>&乙，语言风格：简洁。")
    body = (await api.get(path)).json()["tree"]
    body["chapters"][1]["items"].extend(["资源条件 <范围>", "监测 & 复核"])
    body["chapters"][2]["title"] = "修订市场研究"
    assert (await api.put(path + "/outline", json=dict(body, version=1, replace=True))).is_success
    await api.post(path + "/confirm", json={"version": 2})
    fast(monkeypatch)
    _, snap = await wait_job(api, path, await submit(api, path, version=2))
    item, href = await generate(api, path, {**STAMP, "version": 2})
    assert "/" not in item["filename"] and ".." not in item["filename"]
    doc = verify((await api.get(href)).content, snap)
    assert len([p for p in doc.paragraphs if p.style.name == "Heading 2"]) == 29
