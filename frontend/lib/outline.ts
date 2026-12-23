import { sectionTitle, type Outline } from "./document";

export function validateOutline(chapters: Outline) {
  const names = chapters.map((c) => c.title.trim());
  return chapters.map((c, i) => {
    const items = c.items.map((s) => s.trim());
    if (!sectionTitle.safeParse(names[i]).success) return "章标题须为 1–100 字的单行文字";
    if (names.indexOf(names[i]) !== i) return "章标题不能重复";
    if (items.length < 3 || items.length > 5) return "每章需要 3–5 个小节";
    if (items.some((v) => !sectionTitle.safeParse(v).success)) return "小节标题须为 1–100 字的单行文字";
    if (new Set(items).size !== items.length) return "同一章内的小节标题不能重复";
    return "";
  });
}
export function move<T>(values: T[], index: number, by: number) {
  const next = [...values];
  if (index + by >= 0 && index + by < values.length) next.splice(index + by, 0, ...next.splice(index, 1));
  return next;
}
