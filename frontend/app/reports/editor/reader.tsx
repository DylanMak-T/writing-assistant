"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ApiError, errorText } from "@/lib/api";
import { getReport, type DocumentData } from "@/lib/document";
import { getChapters, type Manuscript } from "@/lib/chapters";
import { validPosition } from "@/lib/reports";
import { Access, Opening } from "../shared";
import { Editor } from "./editor";
import "./editor.css";

type RequestProps = { rid: string; initial?: number; preview?: boolean };
export function Reader(props: RequestProps) {
  return <Access>{(trial) => <Load {...props} trial={trial} />}</Access>;
}
function Load({ rid, initial, preview = false, trial }: RequestProps & { trial: string | null }) {
  const [snapshot, setSnapshot] = useState<{ report: DocumentData; book: Manuscript }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    Promise.all([getReport(rid, signal), getChapters(rid, signal)])
      .then(([report, book]) => {
        if (signal.aborted) return;
        if (report.id !== rid || report.version !== book.version || (book.job && book.job.report_id !== rid))
          throw new ApiError(409, "大纲版本已变化，请重新读取。");
        setSnapshot({ report, book });
      })
      .catch((err) => {
        if (!signal.aborted) setError(errorText(err));
      });
    return () => ctrl.abort();
  }, [rid]);
  if (!snapshot) return <Opening error={error} />;
  const { report, book } = snapshot;
  if (!report.tree || report.state !== "confirmed" || !book.chapters.length || !book.progress)
    return (
      <main className="grid min-h-dvh place-items-center text-center">
        <section>
          <h1>正文尚未生成</h1>
          <p className="my-5 text-slate-600">请先核对文稿大纲，再主动生成九章正文。</p>
          <Link className="primary" href={"/reports/" + rid + "/outline"}>
            查看大纲
          </Link>
        </section>
      </main>
    );
  const position = validPosition(report);
  const start =
    initial ??
    (position?.page === "chapter" ? position.chapter : null) ??
    book.chapters.find((c) => c.state === "failed")?.number ??
    book.progress.current ??
    1;
  return <Editor report={report} initialBook={book} start={start} preview={preview} trial={trial} />;
}
