import { memo, useEffect, useMemo, useState } from "react";
import { ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, Handle, Position, MarkerType, useReactFlow, type Node, type Edge, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Database, Network, List, KeyRound, Link2 } from "lucide-react";
import { toMongooseModel, toMermaidER, type Collection } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Badge, CodeBlock, EmptyState, IdChip, MethodBadge, SearchInput, Segmented } from "../../components/ui";
import { layoutCollections, ENTITY_W } from "../../lib/layout";
import { cx } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";
import { useTheme } from "../../context/AppContext";

type EntityData = { c: Collection; state: string };
const MAX_FIELDS = 14;

const EntityNode = memo(function EntityNode({ data }: NodeProps<Node<EntityData>>) {
  const { c, state } = data;
  return (
    <div className={cx("entity", state)}>
      <Handle type="target" position={Position.Left} />
      <div className="entity-head"><Database />{c.name}<span className="faint mono" style={{ marginLeft: "auto", fontSize: 10, fontWeight: 400 }}>{c.id}</span></div>
      {c.fields.slice(0, MAX_FIELDS).map(f => (
        <div key={f.name} className="entity-field">
          <span className="truncate">{f.name}{f.required ? "" : "?"}</span>
          <span className="t" title={f.type}>{f.type}</span>
          <span className="row" style={{ gap: 2 }}>
            {f.primary && <span className="flag pk">PK</span>}
            {f.ref && <span className="flag fk">FK</span>}
            {f.unique && !f.primary && <span className="flag uq">UQ</span>}
          </span>
        </div>
      ))}
      {c.fields.length > MAX_FIELDS && <div className="entity-more">+{c.fields.length - MAX_FIELDS} more fields</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
});
const nodeTypes = { entity: EntityNode };

function ErDiagram() {
  const { blueprint: bp, selection, select, focus, hover, setHover } = useWorkspace();
  const { theme } = useTheme();
  const rf = useReactFlow();
  const pos = useMemo(() => layoutCollections(bp), [bp]);
  const active = hover || selection;
  const related = useMemo(() => {
    if (!active || !bp.collections.some(c => c.id === active)) return null;
    const s = new Set([active]);
    for (const c of bp.collections) for (const f of c.fields) {
      if (c.id === active && f.ref) s.add(f.ref);
      if (f.ref === active) s.add(c.id);
    }
    return s;
  }, [active, bp]);
  const nodes = useMemo<Node[]>(() => bp.collections.filter(c => pos[c.id]).map(c => ({
    id: c.id, type: "entity", position: { x: pos[c.id].x, y: pos[c.id].y }, width: ENTITY_W, height: pos[c.id].h,
    data: { c, state: c.id === selection ? "selected" : related && !related.has(c.id) ? "dim" : "" } satisfies EntityData
  })), [bp, pos, selection, related]);
  const edges = useMemo<Edge[]>(() => bp.collections.flatMap(c => c.fields.filter(f => f.ref && pos[f.ref] && f.ref !== c.id).map(f => {
    const on = !related || (related.has(c.id) && related.has(f.ref!) && (c.id === active || f.ref === active));
    return {
      id: `${c.id}.${f.name}`, source: f.ref!, target: c.id, label: f.name,
      style: { stroke: "var(--accent)", strokeWidth: 1.5, opacity: on ? 1 : 0.15 }, labelStyle: { opacity: on ? 1 : 0 },
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--accent)" }
    };
  })), [bp, pos, related, active]);
  useEffect(() => {
    if (!focus || !pos[focus.id]) return;
    const p = pos[focus.id];
    rf.setCenter(p.x + ENTITY_W / 2, p.y + p.h / 2, { zoom: Math.max(rf.getZoom(), 0.9), duration: 400 });
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!bp.collections.length) return <EmptyState icon={<Database />} title="No collections" body="This blueprint does not model any data yet." />;
  return (
    <div className="canvas-wrap">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.15} maxZoom={2} colorMode={theme}
        onNodeClick={(_, n) => select(n.id, { navigate: false, focus: false })} onPaneClick={() => select(null)}
        onNodeMouseEnter={(_, n) => setHover(n.id)} onNodeMouseLeave={() => setHover(null)}
        nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--grid-dot)" />
        <Controls position="bottom-right" showInteractive={false} />
      </ReactFlow>
      <div className="legend">
        <div className="legend-row"><span className="flag pk">PK</span>Primary key</div>
        <div className="legend-row"><span className="flag fk">FK</span>Reference (ObjectId ref)</div>
        <div className="legend-row"><span className="flag uq">UQ</span>Unique index</div>
      </div>
    </div>
  );
}

function CollectionsList() {
  const { blueprint: bp, selection, select } = useWorkspace();
  const [q, setQ] = useState("");
  const current = bp.collections.find(c => c.id === selection) || bp.collections[0];
  const list = bp.collections.filter(c => !q.trim() || fuzzyScore(q, `${c.id} ${c.name} ${c.fields.map(f => f.name).join(" ")}`) > 0);
  const usedBy = current ? bp.endpoints.filter(e => e.collections.includes(current.id)) : [];
  const referencedBy = current ? bp.collections.filter(c => c.fields.some(f => f.ref === current.id)) : [];
  if (!current) return <EmptyState icon={<Database />} title="No collections" />;
  return (
    <div className="split">
      <div className="split-list">
        <div className="split-list-head"><SearchInput placeholder="Search collections or fields" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Search collections" /></div>
        {list.map(c => (
          <button key={c.id} className={cx("list-row", c.id === current.id && "active")} onClick={() => select(c.id, { navigate: false, focus: false })}>
            <Database width={14} color="var(--k-database)" /><span className="grow truncate">{c.name}</span><span className="faint mono" style={{ fontSize: 11 }}>{c.fields.length}</span>
          </button>
        ))}
      </div>
      <div className="split-detail">
        <div className="ep-head"><h2 style={{ fontFamily: "var(--font-mono)" }}>{current.name}</h2><IdChip id={current.id} />{current.component && <><span className="faint">owned by</span><IdChip id={current.component} onClick={() => select(current.component!, { navigate: true })} /></>}</div>
        {current.description && <p className="muted">{current.description}</p>}
        <div className="card">
          <table className="param-table">
            <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Constraints</th><th>Description</th></tr></thead>
            <tbody>{current.fields.map(f => (
              <tr key={f.name}>
                <td className="mono">{f.name}</td><td className="mono faint">{f.type}</td><td>{f.required ? "yes" : <span className="faint">no</span>}</td>
                <td><span className="row" style={{ gap: 3, flexWrap: "wrap" }}>
                  {f.primary && <Badge tone="warning" square><KeyRound />PK</Badge>}
                  {f.ref && <button className="id-chip" onClick={() => select(f.ref!, { navigate: false })}><Link2 width={10} />&nbsp;{f.ref}</button>}
                  {f.unique && <Badge tone="violet" square>unique</Badge>}
                  {f.index && !f.unique && <Badge square>index</Badge>}
                </span></td>
                <td className="muted">{f.description}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {current.indexes.length > 0 && <div><div className="section-title" style={{ marginBottom: 6 }}>Compound indexes</div>{current.indexes.map((ix, i) => <div key={i} className="mono" style={{ fontSize: 12 }}>{`{ ${ix.fields.map(f => `${f}: 1`).join(", ")} }`} {ix.unique && <Badge tone="violet" square>unique</Badge>}</div>)}</div>}
        <div className="ov-grid">
          <div className="card"><div className="card-header"><div className="card-title">Used by endpoints</div><span className="faint">{usedBy.length}</span></div>
            <div className="ov-list">{usedBy.length === 0 ? <div className="faint" style={{ padding: 12, fontSize: 12 }}>No endpoint touches this collection.</div> : usedBy.map(e => <button key={e.id} className="ov-list-row" onClick={() => select(e.id, { navigate: true })}><MethodBadge method={e.method} /><span className="mono truncate grow">{e.path}</span></button>)}</div></div>
          <div className="card"><div className="card-header"><div className="card-title">Referenced by</div><span className="faint">{referencedBy.length}</span></div>
            <div className="ov-list">{referencedBy.length === 0 ? <div className="faint" style={{ padding: 12, fontSize: 12 }}>No other collection references this one.</div> : referencedBy.map(c => <button key={c.id} className="ov-list-row" onClick={() => select(c.id, { navigate: false })}><Database width={13} color="var(--k-database)" /><span className="grow truncate">{c.name}</span><span className="faint mono">{c.fields.filter(f => f.ref === current.id).map(f => f.name).join(", ")}</span></button>)}</div></div>
        </div>
        <CodeBlock title={`models/${current.name}.js · Mongoose`} lang="js" code={toMongooseModel(current, bp)} maxHeight={420} />
      </div>
    </div>
  );
}

export default function SchemaExplorer() {
  const { blueprint } = useWorkspace();
  const [view, setView] = useState<"diagram" | "list" | "mermaid">(() => (localStorage.getItem("im-schema-view") as any) || "diagram");
  useEffect(() => localStorage.setItem("im-schema-view", view), [view]);
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="ws-subnav" style={{ height: 40 }}>
        <span className="faint" style={{ fontSize: 12 }}>{blueprint.collections.length} collections · {blueprint.collections.reduce((n, c) => n + c.fields.length, 0)} fields · MongoDB</span>
        <Segmented label="Schema view" value={view} onChange={setView} options={[
          { id: "diagram", label: "Diagram", icon: <Network /> }, { id: "list", label: "Collections", icon: <List /> }, { id: "mermaid", label: "Mermaid" }
        ]} />
      </div>
      {view === "diagram" && <ReactFlowProvider><ErDiagram /></ReactFlowProvider>}
      {view === "list" && <CollectionsList />}
      {view === "mermaid" && <div className="split-detail"><CodeBlock title="er.mmd" lang="mermaid" code={toMermaidER(blueprint)} /></div>}
    </div>
  );
}
