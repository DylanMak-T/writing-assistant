"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { ApiError, errorText, session } from "@/lib/api";
import { ModelContext } from "@/components/model";
import type { Connection } from "@/lib/api";
import { savePosition, type Models } from "@/lib/document";

export function useUnsaved(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [enabled]);
}

export function usePosition(
  id: string | undefined,
  version: number | undefined,
  page: Models["Position"]["page"],
  chapter: number | null = null,
) {
  const [error, setError] = useState("");
  useEffect(() => {
    if (!id || version === undefined) return;
    let live = true;
    const start = setTimeout(() => {
      savePosition(id, { version, page, chapter })
        .then(() => {
          if (live) setError("");
        })
        .catch(() => {
          if (live) setError("续写位置未同步，请核对登录状态和大纲版本。");
        });
    }, 0);
    return () => {
      live = false;
      clearTimeout(start);
    };
  }, [id, version, page, chapter]);
  return error;
}

export function Access({ children }: { children: (trial: string | null) => React.ReactNode }) {
  const [user, setUser] = useState<{ trial: string | null; connection: Connection | null } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    session(ctrl.signal)
      .then((info) => {
        if (ctrl.signal.aborted) return;
        if (!info.authenticated) return window.location.replace("/login");
        setUser({
          connection: info.connection ?? null,
          trial: window.location.origin === "http://127.0.0.1:3101" ? (info.trial_report_id ?? null) : null,
        });
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(errorText(err));
      });
    return () => ctrl.abort();
  }, []);
  return user ? (
    <ModelContext.Provider value={user.connection}>{children(user.trial)}</ModelContext.Provider>
  ) : (
    <Opening error={error} />
  );
}

export function Opening({ error }: { error?: string }) {
  return (
    <main className="grid min-h-dvh place-items-center">
      <section className="max-w-md p-6 text-center">
        <span className="mark mx-auto" />
        <p className="my-5 text-slate-600" role="status">
          {error || "正在读取文稿…"}
        </p>
        {error && (
          <div className="flex justify-center gap-3">
            <Link href="/" className="outlineBtn">
              返回工作台
            </Link>
            <button className="primary" onClick={() => window.location.reload()}>
              重新读取
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

export function Message({ error, notice }: { error?: string; notice?: string }) {
  if (!error && !notice) return null;
  return (
    <div className={error ? "notice problem" : "notice"} role={error ? "alert" : "status"}>
      {error && <CircleAlert size={16} />}
      <span>
        {error || notice}
        {error?.includes("登录已失效") && (
          <>
            {" "}
            <a href="/login" target="_blank" rel="noopener" className="underline">
              另开登录页
            </a>
          </>
        )}
      </span>
    </div>
  );
}

export function failureText(err: unknown) {
  return err instanceof ApiError && err.status === 409
    ? errorText(err) + " 本页输入已保留，请另开页面核对最新版。"
    : errorText(err);
}

export type Confirmation = {
  title: string;
  message: string;
  action: string;
  run: () => void;
  testId?: string;
};

export function Confirm({ value, close }: { value: Confirmation; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="confirm-box"
      aria-labelledby="confirm-title"
      ref={ref}
      onCancel={(evt) => {
        evt.preventDefault();
        close();
      }}
    >
      <h2 id="confirm-title">{value.title}</h2>
      <p>{value.message}</p>
      <div className="flex flex-wrap justify-end gap-3">
        <button className="outlineBtn" onClick={close}>
          取消
        </button>
        <button
          className="primary"
          data-testid={value.testId}
          onClick={() => {
            close();
            value.run();
          }}
        >
          {value.action}
        </button>
      </div>
    </dialog>
  );
}

export function Back({ href = "/", label = "返回工作台" }: { href?: string; label?: string }) {
  return (
    <a className="report-back" href={href} aria-label={label} title={label}>
      <ArrowLeft size={20} />
      <span className="mark" />
    </a>
  );
}
