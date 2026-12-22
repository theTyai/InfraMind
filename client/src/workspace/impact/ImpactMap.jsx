import { useMemo } from "react";
import { impactMap, MAP } from "../../lib/impactMap";
import { cx, plural } from "../../lib/format";
import { useWorkspace } from "../WorkspaceContext";

const clip = s => (s.length > 20 ? `${s.slice(0, 19).trimEnd()}…` : s);

/** How a change travels from what you edit to the tests worth running again. */
export function ImpactMap({ analysis }) {
  const w = useWorkspace();
  const map = useMemo(() => impactMap(w.blueprint, analysis), [w.blueprint, analysis]);
  const names = useMemo(() => new Map([...analysis.diff.added, ...analysis.diff.modified, ...analysis.diff.removed].map(e => [e.id, e.name])), [analysis]);
  if (map.columns.length < 2) return null;
  const broken = new Set(analysis.breaking.filter(b => b.level === "breaking").map(b => b.artifactId));
  const nameOf = id => {
    const n = w.graph.index.get(id);
    return n ? (n.collection === "endpoints" ? `${n.artifact.method} ${n.artifact.path}` : n.name) : names.get(id) || id;
  };
  return (
    <div className="stack">
      <h3>How far it reaches</h3>
      <div className="impact-map" tabIndex={0} role="group" aria-label="How far the change reaches">
        <svg viewBox={`-4 0 ${map.width + 8} ${map.height}`} style={{ maxWidth: map.width + 8, minWidth: Math.min(map.width + 8, 780) }}>
          {map.lines.map(({ id, from, to }) => {
            const x1 = from.x + MAP.width, y1 = from.y + MAP.height / 2, y2 = to.y + MAP.height / 2;
            const mid = (x1 + to.x) / 2;
            return <path key={id} d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${to.x} ${y2}`} style={{ "--col": from.column }} pathLength={1} />;
          })}
          {map.columns.map((c, i) => (
            <g key={c.id} style={{ "--col": i }}>
              <text x={c.x} y={18} className="map-label">
                {c.label}
              </text>
              {c.more > 0 && (
                <text x={c.x + 10} y={MAP.top + c.shown.length * (MAP.height + MAP.gap) + 20} className="map-more">
                  and {plural(c.more, "more", "more")}
                </text>
              )}
            </g>
          ))}
          {map.nodes.map(n => {
            const known = w.graph.index.has(n.id);
            const pick = () => known && w.select(n.id);
            const name = nameOf(n.id);
            return (
              <g
                key={n.id}
                transform={`translate(${n.x} ${n.y})`}
                className={cx("map-node", map.columns[n.column].id === "changed" && "changed", broken.has(n.id) && "broken")}
                style={{ "--col": n.column }}
                {...(known && {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": `${name}${broken.has(n.id) ? ", breaks" : ""}`,
                  onClick: pick,
                  onKeyDown: e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick())
                })}
              >
                <title>{name}</title>
                <rect width={MAP.width} height={MAP.height} rx={3} />
                <text x={10} y={22}>
                  {clip(name)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const FIELD_WORD = { removed: "removed", type: "new type", required: "now required", unique: "now unique", ref: "new link", added: "added", added_required: "added, required" };

/** What stops working, what needs preparing, and which fields are behind it. */
export function Consequences({ analysis }) {
  const w = useWorkspace();
  const { breaking, fields } = analysis;
  const groups = [
    ["breaking", "This breaks", "Fix or announce these before you ship the change."],
    ["careful", "Prepare first", "These keep working if you get them ready beforehand."]
  ];
  return (
    <>
      {groups.map(([level, title, hint]) => {
        const items = breaking.filter(b => b.level === level);
        if (!items.length) return null;
        return (
          <div key={level} className={`consequences ${level}`}>
            <h3>
              {title} <span className="muted">{items.length}</span>
            </h3>
            <p className="muted">{hint}</p>
            <ul>
              {items.map(b => (
                <li key={b.id}>
                  {w.graph.index.has(b.artifactId) ? (
                    <button className="consequence" onClick={() => w.select(b.artifactId)}>
                      {b.message}
                    </button>
                  ) : (
                    b.message
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {breaking.length === 0 && analysis.diff.summary.total > 0 && <p className="no-break">Nothing that already works would break.</p>}
      {fields.length > 0 && (
        <div className="stack">
          <h3>Fields</h3>
          <ul className="field-list">
            {fields.map(f => (
              <li key={`${f.collection}.${f.field}.${f.kind}`}>
                <code>
                  {f.name}.{f.field}
                </code>
                <span>{FIELD_WORD[f.kind]}</span>
                <span className="muted">{f.endpoints.length ? `in ${plural(f.endpoints.length, "API request")}` : "in no API request"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
