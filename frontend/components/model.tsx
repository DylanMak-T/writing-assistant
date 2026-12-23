"use client";
import { createContext, useContext, useState, useRef, useEffect, type FormEvent } from "react";
import { KeyRound, X } from "lucide-react";
import { api, connectionSchema, type Connection } from "@/lib/api";
import { useEnglish } from "./language";

export const ModelContext = createContext<Connection | null>(null);
export const useModel = () => useContext(ModelContext);

export function consent(connection: Connection, scope: "outline" | "book" | "chapter" | "resume") {
  const fields =
    scope === "outline" ? "原始需求和校对后的写作要求" : "原始需求、写作要求和完整大纲，不含已写正文";
  const count =
    scope === "book" ? "九章最多 18 次" : scope === "resume" ? "每个未完成章节最多 2 次" : "最多 2 次";
  return `将发送给 ${connection.provider}（${connection.model}）的数据包括${fields}。服务商可能按用量收费，含失败重试${count}请求。`;
}

export function ModelButton({
  value,
  change,
}: {
  value: Connection | null;
  change: (v: Connection | null) => void;
}) {
  const en = useEnglish();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="model-button" data-active={!!value} onClick={() => setOpen(true)} type="button">
        <KeyRound size={16} />
        {value ? value.provider : "API Key"}
      </button>
      {open && <ModelDialog value={value} en={en} close={() => setOpen(false)} change={change} />}
    </>
  );
}

function ModelDialog({
  value,
  change,
  close,
  en,
}: {
  value: Connection | null;
  change: (v: Connection | null) => void;
  close: () => void;
  en: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [provider, select] = useState(value?.provider ?? "OpenAI");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    wait(true);
    fail("");
    try {
      if (event) {
        const key = input.current!.value.trim();
        input.current!.value = "";
        change(await api("/model/connection", connectionSchema, { method: "PUT", body: { provider, key } }));
      } else {
        const response = await fetch("/api/v1/model/connection", {
          method: "DELETE",
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error();
        change(null);
      }
      close();
    } catch {
      fail(
        en
          ? "Check the key format and your session, then try again."
          : "请检查密钥格式和登录状态，再试一次。",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      className="key-dialog"
      aria-labelledby="key-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 id="key-title">{en ? "AI writing" : "AI 写作设置"}</h2>
        <button onClick={close} type="button" disabled={busy} aria-label={en ? "Close" : "关闭"}>
          <X size={20} />
        </button>
      </div>
      <p>
        {value
          ? (en ? "Current model" : "当前模型") + " · " + value.model
          : en
            ? "Choose a provider to generate an outline and draft. You can also use the offline templates for free."
            : "选择服务商，用自己的 API Key 生成大纲和正文。也可以直接使用免费离线模板。"}
      </p>
      <form autoComplete="off" onSubmit={submit}>
        <label>
          {en ? "Provider and model" : "服务商和模型"}
          <select
            value={provider}
            disabled={busy}
            onChange={(e) => {
              select(e.target.value as Connection["provider"]);
              input.current!.value = "";
            }}
          >
            <option value="OpenAI">OpenAI · gpt-4.1-mini</option>
            <option value="DeepSeek">DeepSeek · deepseek-flash</option>
          </select>
        </label>
        <label>
          API Key
          <input
            ref={input}
            type="password"
            required
            minLength={12}
            maxLength={512}
            disabled={busy}
            spellCheck={false}
            autoComplete="off"
            placeholder={en ? "Paste your key" : "粘贴你的 API Key"}
          />
        </label>
        <p>
          {en
            ? "Kept in local server memory for up to one hour. Signing out or restarting clears it. Your provider checks the key on the first generation request. You confirm before any billable operation."
            : "仅保存在本机后端内存，1 小时后过期，退出登录或重启即清除。首次生成时验证密钥，调用前会请你确认发送内容和费用。"}
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-3 flex-wrap justify-end mt-5">
          {value && (
            <button type="button" className="outlineBtn" disabled={busy} onClick={() => void submit()}>
              {en ? "Remove key" : "清除密钥"}
            </button>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "…" : en ? "Use this key" : "启用 AI 写作"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
