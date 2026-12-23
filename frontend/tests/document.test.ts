import { expect, it } from "vitest";
import { readOutline } from "@/lib/document";
import { currentRevisions, validateText, chaptersSchema } from "@/lib/chapters";
import { move, validateOutline } from "@/lib/outline";
import { describe, reportUrl, validPosition } from "@/lib/reports";
import { samples } from "./samples";
import { fictionalReport } from "./manuscript";

function stream(events: string) {
  const bytes = new TextEncoder().encode(events);
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (let i = 0; i < bytes.length; i += 7) ctrl.enqueue(bytes.slice(i, i + 7));
      ctrl.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}
const chunk = (attempt: number, text: string) =>
  "event: chunk\r\ndata: " + JSON.stringify({ text, attempt }) + "\r\n\r\n";
it("流式中文分块重组，换次后替换预览，终值取已保存大纲", async () => {
  const { report } = fictionalReport(),
    seen: string[] = [];
  const source =
    chunk(0, "旧") + chunk(1, "总") + chunk(1, "论") + "event: done\ndata: " + JSON.stringify(report) + "\n\n";
  const result = await readOutline(stream(source), (s) => seen.push(s));
  expect(seen).toEqual(["旧", "总", "总论"]);
  expect(result.tree).toEqual(report.tree);
});
it("流未收尾时不能当成成功", async () => {
  await expect(readOutline(stream(chunk(0, "未完成")), () => {})).rejects.toThrow("中断");
});
it("流式错误不将任意服务消息插入页面", async () => {
  await expect(
    readOutline(
      stream('event: error\ndata: {"error":{"code":"INTERRUPTED","message":"internal"}}\n\n'),
      () => {},
    ),
  ).rejects.toThrow("上次生成已中断");
});
it("章节或小节不能重复，不能留空或超过数量", () => {
  const outline = fictionalReport().report.tree!.chapters;
  expect(validateOutline(outline).some(Boolean)).toBe(false);
  outline[1].title = outline[0].title;
  outline[2].items = ["a", "b", " a "];
  outline[3].items = ["a", " ", "b"];
  outline[4].items = ["a", "b"];
  outline[5].items = Array(6).fill("a");
  expect(validateOutline(outline).filter(Boolean)).toHaveLength(5);
});
it("向上或向下移动时不改变原稿，边界不越界", () => {
  const items = ["甲", "乙", "丙"];
  expect(move(items, 2, -1)).toEqual(["甲", "丙", "乙"]);
  expect(move(items, 0, 1)).toEqual(["乙", "甲", "丙"]);
  expect(move(items, 0, -1)).toEqual(["甲", "乙", "丙"]);
});
it("续写位置与后台进度独立，大纲换版后不复用旧位置", () => {
  const report = samples()[3];
  expect(reportUrl(report, validPosition(report))).toContain("?chapter=2");
  report.version++;
  expect(validPosition(report)).toBeNull();
  expect(reportUrl(report)).toContain("?chapter=6");
});
it("任务失败定位准确，不将任务中断当作重试", () => {
  const report = samples()[1];
  expect(reportUrl(report)).toContain("?chapter=4");
  report.chapter_progress!.job_state = "interrupted";
  expect(describe(report).action).toBe("恢复生成");
});
it("九章保存完即可导出，章节版本严格按章号升序", () => {
  const { report, book } = fictionalReport();
  book.chapters[2].revision = book.chapters[2].draft!.revision = 7;
  book.chapters.reverse();
  expect(currentRevisions(report, book)).toEqual([1, 1, 7, 1, 1, 1, 1, 1, 1]);
  book.chapters[0].state = "failed";
  expect(currentRevisions(report, book)).toBeNull();
  book.chapters[0].state = "completed";
  report.version++;
  expect(currentRevisions(report, book)).toBeNull();
});
it("章节状态不一致时拒绝展示", () => {
  const { book } = fictionalReport();
  book.progress!.completed = 7;
  expect(chaptersSchema.safeParse(book).success).toBe(false);
});
it("手改每节去首尾空白后限 20 至 1800 字", () => {
  expect(validateText("草".repeat(19) + "  ")).not.toBe("");
  expect(validateText("草".repeat(20))).toBe("");
  expect(validateText("文".repeat(1800))).toBe("");
  expect(validateText("稿".repeat(1801))).not.toBe("");
});
