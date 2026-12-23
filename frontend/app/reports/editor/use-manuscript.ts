import { useModel } from "@/components/model";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText, modelRequest, session } from "@/lib/api";
import { endpoint, type DocumentData, type Models } from "@/lib/document";
import {
  canTrial,
  chaptersSchema,
  exportWord,
  getChapters,
  jobSchema,
  running,
  type Chapter,
  type Manuscript,
} from "@/lib/chapters";
import { failureText } from "../shared";

export function useManuscript(report: DocumentData, initial: Manuscript) {
  const connection = useModel();
  const [book, setBook] = useState(initial);
  const [pendingJob, setPendingJob] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detached, setDetached] = useState(false);
  const lock = useRef(false);
  const base = endpoint(report.id);
  const jobId = pendingJob || (running(book.job) ? book.job!.id : undefined);
  const apply = useCallback(
    (data: Manuscript) => {
      if (
        data.version !== report.version ||
        !data.chapters.length ||
        data.job?.report_id !== report.id ||
        !data.progress
      )
        throw new ApiError(409, "大纲版本已变更，请重新打开报告。");
      setBook(data);
      setDetached(false);
    },
    [report.id, report.version],
  );
  const read = useCallback(
    async (signal?: AbortSignal) => {
      const data = await getChapters(report.id, signal);
      if (!signal?.aborted) apply(data);
      return data;
    },
    [apply, report.id],
  );

  useEffect(() => {
    if (!jobId) return;
    const ctrl = new AbortController();
    let timer: number,
      failures = 0;
    const signal = ctrl.signal;
    async function poll() {
      try {
        const status = await api(base + "/jobs/" + jobId, jobSchema, { signal });
        if (signal.aborted) return;
        const data = await read(signal);
        if (signal.aborted) return;
        failures = 0;
        if (!running(status) && !running(data.job)) {
          setPendingJob(undefined);
          setNotice(data.job?.state === "completed" ? "九章正文已生成，可核对并导出。" : "");
          return;
        }
      } catch (err) {
        if (signal.aborted) return;
        failures++;
        if (err instanceof ApiError && [401, 403, 404, 409].includes(err.status)) {
          setError(errorText(err));
          setDetached(true);
          return;
        }
        setDetached(true);
      }
      timer = window.setTimeout(poll, document.hidden ? 6500 : Math.min(1000 * 2 ** failures, 15000));
    }
    timer = window.setTimeout(poll, 500);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [jobId, base, read]);

  const clear = () => {
    setError("");
    setNotice("");
  };
  async function run(operation: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    clear();
    try {
      await operation();
      return true;
    } catch (err) {
      setError(failureText(err));
      if (!(err instanceof ApiError) || err.status === 409 || err.status >= 500 || err.status === 0) {
        try {
          await read();
        } catch {
          setDetached(true);
        }
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const save = (c: Chapter, texts: string[]) =>
    run(async () => {
      const body: Models["SaveChapter"] = { version: book.version, revision: c.revision, texts };
      const data = await api(base + "/chapters/" + c.number, chaptersSchema, { method: "PUT", body });
      apply(data);
      setNotice("第 " + c.number + " 章已保存 · 第 " + data.chapters[c.number - 1].revision + " 版");
    });
  const adopt = (c: Chapter, method: "next" | "confirm", done?: () => void) =>
    run(async () => {
      const body: Models["AdoptChapter"] = { version: book.version, revision: c.revision, method };
      apply(await api(base + "/chapters/" + c.number + "/adopt", chaptersSchema, { method: "POST", body }));
      setNotice("第 " + c.number + " 章已采纳。");
      done?.();
    });
  const start = (c?: Chapter, real = false) =>
    run(async () => {
      if (jobId) return;
      let route = base + "/chapters/resume";
      let body: Models["RetryChapter"] | Models["ChapterStart"] = {
        version: book.version,
        ...modelRequest(connection),
      };
      if (c) {
        route = base + "/chapters/" + c.number + "/retry";
        if (real) {
          const current = await session();
          if (
            !current.authenticated ||
            !canTrial(current.trial_report_id ?? null, report, c, window.location.origin)
          )
            throw new ApiError(403, "本次隔离验证已失效，请重新核对。");
        }
        body = {
          version: book.version,
          revision: c.revision,
          retries: c.retries,
          replace: c.revision > 0,
          approve: false,
          ...(real ? { mode: "real" as const, approve: true } : modelRequest(connection)),
        };
      }
      const next = await api(route, jobSchema, { method: "POST", body });
      if (next.report_id !== report.id || next.outline_version !== report.version)
        throw new ApiError(409, "任务版本不一致，请刷新核对。");
      setPendingJob(next.id);
      setNotice("任务已提交，正在读取进度。");
      await read();
    });
  const download = () => run(async () => setNotice("已请求下载 " + (await exportWord(report, book))));
  const refresh = () =>
    run(async () => {
      const data = await read();
      if (!running(data.job)) setPendingJob(undefined);
      setNotice("已读取当前进度。");
    });
  return {
    book,
    busy,
    error,
    notice,
    detached,
    active: !!jobId,
    save,
    adopt,
    start,
    refresh,
    download,
    clear,
  };
}
