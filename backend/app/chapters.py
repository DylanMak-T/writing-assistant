"""A per-chapter write is the unit of validation, commit and recovery."""
import asyncio
from dataclasses import replace
import json
from pathlib import Path
import re
import time
from typing import Annotated

from fastapi import APIRouter, Path as ApiPath, Request
from pydantic import Field

from . import model
from .outline import extract, offline, parse, template_for, titles_for
from .schemas import (AdoptChapter, ChapterJob, ChapterResult, ChapterStart, Chapters,
                      ChapterVersion, Problem, RetryChapter, SaveChapter, Schema, Section)

PROMPT = (Path(__file__).parent / "prompts/chapter-v2.txt").read_text()
Number = Annotated[int, ApiPath(ge=1, le=9)]


class Output(Schema):
    paragraphs: list[str] = Field(min_length=3, max_length=5)


def context_for(report, number, previous, *, include_brief=False):
    outline = report.tree.chapters
    return json.dumps({
        **({"原始需求": report.description} if include_brief else {}),
        "写作字段": report.facts.model_dump(),
        "完整大纲": report.tree.model_dump()["chapters"],
        "此前已生成的章标题": [outline[i-1].title for i in previous],
        "本章": outline[number-1].title,
        "本章要点": outline[number-1].items,
        "段落数": len(outline[number-1].items),
        "输出结构": {"paragraphs": [f"此处写关于{h}的一整段正文" for h in outline[number-1].items]},
    }, ensure_ascii=False)


def decode(text, items, facts):
    text = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text, flags=re.I)
    paragraphs = Output.model_validate_json(text).paragraphs
    paragraphs = [p.replace("【待补充】", "待补充").replace("【待核实】","待核实") for p in paragraphs]
    if len(paragraphs) != len(items) or len(set(paragraphs)) != len(items):
        raise ValueError("要点数不符或重复")
    sections = []
    for heading, paragraph in zip(items, paragraphs):
        if re.search(r"[\x00-\x1f]|https?://|\[\s*\d|【|第.{0,8}页|《|^#|来源[：:]|\.pdf\b", paragraph, re.I):
            raise ValueError("不可用的原文或来源")
        if re.search(r"\d+(?:\.\d+)?\s*(?:%|％|MW|GW|吨|万元|元|年|千瓦|兆瓦|kg|小时|个月)", paragraph, re.I):
            raise ValueError("无依据数值")
        section = Section(heading=heading, text=paragraph)
        if section.warnings:
            raise ValueError("缺少依据的数量或期限")
        sections.append(section)
    return sections


async def simulate(report, number):
    await asyncio.sleep(.28)
    items = report.tree.chapters[number-1].items
    facts = report.facts
    focus = template_for(facts)[number-1][2]
    audience = facts.audience or "目标读者"
    purpose = facts.purpose or "说明主题"
    style = facts.style or "清晰自然"
    hints = (
        f"面向{audience}，围绕《{report.name}》{focus}。",
        f"结合“{purpose}”这一写作目的，补入一条与本节相关的材料，标明需要核实的内容。",
        f"采用{style}的表达方式，说明本节与“{report.tree.chapters[number-1].title}”的关系。",
        "加入一个不同的例子，解释两者之间的异同。具体细节待补充。",
        "用一句话归纳本节的主要信息，并把尚未解决的问题留给读者。",
    )
    return [Section(heading=item, text=f"【写作提示】{item}：{hints[i]}") for i, item in enumerate(items)]


async def write_chapter(settings, report, number, previous, calls):
    settings = replace(settings, json_output=True)
    context = context_for(report, number, previous, include_brief=not settings.chapter_sample)
    items = report.tree.chapters[number-1].items
    return await model.generate_checked(settings, True, calls,
        lambda metrics: model.stream_chat(settings, PROMPT, context, metrics),
        lambda text: decode(text, items, report.facts))


async def run_job(store, owner, job, settings):
    db = store.chapters
    try:
        report = store.get(owner, job.report_id)
        for n in job.numbers:
            if settings.active and not settings.active():
                db.interrupt(owner, job)
                return
            previous = db.begin_chapter(owner, job, n)
            calls, content, error = [], None, None
            start = time.monotonic()
            try:
                if job.mode == "real":
                    content = await write_chapter(settings, report, n, previous, calls)
                else:
                    content = await simulate(report, n)
            except Problem as exc:
                error = exc.code
            except Exception:
                error = "GENERATION_ERROR"
            result = ChapterResult(number=n, error=error, calls=calls,
                                   elapsed_ms=round((time.monotonic()-start)*1000))
            db.finish_chapter(owner, job, result, content)
            if settings.active and error and error.startswith(("MODEL_", "RATE_LIMIT", "KEY_EXPIRED")):
                db.interrupt(owner, job)
                return
    except (Exception, asyncio.CancelledError):
        db.interrupt(owner, job)


def router(settings, tasks, *, personal=False):
    api = APIRouter(prefix="/reports/{rid}")
    consumed = False

    def submit(request, rid, body, action, n=None):
        nonlocal consumed
        store = request.app.state.store
        owner = request.state.owner
        real = body.mode == "real"
        config = settings
        connected = personal and body.connection_id is not None
        if connected:
            config = request.app.state.keys.resolve(request.state.sid, body)
        elif real:
            sample = settings.chapter_sample
            trial = request.app.state.trial
            allowed = (not personal and action == "generate") or (
                personal and trial and trial.report_id == rid and action == "retry" and n == 9
                and body.version == 1 and body.revision == 1 and body.retries == 0 and body.replace)
            if not (settings.enabled and sample and body.approve and not consumed and allowed):
                raise Problem("CHAPTER_DISABLED", "本轮仅在隔离验证时允许指定的虚构样例。", 403)
            report = store.get(owner, rid)
            facts = extract(sample)
            if (report.description != sample or report.facts != facts or report.version != 1
                    or report.mode != "mock" or report.tree != parse("".join(offline(facts)), titles_for(facts))):
                raise Problem("SAMPLE_ONLY", "文稿或大纲与已授权样例不一致。", 403)
            if personal:
                trial.reserve(store, owner, rid)
        job = store.chapters.submit(owner, rid, body, action, n, config.name if real else None)
        if real and not connected:
            consumed = True
            request.app.state.trial = None
        task = asyncio.create_task(run_job(store, owner, job, config))
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return job

    @api.post("/chapters/generate", status_code=202)
    async def start(request: Request, rid: str, body: ChapterStart) -> ChapterJob:
        return submit(request, rid, body, "generate")

    @api.post("/chapters/resume", status_code=202)
    async def resume(request: Request, rid: str, body: ChapterStart) -> ChapterJob:
        return submit(request, rid, body, "resume")

    @api.post("/chapters/{number}/retry", status_code=202)
    async def retry(request: Request, rid: str, number: Number, body: RetryChapter) -> ChapterJob:
        return submit(request, rid, body, "retry", number)

    @api.get("/jobs/{job_id}")
    def job(request: Request, rid: str, job_id: str) -> ChapterJob:
        return request.app.state.store.chapters.job(request.state.owner, rid, job_id)

    @api.get("/chapters")
    def read(request: Request, rid: str) -> Chapters:
        return request.app.state.store.chapters.read(request.state.owner, rid)

    if personal:
        @api.put("/chapters/{number}")
        def edit(request: Request, rid: str, number: Number, body: SaveChapter) -> Chapters:
            return request.app.state.store.chapters.edit(request.state.owner, rid, number, body)

    @api.post("/chapters/{number}/adopt")
    def adopt(request: Request, rid: str, number: Number, body: AdoptChapter) -> Chapters:
        return request.app.state.store.chapters.adopt(request.state.owner, rid, number, body)

    @api.get("/chapters/{number}/versions")
    def versions(request: Request, rid: str, number: Number) -> list[ChapterVersion]:
        return request.app.state.store.chapters.versions(request.state.owner, rid, number)

    return api
