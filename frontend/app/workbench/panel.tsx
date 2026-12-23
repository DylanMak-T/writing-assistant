import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { errorText, logout } from "@/lib/api";
import { OfflineNote } from "@/components/brand";

export type Panel = "account" | "help";
export function WorkbenchPanel({ panel, close }: { panel: Panel; close: () => void }) {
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
  const title = panel === "help" ? "使用帮助" : "个人账号";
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
        <button className="square" disabled={pending} aria-label="关闭" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {panel === "account" ? (
        <>
          <h3>本人登录</h3>
          <p>退出后，已保存的文稿仍会保留。选择退出全部设备会同时结束其他设备上的登录。</p>
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
          <div className="actions">
            {error ? (
              <button className="outlineBtn" onClick={() => window.location.reload()}>
                检查登录状态
              </button>
            ) : (
              <>
                <button className="primary" onClick={() => leave(false)} disabled={pending}>
                  退出当前设备
                </button>
                <button className="secondary" onClick={() => leave(true)} disabled={pending}>
                  退出全部设备
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <h3>继续上次工作</h3>
          <p>
            首页展示最近打开的位置。大纲换版后，以最新进度为准。你也可以在右上角搜索文稿标题，或按住 Ctrl 或 ⌘
            再按 K。
          </p>
          <h3>找到需要处理的文稿</h3>
          <p>「待处理」列出待确认的大纲、待生成的正文和需要重试或恢复的任务。九个色块按顺序对应九章。</p>
          <h3>手改与导出</h3>
          <p>在正文里直接修改小节，然后保存本章。九章齐全即可导出当前保存稿，浏览和导出均不自动采纳。</p>
        </>
      )}
      <div className="note">
        <OfflineNote />
      </div>
    </dialog>
  );
}
