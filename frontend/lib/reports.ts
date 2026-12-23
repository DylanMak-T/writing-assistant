import { z } from "zod";
import { api, session, ApiError } from "./api";
import type { components } from "./schema";

type Schema = components["schemas"];
const time = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const id = z.string().regex(/^[\w-]+$/);
const chapter = z.int().min(1).max(9);
export const position = z
  .object({
    version: z.int().nonnegative(),
    report_id: id,
    page: z.enum(["facts", "outline", "chapter", "preview"]),
    chapter: chapter.nullish(),
    updated_at: time,
  })
  .refine((p) => p.page !== "chapter" || !!p.chapter) satisfies z.ZodType<Schema["Position"]>;
const count = z.int().min(0).max(9);
export const progress = z
  .object({
    label: z.string(),
    status: z.enum(["generating", "ready"]),
    completed: count,
    failed: count,
    adopted: count,
    adoption_percent: z.number(),
    current: chapter.nullable(),
    total: z.literal(9).optional(),
    states: z.array(z.enum(["completed", "running", "pending", "failed"])).length(9),
    job_state: z.enum(["running", "queued", "completed", "partial", "interrupted"]).nullish(),
  })
  .refine(
    (p) =>
      p.completed === p.states.filter((s) => s === "completed").length &&
      p.failed === p.states.filter((s) => s === "failed").length,
  );

export const summary = z.object({
  id,
  name: z.string(),
  version: z.int().nonnegative(),
  state: z.enum(["ready", "generating", "draft", "confirmed", "failed"]),
  updated_at: time,
  created_at: time.nullish(),
  position: position.nullish(),
  chapter_progress: progress.nullish(),
}) satisfies z.ZodType<Schema["Summary"]>;
export type Report = z.infer<typeof summary>;
export type Position = z.infer<typeof position>;
export type Filter = "all" | "pending" | "editing" | "done";
export type Sort = "recent" | "created" | "name";

export function isRunning(r: Report) {
  const job = r.chapter_progress?.job_state;
  return r.state === "generating" || job === "queued" || job === "running";
}
export function describe(r: Report, en = false) {
  if (en) {
    const p = r.chapter_progress;
    if (p) {
      if (p.job_state === "interrupted")
        return { kind: "retry", status: "Interrupted", action: "Resume", task: "Draft paused" };
      if (p.failed)
        return {
          kind: "retry",
          status: p.failed + " failed",
          action: isRunning(r) ? "Progress" : "Retry",
          task: "Review failed chapters",
        };
      if (p.completed === 9) return { kind: "done", status: "Done", action: "Read" };
      return { kind: "writing", status: p.job_state === "queued" ? "Queued" : "Writing", action: "Progress" };
    }
    switch (r.state) {
      case "ready":
        return { kind: "draft", status: "Draft", action: "Continue" };
      case "failed":
        return { kind: "retry", status: "Failed", action: "Outline", task: "Retry outline" };
      case "generating":
        return { kind: "writing", status: "Outlining", action: "Progress" };
      case "draft":
        return { kind: "review", status: "Review", action: "Outline", task: "Approve outline" };
      case "confirmed":
        return { kind: "edit", status: "Approved", action: "Generate", task: "Generate chapters" };
    }
  }
  const p = r.chapter_progress;
  if (p) {
    const failed = p.states.indexOf("failed") + 1;
    if (p.job_state === "interrupted") {
      return { kind: "retry", status: "生成已中断", action: "恢复生成", task: "正文生成中断，待恢复" };
    }
    if (failed) {
      const task = p.failed === 1 ? `第 ${failed} 章生成失败` : `第 ${failed} 章等 ${p.failed} 章生成失败`;
      return {
        kind: "retry",
        status: isRunning(r) ? p.label : `${p.failed} 章生成失败`,
        action: isRunning(r) ? "查看进度" : "重试章节",
        task: task + (isRunning(r) ? "，其余章生成中" : "，待重试"),
      };
    }
    if (p.completed === 9) return { kind: "done", status: "已完成", action: "查看文稿" };
    if (p.job_state === "queued") return { kind: "writing", status: "排队中", action: "查看进度" };
    return { kind: "writing", status: p.label, action: "查看进度" };
  }
  switch (r.state) {
    case "ready":
      return { kind: "draft", status: "信息草稿", action: "继续创建" };
    case "failed":
      return { kind: "retry", status: "大纲生成失败", action: "查看大纲", task: "大纲生成失败，待处理" };
    case "generating":
      return { kind: "writing", status: "大纲生成中", action: "查看进度" };
    case "draft":
      return { kind: "review", status: "大纲待确认", action: "核对大纲", task: "九章大纲待确认" };
    case "confirmed":
      return { kind: "edit", status: "大纲已确认", action: "生成正文", task: "已确认大纲，待生成正文" };
  }
}

export function sortReports(rows: Report[], sort: Sort) {
  return [...rows].sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name, "zh-CN");
    if (sort === "created") {
      const diff = (b.created_at ?? "").localeCompare(a.created_at ?? "");
      if (diff) return diff;
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
}

export function matchesFilter(report: Report, filter: Filter) {
  const { kind, task } = describe(report);
  return (
    filter === "all" ||
    (filter === "pending" ? !!task : filter === "done" ? kind === "done" : !task && kind !== "done")
  );
}

export function validPosition(report: Report, p = report.position) {
  return p &&
    p.report_id === report.id &&
    p.version === report.version &&
    (!(p.page === "chapter" || p.page === "preview") || report.state === "confirmed") &&
    (p.page !== "facts" || report.version === 0)
    ? p
    : null;
}

export function destination(report: Report, p?: Position | null, en = false) {
  if (en) {
    if (p?.page === "chapter") return "Chapter " + p.chapter;
    if (p?.page === "preview") return "Preview";
    if (p?.page === "facts" || report.state === "ready") return "Review brief";
    if (p?.page === "outline" || !report.chapter_progress) return "Outline";
    return describe(report, true).action;
  }
  if (p) {
    switch (p.page) {
      case "facts":
        return "核对写作要求";
      case "outline":
        return "九章大纲";
      case "chapter":
        return `第 ${p.chapter} 章`;
      case "preview":
        return "全文预览";
    }
  }
  const progress = report.chapter_progress;
  if (!progress) return report.state === "ready" ? "核对写作要求" : "九章大纲";
  const failed = progress.states.indexOf("failed") + 1;
  if (progress.job_state === "interrupted") return "正文生成中断，待恢复";
  if (failed) return `第 ${failed} 章生成失败`;
  if (progress.current) return `正在生成第 ${progress.current} 章`;
  if (progress.completed === 9) return "全文预览";
  return progress.job_state === "queued" ? "正文排队中" : "查看生成进度";
}

// The list stays lightweight. Only the highlighted report needs its custom chapter heading.
const outline = z.object({
  id,
  version: z.int(),
  tree: z.object({ chapters: z.array(z.object({ title: z.string() })).length(9) }).nullish(),
});
export async function loadDashboard(signal: AbortSignal) {
  const user = await session(signal);
  if (!user.authenticated) throw new ApiError(401, "请重新登录");
  const [rows, resume] = await Promise.all([
    api("/reports", z.array(summary), { signal }),
    api("/resume", z.object({ position: position.nullish() }), { signal }),
  ]);
  const reports = sortReports(rows, "recent");
  const recent = reports
    .filter((r) => r.position?.report_id === r.id)
    .sort((a, b) => (b.position?.updated_at ?? "").localeCompare(a.position?.updated_at ?? ""));
  const featured = reports.find((r) => r.id === resume.position?.report_id) ?? recent[0] ?? reports[0];
  const last =
    featured &&
    validPosition(featured, resume.position?.report_id === featured.id ? resume.position : featured.position);
  let title = "";
  if (last?.page === "chapter" && last.chapter) {
    const detail = await api("/reports/" + featured.id, outline, { signal });
    if (detail.id === featured.id && detail.version === featured.version) {
      title = detail.tree?.chapters[last.chapter - 1]?.title ?? "";
    }
  }
  return {
    reports,
    recent,
    featured,
    last,
    title,
    now: Date.now(),
    ...(user.connection ? { connection: user.connection } : {}),
  };
}
export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;

export function elapsed(iso: string, now: number, en = false) {
  const date = new Date(iso);
  const minutes = Math.floor((now - date.valueOf()) / 60000);
  if (en)
    return minutes < 1
      ? "Just now"
      : minutes < 60
        ? minutes + "m ago"
        : minutes < 1440
          ? Math.floor(minutes / 60) + "h ago"
          : date.toLocaleDateString("en", { month: "short", day: "numeric" });
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 180) return `${Math.floor(minutes / 60)} 小时前`;
  const today = new Date(now);
  const start = today.setHours(0, 0, 0, 0);
  const hours = date.toTimeString().slice(0, 5);
  if (+date >= start) return "今天 " + hours;
  if (+date >= today.setDate(today.getDate() - 1)) return "昨天 " + hours;
  return date.toLocaleDateString("zh-CN", {
    month: "numeric",
    day: "numeric",
    year: date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric",
  });
}

export function reportUrl(report: Report, pos?: Position | null) {
  const path = "/reports/" + report.id;
  const saved = pos && validPosition(report, pos);
  const body = report.chapter_progress;
  if (!body || report.state !== "confirmed" || saved?.page === "facts" || saved?.page === "outline")
    return path + "/outline";
  if (saved?.page === "preview") return path + "/preview";
  if (saved?.page === "chapter") return path + "?chapter=" + saved.chapter;
  const failed = body.states.indexOf("failed") + 1;
  if (failed) return path + "?chapter=" + failed;
  if (body.completed === 9) return path + "/preview";
  return path + "?chapter=" + (body.current || body.states.indexOf("pending") + 1 || 1);
}
