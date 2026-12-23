"use client";
import { useEnglish } from "./language";
export function Brand() {
  const en = useEnglish();
  return (
    <div className="brand">
      <span className="mark" aria-hidden="true" />
      {en ? "Writing Assistant" : "写作助手"}
    </div>
  );
}

export function OfflineNote() {
  const en = useEnglish();
  return (
    <span className="offline">{en ? "Local storage · Optional AI writing" : "本机保存 · 可选 AI 写作"}</span>
  );
}
