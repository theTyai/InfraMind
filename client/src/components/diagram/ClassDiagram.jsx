import { useId, useMemo } from "react";
import { layoutView, linePath } from "../../lib/viewLayout";
import { LAYER_ONE, LayerIcon } from "./LayerIcon";
import { toneOf } from "./SystemDiagram";
import { cx } from "../../lib/format";

const W = 252, HEAD = 46, ROW = 20, MOST = 9;
const clip = (t, n) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const shown = (list, all) => (all ? list : list.slice(0, MOST));
const simple = p => (p.startsWith("{") ? "input" : p.split("=")[0].trim());

/**
 * Classes for object-oriented stacks, modules for the rest. Every function can
 * be opened. `open` holds the boxes that list everything they have.
 */
export function ClassDiagram({ view, onPick, picked, onOpen, open }) {
  const sizeOf = n => {
    const all = open?.has(n.id);
    const rows = [n.fields, n.methods].reduce((sum, list) => sum + (list.length ? shown(list, all).length * ROW + 14 + (list.length > MOST ? ROW : 0) : 0), 0);
    return { w: W, h: HEAD + rows };
  };
  const d = useMemo(() => layoutView(view, "LR", { sizeOf }), [view, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const arrow = useId();
  const uses = new Set(picked ? view.edges.filter(e => e.from === picked || e.to === picked).flatMap(e => [e.from, e.to]) : []);
  return (
    <svg className="class-diagram" viewBox={`${d.x - 12} ${d.y - 12} ${d.width + 24} ${d.height + 24}`} width={d.width + 24} height={d.height + 24} role="group" aria-label={`Modules of ${view.title}`}>
      <defs>
        <marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M1 1.5 9 5 1 8.5" className="line-arrow" />
        </marker>
      </defs>
      {view.edges.map(e => {
        const r = d.edges[e.id];
        const on = picked && (e.from === picked || e.to === picked);
        return r && <path key={e.id} className={cx("class-line", e.kind === "database" && "link", on && "on", picked && !on && "off")} d={linePath(r.points)} markerEnd={`url(#${arrow})`} />;
      })}
      {view.nodes.map(n => {
        const p = d.nodes[n.id], all = open?.has(n.id);
        let y = HEAD;
        const more = (list, what) => {
          if (list.length <= MOST) return null;
          y += ROW;
          return (
            <text className="class-more" x="12" y={y - 6} role="button" tabIndex={0} onClick={e => (e.stopPropagation(), onOpen?.(n.id))} onKeyDown={e => e.key === "Enter" && (e.stopPropagation(), onOpen?.(n.id))}>
              {all ? "Show less" : `${list.length - MOST} more ${what}`}
            </text>
          );
        };
        return (
          <g
            key={n.id}
            transform={`translate(${p.x} ${p.y})`}
            className={cx("class-box", toneOf(n.kind), onPick && "pickable", picked === n.id && "picked", picked && !uses.has(n.id) && picked !== n.id && "far")}
            role={onPick ? "button" : undefined}
            tabIndex={onPick ? 0 : undefined}
            aria-label={n.name}
            onClick={() => onPick?.(n.id)}
            onKeyDown={e => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick?.(n.id))}
          >
            <rect className="card-body" width={p.w} height={p.h} rx="5" />
            <path className="class-head" d={`M0 ${HEAD}V5a5 5 0 0 1 5-5h${p.w - 10}a5 5 0 0 1 5 5v${HEAD - 5}z`} />
            <g transform="translate(12 14)" className="card-icon">
              <LayerIcon layer={n.kind} size={17} />
            </g>
            <text className="class-name" x="38" y="21">
              {clip(n.name, 27)}
            </text>
            <text className="class-kind" x="38" y="36">
              {view.style === "collection" ? "collection" : `${view.style === "class" ? "class" : "module"}, ${LAYER_ONE[n.kind]}`}
            </text>
            {n.fields.length > 0 && (y += 7) && (
              <>
                {shown(n.fields, all).map(f => {
                  y += ROW;
                  return (
                    <text key={f.name} className={cx("class-row", f.key)} x="12" y={y - 6}>
                      <tspan>{clip(f.name, 18)}</tspan>
                      <tspan className="class-type" dx="6">
                        {clip(String(f.type), 28 - Math.min(18, f.name.length))}
                      </tspan>
                      <title>{`${f.name}: ${f.type}`}</title>
                    </text>
                  );
                })}
                {more(n.fields, "fields")}
              </>
            )}
            {n.methods.length > 0 && (y += 7) && (
              <>
                {n.fields.length > 0 && <path className="class-rule" d={`M0 ${y - 1}H${p.w}`} />}
                {shown(n.methods, all).map(m => {
                  y += ROW;
                  const args = m.params.map(simple).join(", ");
                  return (
                    <text key={m.name} className={cx("class-row fn", m.internal && "inner")} x="12" y={y - 6}>
                      <title>{`${m.name}(${m.params.join(", ")})${m.returns ? ` returns ${m.returns}` : ""}`}</title>
                      <tspan>{clip(m.name, 30)}</tspan>
                      <tspan className="class-type">({clip(args, Math.max(1, 31 - m.name.length))})</tspan>
                    </text>
                  );
                })}
                {more(n.methods, "functions")}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
