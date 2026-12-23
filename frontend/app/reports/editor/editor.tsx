import { useModel, consent } from "@/components/model";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  Eye,
  History,
  List,
  PanelLeftClose,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { canTrial, currentRevisions, validateText, warningReason, type Manuscript } from "@/lib/chapters";
import type { DocumentData } from "@/lib/document";
import { Back, Confirm, Message, usePosition, useUnsaved, type Confirmation } from "../shared";
import { Contents, HistoryPane, Paper } from "./chapter-parts";
import { useManuscript } from "./use-manuscript";

const compactQuery = "(max-width: 1000px)";
function subscribeSidebar(onChange: () => void) {
  const mq = window.matchMedia(compactQuery);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
function isCompact() {
  return window.matchMedia(compactQuery).matches;
}
type Props = {
  report: DocumentData;
  initialBook: Manuscript;
  start: number;
  preview: boolean;
  trial: string | null;
};
type Draft = { n: number; revision: number; texts: string[] };
export function Editor({ report, initialBook, start, preview, trial }: Props) {
  const connection = useModel();
  const router = useRouter();
  const ops = useManuscript(report, initialBook);
  const { book, busy, active } = ops;
  const [n, select] = useState(start);
  const [draft, setDraft] = useState<Draft>();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(!preview);
  const compact = useSyncExternalStore(subscribeSidebar, isCompact, () => false);
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  const mobile = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const reportUrl = "/reports/" + report.id;
  const positionError = usePosition(
    report.id,
    book.version,
    preview ? "preview" : "chapter",
    preview ? null : n,
  );
  const chapter = book.chapters[n - 1];
  const current = chapter.draft;
  const edits = draft?.n === n ? draft : undefined;
  const dirty = !!edits;
  const stale = edits && edits.revision !== chapter.revision;
  const valid = edits && !edits.texts.some(validateText);
  const complete = !!currentRevisions(report, book);
  const interrupted = book.job?.state === "interrupted";
  const failed = book.chapters.filter((c) => c.state === "failed");
  const trialAllowed = canTrial(trial, report, chapter, window.location.origin);
  const frozen = busy || active || ops.detached;
  const locked = chapter.state !== "completed" || busy || !!stale;
  useUnsaved(dirty);

  useEffect(() => {
    const dialog = mobile.current!;
    if (drawer) dialog.showModal();
    return () => dialog.close();
  }, [drawer]);
  function toggle(side: "left" | "right") {
    if (drawer) setDrawer(null);
    else if (compact) setDrawer(side);
    else if (side === "left") setLeft((value) => !value);
    else setRight((value) => !value);
  }
  function leave(action: () => void) {
    if (busy) return;
    if (!dirty) {
      action();
      return;
    }
    setConfirm({
      title: "当前章有未保存修改",
      message: "建议先取消，保存当前章后再继续。放弃修改将恢复到服务器上的版本。",
      action: "放弃修改并继续",
      run: () => {
        setDraft(undefined);
        action();
      },
    });
  }
  function choose(target: number) {
    setDrawer(null);
    if (preview) {
      select(target);
      document.getElementById("chapter-" + target)?.scrollIntoView();
      return;
    }
    if (target === n) {
      scroll.current?.scrollTo(0, 0);
      return;
    }
    leave(() => {
      ops.clear();
      select(target);
      window.history.replaceState(null, "", reportUrl + "?chapter=" + target);
      scroll.current?.scrollTo(0, 0);
    });
  }
  function change(i: number, text: string) {
    if (!current || locked) return;
    const values = edits?.texts.slice() ?? current.content.map((s) => s.text);
    values[i] = text;
    setDraft(
      values.every((value, j) => value === current.content[j].text)
        ? undefined
        : { n, revision: chapter.revision, texts: values },
    );
    ops.clear();
  }
  async function save() {
    if (!edits || !valid || locked) return;
    const success = await ops.save(
      chapter,
      edits.texts.map((t) => t.trim()),
    );
    if (success) setDraft(undefined);
  }
  function rewrite() {
    if (frozen || dirty || interrupted) return;
    if (!current && !connection && book.job?.mode !== "real") {
      void ops.start(chapter);
      return;
    }
    setConfirm({
      title: trialAllowed ? "仅本次虚构样例 · 真实模型验证" : `重写第 ${n} 章？`,
      message:
        (trialAllowed
          ? "将向已授权的模型发送本次虚构样例的第九章生成请求，可能产生费用。"
          : connection
            ? consent(connection, "chapter")
            : "将使用离线样例，仅重写当前章。") +
        "\n成功后使用新稿并重置本章采纳。原稿和已保存的手改保留在历史中，失败时保留原稿。旧版 Word 链接将失效。",
      action: trialAllowed ? "确认真实模型验证" : "确认重写",
      testId: "confirm-rewrite",
      run: () => void ops.start(chapter, trialAllowed),
    });
  }
  const status = interrupted
    ? "任务已中断，请确认后恢复未完成的章节。"
    : active
      ? book.job?.state === "queued"
        ? "正文排队中"
        : book.progress?.current
          ? `正在生成第 ${book.progress.current} 章，可离开后继续查看。`
          : "正在读取生成进度…"
      : failed.length
        ? `第 ${failed.map((c) => c.number).join("、")} 章生成失败，已完成的章节仍可阅读。`
        : "";
  const canWrite = !!current && chapter.state === "completed";
  const count = (edits?.texts ?? current?.content.map((s) => s.text) ?? []).reduce(
    (sum, text) => sum + Array.from(text).length,
    0,
  );
  const toc = (
    <Contents
      book={book}
      current={n}
      preview={preview}
      choose={choose}
      section={(i) => {
        setDrawer(null);
        document.getElementById(`section-${n}-${i + 1}`)?.scrollIntoView();
      }}
    />
  );
  function side(which: "left" | "right") {
    return (
      <>
        <div className="side-title">
          <h2>{which === "left" ? "章节目录" : "版本与核实"}</h2>
          <button aria-label={which === "left" ? "收起目录" : "关闭版本"} onClick={() => toggle(which)}>
            {which === "left" ? <PanelLeftClose /> : <X />}
          </button>
        </div>
        {which === "left" ? (
          toc
        ) : (
          <HistoryPane
            key={n + "-" + chapter.revision + "-" + current?.adopted_at}
            rid={report.id}
            chapter={chapter}
          />
        )}
      </>
    );
  }
  return (
    <div
      className={
        "editor " + (preview ? "preview " : "") + (left ? "has-left " : "") + (right ? "has-right" : "")
      }
    >
      <header className="report-head">
        <Back
          href={preview ? reportUrl + "?chapter=" + start : "/"}
          label={preview ? "返回编辑" : "返回工作台"}
        />
        <h1 className="report-title" title={report.name}>
          {report.name}
        </h1>
        <span className={"report-chip" + (current?.mode === "real" ? " real" : "")}>
          {current?.mode === "real"
            ? "AI 生成"
            : current
              ? "离线样例"
              : book.job?.mode === "real"
                ? "AI 写作"
                : "离线样例"}
        </span>
        <span className="head-muted">
          {preview ? "全文预览" : dirty ? "修改尚未保存" : current ? "当前章已保存" : "未检索外部资料"}
        </span>
        <div className="report-tools">
          <button
            className="outlineBtn"
            aria-label={preview ? "返回编辑页" : "全文预览"}
            data-testid="preview-report"
            disabled={busy}
            onClick={() =>
              leave(() => router.push(reportUrl + (preview ? "" : "/preview") + "?chapter=" + n))
            }
          >
            {preview ? <BookOpen /> : <Eye />}
            <span>{preview ? "返回编辑" : "预览"}</span>
          </button>
          <button
            className="primary"
            aria-label="导出 Word"
            data-testid="export-word"
            disabled={!complete || busy || ops.detached}
            title={complete ? "下载已保存的九章正文" : "请先完成全部九章"}
            onClick={() => leave(() => void ops.download())}
          >
            <Download />
            导出<span>Word</span>
          </button>
        </div>
      </header>
      <div className="editor-grid">
        {!compact && left && <aside className="book-side desktop-toc">{side("left")}</aside>}
        <main className="editor-center">
          <div className="editor-bar">
            <button aria-label="章节目录" data-testid="toc" onClick={() => toggle("left")}>
              <List />
              目录
            </button>
            <button className="open-outline" onClick={() => leave(() => router.push(reportUrl + "/outline"))}>
              查看大纲
            </button>
            <span className="edition">
              {preview ? "全文预览" : current ? "第 " + current.revision + " 版" : "正文进度"}
            </span>
            <div className="editor-actions">
              {!preview && (
                <>
                  <button aria-label="版本与核实" data-testid="history" onClick={() => toggle("right")}>
                    <History />
                    <span>版本</span>
                  </button>
                  {canWrite && (
                    <button
                      className="rewrite"
                      aria-label="重写本章"
                      data-testid="rewrite-chapter"
                      disabled={frozen || dirty || interrupted}
                      onClick={rewrite}
                    >
                      <RefreshCw />
                      重写<span>本章</span>
                    </button>
                  )}
                  <button
                    className="save"
                    data-testid="save-chapter"
                    aria-label="保存本章"
                    disabled={!valid || locked || ops.detached}
                    onClick={save}
                  >
                    <Save />
                    保存<span>本章</span>
                  </button>
                </>
              )}
            </div>
          </div>
          <Message
            error={ops.error || positionError || (ops.detached ? "已断开连接，请重新检查进度。" : "")}
            notice={ops.notice}
          />
          {(status || ops.error || ops.detached || stale || dirty) && (
            <div className="task-line">
              <span>
                {stale
                  ? "服务器已有新版本，本地修改已保留。请在版本栏核对新稿。"
                  : dirty
                    ? "本章修改尚未保存"
                    : status}
              </span>
              {dirty && (
                <button onClick={() => leave(() => {})} disabled={busy}>
                  放弃修改
                </button>
              )}
              {(ops.detached || ops.error) && (
                <button disabled={busy} onClick={ops.refresh}>
                  重新读取
                </button>
              )}
              {interrupted && !preview && (
                <button
                  data-testid="resume-job"
                  disabled={frozen || dirty}
                  onClick={() =>
                    setConfirm({
                      title: "恢复生成？",
                      message:
                        (connection ? consent(connection, "resume") : "将使用离线样例。") +
                        "只继续中断和未执行的章节，已失败的章节需单独重试。",
                      action: "确认恢复",
                      testId: "confirm-resume",
                      run: () => void ops.start(),
                    })
                  }
                >
                  恢复生成
                </button>
              )}
              {!interrupted && failed.length > 0 && !preview && chapter.state !== "failed" && (
                <button onClick={() => choose(failed[0].number)}>定位失败章</button>
              )}
            </div>
          )}
          <div className="paper-scroll" ref={scroll}>
            {!preview && chapter.state === "failed" && (
              <div className="failed-banner" role="alert">
                <span>
                  第 {n} 章{warningReason(chapter.error)}。{current ? "以下为保留的旧稿。" : ""}
                </span>
                {!interrupted && (
                  <button
                    className="outlineBtn"
                    disabled={frozen}
                    data-testid="retry-chapter"
                    onClick={rewrite}
                  >
                    重试本章
                  </button>
                )}
              </div>
            )}
            {preview ? (
              <div className="all-pages">
                <h1>{report.name}</h1>
                <p>
                  {complete
                    ? "当前九章均已保存，可直接导出 Word。"
                    : "正文未齐全，请回编辑页完成缺少的章节后再导出。"}
                </p>
                {book.chapters.map((c) => (
                  <Paper key={c.number} chapter={c} />
                ))}
              </div>
            ) : (
              <Paper
                chapter={chapter}
                key={chapter.number}
                changes={edits?.texts}
                onEdit={canWrite ? change : undefined}
                locked={locked}
              />
            )}
          </div>
          {!preview && (
            <footer className="editor-footer">
              <span>本章 {count} 字</span>
              <div>
                {n < 9 && (
                  <button className="outlineBtn" onClick={() => choose(n + 1)}>
                    查看下一章
                    <ChevronRight />
                  </button>
                )}
                {canWrite && (
                  <button
                    className="primary"
                    aria-label="采纳本章"
                    data-testid="adopt-chapter"
                    disabled={busy || dirty || !!current?.adopted_at || ops.detached}
                    onClick={() => ops.adopt(chapter, "confirm")}
                  >
                    <Check />
                    {current?.adopted_at ? "已采纳" : "采纳本章"}
                  </button>
                )}
                {canWrite && !current?.adopted_at && !current?.edited && n < 9 && (
                  <button
                    className="adopt-next"
                    disabled={busy || dirty || ops.detached}
                    data-testid="adopt-next"
                    onClick={() => ops.adopt(chapter, "next", () => choose(n + 1))}
                  >
                    采纳并继续
                    <ArrowRight />
                  </button>
                )}
              </div>
            </footer>
          )}
        </main>
        {!compact && right && <aside className="book-side desktop-versions">{side("right")}</aside>}
      </div>
      <dialog
        className={"mobile-side book-side " + drawer}
        ref={mobile}
        aria-label={drawer === "left" ? "章节目录" : "版本与核实"}
        onCancel={() => setDrawer(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setDrawer(null);
        }}
      >
        {drawer && side(drawer)}
      </dialog>
      {confirm && <Confirm value={confirm} close={() => setConfirm(undefined)} />}
    </div>
  );
}
