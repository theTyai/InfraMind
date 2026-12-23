import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { compile, buildGraph, blueprintStats, designModules, withModules } from "@systemwright/engine";
import { PAGES, pageOf } from "./pages";

const DEFAULT_PANELS = { explorer: true, explorerW: 268, inspectorW: 348, inspector: true, bottom: null, bottomH: 220, side: "pages" };
const STORE = "im-panels-3";

const WorkspaceCtx = createContext(null);
export const useWorkspace = () => useContext(WorkspaceCtx);

/** Which page naturally shows an item. `at` pages open the item itself. */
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
    case "modules":
      return { ws: "lld", sub: "modules", at: true };
    case "tests":
      return { ws: "tests" };
    case "decisions":
      return { ws: "hld", sub: "decisions" };
    default:
      return { ws: "overview" };
  }
}

const docKey = d => [d.page, d.at].filter(Boolean).join("/");

/**
 * Open documents. Going somewhere replaces the preview tab, which is shown in
 * italics; double-clicking a tab keeps it. The address is always the truth, so
 * links, the back button and reloading work as in any website.
 */
function useDocuments(basePath, current, open) {
  const store = `im-tabs:${basePath}`;
  const [docs, setDocs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(store) || "[]").filter(d => PAGES[d.page]);
    } catch {
      return [];
    }
  });
  const key = docKey(current);
  useEffect(() => {
    setDocs(list => {
      if (list.some(d => docKey(d) === key)) return list;
      const preview = list.findIndex(d => !d.pinned);
      return preview < 0 ? [...list, current] : list.map((d, i) => (i === preview ? current : d));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => localStorage.setItem(store, JSON.stringify(docs.slice(-12))), [store, docs]);
  const shown = docs.some(d => docKey(d) === key) ? docs : [...docs, current];
  return {
    docs: shown.map(d => ({ ...d, key: docKey(d), current: docKey(d) === key })),
    pinDoc: k => setDocs(list => list.map(d => (docKey(d) === k ? { ...d, pinned: !d.pinned } : d))),
    closeOthers: k => {
      const kept = shown.filter(d => docKey(d) === k);
      setDocs(kept);
      if (k !== key) open(kept[0]);
    },
    closeDoc: k => {
      const i = shown.findIndex(d => docKey(d) === k);
      const rest = shown.filter(d => docKey(d) !== k);
      setDocs(rest);
      if (k === key) open(rest[Math.min(i, rest.length - 1)] || { page: "overview" });
    }
  };
}

export function WorkspaceProvider(props) {
  const nav = useNavigate();
  const { basePath, viewingVersion, workspace, sub, at, fn } = props;
  const page = pageOf(workspace, sub);
  const blueprint = props.versionBlueprint || props.headBlueprint;
  const report = useMemo(() => compile(blueprint), [blueprint]);
  const modules = useMemo(() => designModules(blueprint), [blueprint]);
  // Down to the modules, so everything can be followed from a screen to a function and back.
  const graph = useMemo(() => buildGraph(withModules(blueprint, modules)), [blueprint, modules]);
  const stats = useMemo(() => blueprintStats(blueprint), [blueprint]);
  const [selection, setSelection] = useState(null);
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(null);
  const [panels, setPanelsState] = useState(() => {
    try {
      return { ...DEFAULT_PANELS, ...JSON.parse(localStorage.getItem(STORE) || "{}") };
    } catch {
      return DEFAULT_PANELS;
    }
  });
  useEffect(() => localStorage.setItem(STORE, JSON.stringify(panels)), [panels]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    if (selection && !graph.index.has(selection)) setSelection(null);
  }, [graph, selection]);
  // On these pages the address may name the item to show.
  useEffect(() => {
    if (at && ["api", "database", "workflows"].includes(page) && graph.index.has(at)) setSelection(at);
  }, [at, page, graph]);
  // The panels would cover the page on a small screen, so they never start open there.
  useEffect(() => {
    if (window.innerWidth < 900) setPanelsState(p => ({ ...p, explorer: false, bottom: null }));
  }, []);

  const go = useCallback(
    (ws, to, { at: item, level, fn } = {}) => {
      const P = PAGES[pageOf(ws, to)];
      const tail = ws === "hld" || ws === "code" ? to : P.sub;
      const query = new URLSearchParams();
      if (viewingVersion != null) query.set("v", viewingVersion);
      if (item) query.set("at", item);
      if (level) query.set("level", level);
      if (fn) query.set("fn", fn);
      const search = query.toString();
      nav(`${basePath}/${ws}${tail ? `/${tail}` : ""}${search && `?${search}`}`);
    },
    [nav, basePath, viewingVersion]
  );
  const openDoc = useCallback(d => go(PAGES[d.page].ws, PAGES[d.page].sub, { at: d.at }), [go]);
  const current = { page, at: workspace === "lld" ? at || undefined : undefined };
  // What the page on screen can be read as and taken away as. Pages say so themselves, with usePaper.
  const [paper, setPaper] = useState(null);
  const [asSource, setAsSource] = useState(false);
  useEffect(() => setAsSource(false), [page]);
  const documents = useDocuments(basePath, current, openDoc);

  const select = useCallback(
    (id, opts = {}) => {
      setSelection(id);
      if (!id) {
        setDetailsOpen(false);
        return;
      }
      const node = graph.index.get(id);
      // These pages show the full detail of what you open, so the side panel would only repeat it.
      const ownPage = opts.navigate && !!node && ["endpoints", "workflows", "modules"].includes(node.collection);
      setDetailsOpen(!(opts.quiet || ownPage));
      if (node && opts.navigate) {
        const target = viewFor(node.collection);
        const there = pageOf(target.ws, target.sub) === page;
        if (target.at || !there || target.ws === "hld") go(target.ws, target.sub, target.at ? { at: id } : undefined);
      }
      if (opts.focus !== false) setFocus({ id, nonce: Date.now() });
    },
    [graph, go, page]
  );

  const setPanels = useCallback(p => setPanelsState(s => ({ ...s, ...p })), []);
  const value = {
    mode: props.mode,
    basePath,
    projectId: props.projectId,
    project: props.project,
    headRevision: props.headRevision,
    blueprint,
    modules,
    headVersion: props.headRevision?.version || 0,
    viewingVersion,
    readOnly: props.mode === "demo" || viewingVersion != null,
    report,
    graph,
    stats,
    workspace,
    page,
    sub,
    at,
    fn,
    level: props.level,
    paper,
    setPaper,
    asSource,
    setAsSource,
    archView: workspace === "architecture" ? PAGES[page].sub : "topology",
    buildView: workspace === "build" ? PAGES[page].sub : "files",
    go,
    openDoc,
    ...documents,
    selection,
    select,
    detailsOpen: detailsOpen && !!selection,
    setDetailsOpen,
    hover,
    setHover,
    focus,
    panels,
    setPanels,
    toggleExplorer: () => setPanelsState(s => ({ ...s, explorer: !s.explorer })),
    toggleBottom: tab => setPanelsState(s => ({ ...s, bottom: s.bottom === tab || (!tab && s.bottom) ? null : tab || "problems" })),
    viewVersion: props.onViewVersion,
    onReload: props.onReload,
    setProjectName: props.setProjectName
  };
  return <WorkspaceCtx.Provider value={value}>{props.children}</WorkspaceCtx.Provider>;
}
