"""Editable report, built exclusively from an already validated snapshot."""
from io import BytesIO
import re

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from .outline import NUMBERS
from .schemas import Chapters, Report

MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def filename(project: str) -> str:
    # The display name is never used for filesystem access.
    name = re.sub(r'[^\w\u3400-\u9fff（）() -]', '_', project).strip(' _-')[:48]
    return f"{name or '未命名文稿'}.docx"


def style_document(doc):
    page = doc.sections[0]
    page.page_width, page.page_height = Inches(8.5), Inches(11)
    page.left_margin = page.right_margin = page.top_margin = page.bottom_margin = Inches(1)
    for name, points, before, after, bold in (
        ("Normal", 12, 0, 6, False), ("Title", 18, 0, 8, True),
        ("Heading 1", 15, 14, 6, True), ("Heading 2", 12, 6, 4, True),
        ("Footer", 10, 0, 0, False),
    ):
        style = doc.styles[name]
        font = style.font
        font.name, font.size, font.bold, font.italic = "Times New Roman", Pt(points), bold, False
        font.color.rgb = RGBColor(0, 0, 0)
        fonts = style.element.get_or_add_rPr().rFonts
        for attr in list(fonts.attrib):
            if "theme" in attr.lower():
                del fonts.attrib[attr]
        fonts.set(qn("w:eastAsia"), "PingFang SC" if bold else "Songti SC")
        for border in style.element.xpath("./w:pPr/w:pBdr"):
            border.getparent().remove(border)
        fmt = style.paragraph_format
        fmt.space_before, fmt.space_after = Pt(before), Pt(after)
        fmt.widow_control, fmt.keep_with_next = True, bold
        fmt.line_spacing = 1.1

    p = page.footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("第 ")
    for kind in ("begin", "separate", "end"):
        field = OxmlElement("w:fldChar")
        field.set(qn("w:fldCharType"), kind)
        p.add_run()._r.append(field)
        if kind == "begin":
            instr = OxmlElement("w:instrText")
            instr.set(qn("xml:space"), "preserve")
            instr.text = " PAGE "
            p.add_run()._r.append(instr)
        elif kind == "separate":
            p.add_run("1")
    p.add_run(" 页")


def build(report: Report, chapters: Chapters) -> bytes:
    doc = Document()
    style_document(doc)
    title = report.name
    metadata = doc.core_properties
    metadata.title, metadata.author = title, "写作助手"
    metadata.comments, metadata.last_modified_by = "", ""
    doc.add_paragraph(title, style="Title").alignment = WD_ALIGN_PARAGRAPH.CENTER
    facts = report.facts
    params = [("文体", facts.genre), ("目标读者", facts.audience), ("写作目的", facts.purpose),
              ("语言风格", facts.style), ("目标篇幅", facts.length)]
    doc.add_paragraph("　　".join(f"{k}　{v or '待补充'}" for k, v in params))
    mock = any(c.draft.mode == "mock" for c in chapters.chapters)
    intro = "含离线模拟正文，仅供流程验证。" if mock else "文稿初稿，仅供审阅。"
    flagged = [NUMBERS[c.number - 1] for c in chapters.chapters if any(s.warnings for s in c.draft.content)]
    if flagged:
        intro += "第" + "、".join(flagged) + "章的数值或期限待核实。"
    intro += "请复核事实与来源。"
    note = doc.add_paragraph()
    note.add_run(intro).font.size = Pt(10.5)
    for c in chapters.chapters:
        doc.add_heading(f"第{NUMBERS[c.number-1]}章　{c.title}", level=1)
        for n, s in enumerate(c.draft.content, 1):
            doc.add_heading(f"{c.number}.{n}　{s.heading}", level=2)
            para = doc.add_paragraph(s.text)
            para.paragraph_format.first_line_indent = Pt(24)
            para.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    out = BytesIO()
    doc.save(out)
    return out.getvalue()
