from datetime import datetime
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, Table, create_engine, select, update
from sqlalchemy.engine import URL
from sqlalchemy.dialects.sqlite import insert

from .chapter_store import ChapterStore
from .access import SessionStore
from .config import ROOT
from .outline import extract, safe_summary
from .schemas import Facts, Position, Problem, Report, Resume, Summary, Tree


def now():
    return datetime.now().isoformat(timespec="microseconds")


def summary(row, progress=None, position=None):
    return Summary(id=row.id, name=row.facts["name"] or "未命名文稿", state=row.state,
                   version=row.version, updated_at=row.updated_at, chapter_progress=progress,
                   created_at=row.created_at, position=position)


class Store:
    """Transactions commit before an SSE event or edit acknowledgement is sent."""
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.export_dir = path.parent / "exports"
        self.engine = create_engine(URL.create("sqlite", database=str(path)))
        cfg = Config()
        cfg.set_main_option("script_location", str(ROOT / "alembic").replace("%", "%%"))
        with self.engine.begin() as db:
            cfg.attributes["connection"] = db
            command.upgrade(cfg, "head")
            metadata = MetaData()
            self.r = Table("reports", metadata, autoload_with=db)
            self.o = Table("outlines", metadata, autoload_with=db)
            self.exports = Table("report_exports", metadata, autoload_with=db)
            self.positions = Table("reading_positions", metadata, autoload_with=db)
            self.sessions = SessionStore(self, metadata, db)
            self.chapters = ChapterStore(self, metadata, db, now)
            db.execute(update(self.r).where(self.r.c.state == "generating").values(
                state="failed", updated_at=now(), error="INTERRUPTED"))

    def create(self, owner, description):
        rid = uuid4().hex
        with self.engine.begin() as db:
            db.execute(self.r.insert().values(id=rid, owner_id=owner, description=description,
                       facts=extract(description).model_dump(), state="ready", version=0,
                       created_at=now(), updated_at=now(), calls=[]))
        return self.get(owner, rid)

    def list(self, owner):
        with self.engine.connect() as db:
            db.exec_driver_sql("BEGIN")
            rows = db.execute(select(self.r).where(self.r.c.owner_id == owner).order_by(self.r.c.updated_at.desc()))
            return [self.summary(db, owner, row) for row in rows]

    def summary(self, db, owner, row):
        return summary(row, self.chapters.progress(db, owner, row.id, row.version),
                       self.position(db, owner, row.id))

    def position(self, db, owner, rid=None):
        t = self.positions
        query = select(t).where(t.c.owner_id == owner)
        if rid is not None:
            query = query.where(t.c.report_id == rid)
        row = db.execute(query.order_by(t.c.updated_at.desc()).limit(1)).first()
        if row:
            return Position(**{k: row._mapping[k] for k in Position.model_fields})

    def resume(self, owner):
        with self.engine.connect() as db:
            return Resume(position=self.position(db, owner))

    def save_position(self, owner, rid, req):
        if req.page == "chapter" and req.chapter is None:
            raise Problem("MISSING_CHAPTER", "请选择当前章。")
        with self.chapters.writing() as db:
            row = db.execute(select(self.r).where(self.scope(owner, rid))).first()
            if not row:
                raise Problem("NOT_FOUND", "无法访问此文稿。", 404)
            if row.version != req.version or (req.page == "facts" and row.version):
                raise Problem("CONFLICT", "大纲已变化，请重新核对。", 409)
            if req.page in ("chapter", "preview") and row.state != "confirmed":
                raise Problem("OUTLINE_REQUIRED", "请先确认大纲。", 409)
            values = dict(version=req.version, page=req.page, chapter=req.chapter, updated_at=now())
            db.execute(insert(self.positions).values(owner_id=owner, report_id=rid, **values)
                       .on_conflict_do_update(index_elements=["owner_id", "report_id"], set_=values))
            return Resume(position=Position(report_id=rid, **values))

    def save_facts(self, owner, rid, req):
        with self.chapters.writing() as db:
            row = db.execute(select(self.r).where(self.scope(owner, rid))).first()
            if not row:
                raise Problem("NOT_FOUND", "无法访问此文稿。", 404)
            if (req.version != 0 or row.version != 0 or row.state not in ("ready", "failed")
                    or req.updated_at != row.updated_at):
                raise Problem("CONFLICT", "校对信息已变化，请核对最新草稿。", 409)
            if row.facts != req.facts.model_dump():
                self._change(db, owner, rid, 0, facts=req.facts.model_dump(), state="ready", error=None)
        return self.get(owner, rid)

    def scope(self, owner, rid):
        return (self.r.c.id == rid) & (self.r.c.owner_id == owner)

    def get(self, owner, rid):
        with self.engine.connect() as db:
            db.exec_driver_sql("BEGIN")
            row = db.execute(select(self.r).where(self.scope(owner, rid))).one_or_none()
            if not row:
                raise Problem("NOT_FOUND", "记录不存在或当前浏览器无权访问。", 404)
            item = db.execute(select(self.o).where(self.o.c.owner_id == owner,
                self.o.c.report_id == rid, self.o.c.version == row.version)).one_or_none()
            facts = Facts(**row.facts)
            tree = Tree(**item.tree) if item else None
            return Report(**self.summary(db, owner, row).model_dump(), description=row.description, facts=facts,
                          preview=safe_summary(facts), tree=tree, issues=tree.issues() if tree else [],
                          mode=item.mode if item else None, model=item.model if item else None,
                          confirmed_at=item.confirmed_at if item else None, error=row.error, calls=row.calls)

    def _change(self, db, owner, rid, expected, generating=False, expected_time=None, **values):
        q = update(self.r).where(self.scope(owner, rid), self.r.c.version == expected,
                                 ~self.chapters.busy(owner, rid),
                                 (self.r.c.state == "generating") if generating else (self.r.c.state != "generating"))
        if expected_time is not None:
            q = q.where(self.r.c.updated_at == expected_time)
        if db.execute(q.values(updated_at=now(), **values)).rowcount != 1:
            raise Problem("CONFLICT", "正在生成或版本已变化，请刷新后重试。", 409)

    def start(self, owner, rid, req):
        report = self.get(owner, rid)
        if report.version and not req.replace:
            raise Problem("CONFIRM_REPLACE", "重新生成前请确认保留旧版并创建新版本。", 409)
        with self.engine.begin() as db:
            self._change(db, owner, rid, req.version, state="generating", error=None, calls=[],
                         expected_time=req.updated_at,
                         **({} if report.version else {"facts": req.facts.model_dump()}))

    def fail(self, owner, rid, version, code, calls):
        with self.engine.begin() as db:
            self._change(db, owner, rid, version, generating=True, state="failed", error=code, calls=calls)

    def save(self, owner, rid, version, facts, tree, mode, model, calls=None):
        with self.engine.begin() as db:
            self._change(db, owner, rid, version, generating=calls is not None, state="draft",
                         error=None, facts=facts.model_dump(), **({"calls": calls} if calls is not None else {}),
                         version=version+1)
            db.execute(self.o.insert().values(report_id=rid, owner_id=owner, version=version+1,
                facts=facts.model_dump(), tree=tree.model_dump(), mode=mode, model=model, created_at=now()))
        return self.get(owner, rid)

    def edit(self, owner, rid, edit):
        report = self.get(owner, rid)
        if not report.tree or not edit.replace:
            raise Problem("CONFIRM_EDIT", "请先生成大纲并确认修改。", 409)
        tree = Tree(chapters=edit.chapters)
        if tree.issues():
            raise Problem("ITEM_COUNT", "每章须有 3–5 个子标题。")
        return self.save(owner, rid, edit.version, report.facts, tree, report.mode, report.model)

    def confirm(self, owner, rid, version):
        report = self.get(owner, rid)
        if not report.tree or report.issues or report.version != version:
            raise Problem("NOT_READY", "请核对当前版本和各章子标题数量。", 409)
        if report.state == "confirmed":
            return report
        with self.engine.begin() as db:
            self._change(db, owner, rid, version, state="confirmed", error=None)
            db.execute(update(self.o).where(self.o.c.report_id == rid, self.o.c.owner_id == owner,
                       self.o.c.version == version, self.o.c.confirmed_at.is_(None)).values(confirmed_at=now()))
        return self.get(owner, rid)
