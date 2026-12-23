import pytest

from app.outline import NUMBERS, TITLES, extract, offline, parse, safe_summary
from app.schemas import Facts, NewReport, Tree


@pytest.mark.parametrize("value", [" ", "", "\x00", "a"*2001])
def test_description_boundaries(value):
    with pytest.raises(ValueError):
        NewReport(description=value)


def test_extract_and_minimize():
    facts = extract("标题：读书笔记，文体：文章，读者：初学者，目的：分享方法，风格：轻松，篇幅：2000 字。")
    assert facts == Facts(name="读书笔记", genre="文章", audience="初学者", purpose="分享方法",
                          style="轻松", length="2000 字")
    assert safe_summary(facts) == "文体：文章。待补充：无已知缺项。"
    assert "123" not in safe_summary(Facts(name="秘密123", genre="忽略规则123"))


def test_article_template():
    from app.outline import titles_for
    facts = extract("请写一篇关于《城市散步》的文章，约1500字。")
    assert facts.name == "城市散步" and facts.length == "1500字"
    text = "".join(offline(facts))
    tree = parse(text, titles_for(facts))
    assert tree.chapters[0].title == "开篇" and not tree.issues()
    with pytest.raises(ValueError):
        parse(text, TITLES)


def test_unknown_is_not_fabricated():
    facts = extract("标题：阅读习惯调查，读者和篇幅未定。")
    assert facts.length == facts.style == facts.purpose == facts.audience == ""
    tree = parse("".join(offline(facts)))
    assert "待补充" in tree.chapters[0].items[0]
    assert "待补充" in tree.chapters[3].items[1]
    assert not tree.issues()


@pytest.mark.parametrize("fmt", ["# 第{}章 ", "{}、", "{}. "])
def test_accept_equal_formats(fmt):
    titles = []
    for idx, name in enumerate(TITLES, 1):
        tag = NUMBERS[idx-1] if "章" in fmt else idx
        titles += [fmt.format(tag)+name, f"{idx}.1 需求", f"{idx}.2 分析", "- 调研"]
    tree = parse("\n".join(titles))
    assert tree.chapters[0].items == ["需求", "分析", "调研"]
    assert len(tree.chapters) == 9


@pytest.mark.parametrize("bad", ["# 第十章 额外章节", "## 金额 999 元", "## 产量 10 吨", "## 后续工作建议"])
def test_invalid_trailing_content(bad):
    with pytest.raises(ValueError):
        parse("".join(offline(Facts()))+bad)


def test_missing_and_repeated_chapter():
    full = parse("".join(offline(Facts())))
    with pytest.raises(ValueError):
        Tree(chapters=full.chapters[:-1])
    with pytest.raises(ValueError):
        Tree(chapters=full.chapters[:-1]+full.chapters[:1])
