import { memo, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  MarkerType,
  useReactFlow
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Database, KeyRound } from "lucide-react";
import { toMongooseModel, toMermaidER } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Badge, CodeBlock, EmptyState, MethodBadge, SearchInput, Segmented } from "../../components/ui";
import { layoutCollections, ENTITY_W } from "../../lib/layout";
import { cx, plural } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";
import { useTheme } from "../../context/AppContext";

const MAX_FIELDS = 14;

const EntityNode = memo(function EntityNode({ data }) {
  const { c, state } = data;
  return (
    <div className={cx("entity", state)}>
      <Handle type="target" position={Position.Left} />
      <div className="entity-head">
        <Database />
        {c.name}
      </div>
      {c.fields.slice(0, MAX_FIELDS).map(f => (
        <div key={f.name} className="entity-field">
          <span className="truncate">
            {f.name}
            {f.required ? "" : "?"}
          </span>
          <span className="t" title={f.type}>
            {f.type}
          </span>
          <span className="row" style={{ gap: 2 }}>
            {f.primary && <span className="flag pk">Key</span>}
            {f.ref && <span className="flag fk">Link</span>}
            {f.unique && !f.primary && <span className="flag uq">Unique</span>}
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
    for (const c of bp.collections)
      for (const f of c.fields) {
        if (c.id === active && f.ref) s.add(f.ref);
        if (f.ref === active) s.add(c.id);
      }
    return s;
  }, [active, bp]);
  const nodes = useMemo(
    () =>
      bp.collections
        .filter(c => pos[c.id])
        .map(c => ({
          id: c.id,
          type: "entity",
          position: { x: pos[c.id].x, y: pos[c.id].y },
          width: ENTITY_W,
          height: pos[c.id].h,
          data: { c, state: c.id === active && related ? "selected" : related && !related.has(c.id) ? "dim" : "" }
        })),
    [bp, pos, active, related]
  );
  const edges = useMemo(
    () =>
      bp.collections.flatMap(c =>
        c.fields
          .filter(f => f.ref && pos[f.ref] && f.ref !== c.id)
          .map(f => {
            const on = !related || (related.has(c.id) && related.has(f.ref) && (c.id === active || f.ref === active));
            return {
              id: `${c.id}.${f.name}`,
              source: f.ref,
              target: c.id,
              label: f.name,
              animated: Boolean(related && on),
              style: { stroke: "var(--sheet-line)", strokeWidth: 1.4, opacity: on ? 1 : 0.15 },
              labelStyle: { opacity: related && on ? 1 : 0 },
              labelBgStyle: { opacity: related && on ? 1 : 0 },
              markerEnd: { type: MarkerType.ArrowClosed, color: "var(--sheet-line)" }
            };
          })
      ),
    [bp, pos, related, active]
  );
  useEffect(() => {
    if (!focus || !pos[focus.id]) return;
    const p = pos[focus.id];
    rf.setCenter(p.x + ENTITY_W / 2, p.y + p.h / 2, { zoom: Math.max(rf.getZoom(), 0.9), duration: 400 });
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!bp.collections.length)
    return <EmptyState icon={<Database />} title="No collections" body="This blueprint does not model any data yet." />;
  return (
    <div className="canvas-wrap sheet-surface">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.15}
        maxZoom={2}
        colorMode={theme}
        onNodeClick={(_, n) => select(n.id, { navigate: false, focus: false })}
        onPaneClick={() => select(null)}
        onNodeMouseEnter={(_, n) => setHover(n.id)}
        onNodeMouseLeave={() => setHover(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background id="minor" variant={BackgroundVariant.Lines} gap={20} color="var(--sheet-grid)" />
        <Background id="major" variant={BackgroundVariant.Lines} gap={100} color="var(--sheet-grid-major)" />
        <Controls position="bottom-right" showInteractive={false} />
      </ReactFlow>
      <div className="legend">
        <span>
          <span className="flag pk">Key</span>Identifies the record
        </span>
        <span>
          <span className="flag fk">Link</span>Points to another collection
        </span>
        <span>
          <span className="flag uq">Unique</span>No two can be the same
        </span>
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
        <div className="split-list-head">
          <SearchInput
            placeholder="Search collections or fields"
            value={q}
            onChange={e => setQ(e.target.value)}
            onClear={() => setQ("")}
            aria-label="Search collections"
          />
        </div>
        {list.map(c => (
          <button
            key={c.id}
            className={cx("list-row", c.id === current.id && "active")}
            onClick={() => select(c.id, { focus: false, quiet: true })}
          >
            <Database width={14} color="var(--k-database)" />
            <span className="grow truncate">{c.name}</span>
            <span className="faint mono" style={{ fontSize: 11 }}>
              {c.fields.length}
            </span>
          </button>
        ))}
      </div>
      <div className="split-detail">
        <div className="ep-head">
          <h2>{current.name}</h2>
                    {current.component && (
            <>
              <span className="muted">Kept by</span>
              <Ref id={current.component} navigate />
            </>
          )}
        </div>
        {current.description && <p className="muted">{current.description}</p>}
        <div className="card">
          <table className="param-table">
            <thead>
              <tr>
                <th>Field</th>
                <th>Type</th>
                <th>Required</th>
                <th>Constraints</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {current.fields.map(f => (
                <tr key={f.name}>
                  <td className="mono">{f.name}</td>
                  <td className="mono faint">{f.type}</td>
                  <td>{f.required ? "yes" : <span className="faint">no</span>}</td>
                  <td>
                    <span className="row" style={{ gap: 3, flexWrap: "wrap" }}>
                      {f.primary && (
                        <Badge tone="warning" square>
                          <KeyRound />
                          Key
                        </Badge>
                      )}
                      {f.ref && (
                        <Ref id={f.ref} quiet />
                      )}
                      {f.unique && (
                        <Badge tone="violet" square>
                          Unique
                        </Badge>
                      )}
                      {f.index && !f.unique && <Badge square>Indexed</Badge>}
                    </span>
                  </td>
                  <td className="muted">{f.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {current.indexes.length > 0 && (
          <div>
            <div className="section-title" style={{ marginBottom: 6 }}>
              Combined indexes
            </div>
            {current.indexes.map((ix, i) => (
              <div key={i} className="mono" style={{ fontSize: 12 }}>
                {`{ ${ix.fields.map(f => `${f}: 1`).join(", ")} }`}{" "}
                {ix.unique && (
                  <Badge tone="violet" square>
                    Unique
                  </Badge>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="ov-grid">
          <div className="card">
            <div className="card-header">
              <div className="card-title">Used by these endpoints</div>
              <span className="faint">{usedBy.length}</span>
            </div>
            <div className="ov-list">
              {usedBy.length === 0 ? (
                <div className="faint" style={{ padding: 12, fontSize: 12 }}>
                  No endpoint touches this collection.
                </div>
              ) : (
                usedBy.map(e => (
                  <button key={e.id} className="ov-list-row" onClick={() => select(e.id, { navigate: true })}>
                    <MethodBadge method={e.method} />
                    <span className="mono truncate grow">{e.path}</span>
                  </button>
                ))
              )}
            </div>
          </div>
          <div className="card">
            <div className="card-header">
              <div className="card-title">Linked from</div>
              <span className="faint">{referencedBy.length}</span>
            </div>
            <div className="ov-list">
              {referencedBy.length === 0 ? (
                <div className="faint" style={{ padding: 12, fontSize: 12 }}>
                  No other collection links here.
                </div>
              ) : (
                referencedBy.map(c => (
                  <button key={c.id} className="ov-list-row" onClick={() => select(c.id, { quiet: true })}>
                    <Database width={13} color="var(--k-database)" />
                    <span className="grow truncate">{c.name}</span>
                    <span className="faint mono">
                      {c.fields
                        .filter(f => f.ref === current.id)
                        .map(f => f.name)
                        .join(", ")}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
        <CodeBlock title={`models/${current.name}.js (Mongoose)`} lang="js" code={toMongooseModel(current, bp)} maxHeight={420} />
      </div>
    </div>
  );
}

export default function SchemaExplorer() {
  const { blueprint } = useWorkspace();
  const [view, setView] = useState(() => localStorage.getItem("im-schema-view") || "diagram");
  useEffect(() => localStorage.setItem("im-schema-view", view), [view]);
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="ws-subnav">
        <span className="muted">
          {plural(blueprint.collections.length, "collection")} with {blueprint.collections.reduce((n, c) => n + c.fields.length, 0)} fields
        </span>
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { id: "diagram", label: "Diagram" },
            { id: "list", label: "Details" },
            { id: "mermaid", label: "Mermaid" }
          ]}
        />
      </div>
      {view === "diagram" && (
        <ReactFlowProvider>
          <ErDiagram />
        </ReactFlowProvider>
      )}
      {view === "list" && <CollectionsList />}
      {view === "mermaid" && (
        <div className="split-detail">
          <CodeBlock title="er.mmd" lang="mermaid" code={toMermaidER(blueprint)} />
        </div>
      )}
    </div>
  );
}
