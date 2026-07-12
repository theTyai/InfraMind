import { memo, useEffect, useMemo, useState } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, MiniMap, Handle, Position, MarkerType, useReactFlow,
  type Node, type Edge, type NodeProps
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Maximize2, Minimize2, Image as ImageIcon, FileCode2, Scan, XCircle, AlertTriangle } from "lucide-react";
import type { Component } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { KindIcon, KIND_LABEL } from "../../components/common";
import { Dropdown, IconButton, Segmented, EmptyState } from "../../components/ui";
import { layoutTopology, NODE_W, NODE_H, type LayoutMode } from "../../lib/layout";
import { topologySvg, downloadPng, downloadSvg, EDGE_STYLE } from "../../lib/exportDiagram";
import { fileSlug } from "../../lib/download";
import { cx } from "../../lib/format";
import { useTheme, useToast } from "../../context/AppContext";
import { Boxes } from "lucide-react";

type CompData = { c: Component; state: "selected" | "related" | "dim" | ""; sev: "error" | "warning" | null; dir: LayoutMode; endpoints: number; collections: number };

const ComponentNode = memo(function ComponentNode({ data }: NodeProps<Node<CompData>>) {
  const { c, state, sev, dir, endpoints, collections } = data;
  const vertical = dir === "TB";
  return (
    <div className={cx("topo-node", state)} style={{ "--kc": `var(--k-${c.kind})` } as React.CSSProperties} title={c.description}>
      <Handle type="target" position={vertical ? Position.Top : Position.Left} />
      <div className="tn-head"><KindIcon kind={c.kind} size={15} /><span className="tn-name">{c.name}</span></div>
      <div className="tn-meta"><span className="truncate">{c.technology || KIND_LABEL[c.kind]}</span></div>
      <div className="tn-meta"><span className="mono">{c.id}</span>{endpoints > 0 && <span>· {endpoints} endpoints</span>}{collections > 0 && <span>· {collections} collections</span>}</div>
      {sev && <span className="tn-sev">{sev === "error" ? <XCircle width={13} color="var(--error)" /> : <AlertTriangle width={13} color="var(--warning)" />}</span>}
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right} />
    </div>
  );
});
const TierNode = memo(function TierNode({ data }: NodeProps<Node<{ label: string }>>) {
  return <div className="tier-label">{data.label}</div>;
});
const nodeTypes = { component: ComponentNode, tier: TierNode };

function Canvas() {
  const { blueprint: bp, graph, report, selection, select, hover, setHover, focus } = useWorkspace();
  const rf = useReactFlow();
  const toast = useToast();
  const { theme } = useTheme();
  const [mode, setMode] = useState<LayoutMode>(() => (localStorage.getItem("im-topo-layout") as LayoutMode) || "LR");
  const [full, setFull] = useState(false);
  const [showLegend, setShowLegend] = useState(true);
  useEffect(() => localStorage.setItem("im-topo-layout", mode), [mode]);
  useEffect(() => {
    if (!full) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [full]);

  const positions = useMemo(() => layoutTopology(bp, mode), [bp, mode]);
  const sevById = useMemo(() => {
    const m = new Map<string, "error" | "warning">();
    for (const f of report.findings) if (f.artifactId && f.severity !== "info" && m.get(f.artifactId) !== "error") m.set(f.artifactId, f.severity as "error" | "warning");
    return m;
  }, [report]);
  const counts = useMemo(() => {
    const ep = new Map<string, number>(), col = new Map<string, number>();
    for (const e of bp.endpoints) if (e.component) ep.set(e.component, (ep.get(e.component) || 0) + 1);
    for (const c of bp.collections) if (c.component) col.set(c.component, (col.get(c.component) || 0) + 1);
    return { ep, col };
  }, [bp]);

  // Focus: the hovered or selected artifact; non-components light up the components they touch.
  const active = hover || selection;
  const related = useMemo(() => {
    if (!active) return null;
    const set = new Set<string>([active]);
    for (const e of graph.outgoing.get(active) || []) set.add(e.to);
    for (const e of graph.incoming.get(active) || []) set.add(e.from);
    for (const c of bp.connections) { if (c.from === active) set.add(c.to); if (c.to === active) set.add(c.from); }
    return set;
  }, [active, graph, bp]);

  const nodes = useMemo<Node[]>(() => {
    const out: Node[] = bp.components.filter(c => positions[c.id]).map(c => ({
      id: c.id, type: "component", position: positions[c.id], width: NODE_W, height: NODE_H,
      data: {
        c, dir: mode, sev: sevById.get(c.id) || null, endpoints: counts.ep.get(c.id) || 0, collections: counts.col.get(c.id) || 0,
        state: c.id === selection ? "selected" : related ? (related.has(c.id) ? (c.id === active ? "selected" : "related") : "dim") : ""
      } satisfies CompData
    }));
    if (mode === "clustered") {
      const labels = ["Clients", "Edge", "Services", "Async", "Data", "External"];
      const cols = new Map<number, number>();
      for (const c of bp.components) { const p = positions[c.id]; if (p) cols.set(p.x, Math.min(cols.get(p.x) ?? Infinity, p.y)); }
      const tierOf: Record<string, number> = { frontend: 0, loadbalancer: 1, gateway: 1, auth: 2, backend: 2, worker: 3, queue: 3, database: 4, cache: 4, storage: 4, external: 5 };
      const seen = new Set<number>();
      for (const c of bp.components) {
        const p = positions[c.id];
        if (!p || seen.has(p.x)) continue;
        seen.add(p.x);
        out.push({ id: `tier-${p.x}`, type: "tier", position: { x: p.x, y: (cols.get(p.x) || 0) - 34 }, data: { label: labels[tierOf[c.kind] ?? 2] }, selectable: false, draggable: false });
      }
    }
    return out;
  }, [bp, positions, mode, sevById, counts, selection, related, active]);

  const edges = useMemo<Edge[]>(() => bp.connections.filter(c => positions[c.from] && positions[c.to]).map(c => {
    const st = EDGE_STYLE[c.kind] || EDGE_STYLE.http;
    const on = related ? related.has(c.from) && related.has(c.to) && (c.from === active || c.to === active) : true;
    const color = `var(${st.color})`;
    return {
      id: c.id, source: c.from, target: c.to, label: c.label || undefined, type: mode === "TB" ? "smoothstep" : "default",
      animated: c.kind === "event",
      style: { stroke: color, strokeWidth: related && on ? 2.2 : 1.5, strokeDasharray: st.dash, opacity: on ? 1 : 0.15 },
      labelStyle: { opacity: on ? 1 : 0 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 }
    };
  }), [bp, positions, related, active, mode]);

  // Re-fit when the layout changes; centre on focus requests.
  useEffect(() => { const t = setTimeout(() => rf.fitView({ padding: 0.06, duration: 300 }), 30); return () => clearTimeout(t); }, [mode, bp, full, rf]);
  useEffect(() => {
    if (!focus) return;
    let target = focus.id;
    if (!positions[target]) {
      const ep = bp.endpoints.find(e => e.id === target)?.component || bp.collections.find(c => c.id === target)?.component;
      if (ep && positions[ep]) target = ep; else return;
    }
    const p = positions[target];
    rf.setCenter(p.x + NODE_W / 2, p.y + NODE_H / 2, { zoom: Math.max(rf.getZoom(), 1), duration: 400 });
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportAs = async (kind: "svg" | "png") => {
    const { svg, width, height } = topologySvg(bp, mode);
    const name = `${fileSlug(bp.project.name)}-topology.${kind}`;
    try { if (kind === "svg") downloadSvg(svg, name); else await downloadPng(svg, width, height, name); toast("success", `Exported ${name}`); }
    catch (e: any) { toast("error", "Export failed", e.message); }
  };

  if (bp.components.length === 0) return <EmptyState icon={<Boxes />} title="No components" body="This blueprint has no components to draw yet." />;

  return (
    <div className={cx("canvas-wrap", full && "fullscreen")}>
      <div className="canvas-toolbar">
        <div className="floating">
          <Segmented label="Layout" value={mode} onChange={setMode} options={[
            { id: "LR", label: "Left → right", title: "Hierarchical, left to right" },
            { id: "TB", label: "Top ↓ down", title: "Hierarchical, top to bottom" },
            { id: "clustered", label: "Tiers", title: "Clustered by tier" }
          ]} />
        </div>
        <div className="floating">
          <IconButton size="sm" label="Fit to view" onClick={() => rf.fitView({ padding: 0.15, duration: 300 })}><Scan /></IconButton>
          <IconButton size="sm" label={showLegend ? "Hide legend" : "Show legend"} active={showLegend} onClick={() => setShowLegend(s => !s)}><FileCode2 /></IconButton>
          <Dropdown align="end" items={[
            { label: "Export PNG", icon: <ImageIcon />, onSelect: () => exportAs("png") },
            { label: "Export SVG", icon: <FileCode2 />, onSelect: () => exportAs("svg") }
          ]} trigger={p => <IconButton size="sm" label="Export image" {...p}><ImageIcon /></IconButton>} />
          <IconButton size="sm" label={full ? "Exit fullscreen (Esc)" : "Fullscreen"} onClick={() => setFull(f => !f)}>{full ? <Minimize2 /> : <Maximize2 />}</IconButton>
        </div>
      </div>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodeClick={(_, n) => n.type === "component" && select(n.id, { navigate: false, focus: false })}
        onNodeMouseEnter={(_, n) => n.type === "component" && setHover(n.id)}
        onNodeMouseLeave={() => setHover(null)}
        onEdgeClick={(_, e) => select(e.id, { navigate: false, focus: false })}
        onPaneClick={() => select(null)}
        nodesDraggable nodesConnectable={false} elementsSelectable={false}
        minZoom={0.15} maxZoom={2.5} fitView proOptions={{ hideAttribution: true }}
        colorMode={theme}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--grid-dot)" />
        <Controls position="bottom-right" showInteractive={false} style={{ marginBottom: 150 }} />
        <MiniMap position="bottom-right" pannable zoomable nodeColor={n => (n.type === "component" ? `var(--k-${(n.data as CompData).c.kind})` : "transparent")} maskColor="rgba(0,0,0,0.35)" style={{ width: 170, height: 110 }} />
      </ReactFlow>
      {showLegend && (
        <div className="legend" aria-label="Legend">
          {Object.entries(EDGE_STYLE).filter(([k]) => bp.connections.some(c => c.kind === k)).map(([k, s]) => (
            <div key={k} className="legend-row"><span className={cx("legend-line", s.dash === "2 3" ? "dotted" : s.dash ? "dashed" : "")} style={{ borderColor: `var(${s.color})` }} />{s.label}</div>
          ))}
          <div className="legend-row faint" style={{ marginTop: 2 }}>Hover a node to trace its connections</div>
        </div>
      )}
    </div>
  );
}

export default function TopologyCanvas() {
  return <ReactFlowProvider><Canvas /></ReactFlowProvider>;
}
