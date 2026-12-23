import type { Report } from "@/lib/reports";

// Fictional dashboard data for isolated tests only. Never imported by the application.
export function samples(now = Date.now()): Report[] {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const names = [
    "社区阅读需求调查",
    "城市散步随笔",
    "周末自然观察笔记",
    "新手摄影入门指南",
    "读书会活动回顾",
    "安静学习空间调查报告",
  ];
  const reports = names.map((name, i): Report => ({
    id: "fiction-" + i,
    name,
    state: i === 2 ? "draft" : "confirmed",
    version: 1,
    updated_at: at([12, 36, 84, 215, 1440, 5760][i]),
    created_at: at(6000 + i * 600),
    position: [0, 1, 3].includes(i)
      ? {
          report_id: "fiction-" + i,
          version: 1,
          updated_at: at(12 + 15 * i),
          page: "chapter",
          chapter: i === 0 ? 4 : 2,
        }
      : null,
    chapter_progress:
      i === 2
        ? null
        : {
            label: i === 1 ? "内容生成中（1 章失败）" : i === 3 ? "内容生成中" : "内容已生成",
            status: i === 1 || i === 3 ? "generating" : "ready",
            completed: i === 1 ? 8 : i === 3 ? 5 : 9,
            failed: i === 1 ? 1 : 0,
            states: Array.from({ length: 9 }, (_, n) =>
              i === 1 && n === 3
                ? "failed"
                : i === 3 && n >= 5
                  ? n === 5
                    ? "running"
                    : "pending"
                  : "completed",
            ),
            job_state: i === 1 ? "partial" : i === 3 ? "running" : "completed",
            current: i === 3 ? 6 : null,
            adopted: 0,
            adoption_percent: 0,
            total: 9,
          },
  }));
  return reports;
}
