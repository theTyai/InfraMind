import { memo, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, Maximize2, Minimize2, Image as ImageIcon, FileCode2, XCircle, AlertTriangle, Boxes, X } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { KIND_LABEL } from "../../components/common";
import { PartPicture } from "../../components/flow/PartArt";
import { Packet, Traffic } from "../../components/flow/Packet";
import { JourneyBar } from "../../components/flow/JourneyBar";
import { requestJourney } from "../../lib/journey";
import { usePlayer, useReducedMotion } from "../../lib/motion";
import { Dropdown, IconButton, Segmented, EmptyState } from "../../components/ui";
import { journeyPath, layoutDrawing, routePath, routeMiddle, LINE_STYLE, NODE_W, NODE_H } from "../../lib/drawing";
import { topologySvg, downloadPng, downloadSvg } from "../../lib/exportDiagram";
import { fileSlug } from "../../lib/download";
import { cx } from "../../lib/format";
import { useToast } from "../../context/AppContext";

const PartNode = memo(function PartNode({ data }) {
  const { c, state, sev, mode } = data;
  return (
    <div className={cx("part", state)}>
      <Handle type="target" position={mode === "TB" ? Position.Top : Position.Left} />
      {sev && (
        <span className="part-flag" title={sev === "error" ? "Has a problem to fix" : "Has something to review"}>
          {sev === "error" ? <XCircle /> : <AlertTriangle />}
        </span>
      )}
      <PartPicture kind={c.kind} size={78} />
      <div className="part-name truncate">{c.name}</div>
      <div className="part-tech truncate">{c.technology || KIND_LABEL[c.kind]}</div>
      <Handle type="source" position={mode === "TB" ? Position.Bottom : Position.Right} />
    </div>
  );
});
const ColumnNode = memo(function ColumnNode({ data }) {
  return <div className="column-label">{data.label}</div>;
});
const RouteEdge = memo(function RouteEdge({ data }) {
  const { points, mode, state, label, kind, order, moving } = data;
  const st = LINE_STYLE[kind] || LINE_STYLE.http;
  const end = points[points.length - 1],
    mid = routeMiddle(points);
  return (
    <g className={cx("d-line", state)}>
      <BaseEdge
        path={routePath(points, mode)}
        style={{
          stroke: state === "on" ? "var(--pencil)" : `var(${st.color})`,
          strokeWidth: state === "on" ? 2.4 : st.width,
          strokeDasharray: st.dash
        }}
      />
      <circle cx={end.x} cy={end.y} r={3.6} fill={state === "on" ? "var(--pencil)" : `var(${st.color})`} />
      {moving && state !== "off" && (
        <Traffic d={routePath(points, mode)} points={points} order={order} tone={state === "on" ? "var(--pencil)" : `var(${st.color})`} />
      )}
      {state === "on" && label && (
        <EdgeLabelRenderer>
          <div className="route-label" style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)` }}>
            {label}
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
const nodeTypes = { part: PartNode, column: ColumnNode };
const edgeTypes = { route: RouteEdge, journey: JourneyEdge };
const FIT = { padding: 0.08, maxZoom: 1.25 };

function Canvas() {
  const { blueprint: bp, graph, report, selection, select, hover, setHover, focus } = useWorkspace();
  const rf = useReactFlow();
  const width = useStore(s => s.width);
  const height = useStore(s => s.height);
  const toast = useToast();
  const [mode, setMode] = useState(() => localStorage.getItem("im-map-arrange") || (window.innerWidth < 820 ? "TB" : "LR"));
  const [full, setFull] = useState(false);
  const [traffic, setTraffic] = useState(() => localStorage.getItem("im-map-traffic") !== "off");
  useEffect(() => localStorage.setItem("im-map-traffic", traffic ? "on" : "off"), [traffic]);
  const reduced = useReducedMotion();
  const [followId, setFollowId] = useState("");
  const steps = useMemo(() => {
    const ep = bp.endpoints.find(e => e.id === followId);
    return ep ? requestJourney(bp, ep) : [];
  }, [bp, followId]);
  const player = usePlayer(steps.length, { auto: true });
  const step = steps[player.index];
  const follow = id => {
    select(null);
    setFollowId(id);
    player.restart();
  };
  useEffect(() => localStorage.setItem("im-map-arrange", mode), [mode]);
  useEffect(() => {
    if (!full) return;
    const h = e => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [full]);

  const drawing = useMemo(() => layoutDrawing(bp, mode), [bp, mode]);
  const sevById = useMemo(() => {
    const m = new Map();
    for (const f of report.findings)
      if (f.artifactId && f.severity !== "info" && m.get(f.artifactId) !== "error") m.set(f.artifactId, f.severity);
    return m;
  }, [report]);

  const onRoute = useMemo(() => {
    if (!steps.length) return null;
    const links = new Set(steps.flatMap(s => s.path.map(p => p.id)));
    return { links, parts: new Set(steps.flatMap(s => [s.from, s.to])) };
  }, [steps]);

  // The hovered or selected item, plus every part it touches.
  const active = step ? null : hover || selection;
  const related = useMemo(() => {
    if (!active) return null;
    const set = new Set();
    for (const e of graph.outgoing.get(active) || []) set.add(e.to);
    for (const e of graph.incoming.get(active) || []) set.add(e.from);
    for (const c of bp.connections) {
      if (c.id === active) {
        set.add(c.from);
        set.add(c.to);
      }
      if (c.from === active) set.add(c.to);
      if (c.to === active) set.add(c.from);
    }
    // Only dim the map when the item is actually visible on it.
    return bp.components.some(c => c.id === active || set.has(c.id)) ? set : null;
  }, [active, graph, bp]);

  const nodes = useMemo(
    () => [
      ...drawing.columns.map(c => ({
        id: `col-${c.x}`,
        type: "column",
        position: { x: c.x, y: 0 },
        width: NODE_W,
        height: 24,
        data: { label: c.label },
        focusable: false
      })),
      ...bp.components
        .filter(c => drawing.nodes[c.id])
        .map(c => ({
          id: c.id,
          type: "part",
          position: drawing.nodes[c.id],
          width: NODE_W,
          height: NODE_H,
          ariaLabel: c.name,
          data: {
            c,
            mode,
            sev: sevById.get(c.id) || null,
            state: step
              ? step.from === c.id || step.to === c.id
                ? "related"
                : onRoute.parts.has(c.id)
                  ? ""
                  : "far"
              : !related
                ? ""
                : c.id === active
                  ? "marked"
                  : related.has(c.id)
                    ? "related"
                    : "far"
          }
        }))
    ],
    [bp, drawing, mode, sevById, related, active, step, onRoute]
  );

  const routes = useMemo(
    () =>
      bp.connections
        .filter(c => drawing.edges[c.id])
        .map((c, order) => {
          const on = c.id === active || c.from === active || c.to === active;
          return {
            id: c.id,
            source: c.from,
            target: c.to,
            type: "route",
            zIndex: related && on ? 1 : 0,
            data: { points: drawing.edges[c.id], mode, kind: c.kind, label: c.label, order, moving: traffic && !reduced && !onRoute, state: onRoute ? (onRoute.links.has(c.id) ? "" : "off") : related ? (on ? "on" : "off") : "" }
          };
        }),
    [bp, drawing, related, active, mode, traffic, reduced, onRoute]
  );
  const { run, frozen, arrive } = player;
  const edges = useMemo(
    () =>
      step
        ? [
            ...routes,
            {
              id: "journey",
              source: step.from,
              target: step.to,
              type: "journey",
              zIndex: 10,
              data: { d: journeyPath(step.path, drawing.edges, mode), about: step.about, run, frozen, reduced, onArrive: arrive }
            }
          ]
        : routes,
    [routes, step, drawing, mode, run, frozen, reduced, arrive]
  );

  // Fit after measuring, and again whenever the space around the map changes.
  useEffect(() => {
    if (!width || !height) return;
    const t = setTimeout(() => rf.fitView({ ...FIT, duration: 250 }), 40);
    return () => clearTimeout(t);
  }, [drawing, width, height, rf]);
  useEffect(() => {
    if (!focus) return;
    const owner = bp.endpoints.find(e => e.id === focus.id)?.component || bp.collections.find(c => c.id === focus.id)?.component;
    const p = drawing.nodes[focus.id] || (owner ? drawing.nodes[owner] : undefined);
    if (p && rf.getZoom() < 0.6) {
      const t = setTimeout(() => rf.setCenter(p.x + NODE_W / 2, p.y + NODE_H / 2, { zoom: 0.9, duration: 350 }), 320);
      return () => clearTimeout(t);
    }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportAs = async kind => {
    const { svg, width, height } = topologySvg(bp, mode);
    const name = `${fileSlug(bp.project.name)}-system-map.${kind}`;
    try {
      if (kind === "svg") downloadSvg(svg, name);
      else await downloadPng(svg, width, height, name);
      toast("success", `Downloaded ${name}`);
    } catch (e) {
      toast("error", "Download failed", e.message);
    }
  };

  if (bp.components.length === 0)
    return (
      <EmptyState
        icon={<Boxes />}
        title="No parts yet"
        body="This blueprint has nothing to draw. Generate it again, or describe a change that adds a part."
      />
    );

  return (
    <div className={cx("canvas-wrap sheet-surface", full && "fullscreen")}>
      <div className="canvas-toolbar">
        <Segmented
          label="Arrange"
          value={mode}
          onChange={setMode}
          options={[
            { id: "LR", label: "Left to right", title: "Follow a request from left to right" },
            { id: "TB", label: "Top down", title: "Follow a request from top to bottom" },
            { id: "clustered", label: "By layer", title: "Group parts by the job they do" }
          ]}
        />
        <div className="row canvas-tools">
          <select className="select follow" value={followId} onChange={e => follow(e.target.value)} aria-label="Follow a request">
            <option value="">Follow a request…</option>
            {bp.endpoints.map(e => (
              <option key={e.id} value={e.id}>
                {e.summary || `${e.method} ${e.path}`}
              </option>
            ))}
          </select>
          <IconButton label={traffic ? "Stop the moving dots" : "Show traffic"} aria-pressed={traffic} onClick={() => setTraffic(t => !t)}>
            <Activity />
          </IconButton>
          <Dropdown
            align="end"
            items={[
              { label: "Picture (PNG)", icon: <ImageIcon />, onSelect: () => exportAs("png") },
              { label: "Vector (SVG)", icon: <FileCode2 />, onSelect: () => exportAs("svg") }
            ]}
            trigger={p => (
              <IconButton label="Download the map" {...p}>
                <ImageIcon />
              </IconButton>
            )}
          />
          <IconButton
            label={full ? "Leave full screen" : "Full screen"}
            shortcut={full ? "Esc" : undefined}
            onClick={() => setFull(f => !f)}
          >
            {full ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
        </div>
      </div>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeClick={(_, n) => n.type === "part" && select(n.id, { focus: false })}
        onNodeMouseEnter={(_, n) => n.type === "part" && setHover(n.id)}
        onNodeMouseLeave={() => setHover(null)}
        onEdgeClick={(_, e) => e.type === "route" && select(e.id, { focus: false })}
        onPaneClick={() => select(null)}
        onKeyDown={e => {
          const id = e.target.closest?.(".react-flow__node")?.getAttribute("data-id");
          if ((e.key === "Enter" || e.key === " ") && id && drawing.nodes[id]) {
            e.preventDefault();
            select(id, { focus: false });
          }
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable
        minZoom={0.2}
        maxZoom={2.5}
        fitView
        fitViewOptions={FIT}
        proOptions={{ hideAttribution: true }}
      >
        <Background id="minor" variant={BackgroundVariant.Lines} gap={20} color="var(--sheet-grid)" />
        <Background id="major" variant={BackgroundVariant.Lines} gap={100} color="var(--sheet-grid-major)" />
        <Controls position="bottom-right" showInteractive={false} fitViewOptions={{ ...FIT, duration: 250 }} />
      </ReactFlow>
      {step && (
        <JourneyBar player={player} steps={steps}>
          <IconButton label="Stop following" onClick={() => follow("")}>
            <X />
          </IconButton>
        </JourneyBar>
      )}
      <div className="legend" aria-label="What the lines mean">
        {Object.entries(LINE_STYLE)
          .filter(([k]) => bp.connections.some(c => c.kind === k))
          .map(([k, s]) => (
            <span key={k}>
              <svg width="30" height="8" aria-hidden>
                <path d="M0 4H30" stroke={`var(${s.color})`} strokeWidth="2" strokeDasharray={s.dash} />
              </svg>
              {s.label}
            </span>
          ))}
      </div>
    </div>
  );
}

export default function TopologyCanvas() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}
