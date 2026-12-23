"use client";

import { useEnglish } from "@/components/language";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, KeyRound } from "lucide-react";
import { ApiError, errorText, login, session } from "@/lib/api";

export function LoginForm() {
  const en = useEnglish();
  const [status, setStatus] = useState<"checking" | "unavailable" | "ready" | "submitting">("checking");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    session(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.authenticated) return window.location.replace("/");
        setStatus("ready");
        setError("");
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setStatus("unavailable");
        setError(errorText(err));
      });
    return () => controller.abort();
  }, [attempt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (status !== "ready") return;
    const value = input.current?.value.trim();
    if (!value) {
      setError("请输入登录码。");
      input.current?.focus();
      return;
    }
    setError("");
    setStatus("submitting");
    try {
      await login(value);
      if (input.current) input.current.value = "";
      window.location.replace("/");
    } catch (err) {
      if (input.current) input.current.value = "";
      if (!(err instanceof ApiError) || err.status >= 500) {
        setStatus("unavailable");
        setError("暂时无法确认登录结果，请重新检查连接。");
        return;
      }
      setError([401, 422].includes(err.status) ? "登录码无效，请重新领取或核对后再试。" : errorText(err));
      setStatus("ready");
    }
  }

  return (
    <form onSubmit={submit} autoComplete="off">
      <label htmlFor="login-code" className="font-medium">
        {en ? "Sign-in code" : "本人登录码"}
      </label>
      <div className="login-field">
        <KeyRound size={18} aria-hidden="true" />
        <input
          id="login-code"
          type="password"
          maxLength={128}
          ref={input}
          autoComplete="off"
          placeholder={en ? "Paste your code" : "粘贴专属登录码"}
          disabled={status !== "ready"}
          aria-describedby="login-hint"
        />
      </div>
      <p role="alert" id="login-hint" className="text-sm text-red-700">
        {en && error
          ? status === "unavailable"
            ? "Cannot connect. Please try again."
            : "Please check your sign-in code."
          : error}
      </p>
      {status === "unavailable" ? (
        <button
          type="button"
          className="outlineBtn mt-4 w-full"
          onClick={() => {
            setStatus("checking");
            setAttempt((n) => n + 1);
          }}
        >
          {en ? "Reconnect" : "重新检查连接"}
        </button>
      ) : (
        <button type="submit" disabled={status !== "ready"} className="primary mt-4 w-full">
          {status === "checking" ? (
            en ? (
              "Connecting…"
            ) : (
              "正在连接…"
            )
          ) : status === "submitting" ? (
            en ? (
              "Signing in…"
            ) : (
              "正在登录…"
            )
          ) : (
            <>
              {en ? "Open workspace" : "进入工作台"} <ArrowRight size={17} />
            </>
          )}
        </button>
      )}
    </form>
  );
}
