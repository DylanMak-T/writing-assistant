import { useEnglish } from "@/components/language";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { errorText, logout } from "@/lib/api";
import { OfflineNote } from "@/components/brand";

export type Panel = "account" | "help";
export function WorkbenchPanel({ panel, close }: { panel: Panel; close: () => void }) {
  const en = useEnglish();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function leave(all: boolean) {
    if (pending) return;
    setPending(true);
    try {
      await logout(all);
      window.location.replace("/login");
    } catch (err) {
      setError(errorText(err) + " 请重新检查登录状态。");
      setPending(false);
    }
  }
  const title = panel === "help" ? (en ? "Help" : "使用帮助") : en ? "Account" : "个人账号";
  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby="panel-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) {
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < box.left ||
            event.clientY < box.top ||
            event.clientX > box.right ||
            event.clientY > box.bottom
          )
            close();
        }
      }}
    >
      <div className="spread">
        <h2 id="panel-title">{title}</h2>
        <button className="square" disabled={pending} aria-label={en ? "Close" : "关闭"} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {panel === "account" ? (
        <>
          <h3>{en ? "Personal sign-in" : "本人登录"}</h3>
          <p>
            {en
              ? "Your drafts stay on this computer. Sign out everywhere to end all sessions."
              : "退出后，已保存的文稿仍会保留。选择退出全部设备会同时结束其他设备上的登录。"}
          </p>
          {error && (
            <p role="alert" className="warning">
              {en ? "Sign-out failed. Check your connection." : error}
            </p>
          )}
          <div className="actions">
            {error ? (
              <button className="outlineBtn" onClick={() => window.location.reload()}>
                {en ? "Check sign-in" : "检查登录状态"}
              </button>
            ) : (
              <>
                <button className="primary" onClick={() => leave(false)} disabled={pending}>
                  {en ? "Sign out" : "退出当前设备"}
                </button>
                <button className="secondary" onClick={() => leave(true)} disabled={pending}>
                  {en ? "Sign out everywhere" : "退出全部设备"}
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <h3>{en ? "AI writing" : "AI 写作"}</h3>
          <p>
            {en
              ? "Use API Key in the header to choose a provider. The editor and built-in templates are in Chinese."
              : "点击顶部的 API Key，选择服务商。生成前请核对发送内容和费用。"}
          </p>
          <h3>{en ? "Resume writing" : "继续上次工作"}</h3>
          <p>
            {en
              ? "Resume your last draft here. Press Ctrl or Cmd + K to search titles."
              : "首页展示最近打开的位置。按 Ctrl 或 ⌘ 加 K 搜索文稿标题。"}
          </p>
          <h3>{en ? "Review your work" : "找到需要处理的文稿"}</h3>
          <p>
            {en
              ? "Review shows outlines awaiting approval, drafts ready to write and interrupted jobs. The nine bars track chapters."
              : "「待处理」列出待确认的大纲、待生成的正文和需要重试或恢复的任务。九个色块按顺序对应九章。"}
          </p>
          <h3>{en ? "Edit and export" : "手改与导出"}</h3>
          <p>
            {en
              ? "Edit sections, save each chapter and export to Word once all nine chapters are ready."
              : "在正文里直接修改小节，然后保存本章。九章齐全即可导出当前保存稿，浏览和导出均不自动采纳。"}
          </p>
        </>
      )}
      <div className="note">
        <OfflineNote />
      </div>
    </dialog>
  );
}
