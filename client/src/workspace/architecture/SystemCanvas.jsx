import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, ReactFlowProvider, Background, Controls, EdgeLabelRenderer, Handle, MiniMap, Panel, Position, applyNodeChanges, useReactFlow, useStore } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, Boxes, Code2, Copy, Download, FileCode2, Image as ImageIcon, LogIn, Maximize2, Minimize2, RotateCcw, Tags, X } from "lucide-react";
import { VIEW_LEVELS, systemView, toMermaidView } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { LEVEL_ICON } from "../pages";
import { SystemCard, SystemDiagram, toneOf } from "../../components/diagram/SystemDiagram";
import { Packet, Traffic } from "../../components/flow/Packet";
import { JourneyBar } from "../../components/flow/JourneyBar";
import { Dropdown, EmptyState, IconButton, SearchInput, Segmented } from "../../components/ui";
import { requestJourney } from "../../lib/journey";
import { usePlayer, useReducedMotion } from "../../lib/motion";
import { CARD_H, CARD_W, LINE, layoutView, legsPath, linePath, middleOf, movedRoute, shortLabel } from "../../lib/viewLayout";
import { copyText, downloadText, fileSlug } from "../../lib/download";
import { saveDrawing } from "../../lib/exportSvg";
import { fuzzyScore } from "../../lib/fuzzy";
import { sweep } from "../../lib/sweep";
import { cx } from "../../lib/format";
import { useToast } from "../../context/AppContext";

const FIT = { padding: 0.07, maxZoom: 1.25 };
const FAR = 0.55; // below this the map shows names only

const CardNode = memo(function CardNode({ data }) {
  const { node, state, sev, mode, at, order } = data;
  return (
    <div className={cx("sys-node", toneOf(node.kind), state)} style={{ "--at": at, "--i": order }}>
      <Handle type="target" position={mode === "TB" ? Position.Top : Position.Left} />
      <svg viewBox={`-2 -2 ${CARD_W + 4} ${CARD_H + 4}`} width={CARD_W + 4} height={CARD_H + 4} aria-hidden>
        <SystemCard node={node} lamp={sev} />
        <rect className="sys-ping" width={CARD_W} height={CARD_H} rx={node.kind === "actor" ? CARD_H / 2 : 5} />
      </svg>
      {sev && <span className="sr-only">{sev === "error" ? "Has a problem to fix" : "Has something to review"}</span>}
      <Handle type="source" position={mode === "TB" ? Position.Bottom : Position.Right} />
    </div>
  );
});
const FrameNode = memo(function FrameNode({ data }) {
  return (
    <div className="sys-frame">
      <span>{data.label}</span>
    </div>
  );
});
const SystemEdge = memo(function SystemEdge({ id, data }) {
  const { points, mode, state, label, kind, source, at, order, named } = data;
  const d = linePath(points, mode);
  const mid = data.label_at || middleOf(points);
  return (
    <g className={cx("sys-edge", `k-${kind}`, state, source === "inferred" && "guess")} style={{ "--at": at }}>
      <path d={d} className="cable-grip" />
      <path d={d} className="sys-line" strokeDasharray={LINE[kind]?.dash || undefined} markerEnd={`url(#sys-arrow${state === "on" ? "-on" : ""})`} />
      <path d={d} className="cable-pulse" pathLength="1" />
      {state === "on" && <Traffic d={d} points={points} order={order} />}
      {label && (state === "on" || (named && state !== "off")) && (
        <EdgeLabelRenderer>
          <div className={cx("sys-label", state)} data-edge={id} style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)` }}>
            {state === "on" ? label : shortLabel(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});
/** Carries the journey being played. It is an edge so that it shares the map's coordinates. */
const JourneyEdge = memo(function JourneyEdge({ data }) {
  return <Packet key={data.run} d={data.d} about={data.about} frozen={data.frozen} reduced={data.reduced} onArrive={data.onArrive} />;
});
const nodeTypes = { card: CardNode, frame: FrameNode };
const edgeTypes = { system: SystemEdge, journey: JourneyEdge };

const read = (key, otherwise) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? otherwise;
  } catch {
    return otherwise;
  }
};

function Canvas() {
  const w = useWorkspace();
  const { blueprint: bp, modules, graph, report, selection, select, hover, setHover, focus, go } = w;
  const level = VIEW_LEVELS.some(l => l.id === w.level) ? w.level : "container";
  const parts = useMemo(() => bp.components.filter(c => modules.some(m => m.component === c.id)), [bp, modules]);
  const part = level === "component" ? (parts.find(c => c.id === w.at) || parts.find(c => c.id === selection) || parts.find(c => c.kind === "backend") || parts[0])?.id : null;
  const rf = useReactFlow();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  const isFar = useStore(s => s.transform[2] < FAR);
  const toast = useToast();
  const reduced = useReducedMotion();
  // The direction someone chose, or null to use whichever shows the parts larger.
  const [way, setWay] = useState(() => (["LR", "TB"].includes(localStorage.getItem("im-map-way")) ? localStorage.getItem("im-map-way") : null));
  const [full, setFull] = useState(false);
  const [named, setNamed] = useState(() => localStorage.getItem("im-map-names") === "on");
  const [traffic, setTraffic] = useState(() => localStorage.getItem("im-map-traffic") !== "off");
  const [q, setQ] = useState("");
  const [source, setSource] = useState(false);
  const [exporting, setExporting] = useState(null);
  const still = useRef(null);
  useEffect(() => {
    if (way) localStorage.setItem("im-map-way", way);
    localStorage.setItem("im-map-names", named ? "on" : "off");
    localStorage.setItem("im-map-traffic", traffic ? "on" : "off");
  }, [way, named, traffic]);
  useEffect(() => {
    if (!full) return;
    const h = e => e.key === "Escape" && (e.preventDefault(), setFull(false));
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [full]);

  const view = useMemo(() => systemView(bp, level, { focus: part, modules }), [bp, level, part, modules]);
  const words = named || (view.edges.length < 14 && level !== "component");
  const drawings = useMemo(() => ({ LR: layoutView(view, "LR", { labels: words }), TB: layoutView(view, "TB", { labels: words }) }), [view, words]);
  const measured = width > 0 && height > 0;
  const roomier = useMemo(() => {
    const zoom = d => Math.min((width || 1100) / d.width, (height || 640) / d.height, FIT.maxZoom);
    return zoom(drawings.TB) > zoom(drawings.LR) * 1.1 ? "TB" : "LR";
    // Decided once for each picture, so opening a panel never turns the map around.
  }, [drawings, measured]); // eslint-disable-line react-hooks/exhaustive-deps
  const mode = way || roomier;
  const drawing = drawings[mode];
  const signal = useMemo(() => sweep({ components: view.nodes, connections: view.edges }), [view]);

  // Where people put things. Kept for each picture on its own, and only in this browser.
  const store = `im-places:${w.basePath}:${level}:${part || ""}:${mode}`;
  const [places, setPlaces] = useState({ store, moved: read(store, {}) });
  const moved = places.store === store ? places.moved : read(store, {});
  const keep = useCallback(
    next => {
      setPlaces({ store, moved: next });
      try {
        Object.keys(next).length ? localStorage.setItem(store, JSON.stringify(next)) : localStorage.removeItem(store);
      } catch {
        /* private mode */
      }
    },
    [store]
  );
  const placeOf = useCallback(id => ({ ...drawing.nodes[id], ...moved[id] }), [drawing, moved]);

  // Following one request, on the levels that show the connections it takes.
  const canFollow = level === "container" || level === "deployment";
  const [followId, setFollowId] = useState("");
  const steps = useMemo(() => {
    const ep = canFollow && bp.endpoints.find(e => e.id === followId);
    return ep ? requestJourney(bp, ep) : [];
  }, [bp, followId, canFollow]);
  const player = usePlayer(steps.length, { auto: true });
  const step = steps[player.index];
  const follow = id => {
    select(null);
    setFollowId(id);
    player.restart();
  };
  const onRoute = useMemo(() => (steps.length ? { links: new Set(steps.flatMap(s => s.path.map(p => p.id))), parts: new Set(steps.flatMap(s => [s.from, s.to])) } : null), [steps]);

  const sevById = useMemo(() => {
    const m = new Map();
    for (const f of report.findings) if (f.artifactId && f.severity !== "info" && m.get(f.artifactId) !== "error") m.set(f.artifactId, f.severity);
    return m;
  }, [report]);

  // The hovered or selected item and everything it touches: directly on this map, or through the blueprint.
  const active = step ? null : hover || selection;
  const related = useMemo(() => {
    if (!active) return null;
    const near = new Set();
    for (const e of view.edges) {
      if (e.from === active) near.add(e.to);
      if (e.to === active) near.add(e.from);
      if (e.id === active || e.refs.includes(active)) near.add(e.from).add(e.to);
    }
    if (!view.nodes.some(n => n.id === active)) for (const e of [...(graph.outgoing.get(active) || []), ...(graph.incoming.get(active) || [])]) near.add(e.from).add(e.to);
    return view.nodes.some(n => n.id === active || near.has(n.id)) ? near : null;
  }, [active, graph, view]);
  const found = useMemo(() => (q.trim() ? view.nodes.filter(n => fuzzyScore(q, `${n.name} ${n.tech}`) > 0).sort((a, b) => fuzzyScore(q, b.name) - fuzzyScore(q, a.name)) : null), [q, view]);

  const stateOf = useCallback(
    id => {
      if (step) return step.from === id || step.to === id ? "now" : onRoute.parts.has(id) ? "" : "far";
      if (found) return found.some(n => n.id === id) ? "related" : "far";
      if (!related) return "";
      return id === active ? "marked" : related.has(id) ? "related" : "far";
    },
    [step, onRoute, found, related, active]
  );

  const built = useMemo(() => {
    const cards = view.nodes.map((node, order) => ({
      id: node.id,
      type: "card",
      position: { x: placeOf(node.id).x, y: placeOf(node.id).y },
      width: CARD_W,
      height: CARD_H,
      ariaLabel: node.name,
      zIndex: 2,
      data: { node, mode, order, at: signal.parts.get(node.id) || 0, sev: sevById.get(node.id) || null, state: stateOf(node.id) }
    }));
    const frames = view.groups.flatMap(g => {
      const own = view.nodes.filter(n => n.group === g.id).map(n => placeOf(n.id));
      if (!own.length) return [];
      const x = Math.min(...own.map(p => p.x)) - 18, y = Math.min(...own.map(p => p.y)) - 34;
      return [
        {
          id: `frame-${g.id}`,
          type: "frame",
          position: { x, y },
          width: Math.max(...own.map(p => p.x)) + CARD_W + 18 - x,
          height: Math.max(...own.map(p => p.y)) + CARD_H + 18 - y,
          data: { label: g.label },
          draggable: false,
          focusable: false,
          selectable: false,
          zIndex: 0
        }
      ];
    });
    return [...frames, ...cards];
  }, [view, placeOf, mode, signal, sevById, stateOf]);
  const [nodes, setNodes] = useState(built);
  useEffect(() => setNodes(built), [built]);

  const routes = useMemo(() => {
    const out = {};
    for (const e of view.edges) {
      if (!drawing.edges[e.id]) continue;
      out[e.id] = moved[e.from] || moved[e.to] ? movedRoute(placeOf(e.from), placeOf(e.to)) : drawing.edges[e.id].points;
    }
    return out;
  }, [view, drawing, moved, placeOf]);

  const { run, frozen, arrive } = player;
  const edges = useMemo(() => {
    const lines = view.edges
      .filter(e => routes[e.id])
      .map((e, order) => {
        const on = related && (e.id === active || e.from === active || e.to === active || e.refs.includes(active));
        const label = drawing.edges[e.id].label;
        return {
          id: e.id,
          source: e.from,
          target: e.to,
          type: "system",
          zIndex: on ? 1 : 0,
          data: {
            points: routes[e.id],
            mode,
            kind: e.kind,
            label: e.label,
            label_at: label && !moved[e.from] && !moved[e.to] ? label : null,
            source: e.source,
            order,
            named: words && !isFar,
            at: signal.links.get(e.id),
            state: onRoute ? (onRoute.links.has(e.id) ? "" : "off") : related ? (on ? "on" : "off") : found ? "off" : ""
          }
        };
      });
    if (step && routes[step.path[0]?.id]) lines.push({ id: "journey", source: step.from, target: step.to, type: "journey", zIndex: 10, data: { d: legsPath(step.path, routes, mode), about: step.about, run, frozen, reduced, onArrive: arrive } });
    return lines;
  }, [view, routes, drawing, moved, related, active, found, mode, words, isFar, signal, onRoute, step, run, frozen, reduced, arrive]);

  // Fit after measuring, and again whenever the picture or the space around it changes.
  useEffect(() => {
    if (!width || !height || source) return;
    const t = setTimeout(() => rf.fitView({ ...FIT, duration: reduced ? 0 : 420 }), 40);
    return () => clearTimeout(t);
  }, [drawing, width, height, rf, source, reduced]);
  const lookAt = useCallback(
    id => {
      const p = drawing.nodes[id] && placeOf(id);
      if (p) rf.setCenter(p.x + CARD_W / 2, p.y + CARD_H / 2, { zoom: Math.max(0.95, rf.getZoom()), duration: reduced ? 0 : 350 });
    },
    [drawing, placeOf, rf, reduced]
  );
  useEffect(() => {
    if (!focus || rf.getZoom() >= 0.6) return;
    const owner = graph.index.get(focus.id)?.artifact.component;
    const t = setTimeout(() => lookAt(drawing.nodes[focus.id] ? focus.id : owner), 320);
    return () => clearTimeout(t);
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = `${fileSlug(bp.project.name)}-${level}${part ? `-${fileSlug(graph.index.get(part).name)}` : ""}`;
  useEffect(() => {
    if (!exporting) return;
    saveDrawing(still.current.querySelector("svg"), exporting, name)
      .then(file => toast("success", `Downloaded ${file}`))
      .catch(e => toast("error", "Download failed", e.message))
      .finally(() => setExporting(null));
  }, [exporting, name, toast]);

  if (bp.components.length === 0) return <EmptyState icon={<Boxes />} title="No parts yet" body="This blueprint has nothing to draw. Generate it again, or describe a change that adds a part." />;

  const enter = id => {
    const n = graph.index.get(id);
    if (n?.collection === "modules") go("lld", "modules", { at: id });
    else if (level !== "component" && parts.some(c => c.id === id)) go("architecture", "topology", { level: "component", at: id });
    else if (n?.collection === "collections") select(id, { navigate: true });
  };
  const canEnter = selection && level !== "component" && parts.some(c => c.id === selection);
  const mermaid = source ? toMermaidView(view) : "";
  return (
    <div className={cx("canvas-wrap sys-canvas bench-ground", full && "fullscreen", isFar && "zoomed-out", traffic && !reduced && canFollow && !onRoute && !related && !found && "live")} style={{ "--cycle": `${signal.seconds}s` }}>
      <div className="canvas-toolbar">
        <Segmented
          label="Level of detail"
          value={level}
          onChange={id => go("architecture", "topology", { level: id })}
          options={VIEW_LEVELS.map(l => {
            const I = LEVEL_ICON[l.id];
            return { id: l.id, label: l.label, title: l.about, icon: <I /> };
          })}
        />
        {level === "component" && (
          <select className="select" value={part || ""} onChange={e => go("architecture", "topology", { level: "component", at: e.target.value })} aria-label="Part to look inside">
            {parts.map(c => (
              <option key={c.id} value={c.id}>
                Inside {c.name}
              </option>
            ))}
          </select>
        )}
        {canFollow && (
          <select className="select follow" value={followId} onChange={e => follow(e.target.value)} aria-label="Follow a request">
            <option value="">Follow a request…</option>
            {bp.endpoints.map(e => (
              <option key={e.id} value={e.id}>
                {e.summary || `${e.method} ${e.path}`}
              </option>
            ))}
          </select>
        )}
        <span className="grow" />
        <form
          className="canvas-find"
          onSubmit={e => {
            e.preventDefault();
            if (found?.[0]) {
              select(graph.index.has(found[0].id) ? found[0].id : null, { focus: false });
              lookAt(found[0].id);
              setQ("");
            }
          }}
        >
          <SearchInput placeholder="Find on the map" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Find on the map" />
        </form>
        <div className="canvas-tools row">
          <IconButton label={mode === "LR" ? "Lay out from top to bottom" : "Lay out from left to right"} onClick={() => setWay(mode === "LR" ? "TB" : "LR")}>
            <ArrowsIcon down={mode === "TB"} />
          </IconButton>
          <IconButton label="Names on the lines" active={words} disabled={words && !named} onClick={() => setNamed(n => !n)}>
            <Tags />
          </IconButton>
          {canFollow && (
            <IconButton label={traffic ? "Stop the moving signal" : "Show the signal moving"} active={traffic} onClick={() => setTraffic(t => !t)}>
              <Activity />
            </IconButton>
          )}
          {Object.keys(moved).length > 0 && (
            <IconButton label="Put everything back in place" onClick={() => keep({})}>
              <RotateCcw />
            </IconButton>
          )}
          <IconButton label={source ? "Show the map" : "Show as Mermaid text"} active={source} onClick={() => setSource(s => !s)}>
            <Code2 />
          </IconButton>
          <Dropdown
            align="end"
            items={[
              { label: "Picture (PNG)", icon: <ImageIcon />, onSelect: () => setExporting("png") },
              { label: "Vector (SVG)", icon: <FileCode2 />, onSelect: () => setExporting("svg") },
              { label: "Mermaid file", icon: <Code2 />, onSelect: () => downloadText(toMermaidView(view), `${name}.mmd`) },
              { label: "Copy as Mermaid", icon: <Copy />, onSelect: async () => (await copyText(toMermaidView(view)), toast("success", "Copied")) }
            ]}
            trigger={p => (
              <IconButton label="Download the map" {...p}>
                <Download />
              </IconButton>
            )}
          />
          <IconButton label={full ? "Leave full screen" : "Full screen"} shortcut={full ? "Esc" : undefined} onClick={() => setFull(f => !f)}>
            {full ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        </div>
      </div>
      {source ? (
        <pre className="sys-source mono" tabIndex={0} aria-label="The map as Mermaid text">
          {mermaid}
        </pre>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={changes => setNodes(list => applyNodeChanges(changes.filter(c => c.type === "position" || c.type === "dimensions"), list))}
          onNodeDragStop={(_, __, dragged) => keep({ ...moved, ...Object.fromEntries(dragged.map(n => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])) })}
          onNodeClick={(_, n) => n.type === "card" && graph.index.has(n.id) && select(n.id, { focus: false })}
          onNodeDoubleClick={(_, n) => enter(n.id)}
          onNodeMouseEnter={(_, n) => n.type === "card" && setHover(n.id)}
          onNodeMouseLeave={() => setHover(null)}
          onEdgeClick={(_, e) => {
            const line = view.edges.find(x => x.id === e.id);
            const id = graph.index.has(e.id) ? e.id : line?.refs.find(r => graph.index.has(r));
            if (id) select(id, { focus: false });
          }}
          onPaneClick={() => select(null)}
          onKeyDown={e => {
            const id = e.target.closest?.(".react-flow__node")?.getAttribute("data-id");
            if (!id || !drawing.nodes[id] || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            if (e.key === "Enter" && selection === id) enter(id);
            else if (graph.index.has(id)) select(id, { focus: false });
          }}
          nodesDraggable
          nodeDragThreshold={4}
          nodesConnectable={false}
          elementsSelectable={false}
          nodesFocusable
          edgesFocusable={false}
          zoomOnDoubleClick={false}
          minZoom={0.15}
          maxZoom={2.5}
          fitView
          fitViewOptions={FIT}
          proOptions={{ hideAttribution: true }}
        >
          <svg className="sys-defs" aria-hidden>
            <defs>
              {["", "-on"].map(k => (
                <marker key={k} id={`sys-arrow${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
                  <path d="M1 1 9 5 1 9Z" className={cx("sys-arrow", k && "on")} />
                </marker>
              ))}
            </defs>
          </svg>
          {canEnter && (
            <Panel position="top-center">
              <button className="btn btn-sm sys-enter" onClick={() => enter(selection)}>
                <LogIn />
                Look inside {graph.index.get(selection).name}
              </button>
            </Panel>
          )}
          <Background gap={24} size={1.3} color="var(--bench-dot)" />
          <Controls position="bottom-right" showInteractive={false} fitViewOptions={{ ...FIT, duration: 250 }} />
          {view.nodes.length > 9 && width > 760 && (
            <MiniMap pannable zoomable position="bottom-left" ariaLabel="Small map" nodeClassName={n => (n.type === "frame" ? "mini-frame" : cx("mini", toneOf(n.data.node.kind), n.data.state))} maskColor="var(--mini-mask)" />
          )}
        </ReactFlow>
      )}
      {step && !source && (
        <JourneyBar player={player} steps={steps}>
          <IconButton label="Stop following" onClick={() => follow("")}>
            <X />
          </IconButton>
        </JourneyBar>
      )}
      <div className="legend" aria-label="What the lines mean">
        {Object.entries(LINE)
          .filter(([k]) => view.edges.some(e => e.kind === k))
          .map(([k, s]) => (
            <span key={k}>
              <svg width="34" height="8" aria-hidden className={cx("sys-edge", `k-${k}`)}>
                <path d="M2 4H32" className="sys-line" strokeDasharray={s.dash || undefined} />
              </svg>
              {s.label}
            </span>
          ))}
        <span className="legend-about hide-md">{VIEW_LEVELS.find(l => l.id === level).about} Double-click a part to look inside it.</span>
      </div>
      {exporting && (
        <div ref={still} className="offstage" aria-hidden>
          <SystemDiagram view={view} mode={mode} />
        </div>
      )}
    </div>
  );
}

const ArrowsIcon = ({ down }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: down ? "rotate(90deg)" : undefined, transition: "transform 200ms" }}>
    <rect x="2.5" y="8.5" width="6" height="7" rx="1.5" />
    <rect x="15.5" y="8.5" width="6" height="7" rx="1.5" />
    <path d="M8.5 12h6m-2-2 2 2-2 2" />
  </svg>
);

export default function SystemCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}
