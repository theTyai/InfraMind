import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, List, Menu, PanelBottom, Play, Search } from "lucide-react";
import { HLD_SECTIONS, VIEW_LEVELS, toOpenApi } from "@systemwright/engine";
import { useWorkspace } from "./WorkspaceContext";
import { ORDER, PAGES } from "./pages";
import { Explorer } from "./Explorer";
import { Inspector } from "./Inspector";
import { Actions, ProjectHead } from "./shell/TitleBar";
import { Navigator } from "./shell/Navigator";
import { Breadcrumbs, TabStrip } from "./shell/TabStrip";
import { BottomPanel } from "./shell/BottomPanel";
import { StatusBar } from "./shell/StatusBar";
import { PaperSource } from "./documents/paper";
import { Logo } from "../components/common";
import { IconButton, Segmented } from "../components/ui";
import { AnimatePresence, m, SPRING } from "../components/Motion";
import { useCommandPalette, useCommands } from "../components/CommandPalette";
import { useAuth, useToast } from "../context/AppContext";
import { useMedia } from "../lib/motion";
import { cx } from "../lib/format";
import { downloadText, fileSlug } from "../lib/download";

/** Drag handle for panel resizing. Arrow keys work too. Reports pixels moved since the start. */
function Resizer({ vertical, label, value, onStart, onDelta }) {
  const [dragging, setDragging] = useState(false);
  const at = e => (vertical ? e.clientY : e.clientX);
  const start = e => {
    e.preventDefault();
    const origin = at(e);
    onStart();
    setDragging(true);
    const move = ev => onDelta(at(ev) - origin);
    const up = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keys = vertical ? { ArrowUp: -24, ArrowDown: 24 } : { ArrowLeft: -24, ArrowRight: 24 };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? "horizontal" : "vertical"}
      aria-valuenow={Math.round(value)}
      className={cx("resizer", vertical && "across", dragging && "dragging")}
      onPointerDown={start}
      onKeyDown={e => {
        if (!keys[e.key]) return;
        e.preventDefault();
        onStart();
        onDelta(keys[e.key]);
      }}
    />
  );
}

const between = (low, high, n) => Math.max(low, Math.min(high, n));

export function WorkspaceShell({ children, flush, banner }) {
  const w = useWorkspace();
  const { panels, setPanels, toggleExplorer, report, page } = w;
  const { user } = useAuth();
  const toast = useToast();
  const palette = useCommandPalette();
  const narrow = useMedia("(max-width: 900px)");
  const from = useRef(0);

  // Keyboard: Ctrl+B pages, Ctrl+J panel, Alt+1..9 pages, Alt+W closes a tab, Alt+, and Alt+. move between tabs, Escape closes the details.
  const latest = useRef(w);
  latest.current = w;
  useEffect(() => {
    const h = e => {
      const { toggleExplorer, toggleBottom, go, docs, openDoc, closeDoc, selection, select } = latest.current;
      const t = e.target;
      const typing = /input|textarea|select/i.test(t.tagName) || t.isContentEditable;
      const key = e.key.toLowerCase();
      const done = act => {
        e.preventDefault();
        act();
      };
      if ((e.metaKey || e.ctrlKey) && key === "b" && !typing) return done(toggleExplorer);
      if ((e.metaKey || e.ctrlKey) && key === "j") return done(() => toggleBottom());
      if (typing) return;
      const i = docs.findIndex(d => d.current);
      if (e.altKey && /^[1-9]$/.test(e.key)) done(() => go(PAGES[ORDER[Number(e.key) - 1]].ws, PAGES[ORDER[Number(e.key) - 1]].sub));
      else if (e.altKey && key === "w" && docs.length > 1) done(() => closeDoc(docs[i].key));
      else if (e.altKey && (key === "," || key === ".")) done(() => openDoc(docs[(i + (key === "." ? 1 : -1) + docs.length) % docs.length]));
      else if (e.key === "Escape" && selection && !e.defaultPrevented) select(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const exportOpenApi = () => {
    downloadText(JSON.stringify(toOpenApi(w.blueprint), null, 2), `${fileSlug(w.blueprint.project.name)}.openapi.json`, "application/json");
    toast("success", "API spec downloaded");
  };

  const commands = useMemo(() => {
    const cmds = [
      ...ORDER.map((id, i) => {
        const P = PAGES[id];
        return { id: `ws:${id}`, title: `Open ${P.label}`, group: "Pages", icon: <P.icon />, shortcut: i < 9 ? `Alt ${i + 1}` : undefined, keywords: P.about, run: () => w.go(P.ws, P.sub) };
      }),
      ...HLD_SECTIONS.map(s => ({ id: `hld:${s.id}`, title: `High-level design: ${s.title}`, group: "Pages", icon: <PAGES.hld.icon />, keywords: `high-level design ${s.about}`, run: () => w.go("hld", s.id) })),
      ...VIEW_LEVELS.map(l => ({ id: `map:${l.id}`, title: `System map: ${l.label}`, group: "Pages", icon: <PAGES.topology.icon />, keywords: l.about, run: () => w.go("architecture", "topology", { level: l.id }) })),
      {
        id: "ws:compile",
        title: "Run checks",
        group: "Actions",
        icon: <Play />,
        keywords: "validate compiler verify problems",
        run: () => {
          setPanels({ bottom: "output" });
          toast("info", "Checks finished", `${report.counts.passed} of ${report.counts.evaluated} checks pass.`);
        }
      },
      { id: "ws:explorer", title: "Show or hide the side panel", group: "Actions", icon: <List />, shortcut: "Ctrl B", run: toggleExplorer },
      { id: "ws:problems", title: "Show problems", group: "Actions", icon: <PanelBottom />, shortcut: "Ctrl J", run: () => setPanels({ bottom: "problems" }) },
      { id: "ws:openapi", title: "Download API spec (OpenAPI 3.1)", group: "Actions", icon: <Download />, keywords: "export", run: exportOpenApi }
    ];
    for (const n of w.graph.index.values()) {
      if (n.collection === "connections") continue;
      cmds.push({
        id: `a:${n.id}`,
        title: n.name,
        group: "In this blueprint",
        hint: n.collection === "modules" ? n.artifact.file.split("/").slice(-2).join("/") : n.id,
        keywords: `${n.type} ${n.id} ${n.collection === "modules" ? n.artifact.methods.map(x => x.name).join(" ") : ""}`,
        icon: <Eye />,
        run: () => w.select(n.id, { navigate: true })
      });
    }
    return cmds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.graph, w.go, w.select, report]);
  useCommands("workspace", commands);

  return (
    <div className="ws">
      <header className="title-bar">
        <IconButton label="Pages" shortcut="Ctrl B" active={panels.explorer} onClick={toggleExplorer}>
          <Menu />
        </IconButton>
        <Logo to={w.mode === "demo" && !user ? "/" : "/app"} compact />
        <ProjectHead />
        <button className="ws-search" onClick={palette.open} aria-label="Search this blueprint">
          <Search aria-hidden />
          <span className="hide-sm">Go to a page, item or function</span>
          <kbd className="kbd hide-sm">Ctrl K</kbd>
        </button>
        <Actions onExport={exportOpenApi} />
      </header>
      <h1 className="sr-only">{PAGES[page].label}</h1>
      <div className="ws-body">
        <AnimatePresence initial={false}>
          {panels.explorer && narrow && <m.div key="shade" className="side-shade" onClick={toggleExplorer} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />}
          {panels.explorer && (
            <m.aside
              key="left"
              className="ws-side left"
              style={{ width: panels.explorerW }}
              aria-label="Pages and items"
              initial={{ x: -28, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -28, opacity: 0, transition: { duration: 0.12 } }}
              transition={SPRING.panel}
            >
              <div className="side-switch">
                <Segmented
                  label="Show"
                  value={panels.side}
                  onChange={side => setPanels({ side })}
                  options={[
                    { id: "pages", label: "Pages" },
                    { id: "items", label: "Items" }
                  ]}
                />
              </div>
              {panels.side === "items" ? <Explorer /> : <Navigator onOpened={narrow ? toggleExplorer : undefined} />}
            </m.aside>
          )}
        </AnimatePresence>
        {panels.explorer && !narrow && (
          <Resizer label="Width of the side panel" value={panels.explorerW} onStart={() => (from.current = panels.explorerW)} onDelta={d => setPanels({ explorerW: between(200, 460, from.current + d) })} />
        )}
        <div className="ws-column">
          <TabStrip />
          <Breadcrumbs />
          {banner}
          <main className={cx("ws-main", flush && "flush")} id="main">
            {w.asSource && w.paper && <PaperSource paper={w.paper} />}
            <div key={page} className="ws-enter" hidden={Boolean(w.asSource && w.paper)}>
              {children}
            </div>
          </main>
          {panels.bottom && (
            <>
              <Resizer vertical label="Height of the panel" value={panels.bottomH} onStart={() => (from.current = panels.bottomH)} onDelta={d => setPanels({ bottomH: between(110, 520, from.current - d) })} />
              <div className="bottom-place" style={{ height: panels.bottomH }}>
                <BottomPanel />
              </div>
            </>
          )}
        </div>
        {w.detailsOpen && (
          <>
            <Resizer label="Width of the details" value={panels.inspectorW} onStart={() => (from.current = panels.inspectorW)} onDelta={d => setPanels({ inspectorW: between(280, 560, from.current - d) })} />
            <aside className="ws-side right" style={{ width: panels.inspectorW }} aria-label="Details">
              <Inspector />
            </aside>
          </>
        )}
      </div>
      <StatusBar />
    </div>
  );
}
