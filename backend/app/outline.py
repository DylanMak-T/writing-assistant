"""Extract writing fields locally and validate generated outlines."""
import re
from pathlib import Path

from .schemas import Chapter, Facts, Tree
from .templates import REPORT, TEMPLATES

NUMBERS = "一二三四五六七八九"
TITLES = tuple(row[0] for row in REPORT)
LABELS = dict(name="标题", audience="目标读者", purpose="写作目的", genre="文体",
              style="语言风格", length="目标篇幅")
PROMPT = (Path(__file__).parent / "prompts/outline-v1.txt").read_text()


def extract(text: str) -> Facts:
    def named(keys):
        match = re.search(r"(?:^|[\s，,。;；、])(?:" + keys +
                          r")\s*(?:为|是|[:：])\s*([^，,。；;\n]{1,100})", text)
        if not match:
            return ""
        value = " ".join(match[1].split())
        return "" if value in {"未定", "待定", "未知", "暂无", "待补充", "不详", "未明确"} else value

    title = named("标题|主题|题目|名称")
    quoted = re.search(r"[《「“]([^》」”\n]{1,100})[》」”]", text)
    if not title:
        if quoted:
            title = quoted[1]
        elif not re.search(r"[:：]", text):
            title = re.split(r"[，,。；;\n]", " ".join(text.split()))[0][:60]
    genre = named("文体|类型") or text
    match = re.search(r"文章|随笔|长文|报告", genre)
    length = re.search(r"\d+\s*字", text)
    return Facts(name=title, genre="文章" if match and match[0] != "报告" else "报告",
                 audience=named("读者|目标读者|受众"), purpose=named("目的|写作目的|重点"),
                 style=named("风格|语言风格|语气"), length=named("篇幅|目标篇幅|字数") or
                 (length[0] if length else ""))


def template_for(facts):
    return TEMPLATES.get(facts.genre, REPORT)


def titles_for(facts):
    return tuple(row[0] for row in template_for(facts))


def safe_summary(facts: Facts) -> str:
    # Only send a known genre and labels for missing fields.
    genre = facts.genre if facts.genre in TEMPLATES else "报告"
    absent = [LABELS[k] for k in ("audience", "purpose", "length") if not getattr(facts, k)]
    return "文体：" + genre + "。待补充：" + ("、".join(absent) or "无已知缺项") + "。"


def offline(facts: Facts):
    for i, (title, items, _) in enumerate(template_for(facts)):
        yield f"# 第{NUMBERS[i]}章 {title}\n"
        for j, item in enumerate(items):
            need = {(0, 0): "audience", (0, 1): "purpose", (3, 1): "length"}.get((i, j))
            if need and not getattr(facts, need):
                item += f"（{LABELS[need]}待补充）"
            yield f"## {item}\n"


def parse(text: str, titles=TITLES) -> Tree:
    rows = []
    for raw in text.splitlines():
        line = raw.strip().strip("*").strip()
        if not line or line.startswith("\x60\x60\x60"):
            continue
        primary = bool(re.match(r"^#\s", line))
        line = re.sub(r"^#{1,4}\s*", "", line).strip("* ")
        chapter = re.fullmatch(r"(?:第\s*)?([一二三四五六七八九1-9])(?:\s*章|[.、．)）]|\s)\s*[：:、.．]*\s*(.+)", line)
        clean = line
        if chapter:
            tag, clean = chapter.groups()
            index = NUMBERS.index(tag) if tag in NUMBERS else int(tag)-1
            if not re.match(r"\d", clean) and clean in titles and index != len(rows):
                raise ValueError("章序不一致")
        if clean in titles:
            if len(rows) >= 9 or titles[len(rows)] != clean:
                raise ValueError("章名不一致")
            rows.append(dict(title=clean, items=[]))
        elif rows:
            item = re.sub(r"^(?:[-+•*]\s*|[（(][一二三四五六七八九\d]+[）)]\s*|"
                          r"\d+(?:[.．]\d+)+(?:[.、．]|\s)*|[一二三四五六七八九\d]+[、.．)]\s*)", "", line)
            if primary or re.match(r"^第.+章", item) or re.search(r"\d\s*(?:MW|GW|吨|元|%|兆瓦|kg)", item, re.I):
                raise ValueError("无依据的参数或章节")
            rows[-1]["items"].append(item.strip("* "))
        else:
            raise ValueError("格式不匹配")
    return Tree(chapters=[Chapter(**row) for row in rows])


def markdown(report) -> str:
    origin = "离线模拟 · 非真实模型结果" if report.mode == "mock" else report.model
    def escape(s):
        return re.sub(r"([\\<>[\]!\x60*_#])", r"\\\1", s)
    parts = ["# " + escape(report.name) + " · 写作大纲",
             f"> {origin} · 版本 {report.version} · " + ("已确认" if report.confirmed_at else "未确认") +
             " · 未检索外部资料"]
    for k, v in report.facts.model_dump().items():
        parts.append(f"- {LABELS[k]}：{escape(v) or '待补充'}")
    for n, c in zip(NUMBERS, report.tree.chapters):
        parts.append(f"\n## 第{n}章 {escape(c.title)}\n")
        parts.extend("- " + escape(t) for t in c.items)
    return "\n".join(parts) + "\n"
