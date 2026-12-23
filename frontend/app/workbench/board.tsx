import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  CircleHelp,
  FileText,
  LayoutGrid,
  Library,
  Menu,
  Plus,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import { Brand, OfflineNote } from "@/components/brand";
import { reportUrl, validPosition, type Dashboard, type Report, type Filter } from "@/lib/reports";
import { Catalog } from "./catalog";
import { Highlights, Welcome } from "./highlights";
import { WorkbenchPanel, type Panel } from "./panel";
import "./workbench.css";

export function Board({ data }: { data: Dashboard }) {
  const router = useRouter();
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLElement>(null);
  const [navigation, setNavigation] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [panel, setPanel] = useState<Panel | null>(null);
  function closeMenu() {
    if (navigation) {
      setNavigation(false);
      requestAnimationFrame(() => menu.current?.focus());
    }
  }
  function show(next: Panel) {
    setNavigation(false);
    setPanel(next);
  }
  function open(report: Report) {
    router.push(reportUrl(report));
  }
  function reset() {
    setQuery("");
    setFilter("all");
    closeMenu();
  }
  useEffect(() => {
    const breakpoint = matchMedia("(min-width: 1041px)");
    function dismiss() {
      if (breakpoint.matches) setNavigation(false);
    }
    if (navigation) rail.current?.querySelector<HTMLButtonElement>("[aria-current]")?.focus();
    function shortcut(event: KeyboardEvent) {
      if (panel) return;
      if (event.key === "Escape" && navigation) {
        setNavigation(false);
        requestAnimationFrame(() => menu.current?.focus());
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setNavigation(false);
        requestAnimationFrame(() => search.current?.select());
      }
    }
    breakpoint.addEventListener("change", dismiss);
    window.addEventListener("keydown", shortcut);
    return () => {
      breakpoint.removeEventListener("change", dismiss);
      window.removeEventListener("keydown", shortcut);
    };
  }, [navigation, panel]);

  return (
    <div id="screen" className={navigation ? "navOpen" : ""}>
      <button id="shade" tabIndex={-1} aria-label="收起菜单" onClick={closeMenu} />
      <aside ref={rail} id="rail" aria-label="工作台导航">
        <Brand />
        <button className="outlineBtn" id="railNew" onClick={() => router.push("/reports/new")}>
          <Plus size={17} />
          新建文稿
        </button>
        <nav aria-label="主导航">
          <button
            className="navbtn active"
            aria-current="page"
            onClick={() => {
              reset();
              window.scrollTo(0, 0);
            }}
          >
            <LayoutGrid />
            工作台
          </button>
          <button className="navbtn" disabled>
            <Library />
            知识库<small>未开放</small>
          </button>
          <button className="navbtn" disabled>
            <Users />
            协作审阅<small>未开放</small>
          </button>
        </nav>
        {data.recent.length > 0 && (
          <section className="recent-list">
            <h2>最近打开</h2>
            {data.recent.slice(0, 3).map((r) => (
              <button
                className="recent"
                key={r.id}
                title={r.name}
                onClick={() => router.push(reportUrl(r, validPosition(r)))}
              >
                <FileText />
                <span className="cut">{r.name}</span>
              </button>
            ))}
          </section>
        )}
        <div className="railfoot">
          <button className="navbtn" onClick={() => show("help")}>
            <CircleHelp />
            使用帮助
          </button>
          <button className="profile" onClick={() => show("account")}>
            <span className="avatar">
              <UserRound size={19} />
            </span>
            <span className="user">
              个人账号<small>本人登录</small>
            </span>
            <ChevronDown />
          </button>
        </div>
      </aside>
      <main inert={navigation}>
        <div className="top spread">
          <div className="row">
            <button
              id="openNav"
              className="square"
              aria-label="打开菜单"
              aria-controls="rail"
              aria-expanded={navigation}
              onClick={() => setNavigation(true)}
            >
              <Menu size={19} />
            </button>
            <div className="heading">
              <h1>写作工作台</h1>
              <OfflineNote />
            </div>
          </div>
          <div className="row tools">
            <label className="search">
              <Search />
              <input
                ref={search}
                type="search"
                placeholder="搜索文稿标题"
                aria-label="搜索文稿标题"
                autoComplete="off"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFilter("all");
                }}
              />
              <kbd>⌘ K</kbd>
            </label>
            <button id="create" className="outlineBtn" onClick={() => router.push("/reports/new")}>
              <Plus size={17} />
              新建文稿
            </button>
          </div>
        </div>
        {!data.reports.length ? (
          <Welcome create={() => router.push("/reports/new")} />
        ) : (
          <>
            {!query.trim() && (
              <Highlights
                data={data}
                resume={() => router.push(reportUrl(data.featured, data.last))}
                open={open}
                showPending={() => {
                  setFilter("pending");
                  document.getElementById("catalog")?.scrollIntoView();
                }}
              />
            )}
            <Catalog
              reports={data.reports}
              now={data.now}
              query={query}
              filter={filter}
              select={setFilter}
              open={open}
              reset={reset}
            />
          </>
        )}
      </main>
      {panel && <WorkbenchPanel panel={panel} close={() => setPanel(null)} />}
    </div>
  );
}
