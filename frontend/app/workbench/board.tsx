import { useEnglish } from "@/components/language";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, CircleHelp, FileText, LayoutGrid, Menu, Plus, Search, UserRound } from "lucide-react";
import { LanguageSwitch } from "@/components/language";
import { ModelButton } from "@/components/model";
import { Brand } from "@/components/brand";
import { reportUrl, validPosition, type Dashboard, type Report, type Filter } from "@/lib/reports";
import { Catalog } from "./catalog";
import { Highlights, Welcome } from "./highlights";
import { WorkbenchPanel, type Panel } from "./panel";
import "./workbench.css";

export function Board({ data, refresh }: { data: Dashboard; refresh: () => void }) {
  const en = useEnglish();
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
      <button id="shade" tabIndex={-1} aria-label={en ? "Close menu" : "收起菜单"} onClick={closeMenu} />
      <aside ref={rail} id="rail" aria-label={en ? "Workspace navigation" : "工作台导航"}>
        <Brand />
        <button className="outlineBtn" id="railNew" onClick={() => router.push("/reports/new")}>
          <Plus size={17} />
          {en ? "New draft" : "新建文稿"}
        </button>
        <nav aria-label={en ? "Navigation" : "主导航"}>
          <button
            className="navbtn active"
            aria-current="page"
            onClick={() => {
              reset();
              window.scrollTo(0, 0);
            }}
          >
            <LayoutGrid />
            {en ? "Workspace" : "工作台"}
          </button>
        </nav>
        {data.recent.length > 0 && (
          <section className="recent-list">
            <h2>{en ? "Recent" : "最近打开"}</h2>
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
          <p className="model-status">
            {data.connection ? data.connection.model : en ? "Offline templates" : "离线模板"}
          </p>
          <button className="navbtn" onClick={() => show("help")}>
            <CircleHelp />
            {en ? "Help" : "使用帮助"}
          </button>
          <button className="profile" onClick={() => show("account")}>
            <span className="avatar">
              <UserRound size={19} />
            </span>
            <span className="user">
              {en ? "Account" : "个人账号"}
              <small>{en ? "Personal" : "本人登录"}</small>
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
              aria-label={en ? "Open menu" : "打开菜单"}
              aria-controls="rail"
              aria-expanded={navigation}
              onClick={() => setNavigation(true)}
            >
              <Menu size={19} />
            </button>
            <div className="heading">
              <h1>{en ? "Workspace" : "写作工作台"}</h1>
            </div>
          </div>
          <div className="model-tools">
            <ModelButton value={data.connection ?? null} change={refresh} />
            <LanguageSwitch />
          </div>
          <div className="row tools">
            <label className="search">
              <Search />
              <input
                ref={search}
                type="search"
                placeholder={en ? "Search drafts" : "搜索文稿标题"}
                aria-label={en ? "Search drafts" : "搜索文稿标题"}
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
              {en ? "New draft" : "新建文稿"}
            </button>
          </div>
        </div>
        {!data.reports.length ? (
          <Welcome connected={!!data.connection} create={() => router.push("/reports/new")} />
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
