import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FilePlus2,
  FileText,
  History,
  Plus,
} from "lucide-react";
import { describe, destination, elapsed, type Dashboard, type Report } from "@/lib/reports";

export function Welcome({ create }: { create: () => void }) {
  return (
    <section className="hero welcome">
      <div className="landscape" aria-hidden="true" />
      <div className="pencil">
        <FilePlus2 />
        第一份文稿
      </div>
      <h2>开始写文章或报告</h2>
      <p className="step">从一段写作需求开始，核对信息，再确认九章大纲。</p>
      <button className="primary" onClick={create}>
        <Plus />
        新建文稿
      </button>
    </section>
  );
}

export function Highlights({
  data,
  resume,
  open,
  showPending,
}: {
  data: Dashboard;
  resume: () => void;
  open: (r: Report) => void;
  showPending: () => void;
}) {
  const { featured, last, reports, title, now } = data;
  const pending = reports
    .filter((r) => describe(r).task)
    .sort((a, b) => Number(describe(b).kind === "retry") - Number(describe(a).kind === "retry"));
  const info = describe(featured);
  const caption =
    last?.page === "chapter"
      ? "继续编辑"
      : last?.page === "preview"
        ? "继续预览"
        : last?.page === "outline"
          ? "查看大纲"
          : info.action;
  return (
    <div className="lead">
      <section className="hero">
        <div className="landscape" aria-hidden="true" />
        <div className="pencil">
          <History />
          {last ? "上次打开" : "最近更新"}
          <time dateTime={last?.updated_at ?? featured.updated_at}>
            {elapsed(last?.updated_at ?? featured.updated_at, now)}
          </time>
        </div>
        <h2 title={featured.name}>{featured.name}</h2>
        <p className="step">
          <BookOpen />
          <span>
            {destination(featured, last)}
            {title ? "　" + title : ""}
          </span>
        </p>
        <button className="primary" onClick={resume}>
          {caption}
          <ArrowRight />
        </button>
      </section>
      <section className="tasks">
        <h2>
          待我处理 <span className="num">{pending.length}</span>
          {pending.length > 2 && <button onClick={showPending}>查看全部</button>}
        </h2>
        <div id="queue">
          {pending.slice(0, 2).map((report) => {
            const { kind, task } = describe(report);
            return (
              <button
                className="task"
                key={report.id}
                data-kind={kind}
                onClick={() => open(report)}
                title={report.name}
              >
                <span className="taskIcon">{kind === "retry" ? <CircleAlert /> : <FileText />}</span>
                <span>
                  <strong className="cut">{report.name}</strong>
                  <small>{task}</small>
                </span>
                <ChevronRight className="go" />
              </button>
            );
          })}
          {!pending.length && (
            <div className="nothing">
              <CircleCheck />
              暂时没有待处理的文稿
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
