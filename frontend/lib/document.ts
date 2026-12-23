import type { Connection } from "./api";
import { modelRequest } from "@/lib/api";
import { z } from "zod";
import { api, ApiError, responseError } from "./api";
import { position, summary } from "./reports";
import type { components } from "./schema";

export type Models = components["schemas"];
const singleLine = z
  .string()
  .trim()
  .max(100, "最多 100 个字")
  .regex(/^[^\p{Cc}]*$/u, "请填写单行文字");
export const factsSchema = z.object({
  name: singleLine,
  genre: singleLine,
  style: singleLine,
  length: singleLine,
  audience: singleLine,
  purpose: singleLine,
}) satisfies z.ZodType<Models["Facts"]>;
export type Facts = z.infer<typeof factsSchema>;
export const sectionTitle = singleLine.min(1, "请输入标题");
export const treeSchema = z.object({
  chapters: z.array(z.object({ title: sectionTitle, items: z.array(sectionTitle).min(1).max(30) })).length(9),
});
export type Outline = z.infer<typeof treeSchema>["chapters"];
export const reportSchema = summary.extend({
  description: z.string(),
  facts: factsSchema,
  preview: z.string(),
  tree: treeSchema.nullish(),
  issues: z.array(z.int()).default([]),
  mode: z.enum(["mock", "real"]).nullish(),
  error: z.string().nullish(),
  confirmed_at: z.string().nullish(),
});
export type DocumentData = z.infer<typeof reportSchema>;
export function endpoint(rid: string) {
  if (!/^[\w-]+$/.test(rid)) throw new ApiError(404, "文稿不存在或无法访问。");
  return "/reports/" + rid;
}
export const getReport = (rid: string, signal?: AbortSignal) => api(endpoint(rid), reportSchema, { signal });
export function savePosition(rid: string, data: Models["SavePosition"]) {
  return api(endpoint(rid) + "/position", z.object({ position: position.nullish() }), {
    method: "PUT",
    body: data,
  });
}

export async function readOutline(response: Response, preview: (text: string) => void) {
  if (!response.ok) throw responseError(response.status, await response.json().catch(() => null));
  if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream"))
    throw new ApiError(0, "未收到大纲数据，请重新读取。");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "",
    attempt = -1,
    text = "";
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      pending = (pending + next.value).replace(/\r\n/g, "\n");
      let at: number;
      while ((at = pending.indexOf("\n\n")) !== -1) {
        const lines = pending.slice(0, at).split("\n");
        pending = pending.slice(at + 2);
        const name = lines
          .find((s) => s.startsWith("event:"))
          ?.slice(6)
          .trim();
        if (!name) continue;
        const data: unknown = JSON.parse(
          lines
            .filter((s) => s.startsWith("data:"))
            .map((s) => s.slice(5))
            .join("\n"),
        );
        if (name === "done") return reportSchema.parse(data);
        if (name === "error") throw responseError(500, data);
        if (name === "chunk") {
          const chunk = z.object({ text: z.string(), attempt: z.int() }).parse(data);
          if (chunk.attempt !== attempt) {
            attempt = chunk.attempt;
            text = "";
          }
          text += chunk.text;
          preview(text);
        }
      }
    }
    throw new ApiError(0, "大纲连接中断，正在核对已保存的进度。");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function generateOutline(
  report: DocumentData,
  facts: Facts,
  preview: (text: string) => void,
  connection: Connection | null = null,
) {
  const body: Models["Generate"] = {
    version: report.version,
    updated_at: report.updated_at,
    facts,
    ...modelRequest(connection),
    replace: report.version > 0,
  };
  const response = await fetch("/api/v1" + endpoint(report.id) + "/generate", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    signal: AbortSignal.timeout(90000),
    cache: "no-store",
    credentials: "same-origin",
  });
  return readOutline(response, preview);
}

export async function download(path: string, name: string, contentType: string) {
  const response = await fetch("/api/v1" + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw responseError(response.status, await response.json().catch(() => null));
  if (!response.headers.get("content-type")?.toLowerCase().startsWith(contentType))
    throw new ApiError(0, "未收到正确的文件，请重新核对。");
  const blob = await response.blob();
  if (!blob.size) throw new ApiError(0, "文件为空，请重新核对。");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
