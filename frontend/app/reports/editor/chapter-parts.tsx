import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Check, CircleAlert, Clock3, History, LoaderCircle, TriangleAlert } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { endpoint } from "@/lib/document";
import { versionSchema, validateText, type Version, type Chapter, type Manuscript } from "@/lib/chapters";
import { Message } from "../shared";

const digits = "一二三四五六七八九";
export function chapterLabel(n: number) {
  return "第" + digits[n - 1] + "章";
}
export function Warnings({ list }: { list: string[] }) {
  return list.map((warning, i) => (
    <p className="check-warning" key={i}>
      <TriangleAlert size={15} />
      {warning}
    </p>
  ));
}
function SectionText({
  label,
  index,
  value,
  edited,
  change,
  disabled,
}: {
  label: string;
  index: number;
  value: string;
  edited: boolean;
  change: (value: string) => void;
  disabled: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = ref.current!;
    function fit() {
      input.style.height = "0";
      input.style.height = input.scrollHeight + 2 + "px";
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(input.parentElement!);
    return () => observer.disconnect();
  }, [value]);
  const error = edited ? validateText(value) : "";
  return (
    <>
      <textarea
        ref={ref}
        aria-label={label + " 正文"}
        data-testid={"section-" + (index + 1)}
        value={value}
        readOnly={disabled}
        rows={3}
        aria-invalid={!!error}
        onChange={(e) => change(e.target.value)}
      />
      {error && (
        <p className="section-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function Paper({
  chapter,
  draft = chapter.draft,
  changes,
  onEdit,
  locked = false,
}: {
  chapter: Chapter;
  draft?: Version | null;
  changes?: string[];
  onEdit?: (idx: number, value: string) => void;
  locked?: boolean;
}) {
  const { number, title, items } = chapter;
  return (
    <article className="report-paper" id={"chapter-" + number}>
      <h2>
        {chapterLabel(number)}　{title}
      </h2>
      {draft ? (
        <>
          <div className="paper-meta">
            第 {draft.revision} 版 · {draft.edited ? "手动修改 · " : ""}
            {draft.mode === "mock" ? "离线样例" : "真实模型验证"} · 未检索外部资料
          </div>
          {draft.content.map((section, i) => {
            const label = `${number}.${i + 1}　${section.heading}`;
            return (
              <section id={`section-${number}-${i + 1}`} key={i}>
                <h3>{label}</h3>
                {onEdit ? (
                  <SectionText
                    index={i}
                    label={label}
                    disabled={locked}
                    edited={!!changes}
                    value={changes?.[i] ?? section.text}
                    change={(value) => onEdit(i, value)}
                  />
                ) : (
                  <p className="plain">{section.text}</p>
                )}
                <Warnings list={section.warnings} />
              </section>
            );
          })}
        </>
      ) : (
        <>
          <p className="empty-copy">
            {chapter.state === "failed"
              ? "本章未生成成功，其他已完成的章节仍可阅读。"
              : chapter.state === "running"
                ? "本章正在生成，完成后会在这里显示正文。"
                : "本章等待生成。"}
          </p>
          {items.map((title, i) => (
            <h3 key={i}>
              {number}.{i + 1}　{title}
            </h3>
          ))}
        </>
      )}
    </article>
  );
}

const stateName = { completed: "完成", failed: "失败", pending: "等待生成", running: "生成中" };
export function Contents({
  book,
  current,
  choose,
  section,
  preview,
}: {
  book: Manuscript;
  current: number;
  choose: (n: number) => void;
  section: (i: number) => void;
  preview: boolean;
}) {
  const p = book.progress!;
  return (
    <>
      <div className="toc-progress">
        <div>
          正文生成进度<strong>{p.completed} / 9 章</strong>
        </div>
        <span>
          {book.chapters.map((c) => (
            <i key={c.number} data-state={c.state} />
          ))}
        </span>
      </div>
      <nav className="chapter-links" aria-label="章节导航">
        {book.chapters.map((c) => (
          <div key={c.number}>
            <button
              data-testid={"chapter-" + c.number}
              className="chapter-button"
              aria-current={c.number === current ? "location" : undefined}
              onClick={() => choose(c.number)}
            >
              <span>{String(c.number).padStart(2, "0")}</span>
              <strong>{c.title}</strong>
              <span className="state-mark" aria-label={stateName[c.state]} data-state={c.state}>
                {c.state === "completed" ? (
                  <Check />
                ) : c.state === "failed" ? (
                  <CircleAlert />
                ) : c.state === "running" ? (
                  <LoaderCircle />
                ) : (
                  <Clock3 />
                )}
              </span>
            </button>
            {c.number === current && !preview && c.draft && (
              <div className="chapter-items">
                {c.items.map((title, i) => (
                  <button key={i} onClick={() => section(i)}>
                    {current}.{i + 1}　{title}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
      <div className="adoption">
        已采纳 {p.adopted} / 9 章 · {p.adoption_percent}%
      </div>
    </>
  );
}

export function HistoryPane({ chapter, rid }: { chapter: Chapter; rid: string }) {
  const [versions, setVersions] = useState<Version[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    api(endpoint(rid) + "/chapters/" + chapter.number + "/versions", z.array(versionSchema), {
      signal: ctrl.signal,
    })
      .then((value) => {
        if (!ctrl.signal.aborted) setVersions(value);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(errorText(err));
      });
    return () => ctrl.abort();
  }, [rid, chapter.number]);
  const warnings =
    chapter.draft?.content.flatMap((s, i) => s.warnings.map((w) => `${chapter.number}.${i + 1}　${w}`)) ?? [];
  return (
    <div className="version-list">
      <h3>待核实项</h3>
      {warnings.length ? (
        <Warnings list={warnings} />
      ) : (
        <p>{chapter.draft ? "本章暂无自动提示，请自行核对数据和来源。" : "正文生成后可查看核实提示。"}</p>
      )}
      <h3>
        <History size={16} />
        本章历史
      </h3>
      <Message error={error} />
      {!error &&
        (!versions ? (
          <p>正在读取版本…</p>
        ) : !versions.length ? (
          <p>暂无已保存版本</p>
        ) : (
          versions.map((v) => (
            <details key={v.revision}>
              <summary>
                <strong>
                  第 {v.revision} 版 {v.revision === chapter.revision ? "· 当前稿" : ""}
                </strong>
                <span>
                  {v.edited ? "手动修改" : v.mode === "mock" ? "离线生成" : "真实模型验证"}
                  {v.adopted_at ? " · 已采纳" : ""}
                </span>
                <time dateTime={v.created_at}>{new Date(v.created_at).toLocaleString("zh-CN")}</time>
              </summary>
              {v.content.map((s, i) => (
                <section key={i}>
                  <h4>{s.heading}</h4>
                  <p>{s.text}</p>
                  <Warnings list={s.warnings} />
                </section>
              ))}
            </details>
          ))
        ))}
    </div>
  );
}
