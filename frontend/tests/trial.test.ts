import { describe, expect, it } from "vitest";
import { canTrial } from "@/lib/chapters";
import { fictionalReport } from "./manuscript";

const isolated = "http://127.0.0.1:3101";

function sample() {
  const { report, book } = fictionalReport();
  const chapter = book.chapters[8];
  const draft = chapter.draft!;
  draft.mode = "real";
  draft.model = "trial-model";
  return { report, chapter, draft };
}

describe("隔离副本的第九章重写提示（纯条件判断，无网络请求）", () => {
  it("仅为指定的未编辑原始稿显示二次确认", () => {
    const { report, chapter } = sample();
    expect(canTrial(report.id, report, chapter, isolated)).toBe(true);
  });
  it.each(["http://127.0.0.1:3100", "http://localhost:3101", "https://example.invalid"])(
    "排除普通或未知来源 %s",
    (origin) => {
      const { report, chapter } = sample();
      expect(canTrial(report.id, report, chapter, origin)).toBe(false);
    },
  );
  it.each([null, "", "another"])("未授权本文稿 %s", (id) => {
    const { report, chapter } = sample();
    expect(canTrial(id, report, chapter, isolated)).toBe(false);
  });
  const changes: Record<string, (data: ReturnType<typeof sample>) => void> = {
    其他模型: ({ draft }) => {
      draft.model = "another";
    },
    模拟正文: ({ draft }) => {
      draft.mode = "mock";
    },
    手改稿: ({ draft }) => {
      draft.edited = true;
    },
    正文已换版: ({ draft }) => {
      draft.revision = 2;
    },
    章节已换版: ({ chapter }) => {
      chapter.revision = 2;
    },
    其他章节: ({ chapter }) => {
      chapter.number = 8;
    },
    已重试: ({ chapter }) => {
      chapter.retries = 1;
    },
    正在处理: ({ chapter }) => {
      chapter.state = "running";
    },
    尚无稿件: ({ chapter }) => {
      chapter.draft = null;
    },
    大纲已更新: ({ report }) => {
      report.version = 2;
    },
    未确认: ({ report }) => {
      report.state = "draft";
    },
    非模拟大纲: ({ report }) => {
      report.mode = "real";
    },
  };
  it.each(Object.entries(changes))("排除%s", (_, change) => {
    const data = sample();
    change(data);
    expect(canTrial(data.report.id, data.report, data.chapter, isolated)).toBe(false);
  });
});
