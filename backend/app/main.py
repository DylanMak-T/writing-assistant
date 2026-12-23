import asyncio
from contextlib import asynccontextmanager
import hashlib
import json
import re
import secrets

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from . import access as personal, connections
from .config import ROOT, Settings
from .exports import api as export_router
from .chapters import router as chapter_router
from .model import generate, validate_consent
from .outline import extract, markdown, safe_summary
from .schemas import Edit, Facts, Failure, Generate, Health, NewReport, Preview, Problem, Report, Revision, Summary
from .schemas import Resume, SaveFacts, SavePosition
from .store import Store


def error(problem):
    return JSONResponse(problem.body(), status_code=problem.status)


def create_app(settings=None, *, access: personal.Access | None = None, trial=None):
    settings = settings or Settings.load()
    tasks = set()
    unused_samples = set(settings.only_samples)

    @asynccontextmanager
    async def lifespan(app):
        app.state.store = Store(settings.db)
        try:
            yield
        finally:
            app.state.keys.reset()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            app.state.store.engine.dispose()

    app = FastAPI(title="写作助手" if access else "写作大纲 · 本机验收",
                  lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.trial = trial
    app.state.keys = connections.Keyring()
    api = APIRouter(prefix="/api/v1", responses={code: {"model": Failure} for code in
                                               (400, 401, 403, 404, 409, 422, 429, 500)})

    @app.middleware("http")
    async def local_session(request: Request, call_next):
        host = request.headers.get("host", "")
        origin = request.headers.get("origin")
        if (not re.fullmatch(r"(localhost|127\.0\.0\.1)(:\d{1,5})?", host)
                or (origin and origin != f"http://{host}")
                or request.headers.get("sec-fetch-site") == "cross-site"):
            return error(Problem("LOCAL_ONLY", "仅限本机同源访问。", 403))
        new = False
        try:
            if access:
                access.authorize(request)
            else:
                sid = request.cookies.get("outline_session", "")
                new = not re.fullmatch("[0-9a-f]{64}", sid)
                if new:
                    sid = secrets.token_hex(32)
                request.state.owner = hashlib.sha256(sid.encode()).hexdigest()
            response = await call_next(request)
        except Problem as exc:
            response = error(exc)
        except Exception:
            response = error(Problem("INTERNAL", "本机处理失败，请稍后重试。", 500))
        if new:
            response.set_cookie("outline_session", sid, httponly=True, samesite="strict",
                                max_age=31536000)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = ("default-src 'self'; object-src 'none'; "
                                                      "frame-ancestors 'none'; base-uri 'none'")
        return response

    @app.exception_handler(Problem)
    async def problem(_, exc):
        return error(exc)

    @app.exception_handler(RequestValidationError)
    async def invalid(_, exc):
        return error(Problem("INVALID_INPUT", "请检查输入长度、标题、数量及重复项。"))

    @app.exception_handler(HTTPException)
    async def http_error(_, exc):
        return error(Problem("HTTP_ERROR", "请求路径或方法不支持。", exc.status_code))

    if access:
        api.include_router(personal.router(access))
        if not settings.chapter_sample and not settings.only_samples and not trial:
            api.include_router(connections.router(settings))

        @api.get("/resume")
        def resume(request: Request) -> Resume:
            return app.state.store.resume(request.state.owner)

        @api.put("/reports/{rid}/position")
        def position(request: Request, rid: str, body: SavePosition) -> Resume:
            return app.state.store.save_position(request.state.owner, rid, body)

        @api.put("/reports/{rid}/facts")
        def facts(request: Request, rid: str, body: SaveFacts) -> Report:
            return app.state.store.save_facts(request.state.owner, rid, body)
    else:
        @app.get("/", include_in_schema=False)
        def page():
            return FileResponse(ROOT / "static/index.html")

    @api.get("/health")
    def health() -> Health:
        return Health(ok=True, real_enabled=settings.enabled and not settings.chapter_sample, name=settings.name if settings.enabled and not settings.chapter_sample else "")

    @api.post("/preview")
    def preview(body: Facts) -> Preview:
        return Preview(text=safe_summary(body))

    @api.post("/reports", status_code=201)
    def create(request: Request, body: NewReport) -> Report:
        return app.state.store.create(request.state.owner, body.description)

    @api.get("/reports")
    def history(request: Request) -> list[Summary]:
        return app.state.store.list(request.state.owner)

    @api.get("/reports/{rid}")
    def get(request: Request, rid: str) -> Report:
        return app.state.store.get(request.state.owner, rid)

    @api.put("/reports/{rid}/outline")
    def edit(request: Request, rid: str, body: Edit) -> Report:
        return app.state.store.edit(request.state.owner, rid, body)

    @api.post("/reports/{rid}/confirm")
    def confirm(request: Request, rid: str, body: Revision) -> Report:
        return app.state.store.confirm(request.state.owner, rid, body.version)

    @api.get("/reports/{rid}/outline.md", response_class=Response,
             responses={200: {"content": {"text/markdown": {"schema": {"type": "string"}}}}})
    def export(request: Request, rid: str):
        report = app.state.store.get(request.state.owner, rid)
        if not report.tree or report.state == "generating" or report.issues:
            raise Problem("NO_OUTLINE", "请先生成或修正大纲。", 409)
        return Response(markdown(report), media_type="text/markdown",
                        headers={"Content-Disposition": f'attachment; filename="outline-v{report.version}.md"'})

    @api.post("/reports/{rid}/generate", response_class=StreamingResponse, responses={
        200: {"description": "chunk {text, attempt} → done (Report) / error (Failure)",
              "content": {"text/event-stream": {"schema": {"type": "string"}}}}})
    async def stream(request: Request, rid: str, body: Generate):
        db = app.state.store
        owner = request.state.owner
        if access and not body.version and not body.updated_at:
            raise Problem("CONFLICT", "请先核对最新的校对草稿。", 409)
        config = settings
        brief = None
        if access and body.connection_id is not None:
            config = app.state.keys.resolve(request.state.sid, body)
            brief = db.get(owner, rid).description
        else:
            validate_consent(settings, body)
        if body.mode == "real" and settings.only_samples:
            description = db.get(owner, rid).description
            if description not in unused_samples or body.facts != extract(description):
                raise Problem("SAMPLE_ONLY", "本次仅允许逐条测试指定的虚构样例。", 403)
            # Synchronous check and reservation before yielding to any other request.
            unused_samples.remove(description)
        db.start(owner, rid, body)
        events = asyncio.Queue()
        calls = []

        def emit(name, value):
            events.put_nowait((name, value))

        async def run():
            try:
                tree = await generate(config, body, emit, calls, brief=brief)
                result = db.save(owner, rid, body.version, body.facts, tree, body.mode,
                                 config.name if body.mode == "real" else None, calls=calls)
                emit("done", result.model_dump())
                return
            except Problem as exc:
                fault = exc
            except (Exception, asyncio.CancelledError):
                fault = Problem("INTERRUPTED", "生成中断，请重新查看记录。")
            try:
                db.fail(owner, rid, body.version, fault.code, calls)
            except Exception:
                fault = Problem("STORAGE", "保存未完成，请检查本机存储并重启。")
            emit("error", fault.body())

        async def frames():
            while True:
                name, value = await events.get()
                yield f"event: {name}\ndata: {json.dumps(value, ensure_ascii=False)}\n\n"
                if name in ("done", "error"):
                    break

        # Keep generation independent of the tab. Reloading only reads persisted state.
        task = asyncio.create_task(run())
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return StreamingResponse(frames(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})

    api.include_router(chapter_router(settings, tasks, personal=bool(access)))
    api.include_router(export_router)
    app.include_router(api)
    if not access:
        app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
    return app


app = create_app()
