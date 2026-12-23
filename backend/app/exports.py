"""Create and download private, version-bound Word reports."""
from hashlib import sha256
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from . import word
from .schemas import ExportRequest, Problem, WordExport
from .store import now


def unavailable():
    return Problem("EXPORT_UNAVAILABLE", "文件缺失或校验不一致，请重新导出。", 409)


def not_ready():
    return Problem("EXPORT_NOT_READY", "请确认大纲，等待九章全部生成并刷新版本后再导出。", 409)


def check_current(store, db, owner, rid, stamp):
    """Check the exact selection under the same transaction as publish or download."""
    store.chapters.check(db, owner, rid, stamp.version)
    rows = store.chapters.positions(db, owner, rid, stamp.version)
    if (len(rows) != 9 or any(row.number != i or row.state != "completed"
            or row.revision != stamp.revisions[i-1] for i, row in enumerate(rows, 1))):
        raise not_ready()


def path_for(store, eid):
    if not re.fullmatch("[0-9a-f]{32}", eid) or store.export_dir.is_symlink():
        raise unavailable()
    return store.export_dir / (eid + ".docx")


def create(store, owner, rid, req: ExportRequest):
    report = store.get(owner, rid)
    if (report.state != "confirmed" or not report.confirmed_at or report.version != req.version
            or not report.tree or report.issues):
        raise not_ready()
    snapshot = store.chapters.read(owner, rid)
    if snapshot.version != report.version or len(snapshot.chapters) != 9:
        raise not_ready()
    for i, c in enumerate(snapshot.chapters):
        expected = report.tree.chapters[i]
        if (c.number != i+1 or c.state != "completed" or not c.draft
                or c.revision != c.draft.revision or c.revision != req.revisions[i]
                or c.title != expected.title or [s.heading for s in c.draft.content] != expected.items):
            raise not_ready()

    # The writer can work outside the transaction. Recheck version/position on publish.
    content = word.build(report, snapshot)
    receipt = WordExport(**req.model_dump(), id=uuid4().hex, report_id=rid, created_at=now(),
                         size=len(content), filename=word.filename(report.name),
                         characters=sum(len(s.text) for c in snapshot.chapters for s in c.draft.content))
    path = path_for(store, receipt.id)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = None
    published = False
    try:
        with NamedTemporaryFile(dir=path.parent, delete=False, prefix=".word-") as f:
            temp = Path(f.name)
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        with store.chapters.writing() as db:
            check_current(store, db, owner, rid, receipt)
            db.execute(store.exports.insert().values(**receipt.model_dump(), owner_id=owner,
                state="ready", sha256=sha256(content).hexdigest()))
            # Link only if the random key is unused. Readers never get a partial file.
            os.link(temp, path)
            published = True
    except Exception:
        if published:
            path.unlink(missing_ok=True)
        raise
    finally:
        if temp:
            temp.unlink(missing_ok=True)
    return receipt


def download(store, owner, rid, eid):
    t = store.exports
    with store.engine.connect() as db:
        db.exec_driver_sql("BEGIN")
        row = db.execute(select(t).where(t.c.id == eid, t.c.owner_id == owner,
                         t.c.report_id == rid, t.c.state == "ready")).one_or_none()
        if row is None:
            raise Problem("NOT_FOUND", "未找到此导出文件。", 404)
        check_current(store, db, owner, rid, row)
        path = path_for(store, eid)
        try:
            if not path.is_file() or path.is_symlink() or path.stat().st_size != row.size:
                raise unavailable()
            content = path.read_bytes()
        except OSError:
            raise unavailable() from None
        if len(content) != row.size or sha256(content).hexdigest() != row.sha256:
            raise unavailable()
        return content, row.filename


api = APIRouter(prefix="/reports/{rid}/exports")


@api.post("", status_code=201)
def export_word(request: Request, rid: str, body: ExportRequest) -> WordExport:
    return create(request.app.state.store, request.state.owner, rid, body)


@api.get("/{eid}/download", response_class=Response, responses={
    200: {"content": {word.MIME: {"schema": {"type": "string", "format": "binary"}}},
          "headers": {"Content-Disposition": {"schema": {"type": "string"}}}}
})
def download_word(request: Request, rid: str, eid: str):
    content, name = download(request.app.state.store, request.state.owner, rid, eid)
    attachment = 'attachment; filename="report.docx"; filename*=UTF-8\'\'' + quote(name, safe="")
    return Response(content, media_type=word.MIME, headers={"Content-Disposition": attachment})
