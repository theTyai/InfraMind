import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { compile, buildGraph, blueprintStats } from "@inframind/engine";

export const WORKSPACES = ["overview", "architecture", "impact", "validate", "build"];
export const ARCH_VIEWS = ["topology", "database", "api", "workflows"];

const DEFAULT_PANELS = { explorer: false, explorerW: 270, inspectorW: 360 };

const WorkspaceCtx = createContext(null);
export const useWorkspace = () => useContext(WorkspaceCtx);

/** Which view naturally shows an artifact type. */
export function viewFor(collection) {
  switch (collection) {
    case "components":
    case "connections":
      return { ws: "architecture", sub: "topology" };
    case "collections":
      return { ws: "architecture", sub: "database" };
    case "endpoints":
      return { ws: "architecture", sub: "api" };
    case "workflows":
      return { ws: "architecture", sub: "workflows" };
    default:
      return { ws: "overview" };
  }
}

export function WorkspaceProvider(props) {
  const nav = useNavigate();
  const blueprint = props.versionBlueprint || props.headBlueprint;
  const report = useMemo(() => compile(blueprint), [blueprint]);
  const graph = useMemo(() => buildGraph(blueprint), [blueprint]);
  const stats = useMemo(() => blueprintStats(blueprint), [blueprint]);
  const [selection, setSelection] = useState(null);
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(null);
  const [panels, setPanelsState] = useState(() => {
    try {
      return { ...DEFAULT_PANELS, ...JSON.parse(localStorage.getItem("im-panels-2") || "{}") };
    } catch {
      return DEFAULT_PANELS;
    }
  });
  useEffect(() => {
    localStorage.setItem("im-panels-2", JSON.stringify(panels));
  }, [panels]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    if (selection && !graph.index.has(selection)) setSelection(null);
  }, [graph, selection]);
  // The panel would cover the page on a phone, so it never starts open there.
  useEffect(() => {
    if (window.innerWidth < 900) setPanelsState(p => ({ ...p, explorer: false }));
  }, []);

  const go = useCallback(
    (ws, sub) => {
      const tail = ws === "architecture" ? sub || props.archView : ws === "build" ? sub || "files" : "";
      nav(`${props.basePath}/${ws}${tail && `/${tail}`}`);
    },
    [nav, props.basePath, props.archView]
  );

  const select = useCallback(
    (id, opts = {}) => {
      setSelection(id);
      if (!id) {
        setDetailsOpen(false);
        return;
      }
      const node = graph.index.get(id);
      // The API and flow pages show the full detail of what you open, so the side panel would only repeat it.
      const ownPage = opts.navigate && !!node && ["endpoints", "workflows"].includes(node.collection);
      setDetailsOpen(!(opts.quiet || ownPage));
      if (node && opts.navigate) {
        const target = viewFor(node.collection);
        if (!(props.workspace === "overview" && target.ws === "overview")) {
          if (target.ws !== props.workspace || (target.sub && target.sub !== props.archView)) go(target.ws, target.sub);
        }
      }
      if (opts.focus !== false) setFocus({ id, nonce: Date.now() });
    },
    [graph, go, props.workspace, props.archView]
  );

  const value = {
    mode: props.mode,
    basePath: props.basePath,
    projectId: props.projectId,
    project: props.project,
    headRevision: props.headRevision,
    blueprint,
    headVersion: props.headRevision?.version || 0,
    viewingVersion: props.viewingVersion,
    readOnly: props.mode === "demo" || props.viewingVersion != null,
    report,
    graph,
    stats,
    workspace: props.workspace,
    archView: props.archView,
    buildView: props.buildView,
    go,
    selection,
    select,
    detailsOpen: detailsOpen && !!selection,
    setDetailsOpen,
    hover,
    setHover,
    focus,
    panels,
    setPanels: p => setPanelsState(s => ({ ...s, ...p })),
    toggleExplorer: () => setPanelsState(s => ({ ...s, explorer: !s.explorer })),
    viewVersion: props.onViewVersion,
    onReload: props.onReload,
    setProjectName: props.setProjectName
  };
  return <WorkspaceCtx.Provider value={value}>{props.children}</WorkspaceCtx.Provider>;
}
