import re
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100, pattern=r"^[^\x00-\x1f\x7f]*$")]
Heading = Annotated[Short, Field(min_length=1)]
Mode = Literal["mock", "real"]
State = Literal["ready", "generating", "draft", "confirmed", "failed"]


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class NewReport(Schema):
    description: str = Field(min_length=1, max_length=2000, pattern=r"^[^\x00]*$")


class Facts(Schema):
    name: Short = ""
    audience: Short = ""
    purpose: Short = ""
    genre: Short = ""
    style: Short = ""
    length: Short = ""


class Chapter(Schema):
    title: Heading
    items: list[Heading] = Field(min_length=1, max_length=30)

    @field_validator("items")
    @classmethod
    def distinct(cls, v):
        if len(set(v)) != len(v):
            raise ValueError("重复子标题")
        return v


class Tree(Schema):
    chapters: list[Chapter] = Field(min_length=9, max_length=9)

    @field_validator("chapters")
    @classmethod
    def distinct(cls, v):
        if len({c.title for c in v}) != 9:
            raise ValueError("重复章节")
        return v

    def issues(self) -> list[int]:
        return [i for i, c in enumerate(self.chapters, 1) if not 3 <= len(c.items) <= 5]


class Revision(Schema):
    version: int = Field(strict=True, ge=0)


class Generate(Revision):
    facts: Facts
    updated_at: str | None = Field(default=None, max_length=40)
    connection_id: str | None = Field(default=None, max_length=32)
    mode: Mode = "mock"
    replace: bool = Field(default=False, strict=True)
    approve: bool = Field(default=False, strict=True)
    preview: str = Field(default="", max_length=500)


class Edit(Revision, Tree):
    replace: bool = Field(strict=True)


class Usage(Schema):
    request_id: str = "-"
    input_tokens: int | None = None
    output_tokens: int | None = None
    first_ms: int | None = None
    total_ms: int = 0
    outcome: str = "pending"
    started_at: str = ""


class ChapterProgress(Schema):
    status: Literal["generating", "ready"]
    label: str
    completed: int
    failed: int
    current: int | None
    adopted: int
    total: Literal[9] = 9
    adoption_percent: float
    states: list[Literal["pending", "running", "completed", "failed"]] = Field(default_factory=list)
    job_state: Literal["queued", "running", "completed", "partial", "interrupted"] | None = None


class SavePosition(Revision):
    page: Literal["facts", "outline", "chapter", "preview"]
    chapter: int | None = Field(default=None, strict=True, ge=1, le=9)


class Position(SavePosition):
    report_id: str
    updated_at: str


class Resume(Schema):
    position: Position | None = None


class SaveFacts(Revision):
    updated_at: str = Field(min_length=1, max_length=40)
    facts: Facts


class SaveChapter(Revision):
    revision: int = Field(strict=True, ge=1)
    texts: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=1800,
        pattern=r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffe\uffff]*$")]] = Field(min_length=3, max_length=5)


class Summary(Schema):
    id: str
    name: str
    state: State
    version: int
    updated_at: str
    created_at: str | None = None
    position: Position | None = None
    chapter_progress: ChapterProgress | None = None


class Report(Summary):
    description: str
    facts: Facts
    preview: str
    tree: Tree | None = None
    issues: list[int] = []
    mode: Mode | None = None
    model: str | None = None
    confirmed_at: str | None = None
    error: str | None = None
    calls: list[Usage] = []


class Health(Schema):
    ok: bool
    real_enabled: bool
    name: str


class Preview(Schema):
    text: str


class ErrorInfo(Schema):
    code: str
    message: str


class Failure(Schema):
    error: ErrorInfo


class Problem(Exception):
    def __init__(self, code: str, message: str, status: int = 422):
        self.status = status
        self.code = code
        self.message = message
        super().__init__(code)

    def body(self):
        return Failure(error=ErrorInfo(code=self.code, message=self.message)).model_dump()


class ChapterStart(Revision):
    connection_id: str | None = Field(default=None, max_length=32)
    mode: Mode = "mock"
    approve: bool = Field(default=False, strict=True)


class RetryChapter(ChapterStart):
    revision: int = Field(strict=True, ge=0)
    replace: bool = Field(default=False, strict=True)
    retries: int = Field(strict=True, ge=0)


class AdoptChapter(Revision):
    revision: int = Field(strict=True, ge=1)
    method: Literal["confirm", "next"]


UNSUPPORTED_QUANTITY = re.compile(
    r"百分之[零一二三四五六七八九十百两点]+|[零一二三四五六七八九十百千万亿两]+(?:年(?!度)|个月|小时|万元|吨|兆瓦)")


class Section(Schema):
    heading: Heading
    text: str = Field(min_length=20, max_length=1800)
    warnings: list[str] = Field(default_factory=list)

    def model_post_init(self, context):
        # Also flag previously saved drafts without changing their original text.
        if UNSUPPORTED_QUANTITY.search(self.text):
            self.warnings = ["数值或期限缺少输入依据，请核实后再使用。"]


class ChapterVersion(Schema):
    revision: int
    edited: bool = False
    content: list[Section] = Field(min_length=3, max_length=5)
    mode: Mode
    model: str | None
    created_at: str
    adopted_at: str | None
    method: Literal["confirm", "next"] | None


class ChapterView(Schema):
    number: int
    title: str
    items: list[str]
    state: Literal["pending", "running", "completed", "failed"]
    revision: int
    retries: int
    error: str | None
    draft: ChapterVersion | None


class ChapterResult(Schema):
    number: int
    elapsed_ms: int
    error: str | None
    calls: list[Usage]


class ChapterJob(Schema):
    id: str
    report_id: str
    outline_version: int
    mode: Mode
    model: str | None
    numbers: list[int]
    state: Literal["queued", "running", "completed", "partial", "interrupted"]
    results: list[ChapterResult]
    created_at: str
    updated_at: str


class Chapters(Schema):
    version: int
    progress: ChapterProgress | None
    chapters: list[ChapterView]
    job: ChapterJob | None

class ExportRequest(Revision):
    revisions: list[Annotated[int, Field(strict=True, ge=1)]] = Field(min_length=9, max_length=9)
    format: Literal["docx"] = "docx"


class WordExport(ExportRequest):
    id: str
    report_id: str
    filename: str
    size: int
    characters: int
    created_at: str
