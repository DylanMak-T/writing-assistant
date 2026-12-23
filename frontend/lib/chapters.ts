import { z } from "zod";
import { api, ApiError } from "./api";
import { download, endpoint, type DocumentData, type Models } from "./document";
import { progress } from "./reports";

const key = z.string().regex(/^[\w-]+$/);
const state = z.enum(["queued", "running", "completed", "partial", "interrupted"]);
export const jobSchema = z.object({
  id: key,
  report_id: key,
  outline_version: z.int(),
  state,
  mode: z.enum(["mock", "real"]),
});
export const versionSchema = z.object({
  revision: z.int().positive(),
  mode: z.enum(["mock", "real"]),
  model: z.string().nullish(),
  edited: z.boolean().default(false),
  created_at: z.string(),
  adopted_at: z.string().nullish(),
  method: z.enum(["next", "confirm"]).nullish(),
  content: z
    .array(z.object({ heading: z.string(), text: z.string(), warnings: z.array(z.string()).default([]) }))
    .min(3)
    .max(5),
});
const chapterSchema = z.object({
  number: z.int().min(1).max(9),
  title: z.string(),
  items: z.array(z.string()),
  state: z.enum(["pending", "running", "completed", "failed"]),
  revision: z.int().nonnegative(),
  retries: z.int().nonnegative(),
  error: z.string().nullable(),
  draft: versionSchema.nullable(),
});
export const chaptersSchema = z
  .object({
    version: z.int(),
    job: jobSchema.nullable(),
    progress: progress.nullable(),
    chapters: z.array(chapterSchema),
  })
  .refine((d) =>
    !d.job
      ? !d.chapters.length
      : d.chapters.length === 9 &&
        d.job.outline_version === d.version &&
        d.chapters.every((c, i) => c.number === i + 1 && (!c.draft || c.draft.revision === c.revision)),
  );
export type Manuscript = z.infer<typeof chaptersSchema>;
export type Chapter = z.infer<typeof chapterSchema>;
export type Version = z.infer<typeof versionSchema>;
export const running = (job: Manuscript["job"]) => job?.state === "queued" || job?.state === "running";
export function getChapters(rid: string, signal?: AbortSignal) {
  return api(endpoint(rid) + "/chapters", chaptersSchema, { signal });
}
export function canTrial(trial: string | null, report: DocumentData, c: Chapter, origin: string) {
  return (
    origin === "http://127.0.0.1:3101" &&
    !!trial &&
    trial === report.id &&
    report.state === "confirmed" &&
    report.mode === "mock" &&
    report.version === 1 &&
    c.number === 9 &&
    c.state === "completed" &&
    c.revision === 1 &&
    c.retries === 0 &&
    c.draft?.revision === 1 &&
    c.draft.edited === false &&
    c.draft.mode === "real" &&
    c.draft.model === "trial-model"
  );
}
export function currentRevisions(report: DocumentData, book: Manuscript) {
  const rows = [...book.chapters].sort((a, b) => a.number - b.number);
  if (
    report.state !== "confirmed" ||
    book.version !== report.version ||
    running(book.job) ||
    rows.length !== 9 ||
    !rows.every(
      (r, i) =>
        r.number === i + 1 && r.state === "completed" && r.draft?.revision === r.revision && r.revision > 0,
    )
  )
    return null;
  return rows.map((r) => r.revision);
}
const exported = z.object({
  id: key,
  report_id: key,
  filename: z.string().min(1),
  version: z.int(),
  revisions: z.array(z.int()).length(9),
});
export async function exportWord(report: DocumentData, book: Manuscript) {
  const revisions = currentRevisions(report, book);
  if (!revisions) throw new ApiError(409, "请核对大纲和已保存的九章正文。");
  const base = endpoint(report.id) + "/exports";
  const body: Models["ExportRequest"] = { version: book.version, revisions, format: "docx" };
  const file = await api(base, exported, { method: "POST", body });
  if (
    file.report_id !== report.id ||
    file.version !== book.version ||
    file.revisions.some((r, i) => r !== revisions[i]) ||
    !file.filename.endsWith(".docx")
  )
    throw new ApiError(409, "导出记录与当前版本不一致，请重新核对。");
  await download(
    base + "/" + file.id + "/download",
    file.filename,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  return file.filename;
}
export function validateText(value: string) {
  const n = Array.from(value.trim()).length;
  if (n < 20 || n > 1800) return "每节需 20–1800 字，当前 " + n + " 字";
  if (/[\p{Cc}\ufffe\uffff]/u.test(value.replace(/[\n\r\t]/g, ""))) return "请移除特殊控制字符";
  return "";
}
export function warningReason(code: string | null) {
  switch (code) {
    case "INTERRUPTED":
      return "任务中断";
    case "TIMEOUT":
      return "生成超时";
    case "KEY_EXPIRED":
      return "密钥已失效，请回工作台重新设置";
    case "MODEL_AUTH":
      return "密钥或权限无效，请回工作台检查 API Key";
    case "MODEL_BALANCE_402":
      return "模型账户余额不足";
    case "RATE_LIMIT":
      return "请求受限，请检查用量后重试";
    case "INVALID_CHAPTER":
    case "INVALID_OUTPUT":
      return "生成内容未通过检查";
    default:
      return "生成未完成";
  }
}
