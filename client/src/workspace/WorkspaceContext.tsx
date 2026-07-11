import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { compile, buildGraph, blueprintStats, type Blueprint, type CompilerReport, type Graph, type BlueprintStats, type ArtifactCollectionKey } from "@inframind/engine";
import type { ProjectSummary, RevisionView } from "../lib/api";

export type WorkspaceId = "overview" | "architecture" | "impact" | "validate" | "build";
export type ArchView = "topology" | "database" | "api" | "workflows";
export const WORKSPACES: WorkspaceId[] = ["overview", "architecture", "impact", "validate", "build"];
export const ARCH_VIEWS: ArchView[] = ["topology", "database", "api", "workflows"];

export interface PanelState { explorer: boolean; inspector: boolean; problems: boolean; explorerW: number; inspectorW: number; problemsH: number; }
const DEFAULT_PANELS: PanelState = { explorer: true, inspector: true, problems: false, explorerW: 260, inspectorW: 320, problemsH: 200 };

interface Ctx {
  mode: "demo" | "project";
  basePath: string;
  projectId?: string;
  project?: ProjectSummary;
  headRevision?: RevisionView | null;
  blueprint: Blueprint;
  headVersion: number;
  viewingVersion: number | null;
  readOnly: boolean;
  report: CompilerReport;
  graph: Graph;
  stats: BlueprintStats;
  workspace: WorkspaceId;
  archView: ArchView;
  go: (ws: WorkspaceId, sub?: ArchView) => void;
  selection: string | null;
  select: (id: string | null, opts?: { navigate?: boolean; focus?: boolean }) => void;
  hover: string | null;
  setHover: (id: string | null) => void;
  focus: { id: string; nonce: number } | null;
  panels: PanelState;
  setPanels: (p: Partial<PanelState>) => void;
  togglePanel: (k: "explorer" | "inspector" | "problems") => void;
  viewVersion: (v: number | null) => void;
  onReload: () => Promise<void>;
  setProjectName?: (name: string) => Promise<void>;
}
const WorkspaceCtx = createContext<Ctx>(null!);
export const useWorkspace = () => useContext(WorkspaceCtx);

/** Which view naturally shows an artifact type. */
export function viewFor(collection: ArtifactCollectionKey): { ws: WorkspaceId; sub?: ArchView } {
  switch (collection) {
    case "components": case "connections": return { ws: "architecture", sub: "topology" };
    case "collections": return { ws: "architecture", sub: "database" };
    case "endpoints": return { ws: "architecture", sub: "api" };
    case "workflows": return { ws: "architecture", sub: "workflows" };
    default: return { ws: "overview" };
  }
}

export function WorkspaceProvider(props: {
  mode: "demo" | "project"; basePath: string; projectId?: string; project?: ProjectSummary; headRevision?: RevisionView | null;
  headBlueprint: Blueprint; versionBlueprint?: Blueprint | null; viewingVersion: number | null;
  workspace: WorkspaceId; archView: ArchView; onViewVersion: (v: number | null) => void; onReload: () => Promise<void>;
  setProjectName?: (name: string) => Promise<void>; children: ReactNode;
}) {
  const nav = useNavigate();
  const blueprint = props.versionBlueprint || props.headBlueprint;
  const report = useMemo(() => compile(blueprint), [blueprint]);
  const graph = useMemo(() => buildGraph(blueprint), [blueprint]);
  const stats = useMemo(() => blueprintStats(blueprint), [blueprint]);
  const [selection, setSelection] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [panels, setPanelsState] = useState<PanelState>(() => {
    try { return { ...DEFAULT_PANELS, ...JSON.parse(localStorage.getItem("im-panels") || "{}") }; } catch { return DEFAULT_PANELS; }
  });
  useEffect(() => { localStorage.setItem("im-panels", JSON.stringify(panels)); }, [panels]);
  useEffect(() => { if (selection && !graph.index.has(selection)) setSelection(null); }, [graph, selection]);
  // Narrow screens start with side panels closed.
  useEffect(() => {
    if (window.innerWidth < 1100) setPanelsState(p => ({ ...p, explorer: window.innerWidth >= 820 && p.explorer, inspector: false }));
  }, []);

  const go = useCallback((ws: WorkspaceId, sub?: ArchView) => {
    nav(`${props.basePath}/${ws}${ws === "architecture" ? `/${sub || props.archView}` : ""}`);
  }, [nav, props.basePath, props.archView]);

  const select = useCallback((id: string | null, opts: { navigate?: boolean; focus?: boolean } = {}) => {
    setSelection(id);
    if (!id) return;
    setPanelsState(p => (p.inspector || window.innerWidth < 820 ? p : { ...p, inspector: true }));
    const node = graph.index.get(id);
    if (node && opts.navigate) {
      const target = viewFor(node.collection);
      if (!(props.workspace === "overview" && target.ws === "overview")) {
        if (target.ws !== props.workspace || (target.sub && target.sub !== props.archView)) go(target.ws, target.sub);
      }
    }
    if (opts.focus !== false) setFocus({ id, nonce: Date.now() });
  }, [graph, go, props.workspace, props.archView]);

  const value: Ctx = {
    mode: props.mode, basePath: props.basePath, projectId: props.projectId, project: props.project, headRevision: props.headRevision,
    blueprint, headVersion: props.headRevision?.version || 0, viewingVersion: props.viewingVersion,
    readOnly: props.mode === "demo" || props.viewingVersion != null,
    report, graph, stats, workspace: props.workspace, archView: props.archView, go,
    selection, select, hover, setHover, focus,
    panels, setPanels: (p) => setPanelsState(s => ({ ...s, ...p })),
    togglePanel: (k) => setPanelsState(s => ({ ...s, [k]: !s[k] })),
    viewVersion: props.onViewVersion, onReload: props.onReload, setProjectName: props.setProjectName
  };
  return <WorkspaceCtx.Provider value={value}>{props.children}</WorkspaceCtx.Provider>;
}
