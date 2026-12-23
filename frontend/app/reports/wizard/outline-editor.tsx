import { useModel, consent } from "@/components/model";
import { modelRequest } from "@/lib/api";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { api } from "@/lib/api";
import { download, endpoint, reportSchema, treeSchema, type Outline } from "@/lib/document";
import { isRunning } from "@/lib/reports";
import { move, validateOutline } from "@/lib/outline";
import { Confirm, failureText, Message, useUnsaved, type Confirmation } from "../shared";
import { Frame } from "./frame";
import type { WizardProps } from "./outline-page";

// Titles are single-line values. Soft wrap long headings on small screens.
function TitleField({
  label,
  value,
  testId,
  change,
}: {
  label: string;
  value: string;
  testId?: string;
  change: (v: string) => void;
}) {
  return (
    <textarea
      rows={1}
      aria-label={label}
      data-testid={testId}
      maxLength={100}
      value={value}
      placeholder={testId ? "输入章节标题" : "输入小节标题"}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.preventDefault();
      }}
      onChange={(e) => change(e.currentTarget.value.replace(/[\r\n]+/g, " "))}
    />
  );
}

export function OutlineEditor({ report, update, error, notice, feedback, generate }: WizardProps) {
  const connection = useModel();
  const router = useRouter();
  const base = endpoint(report.id);
  const original = report.tree!.chapters;
  const [chapters, setChapters] = useState(original);
  const [open, setOpen] = useState<number[]>(report.issues.length ? report.issues.map((n) => n - 1) : [0]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation>();
  const issues = validateOutline(chapters);
  const valid = !issues.some(Boolean);
  const dirty = JSON.stringify(original) !== JSON.stringify(chapters);
  useUnsaved(dirty);
  const [starting, setStarting] = useState(false);
  const locked = busy || starting || isRunning(report);
  const accepted = report.state === "confirmed";
  const hasBody = Boolean(report.chapter_progress);
  function edit(i: number, partial: Partial<Outline[number]>) {
    setChapters(chapters.map((c, j) => (i === j ? { ...c, ...partial } : c)));
    feedback();
  }
  async function act(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    feedback();
    try {
      await run();
    } catch (err) {
      feedback(failureText(err));
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!valid || !dirty || locked) return;
    const run = () =>
      act(async () => {
        const { chapters: clean } = treeSchema.parse({ chapters });
        const data = await api(base + "/outline", reportSchema, {
          method: "PUT",
          body: { version: report.version, chapters: clean, replace: true },
        });
        update(data);
        feedback("", "大纲已保存为新版本，请确认当前大纲。");
      });
    if (accepted || hasBody)
      setConfirm({
        title: "保存新版大纲？",
        message:
          "保存后需要重新确认。原版本会保留，但新版本不沿用原有正文、手改和采纳记录，旧版导出链接将失效。",
        action: "保存新版大纲",
        run,
      });
    else void run();
  }
  function regenerate() {
    setConfirm({
      title: "重新生成九章大纲？",
      message: "将使用已保存的写作信息创建新版本。未保存的修改将丢失，已有正文和采纳只保留在旧版本。",
      action: "确认重新生成",
      run: () => generate(report, report.facts),
    });
  }
  function accept() {
    void act(async () => {
      const current = await api(base + "/confirm", reportSchema, {
        method: "POST",
        body: { version: report.version },
      });
      update(current);
      feedback("", "大纲已确认，点击「生成正文」才会开始写作。");
    });
  }
  function start() {
    if (connection && !window.confirm(consent(connection, "book") + "\n确认生成九章正文？")) return;
    if (
      !connection &&
      report.mode === "real" &&
      !window.confirm("当前未设置 API Key，仅生成离线写作提示。要继续吗？")
    )
      return;
    void act(async () => {
      try {
        await api(base + "/chapters/generate", z.object({ id: z.string() }), {
          method: "POST",
          body: { version: report.version, ...modelRequest(connection) },
        });
        setStarting(true);
        router.push("/reports/" + report.id + "?chapter=1");
      } catch (err) {
        const current = await api(base, reportSchema);
        update(current);
        if (current.chapter_progress) feedback("", "已有正文任务，请进入文稿查看进度。");
        else throw err;
      }
    });
  }
  function moveChapter(i: number, by: number) {
    setChapters(move(chapters, i, by));
    setOpen(open.map((j) => (j === i ? i + by : j === i + by ? i : j)));
    feedback();
  }
  const canSave = dirty && valid && !locked;
  return (
    <Frame
      stage={3}
      tools={
        <button className="outlineBtn" data-testid="save-outline" onClick={save} disabled={!canSave}>
          <Save />
          保存大纲
        </button>
      }
    >
      <div className="line">
        <div className="min-w-0">
          <h1>{accepted && !dirty ? "文稿大纲已确认" : "确认文稿大纲"}</h1>
          <p className="break-all">
            {report.name} · 大纲第 {report.version} 版
          </p>
        </div>
        <button
          className="outlineBtn"
          onClick={() => setOpen(open.length === 9 ? [] : chapters.map((_, i) => i))}
        >
          {open.length === 9 ? "全部收起" : "全部展开"}
        </button>
      </div>
      <Message
        error={error || (report.state === "failed" ? "上次生成失败，已保留原大纲。" : "")}
        notice={
          isRunning(report)
            ? "正文生成中，暂不可更改大纲。"
            : dirty
              ? "请先保存大纲修改，再确认新版本。"
              : notice
        }
      />
      <section className="paper outline-sheet">
        <div className="line outline-title">
          <h2>
            <FileText size={17} />9 章 · {chapters.reduce((n, c) => n + c.items.length, 0)} 个小节
          </h2>
          <small>可改标题和顺序，每章 3–5 个小节</small>
        </div>
        <fieldset disabled={locked} className="outline-list">
          {chapters.map(({ title, items }, i) => (
            <div key={i} className="outline-entry">
              <div className="outline-name">
                <button
                  aria-expanded={open.includes(i)}
                  aria-label={`展开或收起第 ${i + 1} 章`}
                  onClick={() => setOpen(open.includes(i) ? open.filter((n) => n !== i) : [...open, i])}
                >
                  {open.includes(i) ? <ChevronDown /> : <ChevronRight />}
                  <small>第 {i + 1} 章</small>
                </button>
                <TitleField
                  label={`第 ${i + 1} 章标题`}
                  testId={`outline-title-${i + 1}`}
                  value={title}
                  change={(value) => edit(i, { title: value })}
                />
                <small>{items.length} 小节</small>
                <button
                  aria-label={`上移第 ${i + 1} 章`}
                  className="order-btn"
                  disabled={i === 0}
                  onClick={() => moveChapter(i, -1)}
                >
                  <ArrowUp />
                </button>
                <button
                  aria-label={`下移第 ${i + 1} 章`}
                  className="order-btn"
                  disabled={i === 8}
                  onClick={() => moveChapter(i, 1)}
                >
                  <ArrowDown />
                </button>
              </div>
              {issues[i] && (
                <div className="invalid ml-5 text-sm" role="alert">
                  {issues[i]}
                </div>
              )}
              {open.includes(i) && (
                <>
                  {items.map((name, j) => {
                    const num = `${i + 1}.${j + 1}`;
                    return (
                      <div className="subheading" key={j}>
                        <span>{num}</span>
                        <TitleField
                          label={num + " 小节标题"}
                          value={name}
                          change={(value) =>
                            edit(i, { items: items.map((text, k) => (k === j ? value : text)) })
                          }
                        />
                        <button
                          aria-label={"上移小节 " + num}
                          disabled={!j}
                          onClick={() => edit(i, { items: move(items, j, -1) })}
                        >
                          <ArrowUp />
                        </button>
                        <button
                          aria-label={"下移小节 " + num}
                          disabled={j === items.length - 1}
                          onClick={() => edit(i, { items: move(items, j, 1) })}
                        >
                          <ArrowDown />
                        </button>
                        <button
                          aria-label={"删除小节 " + num}
                          disabled={items.length <= 3}
                          onClick={() => edit(i, { items: items.filter((_, k) => k !== j) })}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    className="add-sub"
                    disabled={items.length >= 5}
                    onClick={() => edit(i, { items: [...items, ""] })}
                  >
                    <Plus />
                    添加小节
                  </button>
                </>
              )}
            </div>
          ))}
        </fieldset>
        <div className="line foot sticky-foot">
          <div className="outline-actions">
            <button
              className="outlineBtn"
              disabled={busy || dirty || !valid}
              onClick={() =>
                act(() => download(base + "/outline.md", report.name + "-大纲.md", "text/markdown"))
              }
            >
              <Download />
              下载大纲
            </button>
            <button className="outlineBtn" disabled={locked} onClick={regenerate}>
              <RefreshCw />
              重新生成
            </button>
          </div>
          {dirty ? (
            <button className="primary" disabled={!canSave} onClick={save}>
              <Save />
              保存修改
            </button>
          ) : !accepted ? (
            <button
              className="primary"
              data-testid="confirm-outline"
              onClick={accept}
              disabled={locked || !valid}
            >
              <Check />
              确认大纲
            </button>
          ) : hasBody ? (
            <a className="primary" href={"/reports/" + report.id}>
              进入正文
            </a>
          ) : (
            <button className="primary" data-testid="generate-chapters" onClick={start} disabled={locked}>
              {starting ? "正在打开正文…" : "生成正文"}
            </button>
          )}
        </div>
      </section>
      <p className="wizard-note">未检索外部资料。大纲确认与正文生成是两个独立操作。</p>
      {confirm && <Confirm value={confirm} close={() => setConfirm(undefined)} />}
    </Frame>
  );
}
