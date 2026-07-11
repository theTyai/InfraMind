import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LayoutGrid, Network, GitCompare, ShieldCheck, Package, PanelLeft, PanelRight, PanelBottom, Search, ChevronDown, History,
  XCircle, AlertTriangle, Info, X, Eye, Copy, Download, Database, Braces, Workflow, Play, Sun, Moon, LayoutTemplate, ArrowLeft, Check
} from "lucide-react";
import { toOpenApi } from "@inframind/engine";
import { useWorkspace, type WorkspaceId } from "./WorkspaceContext";
import { Explorer } from "./Explorer";
import { Inspector } from "./Inspector";
import { Logo, CompilerBadge } from "../components/common";
import { Badge, Button, Dropdown, IconButton, Segmented, type MenuEntry } from "../components/ui";
import { useCommandPalette, useCommands, type Command } from "../components/CommandPalette";
import { useAuth, useTheme, useToast } from "../context/AppContext";
import { Projects, type RevisionView } from "../lib/api";
import { cx, timeAgo } from "../lib/format";
import { downloadText, fileSlug } from "../lib/download";

export const WS_META: Record<WorkspaceId, { label: string; icon: typeof Network; key: string }> = {
  overview: { label: "Overview", icon: LayoutGrid, key: "1" },
  architecture: { label: "Architecture", icon: Network, key: "2" },
  impact: { label: "Change Impact", icon: GitCompare, key: "3" },
  validate: { label: "Validate", icon: ShieldCheck, key: "4" },
  build: { label: "Build & History", icon: Package, key: "5" }
};

/** Drag handle for panel resizing; reports pixel deltas from the drag start. */
function Resizer({ axis, onDelta, onDone }: { axis: "x" | "y"; onDelta: (d: number) => void; onDone?: () => void }) {
  const [dragging, setDragging] = useState(false);
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const origin = axis === "x" ? e.clientX : e.clientY;
    setDragging(true);
    const move = (ev: PointerEvent) => onDelta((axis === "x" ? ev.clientX : ev.clientY) - origin);
    const up = () => { setDragging(false); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); onDone?.(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div role="separator" aria-orientation={axis === "x" ? "vertical" : "horizontal"} className={cx(axis === "x" ? "resize-x" : "resize-y", dragging && "dragging")} onPointerDown={start} />;
}

export function WorkspaceShell({ children, flush, banner }: { children: ReactNode; flush?: boolean; banner?: ReactNode }) {
  const w = useWorkspace();
  const { panels, setPanels, togglePanel, report } = w;
  const palette = useCommandPalette();
  const { theme, toggle } = useTheme();
  const toast = useToast();
  const base = useRef(panels);

  // Keyboard: Ctrl+B explorer, Ctrl+Alt+B inspector, Ctrl+J problems, Alt+1..5 workspaces.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/input|textarea|select/i.test(t.tagName) || t.isContentEditable) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "b") { e.preventDefault(); togglePanel(e.altKey ? "inspector" : "explorer"); }
      else if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); togglePanel("problems"); }
      else if (e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); w.go((Object.keys(WS_META) as WorkspaceId[])[Number(e.key) - 1]); }
      else if (e.key === "Escape" && w.selection) w.select(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [togglePanel, w]);

  const exportOpenApi = () => {
    downloadText(JSON.stringify(toOpenApi(w.blueprint), null, 2), `${fileSlug(w.blueprint.project.name)}.openapi.json`, "application/json");
    toast("success", "OpenAPI 3.1 exported");
  };

  const commands = useMemo<Command[]>(() => {
    const g = "Workspace";
    const cmds: Command[] = [
      ...(Object.keys(WS_META) as WorkspaceId[]).map(id => ({ id: `ws:${id}`, title: `Open ${WS_META[id].label}`, group: g, icon: (() => { const I = WS_META[id].icon; return <I />; })(), shortcut: `Alt ${WS_META[id].key}`, run: () => w.go(id) })),
      { id: "ws:topology", title: "Open architecture topology", group: g, icon: <Network />, run: () => w.go("architecture", "topology") },
      { id: "ws:db", title: "Open database schema", group: g, icon: <Database />, keywords: "collections er mongo", run: () => w.go("architecture", "database") },
      { id: "ws:api", title: "Open API explorer", group: g, icon: <Braces />, keywords: "endpoints routes", run: () => w.go("architecture", "api") },
      { id: "ws:wf", title: "Open workflow simulator", group: g, icon: <Workflow />, keywords: "state machine", run: () => w.go("architecture", "workflows") },
      { id: "ws:compile", title: "Run compiler", group: g, icon: <Play />, keywords: "validate check verify", run: () => { w.go("validate"); toast("info", "Compiler run", `${report.counts.passed}/${report.counts.evaluated} rules passed · health ${report.health}%`); } },
      { id: "ws:problems", title: "Toggle problems panel", group: g, icon: <PanelBottom />, shortcut: "Ctrl J", run: () => togglePanel("problems") },
      { id: "ws:explorer", title: "Toggle explorer", group: g, icon: <PanelLeft />, shortcut: "Ctrl B", run: () => togglePanel("explorer") },
      { id: "ws:inspector", title: "Toggle inspector", group: g, icon: <PanelRight />, run: () => togglePanel("inspector") },
      { id: "ws:openapi", title: "Export OpenAPI 3.1", group: g, icon: <Download />, run: exportOpenApi },
      { id: "ws:theme", title: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, group: "Preferences", icon: theme === "dark" ? <Sun /> : <Moon />, run: toggle }
    ];
    for (const n of w.graph.index.values()) {
      if (n.collection === "connections") continue;
      cmds.push({ id: `a:${n.id}`, title: n.collection === "endpoints" ? `${n.artifact.method} ${n.artifact.path}` : n.name, group: "Artifacts", hint: n.id, keywords: `${n.type} ${n.id}`, icon: <Eye />, run: () => w.select(n.id, { navigate: true }) });
    }
    return cmds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.graph, w.go, w.select, theme, report]);
  useCommands("workspace", commands);

  const errors = report.counts.errors, warnings = report.counts.warnings;

  return (
    <div className="ws">
      <TopBar onExport={exportOpenApi} />
      <div style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <MobileTabs />
        {banner}
        <div className="ws-body">
          <nav className="ws-rail" aria-label="Workspaces">
            {(Object.keys(WS_META) as WorkspaceId[]).map(id => {
              const M = WS_META[id];
              return (
                <IconButton key={id} label={`${M.label} (Alt+${M.key})`} className={cx("rail-btn", w.workspace === id && "active")} onClick={() => w.go(id)} aria-current={w.workspace === id ? "page" : undefined}>
                  <M.icon />
                  {id === "validate" && (errors > 0 || warnings > 0) && <span className={cx("rail-badge", errors === 0 && "warn")}>{errors || warnings}</span>}
                </IconButton>
              );
            })}
            <div className="rail-spacer" />
            <IconButton label="Search (Ctrl+K)" className="rail-btn" onClick={palette.open}><Search /></IconButton>
            <IconButton label="Toggle theme" className="rail-btn" onClick={toggle}>{theme === "dark" ? <Sun /> : <Moon />}</IconButton>
          </nav>
          {panels.explorer && <>
            <aside className="ws-side left" style={{ width: panels.explorerW }} aria-label="Explorer"><Explorer /></aside>
            <Resizer axis="x" onDelta={d => setPanels({ explorerW: Math.max(200, Math.min(480, base.current.explorerW + d)) })} onDone={() => (base.current = { ...base.current })} />
          </>}
          <div className="ws-center">
            <main className={cx("ws-main", flush && "flush")} id="main">{children}</main>
            {panels.problems && <>
              <Resizer axis="y" onDelta={d => setPanels({ problemsH: Math.max(100, Math.min(520, base.current.problemsH - d)) })} />
              <ProblemsPanel height={panels.problemsH} />
            </>}
          </div>
          {panels.inspector && <>
            <Resizer axis="x" onDelta={d => setPanels({ inspectorW: Math.max(260, Math.min(560, base.current.inspectorW - d)) })} />
            <aside className="ws-side right" style={{ width: panels.inspectorW }} aria-label="Inspector"><Inspector /></aside>
          </>}
        </div>
      </div>
      <StatusBar />
      <BaseSync base={base} />
    </div>
  );
}

/** Keep the drag baseline in sync with the persisted sizes between drags. */
function BaseSync({ base }: { base: React.MutableRefObject<any> }) {
  const { panels } = useWorkspace();
  const t = useRef<number>();
  useEffect(() => { window.clearTimeout(t.current); t.current = window.setTimeout(() => (base.current = panels), 0); }, [panels, base]);
  return null;
}

function MobileTabs() {
  const w = useWorkspace();
  return (
    <div className="ws-mobile-tabs" role="tablist">
      {(Object.keys(WS_META) as WorkspaceId[]).map(id => <button key={id} role="tab" aria-selected={w.workspace === id} className={cx(w.workspace === id && "active")} onClick={() => w.go(id)}>{WS_META[id].label}</button>)}
    </div>
  );
}

function TopBar({ onExport }: { onExport: () => void }) {
  const w = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const palette = useCommandPalette();
  const [name, setName] = useState(w.blueprint.project.name);
  const [revs, setRevs] = useState<RevisionView[] | null>(null);
  const projectName = w.mode === "project" ? w.project?.name || w.blueprint.project.name : w.blueprint.project.name;
  useEffect(() => setName(projectName), [projectName]);

  const saveName = async () => {
    const n = name.trim();
    if (!n || n === projectName || !w.setProjectName) { setName(projectName); return; }
    try { await w.setProjectName(n); toast("success", "Project renamed"); } catch (e: any) { toast("error", "Rename failed", e.message); setName(projectName); }
  };
  const useTemplate = async () => {
    if (!user) { nav(`/signup?next=${encodeURIComponent(location.pathname)}`); return; }
    try { const r = await Projects.fromTemplate(w.basePath.split("/")[2]); toast("success", "Project created", "This demo is now v1 of your own project."); nav(`/app/p/${r.project.id}`); }
    catch (e: any) { toast("error", "Could not create project", e.message); }
  };

  const versionItems: MenuEntry[] = revs
    ? [{ heading: "Revisions" }, ...revs.map(r => ({
        label: `v${r.version} · ${r.summary || r.source}`.slice(0, 60),
        icon: (w.viewingVersion ?? w.headVersion) === r.version ? <Check /> : <History />,
        shortcut: r.version === w.headVersion ? "head" : timeAgo(r.createdAt),
        onSelect: () => w.viewVersion(r.version === w.headVersion ? null : r.version)
      })), { separator: true }, { label: "Open history", icon: <History />, onSelect: () => w.go("build") }]
    : [{ heading: "Loading revisions…" }];

  return (
    <header className="ws-top">
      <div className="ws-top-left">
        <Logo to={user ? "/app" : "/"} compact />
        <IconButton label={w.mode === "demo" ? "Back" : "Back to projects"} size="sm" onClick={() => nav(w.mode === "demo" ? (user ? "/app/templates" : "/") : "/app/projects")}><ArrowLeft /></IconButton>
        <span className="ws-sep hide-sm">/</span>
        <span className="faint hide-sm" style={{ fontSize: 12 }}>{w.mode === "demo" ? "Live demo" : <Link to="/app/projects" className="faint">Projects</Link>}</span>
        <span className="ws-sep hide-sm">/</span>
        <input className="ws-name" aria-label="Project name" value={name} disabled={w.mode === "demo"} onChange={e => setName(e.target.value)} onBlur={saveName}
          onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setName(projectName); (e.target as HTMLInputElement).blur(); } }} size={Math.max(8, Math.min(32, name.length + 1))} />
        {w.mode === "demo"
          ? <Badge tone="violet">Demo · read-only</Badge>
          : <Dropdown items={versionItems} trigger={p => (
              <button className="btn btn-sm btn-ghost" {...p} onClick={e => { p.onClick(e); if (!revs && w.projectId) Projects.revisions(w.projectId).then(r => setRevs(r.revisions)).catch(() => setRevs([])); }}>
                <History width={14} />v{w.viewingVersion ?? w.headVersion}{w.viewingVersion != null && <span className="faint">(viewing)</span>}<ChevronDown width={13} />
              </button>
            )} />}
        <span className="hide-sm"><CompilerBadge summary={{ status: w.report.status, health: w.report.health, errors: w.report.counts.errors, warnings: w.report.counts.warnings }} /></span>
      </div>
      <div className="ws-top-right">
        <button className="search-trigger hide-sm" onClick={palette.open} aria-label="Search (Ctrl+K)" style={{ width: 220 }}><Search /><span>Search artifacts…</span><span className="kbd">Ctrl K</span></button>
        <div className="row" style={{ gap: 2 }}>
          <IconButton size="sm" label="Explorer (Ctrl+B)" active={w.panels.explorer} onClick={() => w.togglePanel("explorer")}><PanelLeft /></IconButton>
          <IconButton size="sm" label="Problems (Ctrl+J)" active={w.panels.problems} onClick={() => w.togglePanel("problems")}><PanelBottom /></IconButton>
          <IconButton size="sm" label="Inspector (Ctrl+Alt+B)" active={w.panels.inspector} onClick={() => w.togglePanel("inspector")}><PanelRight /></IconButton>
        </div>
        <Dropdown align="end" items={[
          { label: "OpenAPI 3.1 (JSON)", icon: <Braces />, onSelect: onExport },
          { label: "All exports & scaffold…", icon: <Package />, onSelect: () => w.go("build") },
          { label: "Blueprint JSON", icon: <Copy />, onSelect: () => downloadText(JSON.stringify(w.blueprint, null, 2), `${fileSlug(w.blueprint.project.name)}.blueprint.json`, "application/json") }
        ]} trigger={p => <Button size="sm" icon={<Download />} {...p}>Export</Button>} />
        {w.mode === "demo" && <Button size="sm" variant="primary" icon={<LayoutTemplate />} onClick={useTemplate}>Use as template</Button>}
      </div>
    </header>
  );
}

function ProblemsPanel({ height }: { height: number }) {
  const { report, select, togglePanel, graph } = useWorkspace();
  const [sev, setSev] = useState<"all" | "error" | "warning" | "info">("all");
  const items = report.findings.filter(f => sev === "all" || f.severity === sev);
  return (
    <section className="problems" style={{ height }} aria-label="Problems">
      <div className="panel-head">
        <div className="row">
          <span className="section-title">Problems</span>
          <Segmented label="Severity" value={sev} onChange={setSev} options={[
            { id: "all", label: `All ${report.findings.length}` },
            { id: "error", label: <><XCircle className="sev-error" />{report.counts.errors}</> },
            { id: "warning", label: <><AlertTriangle className="sev-warning" />{report.counts.warnings}</> },
            { id: "info", label: <><Info className="sev-info" />{report.counts.infos}</> }
          ]} />
        </div>
        <IconButton label="Close problems" size="sm" onClick={() => togglePanel("problems")}><X /></IconButton>
      </div>
      <div className="problems-list">
        {items.length === 0 && <div className="faint" style={{ padding: 12, fontSize: 12 }}>{report.findings.length === 0 ? "No problems. Every evaluated rule passed." : "Nothing at this severity."}</div>}
        {items.map(f => (
          <button key={f.id} className={`problem-row sev-${f.severity}`} onClick={() => f.artifactId && select(f.artifactId, { navigate: true })}>
            {f.severity === "error" ? <XCircle /> : f.severity === "warning" ? <AlertTriangle /> : <Info />}
            <span className="truncate">{f.message}</span>
            <span className="faint truncate" style={{ maxWidth: 200 }}>{f.artifactId ? `${f.artifactId} ${graph.index.get(f.artifactId)?.name || ""}` : ""}</span>
            <span className="mono faint">{f.ruleId}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function StatusBar() {
  const w = useWorkspace();
  const { report, stats } = w;
  const tone = report.status === "verified" ? "ok" : report.status === "failed" ? "err" : report.status === "warnings" ? "warn" : "";
  return (
    <footer className="ws-status">
      <div className="row">
        <button onClick={() => w.togglePanel("problems")} title="Toggle problems (Ctrl+J)">
          <XCircle style={{ color: report.counts.errors ? "var(--error)" : undefined }} />{report.counts.errors}
          <AlertTriangle style={{ color: report.counts.warnings ? "var(--warning)" : undefined }} />{report.counts.warnings}
        </button>
        <span className="row" style={{ gap: 6 }}><span className={`status-dot ${tone}`} />Compiler {report.compilerVersion} · {report.counts.passed}/{report.counts.evaluated} rules · health {report.health}%</span>
      </div>
      <div className="row">
        <span className="hide-sm">{stats.components} components · {stats.collections} collections · {stats.endpoints} endpoints · {stats.workflows} workflows</span>
        <span>{w.mode === "demo" ? "Demo (local, no AI calls)" : w.viewingVersion != null ? `Viewing v${w.viewingVersion} · head v${w.headVersion}` : `v${w.headVersion} · saved`}</span>
        {w.selection && <span className="mono">{w.selection}</span>}
      </div>
    </footer>
  );
}
