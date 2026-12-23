import type { DocumentData } from "@/lib/document";
import type { Manuscript, Chapter, Version } from "@/lib/chapters";
import { samples } from "./samples";

export function fictionalReport() {
  const row = samples()[0];
  const headings = [
    "概述", "研究背景", "研究方法", "主要发现", "比较分析",
    "案例讨论", "局限与疑问", "行动建议", "结语",
  ];
  const chapters = headings.map((title, i) => ({
    title,
    items:
      i === 3
        ? ["观察结果", "重点线索", "典型现象", "待核实的发现"]
        : ["研究范围", "方案分析", "待核对事项"],
  }));
  const report: DocumentData = {
    ...row,
    mode: "mock",
    description: "整理社区读者反馈，分析阅读需求。",
    preview: "阅读报告",
    issues: [],
    confirmed_at: row.updated_at,
    facts: {
      name: row.name,
      audience: "",
      purpose: "",
      genre: "报告",
      style: "简明",
      length: "",
    },
    tree: { chapters },
  };
  const versions: Version[][] = chapters.map((chapter, i) => [
    {
      revision: 1,
      created_at: row.updated_at,
      edited: false,
      mode: "mock",
      model: null,
      adopted_at: null,
      method: null,
      content: chapter.items.map((heading, j) => ({
        heading,
        text: [
          "阅读需求调查以社区读者的日常借阅习惯为切入点，尝试了解读者选择一本书时会考虑哪些因素。",
          "读者在不同场景下的选择可能有差异，整理访谈时应保留阅读时间和地点等背景信息。",
          "整理问卷时需要区分经常来馆的读者和偶尔来访的读者，避免重复统计同一份回答。",
          "建议在下次读书会收集更多意见，再讨论这些发现能否用于调整书目。",
        ][j],
        warnings: i === 3 && j === 1 ? ["数值或期限缺少输入依据，请核实后再使用。"] : [],
      })),
    },
  ]);
  const book: Manuscript = {
    version: 1,
    progress: row.chapter_progress!,
    job: { id: "offline-job", mode: "mock", report_id: row.id, outline_version: 1, state: "completed" },
    chapters: chapters.map((entry, i): Chapter => ({
      ...entry,
      number: i + 1,
      revision: 1,
      state: "completed",
      retries: 0,
      error: null,
      draft: versions[i][0],
    })),
  };
  return { report, book, versions };
}
