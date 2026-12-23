import { useEnglish } from "@/components/language";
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

export function Welcome({ create, connected }: { create: () => void; connected?: boolean }) {
  const en = useEnglish();
  return (
    <section className="hero welcome">
      <div className="landscape" aria-hidden="true" />
      <div className="pencil">
        <FilePlus2 />
        {en ? "Your first draft" : "第一份文稿"}
      </div>
      <h2>{en ? "Write an article or report" : "开始写文章或报告"}</h2>
      <p className="step">
        {connected
          ? en
            ? "Describe your topic, review the outline, then generate the draft."
            : "写下主题，核对 AI 大纲后生成九章正文。"
          : en
            ? "Add an API key for AI writing or try a free offline template."
            : "填写 API Key 启用 AI 写作，或直接试用离线模板。"}
      </p>
      <button className="primary" onClick={create}>
        <Plus />
        {en ? "New draft" : "新建文稿"}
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
  const en = useEnglish();
  const { featured, last, reports, title, now } = data;
  const pending = reports
    .filter((r) => describe(r).task)
    .sort((a, b) => Number(describe(b).kind === "retry") - Number(describe(a).kind === "retry"));
  const info = describe(featured, en);
  const caption =
    last?.page === "chapter"
      ? en
        ? "Continue writing"
        : "继续编辑"
      : last?.page === "preview"
        ? en
          ? "Continue reading"
          : "继续预览"
        : last?.page === "outline"
          ? en
            ? "View outline"
            : "查看大纲"
          : info.action;
  return (
    <div className="lead">
      <section className="hero">
        <div className="landscape" aria-hidden="true" />
        <div className="pencil">
          <History />
          {last ? (en ? "Last opened" : "上次打开") : en ? "Last updated" : "最近更新"}
          <time dateTime={last?.updated_at ?? featured.updated_at}>
            {elapsed(last?.updated_at ?? featured.updated_at, now, en)}
          </time>
        </div>
        <h2 title={featured.name}>{featured.name}</h2>
        <p className="step">
          <BookOpen />
          <span>
            {destination(featured, last, en)}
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
          {en ? "To review" : "待我处理"} <span className="num">{pending.length}</span>
          {pending.length > 2 && <button onClick={showPending}>{en ? "View all" : "查看全部"}</button>}
        </h2>
        <div id="queue">
          {pending.slice(0, 2).map((report) => {
            const { kind, task } = describe(report, en);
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
              {en ? "All caught up" : "暂时没有待处理的文稿"}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
