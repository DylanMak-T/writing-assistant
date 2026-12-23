"""Durable chapter positions and immutable text, scoped to one approved outline."""
from contextlib import contextmanager
from datetime import datetime
from uuid import uuid4

from sqlalchemy import Table, and_, select, update

from .schemas import ChapterJob, ChapterProgress, ChapterVersion, Chapters, ChapterView, Problem, Section

ACTIVE = ("queued", "running")


def public(schema, row):
    return schema(**{k: row._mapping[k] for k in schema.model_fields})


def scope(t, owner, rid, version):
    return and_(t.c.owner_id == owner, t.c.report_id == rid, t.c.outline_version == version)


def conflict():
    return Problem("CHAPTER_CONFLICT", "大纲、正文或任务状态已变化，请刷新后重试。", 409)


class ChapterStore:
    def __init__(self, store, metadata, db, now):
        self.store, self.now = store, now
        self.j, self.c, self.v = [Table(name, metadata, autoload_with=db)
                                  for name in ("chapter_jobs", "chapters", "chapter_versions")]
        # Never replay an uncertain paid call during startup.
        db.execute(update(self.c).where(self.c.c.state == "running").values(
            state="failed", error="INTERRUPTED"))
        db.execute(update(self.j).where(self.j.c.state.in_(ACTIVE)).values(
            state="interrupted", updated_at=now()))

    @contextmanager
    def writing(self):
        with self.store.engine.begin() as db:
            db.exec_driver_sql("BEGIN IMMEDIATE")
            yield db

    def busy(self, owner, rid):
        return select(self.j.c.id).where(self.j.c.owner_id == owner, self.j.c.report_id == rid,
                                         self.j.c.state.in_(ACTIVE)).exists()

    def latest(self, db, owner, rid, version):
        return db.execute(select(self.j).where(scope(self.j, owner, rid, version))
                          .order_by(self.j.c.created_at.desc(), self.j.c.id.desc()).limit(1)).first()

    def job(self, owner, rid, jid, db=None):
        if db is None:
            with self.store.engine.connect() as conn:
                return self.job(owner, rid, jid, conn)
        row = db.execute(select(self.j).where(self.j.c.owner_id == owner, self.j.c.report_id == rid,
                                              self.j.c.id == jid)).first()
        if not row:
            raise Problem("NOT_FOUND", "未找到此任务。", 404)
        return public(ChapterJob, row)

    def positions(self, db, owner, rid, version):
        return db.execute(select(self.c).where(scope(self.c, owner, rid, version))
                          .order_by(self.c.c.number)).all()

    def progress(self, db, owner, rid, version):
        rows = self.positions(db, owner, rid, version)
        if not rows:
            return None
        adopted = db.execute(select(self.v.c.number, self.v.c.revision).where(
            scope(self.v, owner, rid, version), self.v.c.adopted_at.is_not(None))).all()
        accepted = sum((r.number, r.revision) in adopted for r in rows)
        failed = sum(r.state == "failed" for r in rows)
        done = sum(r.state == "completed" for r in rows)
        current = next((r.number for r in rows if r.state == "running"), None)
        label = "内容已生成" if done == 9 else "内容生成中"
        if failed:
            label += f"（{failed} 章失败）"
        job_state = db.execute(select(self.j.c.state).where(scope(self.j, owner, rid, version))
            .order_by(self.j.c.created_at.desc(), self.j.c.id.desc()).limit(1)).scalar()
        return ChapterProgress(status="ready" if done == 9 else "generating", label=label,
            states=[r.state for r in rows], job_state=job_state,
            completed=done, failed=failed, current=current, adopted=accepted,
            adoption_percent=round(100*accepted/9, 2))

    def read(self, owner, rid):
        report = self.store.get(owner, rid)
        ver = report.version
        with self.store.engine.connect() as db:
            db.exec_driver_sql("BEGIN")
            job = self.latest(db, owner, rid, ver)
            if not job:
                return Chapters(version=ver, progress=None, chapters=[], job=None)
            latest_drafts = select(self.v).join(self.c, and_(
                scope(self.c, owner, rid, ver), self.c.c.number == self.v.c.number,
                self.c.c.revision == self.v.c.revision)).where(scope(self.v, owner, rid, ver))
            current = {row.number: public(ChapterVersion, row) for row in db.execute(latest_drafts)}
            chapters = []
            for row in self.positions(db, owner, rid, ver):
                head = report.tree.chapters[row.number-1]
                chapters.append(ChapterView(number=row.number, title=head.title, items=head.items,
                    state=row.state, revision=row.revision, retries=row.retries, error=row.error,
                    draft=current.get(row.number)))
            return Chapters(version=ver, chapters=chapters, job=public(ChapterJob, job),
                            progress=self.progress(db, owner, rid, ver))

    def versions(self, owner, rid, n):
        ver = self.store.get(owner, rid).version
        with self.store.engine.connect() as db:
            rows = db.execute(select(self.v).where(scope(self.v, owner, rid, ver),
                              self.v.c.number == n).order_by(self.v.c.revision.desc()))
            return [public(ChapterVersion, r) for r in rows]

    def check(self, db, owner, rid, ver):
        r = self.store.r
        row = db.execute(select(r).where(self.store.scope(owner, rid))).first()
        if not row:
            raise Problem("NOT_FOUND", "未找到此文稿。", 404)
        if row.state != "confirmed" or row.version != ver or not ver:
            raise Problem("OUTLINE_REQUIRED", "请先确认当前版本的大纲。", 409)
        return row

    def submit(self, owner, rid, req, action, number, model):
        jid, ver = uuid4().hex, req.version
        with self.writing() as db:
            self.check(db, owner, rid, ver)
            previous = self.latest(db, owner, rid, ver)
            if previous and previous.state in ACTIVE:
                raise conflict()
            common = dict(owner_id=owner, report_id=rid, outline_version=ver)
            if action == "generate":
                if previous:
                    raise conflict()
                numbers = list(range(1, 10))
                db.execute(self.c.insert(), [dict(**common, number=n, state="pending",
                                                   revision=0, retries=0) for n in numbers])
            elif action == "resume":
                if not previous or previous.state != "interrupted":
                    raise conflict()
                numbers = [r.number for r in self.positions(db, owner, rid, ver)
                           if r.state == "pending" or r.error == "INTERRUPTED"]
                if not numbers:
                    raise conflict()
            else:
                if not previous or previous.state == "interrupted":
                    raise conflict()
                row = self.positions(db, owner, rid, ver)[number-1]
                if row.revision != req.revision or row.retries != req.retries:
                    raise conflict()
                if row.revision and not req.replace:
                    raise Problem("CONFIRM_REPLACE", "重写前请确认保留已有稿件并生成新版本。", 409)
                numbers = [number]
            for n in numbers:
                if action != "generate":
                    db.execute(update(self.c).where(scope(self.c, owner, rid, ver),
                        self.c.c.number == n).values(state="pending", error=None,
                        retries=self.c.c.retries + int(action == "retry")))
            stamp = datetime.now().isoformat(timespec="microseconds")
            db.execute(self.j.insert().values(**common, id=jid, mode=req.mode, model=model,
                numbers=numbers, results=[], created_at=stamp, updated_at=stamp, state="queued"))
            self.touch(db, owner, rid)
            return self.job(owner, rid, jid, db)

    def touch(self, db, owner, rid):
        db.execute(update(self.store.r).where(self.store.scope(owner, rid)).values(updated_at=self.now()))

    def begin_chapter(self, owner, job, n):
        rid, ver = job.report_id, job.outline_version
        with self.writing() as db:
            self.check(db, owner, rid, ver)
            if db.execute(update(self.j).where(self.j.c.id == job.id, self.j.c.owner_id == owner,
                    self.j.c.state.in_(ACTIVE)).values(state="running", updated_at=self.now())).rowcount != 1:
                raise conflict()
            if db.execute(update(self.c).where(scope(self.c, owner, rid, ver), self.c.c.number == n,
                    self.c.c.state == "pending").values(state="running")).rowcount != 1:
                raise conflict()
            return [r.number for r in self.positions(db, owner, rid, ver) if r.number < n and r.revision]

    def finish_chapter(self, owner, job, result, content):
        rid, ver, n = job.report_id, job.outline_version, result.number
        with self.writing() as db:
            active = self.job(owner, rid, job.id, db)
            if active.state != "running":
                raise conflict()
            where = and_(scope(self.c, owner, rid, ver), self.c.c.number == n, self.c.c.state == "running")
            revision = db.execute(select(self.c.c.revision).where(where)).scalar_one()
            if not result.error:
                revision += 1
                db.execute(self.v.insert().values(report_id=rid, owner_id=owner, outline_version=ver,
                    number=n, revision=revision, mode=job.mode, model=job.model,
                    content=[s.model_dump() for s in content], created_at=self.now()))
            db.execute(update(self.c).where(where).values(revision=revision, error=result.error,
                        state="failed" if result.error else "completed"))
            state = "running"
            if n == job.numbers[-1]:
                state = "completed" if all(r.state == "completed" for r in
                         self.positions(db, owner, rid, ver)) else "partial"
            db.execute(update(self.j).where(self.j.c.id == job.id, self.j.c.owner_id == owner)
                .values(results=[r.model_dump() for r in [*active.results, result]],
                        state=state, updated_at=self.now()))
            self.touch(db, owner, rid)

    def interrupt(self, owner, job):
        with self.writing() as db:
            changed = db.execute(update(self.j).where(self.j.c.id == job.id, self.j.c.owner_id == owner,
                        self.j.c.state.in_(ACTIVE)).values(state="interrupted", updated_at=self.now()))
            if changed.rowcount:
                db.execute(update(self.c).where(scope(self.c, owner, job.report_id, job.outline_version),
                    self.c.c.state == "running").values(state="failed", error="INTERRUPTED"))

    def edit(self, owner, rid, n, req):
        with self.writing() as db:
            self.check(db, owner, rid, req.version)
            match = dict(owner_id=owner, report_id=rid, outline_version=req.version, number=n)
            current = db.execute(select(self.c).filter_by(**match)).first()
            if not current or current.state != "completed" or current.revision != req.revision:
                raise conflict()
            previous = db.execute(select(self.v).filter_by(**match, revision=req.revision)).one()
            if len(req.texts) != len(previous.content):
                raise Problem("SECTION_COUNT", "小节数与当前大纲不一致。")
            if req.texts != [part["text"] for part in previous.content]:
                content = [old if text == old["text"] else
                           Section(heading=old["heading"], text=text).model_dump()
                           for old, text in zip(previous.content, req.texts)]
                db.execute(self.v.insert().values(**match, revision=req.revision+1, edited=True,
                    mode=previous.mode, model=previous.model, content=content, created_at=self.now()))
                db.execute(update(self.c).filter_by(**match).values(revision=req.revision+1))
                self.touch(db, owner, rid)
        return self.read(owner, rid)

    def adopt(self, owner, rid, n, req):
        with self.writing() as db:
            self.check(db, owner, rid, req.version)
            current = self.positions(db, owner, rid, req.version)
            if not current or current[n-1].state != "completed" or current[n-1].revision != req.revision:
                raise conflict()
            change = db.execute(update(self.v).where(scope(self.v, owner, rid, req.version),
                self.v.c.number == n, self.v.c.revision == req.revision, self.v.c.adopted_at.is_(None))
                .values(adopted_at=self.now(), method=req.method))
            if change.rowcount:
                self.touch(db, owner, rid)
        return self.read(owner, rid)
