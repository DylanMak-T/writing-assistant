"use client";

import { useEnglish } from "@/components/language";
import { useEffect, useState } from "react";
import { ApiError, errorText } from "@/lib/api";
import { isRunning, loadDashboard, type Dashboard } from "@/lib/reports";
import { Brand, OfflineNote } from "@/components/brand";
import { Board } from "./workbench/board";

export default function Home() {
  const en = useEnglish();
  const [state, setState] = useState<{ data?: Dashboard; error?: string }>({});
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: number | undefined;
    function stop() {
      controller?.abort();
      window.clearTimeout(timer);
    }
    async function refresh() {
      stop();
      const next = new AbortController();
      controller = next;
      try {
        const data = await loadDashboard(next.signal);
        if (next.signal.aborted) return;
        setState({ data });
        timer = window.setTimeout(refresh, data.reports.some(isRunning) ? 3000 : 60000);
      } catch (err) {
        if (next.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          setState({});
          window.location.replace("/login");
          return;
        }
        setState({ error: errorText(err) });
      }
    }
    function visibility() {
      if (document.hidden) stop();
      else void refresh();
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", refresh);
    window.addEventListener("pageshow", restore);
    void refresh();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pageshow", restore);
    };
  }, [revision]);
  if (state.data) return <Board data={state.data} refresh={() => refresh((n) => n + 1)} />;
  return (
    <main className="grid min-h-dvh place-items-center">
      <section className="text-center">
        <Brand />
        <p role="status" className="mb-4 text-slate-600">
          {state.error
            ? en
              ? "Unable to load the workspace."
              : state.error
            : en
              ? "Opening workspace…"
              : "正在读取写作工作台…"}
        </p>
        {state.error && (
          <button className="outlineBtn" onClick={() => window.location.reload()}>
            {en ? "Reload" : "重新读取"}
          </button>
        )}
        <div className="mt-5">
          <OfflineNote />
        </div>
      </section>
    </main>
  );
}
