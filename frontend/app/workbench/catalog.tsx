import { useEnglish } from "@/components/language";
import { useState } from "react";
import {
  ArrowDownWideNarrow,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  NotebookPen,
  FileText,
  LayoutGrid,
  List,
} from "lucide-react";
import {
  describe,
  elapsed,
  matchesFilter,
  sortReports,
  type Filter,
  type Report,
  type Sort,
} from "@/lib/reports";

function SymbolIcon({ name }: { name: string }) {
  const [kind, Icon] = /调查|分析|报告/.test(name)
    ? (["analysis", ChartColumn] as const)
    : /笔记|随笔|散步/.test(name)
      ? (["essay", NotebookPen] as const)
      : (["document", FileText] as const);
  return (
    <span className={"sym " + kind}>
      <Icon />
    </span>
  );
}

export function Progress({ report }: { report: Report }) {
  const en = useEnglish();
  const progress = report.chapter_progress;
  const segments = {
    completed: progress?.completed === 9 ? "green" : "full",
    failed: "red",
    running: "now",
    pending: "",
  };
  return (
    <span className="chapters">
      <span className="segments" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} className={segments[progress?.states[i] ?? "pending"]} />
        ))}
      </span>
      {progress?.completed ?? 0} / 9 {en ? "ch." : "章"}
    </span>
  );
}

function ReportItem({
  report,
  grid,
  now,
  open,
}: {
  report: Report;
  grid: boolean;
  now: number;
  open: () => void;
}) {
  const en = useEnglish();
  const info = describe(report, en);
  const icon = <SymbolIcon name={report.name} />;
  const pill = <span className={"pill " + info.kind}>{info.status}</span>;
  const progress = <Progress report={report} />;
  const time = (
    <time
      dateTime={report.updated_at}
      className="updated"
      title={new Date(report.updated_at).toLocaleString(en ? "en" : "zh-CN")}
    >
      {elapsed(report.updated_at, now, en)}
    </time>
  );
  const action = (
    <span className="cta">
      {info.action}
      <ChevronRight />
    </span>
  );
  return (
    <button onClick={open} className={grid ? "filecard" : "ruled item"} title={report.name}>
      {grid ? (
        <>
          <span className="spread">
            {icon}
            {pill}
          </span>
          <span className="cell">{report.name}</span>
          {time}
          <span className="spread pair">
            {progress}
            {action}
          </span>
        </>
      ) : (
        <>
          <span className="cell">
            {icon}
            <span className="cut">{report.name}</span>
          </span>
          {pill}
          {progress}
          {time}
          {action}
        </>
      )}
    </button>
  );
}

export function Catalog({
  reports,
  now,
  query,
  filter,
  select,
  open,
  reset,
}: {
  reports: Report[];
  now: number;
  query: string;
  filter: Filter;
  select: (tag: Filter) => void;
  open: (row: Report) => void;
  reset: () => void;
}) {
  const en = useEnglish();
  const tabs = en
    ? { all: "All", pending: "Review", editing: "Writing", done: "Done" }
    : { all: "全部文稿", pending: "待处理", editing: "编写中", done: "已完成" };
  const [grid, setGrid] = useState(false);
  const [sort, setSort] = useState<Sort>("recent");
  const matches = reports.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));
  const rows = sortReports(
    matches.filter((r) => matchesFilter(r, filter)),
    sort,
  );
  return (
    <section id="catalog" aria-label={en ? "My drafts" : "我的文稿"}>
      <div className="switchrow">
        <div className="tabs" role="group" aria-label={en ? "Filter drafts" : "文稿筛选"}>
          {(Object.keys(tabs) as Filter[]).map((tag) => (
            <button
              key={tag}
              className={filter === tag ? "tab active" : "tab"}
              aria-pressed={filter === tag}
              onClick={() => select(tag)}
            >
              {tabs[tag]}
              {tag === "all" && <span className="num">{matches.length}</span>}
            </button>
          ))}
        </div>
        <div className="filters">
          <label className="sortLabel">
            <ArrowDownWideNarrow />
            <select
              aria-label={en ? "Sort by" : "排序方式"}
              value={sort}
              onChange={(e) => setSort(e.currentTarget.value as Sort)}
            >
              <option value="recent">{en ? "Updated" : "最近更新"}</option>
              <option value="name">{en ? "Title" : "文稿标题"}</option>
              <option value="created">{en ? "Created" : "创建时间"}</option>
            </select>
            <span>
              <ChevronDown />
            </span>
          </label>
          <div className="views" role="group" aria-label={en ? "Change view" : "切换视图"}>
            <button
              aria-label={en ? "List view" : "列表视图"}
              aria-pressed={!grid}
              onClick={() => setGrid(false)}
            >
              <List />
            </button>
            <button
              aria-label={en ? "Grid view" : "卡片视图"}
              aria-pressed={grid}
              onClick={() => setGrid(true)}
            >
              <LayoutGrid />
            </button>
          </div>
        </div>
      </div>
      <p className="sr-only" role="status">
        {en ? rows.length + " drafts" : "共 " + rows.length + " 份文稿"}
      </p>
      {rows.length ? (
        <div className={grid ? "cardGrid" : "sheet"}>
          {!grid && (
            <div className="ruled labels" aria-hidden="true">
              <span>{en ? "Title" : "文稿标题"}</span>
              <span>{en ? "Status" : "状态"}</span>
              <span>{en ? "Chapters" : "章节进度"}</span>
              <span>{en ? "Updated" : "最近更新"}</span>
              <span>{en ? "Action" : "操作"}</span>
            </div>
          )}
          {rows.map((report) => (
            <ReportItem key={report.id} report={report} now={now} grid={grid} open={() => open(report)} />
          ))}
        </div>
      ) : (
        <div id="empty">
          {query.trim()
            ? en
              ? "No matching drafts"
              : "没有找到匹配的文稿"
            : filter === "pending"
              ? en
                ? "All caught up"
                : "所有待办均已处理"
              : en
                ? "No drafts here"
                : "没有符合条件的文稿"}
          <button onClick={reset}>{en ? "Show all drafts" : "查看全部文稿"}</button>
        </div>
      )}
    </section>
  );
}
