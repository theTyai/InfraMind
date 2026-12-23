import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Braces, Check, ChevronDown, Copy, Download, FileText, History, Moon, Package, PanelBottom, PanelRight, Sun } from "lucide-react";
import { hldMarkdown, lldMarkdown } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Badge, Button, Dropdown, IconButton } from "../../components/ui";
import { useAuth, useTheme, useToast } from "../../context/AppContext";
import { Projects } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { downloadText, fileSlug } from "../../lib/download";

/** The left end of the title bar: way back, project name and version. */
export function ProjectHead() {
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
        <span className="sr-only">{w.mode === "demo" ? (user ? "Templates" : "Home") : "All projects"}</span>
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
      {w.mode === "demo" ? <p className="ws-demo-note hide-md">Example, nothing is saved</p> : <VersionMenu />}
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

export function Actions({ onExport }) {
  const w = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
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
        <IconButton className="hide-sm" label="Problems and output" shortcut="Ctrl J" active={!!w.panels.bottom} onClick={() => w.toggleBottom()}>
          <PanelBottom />
        </IconButton>
        <IconButton className="hide-sm" label="Details" active={w.detailsOpen} disabled={!w.selection} onClick={() => w.setDetailsOpen(!w.detailsOpen)}>
          <PanelRight />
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
            {
              label: "High-level design (Markdown)",
              icon: <FileText />,
              onSelect: () => downloadText(hldMarkdown(w.blueprint, w.modules), `${fileSlug(w.blueprint.project.name)}.hld.md`, "text/markdown")
            },
            {
              label: "Low-level design (Markdown)",
              icon: <FileText />,
              onSelect: () => downloadText(lldMarkdown(w.blueprint, w.modules), `${fileSlug(w.blueprint.project.name)}.lld.md`, "text/markdown")
            },
            { separator: true },
            { label: "See all files", icon: <Package />, onSelect: () => w.go("build", "files") }
          ]}
          trigger={p => (
            <Button icon={<Download />} aria-label="Download" {...p}>
              <span className="hide-sm">Download</span>
            </Button>
          )}
        />
        {w.mode === "demo" && (
          <Button variant="primary" loading={busy} onClick={copyDemo}>
            <span>
              Copy<span className="hide-sm"> to my projects</span>
            </span>
          </Button>
        )}
        {w.viewingVersion != null && <Badge tone="warning">Old version</Badge>}
    </div>
  );
}
