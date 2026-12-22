import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FileText,
  Network,
  GitCompare,
  ListChecks,
  Package,
  Search,
  ChevronDown,
  History,
  Eye,
  Copy,
  Download,
  Database,
  Braces,
  Workflow,
  Play,
  Sun,
  Moon,
  ArrowLeft,
  Check,
  List
} from "lucide-react";
import { toOpenApi } from "@inframind/engine";
import { useWorkspace } from "./WorkspaceContext";
import { Explorer } from "./Explorer";
import { Inspector } from "./Inspector";
import { Logo } from "../components/common";
import { Mark, Marks } from "../components/Motion";
import { Badge, Button, Dropdown, IconButton } from "../components/ui";
import { useCommandPalette, useCommands } from "../components/CommandPalette";
import { useAuth, useTheme, useToast } from "../context/AppContext";
import { Projects } from "../lib/api";
import { cx, timeAgo } from "../lib/format";
import { downloadText, fileSlug } from "../lib/download";

/** Every page of a project: its name in the menu and the one sentence that says what it is for. */
export const PAGES = {
  overview: { label: "Overview", icon: FileText, ws: "overview", about: "The whole blueprint on one page, and what to do next." },
  topology: {
    label: "System map",
    icon: Network,
    ws: "architecture",
    sub: "topology",
    about: "Every part of the system and how they talk to each other. Click a part to see what it does."
  },
  database: {
    label: "Data",
    icon: Database,
    ws: "architecture",
    sub: "database",
    about: "What the system stores in MongoDB, and how the collections refer to each other."
  },
  api: {
    label: "API",
    icon: Braces,
    ws: "architecture",
    sub: "api",
    about: "Every endpoint with its request and responses. Try any of them against a mock."
  },
  workflows: {
    label: "Flows",
    icon: Workflow,
    ws: "architecture",
    sub: "workflows",
    about: "Step through how something moves from start to finish, including when it goes wrong."
  },
  validate: {
    label: "Checks",
    icon: ListChecks,
    ws: "validate",
    about: "Problems found automatically in the design, with a suggested fix where there is one."
  },
  impact: {
    label: "Try a change",
    icon: GitCompare,
    ws: "impact",
    about: "See what a change would affect before you make it. Nothing is saved until you accept."
  },
  files: {
    label: "Files",
    icon: Package,
    ws: "build",
    sub: "files",
    about: "Generated from the blueprint: API spec, database models, diagrams and a starter project."
  },
  versions: {
    label: "Versions",
    icon: History,
    ws: "build",
    sub: "versions",
    about: "Every saved version. Compare any two, or bring an old one back."
  }
};
const GROUPS = [
  { pages: ["overview"] },
  { label: "Design", pages: ["topology", "database", "api", "workflows"] },
  { label: "Review", pages: ["validate", "impact"] },
  { label: "Take it with you", pages: ["files", "versions"] }
];
const ORDER = GROUPS.flatMap(g => g.pages);

function usePage() {
  const w = useWorkspace();
  return w.workspace === "architecture" ? w.archView : w.workspace === "build" ? w.buildView : w.workspace;
}

/** Drag handle for panel resizing; reports pixel deltas from the drag start. */
function Resizer({ onStart, onDelta }) {
  const [dragging, setDragging] = useState(false);
  const start = e => {
    e.preventDefault();
    const origin = e.clientX;
    onStart();
    setDragging(true);
    const move = ev => onDelta(ev.clientX - origin);
    const up = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return <div role="separator" aria-orientation="vertical" className={cx("resize-x", dragging && "dragging")} onPointerDown={start} />;
}

export function WorkspaceShell({ children, flush, banner }) {
  const w = useWorkspace();
  const { panels, setPanels, toggleExplorer, report } = w;
  const page = usePage();
  const { user } = useAuth();
  const toast = useToast();
  const startWidth = useRef(0);
  const open = id => w.go(PAGES[id].ws, PAGES[id].sub);

  // On a narrow screen the tabs scroll sideways, so keep the current one in sight.
  const tabs = useRef(null);
  useEffect(() => {
    tabs.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [page]);

  // Keyboard: Ctrl+B list of all items, Alt+1..9 pages, Escape closes the details.
  useEffect(() => {
    const h = e => {
      const t = e.target;
      if (/input|textarea|select/i.test(t.tagName) || t.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleExplorer();
      } else if (e.altKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        open(ORDER[Number(e.key) - 1]);
      } else if (e.key === "Escape" && w.selection) w.select(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [toggleExplorer, w]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportOpenApi = () => {
    downloadText(JSON.stringify(toOpenApi(w.blueprint), null, 2), `${fileSlug(w.blueprint.project.name)}.openapi.json`, "application/json");
    toast("success", "API spec downloaded");
  };

  const commands = useMemo(() => {
    const cmds = [
      ...ORDER.map((id, i) => {
        const P = PAGES[id];
        return {
          id: `ws:${id}`,
          title: `Open ${P.label}`,
          group: "Pages",
          icon: <P.icon />,
          shortcut: `Alt ${i + 1}`,
          keywords: P.about,
          run: () => w.go(P.ws, P.sub)
        };
      }),
      {
        id: "ws:compile",
        title: "Run checks",
        group: "Actions",
        icon: <Play />,
        keywords: "validate compiler verify problems",
        run: () => {
          w.go("validate");
          toast("info", "Checks finished", `${report.counts.passed} of ${report.counts.evaluated} checks pass.`);
        }
      },
      { id: "ws:explorer", title: "Show all items", group: "Actions", icon: <List />, shortcut: "Ctrl B", run: toggleExplorer },
      {
        id: "ws:openapi",
        title: "Download API spec (OpenAPI 3.1)",
        group: "Actions",
        icon: <Download />,
        keywords: "export",
        run: exportOpenApi
      }
    ];
    for (const n of w.graph.index.values()) {
      if (n.collection === "connections") continue;
      cmds.push({
        id: `a:${n.id}`,
        title: n.collection === "endpoints" ? `${n.artifact.method} ${n.artifact.path}` : n.name,
        group: "In this blueprint",
        hint: n.id,
        keywords: `${n.type} ${n.id}`,
        icon: <Eye />,
        run: () => w.select(n.id, { navigate: true })
      });
    }
    return cmds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.graph, w.go, w.select, report]);
  useCommands("workspace", commands);

  const issues = report.counts.errors || report.counts.warnings;
  return (
    <div className="ws">
      <div className="ws-rail">
        <Logo to={w.mode === "demo" && !user ? "/" : "/app"} compact />
        <nav ref={tabs} aria-label="Project pages">
          <Marks>
            {GROUPS.map((g, i) => (
              <div key={i} className="ws-group" role="group" aria-label={g.label}>
                {g.pages.map(id => {
                  const P = PAGES[id];
                  return (
                    <button key={id} className="ws-tab" aria-current={page === id ? "page" : undefined} title={P.about} onClick={() => open(id)}>
                      {page === id && <Mark className="rail-mark" />}
                      <P.icon aria-hidden />
                      <span>{P.label}</span>
                      {id === "validate" && issues > 0 && (
                        <span className={cx("ws-count", report.counts.errors > 0 && "bad")} aria-label={`${issues} to review`}>
                          {issues}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </Marks>
        </nav>
      </div>
      <div className="ws-column">
        <header className="ws-bar">
          <ProjectHead />
          <Actions onExport={exportOpenApi} />
        </header>
        <h1 className="sr-only">{PAGES[page].label}</h1>
        {banner}
        <div className="ws-body">
          {panels.explorer && (
            <>
              <aside className="ws-side left" style={{ width: panels.explorerW }} aria-label="All items">
                <Explorer />
              </aside>
              <Resizer
                onStart={() => (startWidth.current = panels.explorerW)}
                onDelta={d => setPanels({ explorerW: Math.max(220, Math.min(480, startWidth.current + d)) })}
              />
            </>
          )}
          <main className={cx("ws-main", flush && "flush")} id="main">
            <div key={page} className="ws-enter">
              {children}
            </div>
          </main>
          {w.detailsOpen && (
            <>
              <Resizer
                onStart={() => (startWidth.current = panels.inspectorW)}
                onDelta={d => setPanels({ inspectorW: Math.max(300, Math.min(560, startWidth.current - d)) })}
              />
              <aside className="ws-side right" style={{ width: panels.inspectorW }} aria-label="Details">
                <Inspector />
              </aside>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ProjectHead() {
  const w = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const projectName = w.mode === "project" ? w.project?.name || w.blueprint.project.name : w.blueprint.project.name;
  const [name, setName] = useState(projectName);
  useEffect(() => setName(projectName), [projectName]);
  const back = w.mode === "demo" ? (user ? "/app/templates" : "/") : "/app";
  const saveName = async () => {
    const n = name.trim();
    if (!n || n === projectName || !w.setProjectName) {
      setName(projectName);
      return;
    }
    try {
      await w.setProjectName(n);
      toast("success", "Project renamed");
    } catch (e) {
      toast("error", "Rename failed", e.message);
      setName(projectName);
    }
  };
  return (
    <div className="ws-project">
      <Link to={back} className="ws-back">
        <ArrowLeft aria-hidden />
        <span className="hide-md">{w.mode === "demo" ? (user ? "Templates" : "Home") : "All projects"}</span>
      </Link>
      <input
        className="ws-name"
        aria-label="Project name"
        value={name}
        size={Math.min(28, Math.max(6, name.length))}
        disabled={w.mode === "demo"}
        onChange={e => setName(e.target.value)}
        onBlur={saveName}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setName(projectName);
            e.currentTarget.value = projectName;
            e.currentTarget.blur();
          }
        }}
      />
      {w.mode === "demo" ? <p className="ws-demo-note hide-md">Example project, nothing here is saved</p> : <VersionMenu />}
    </div>
  );
}

function VersionMenu() {
  const w = useWorkspace();
  const [revs, setRevs] = useState(null);
  useEffect(() => setRevs(null), [w.headVersion]);
  const items = revs
    ? [
        ...revs.slice(0, 12).map(r => ({
          label: `Version ${r.version}: ${r.summary || r.source}`.slice(0, 52),
          icon: (w.viewingVersion ?? w.headVersion) === r.version ? <Check /> : <History />,
          shortcut: r.version === w.headVersion ? "current" : timeAgo(r.createdAt),
          onSelect: () => w.viewVersion(r.version === w.headVersion ? null : r.version)
        })),
        { separator: true },
        { label: "See all versions", icon: <History />, onSelect: () => w.go("build", "versions") }
      ]
    : [{ heading: "Loading versions…" }];
  return (
    <Dropdown
      items={items}
      trigger={p => (
        <button
          className="ws-version"
          {...p}
          onClick={e => {
            p.onClick(e);
            if (!revs && w.projectId)
              Projects.revisions(w.projectId)
                .then(r => setRevs(r.revisions))
                .catch(() => setRevs([]));
          }}
        >
          Version {w.viewingVersion ?? w.headVersion}
          {w.viewingVersion != null ? " (old)" : ", saved"}
          <ChevronDown />
        </button>
      )}
    />
  );
}

function Actions({ onExport }) {
  const w = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const palette = useCommandPalette();
  const [busy, setBusy] = useState(false);
  const copyDemo = async () => {
    if (!user) {
      nav(`/signup?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    setBusy(true);
    try {
      const r = await Projects.fromTemplate(w.basePath.split("/")[2]);
      toast("success", "Copied to your projects", "You can change anything in this copy.");
      nav(`/app/p/${r.project.id}`);
    } catch (e) {
      toast("error", "Could not copy the project", e.message);
    } finally {
      setBusy(false);
    }
  };
  const { theme, toggle } = useTheme();
  return (
    <div className="ws-bar-actions">
        <button className="ws-search" onClick={palette.open} aria-label="Search this blueprint">
          <Search aria-hidden />
          <span className="hide-md">Search</span>
          <kbd className="kbd hide-md">Ctrl K</kbd>
        </button>
        <IconButton label="All items" shortcut="Ctrl B" active={w.panels.explorer} onClick={w.toggleExplorer}>
          <List />
        </IconButton>
        <IconButton label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={toggle}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </IconButton>
        <Dropdown
          align="end"
          items={[
            { label: "API spec (OpenAPI 3.1)", icon: <Braces />, onSelect: onExport },
            {
              label: "Blueprint (JSON)",
              icon: <Copy />,
              onSelect: () =>
                downloadText(
                  JSON.stringify(w.blueprint, null, 2),
                  `${fileSlug(w.blueprint.project.name)}.blueprint.json`,
                  "application/json"
                )
            },
            { separator: true },
            { label: "See all files", icon: <Package />, onSelect: () => w.go("build", "files") }
          ]}
          trigger={p => (
            <Button icon={<Download />} {...p}>
              Download
            </Button>
          )}
        />
        {w.mode === "demo" && (
          <Button variant="primary" loading={busy} onClick={copyDemo}>
            Copy to my projects
          </Button>
        )}
        {w.viewingVersion != null && <Badge tone="warning">Old version</Badge>}
    </div>
  );
}
