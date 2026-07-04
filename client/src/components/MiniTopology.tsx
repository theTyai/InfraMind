import { useMemo } from "react";
import type { Blueprint } from "@inframind/engine";
import { layoutTopology, NODE_W, NODE_H, type LayoutMode } from "../lib/layout";
import { KindIcon } from "./common";

/** Lightweight, non-interactive SVG rendering of a topology (landing page, previews). */
export function MiniTopology({ bp, mode = "LR", highlight, compact }: { bp: Blueprint; mode?: LayoutMode; highlight?: string; compact?: boolean }) {
  const { pos, w, h } = useMemo(() => {
    const p = layoutTopology(bp, mode);
    const xs = Object.values(p).map(v => v.x), ys = Object.values(p).map(v => v.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    for (const k in p) p[k] = { x: p[k].x - minX + 20, y: p[k].y - minY + 20 };
    return { pos: p, w: Math.max(...xs) - minX + NODE_W + 40, h: Math.max(...ys) - minY + NODE_H + 40 };
  }, [bp, mode]);
  const neighbours = useMemo(() => new Set(highlight ? bp.connections.filter(c => c.from === highlight || c.to === highlight).flatMap(c => [c.from, c.to]) : []), [bp, highlight]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${bp.project.name} architecture diagram`}>
      <defs>
        <marker id="mt-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--border-strong)" /></marker>
        <marker id="mt-arrow-hi" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" /></marker>
      </defs>
      {bp.connections.map(c => {
        const a = pos[c.from], b = pos[c.to];
        if (!a || !b) return null;
        const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
        const back = x2 < x1;
        const d = back ? `M${a.x + NODE_W / 2},${a.y + NODE_H} C${a.x + NODE_W / 2},${a.y + NODE_H + 60} ${b.x + NODE_W / 2},${b.y + NODE_H + 60} ${b.x + NODE_W / 2},${b.y + NODE_H}` : `M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2},${y2}`;
        const hi = highlight && (c.from === highlight || c.to === highlight);
        return <path key={c.id} d={d} fill="none" stroke={hi ? "var(--accent)" : "var(--border-strong)"} strokeWidth={hi ? 2 : 1.4} strokeDasharray={c.kind === "event" ? "5 4" : undefined} markerEnd={`url(#${hi ? "mt-arrow-hi" : "mt-arrow"})`} opacity={highlight && !hi ? 0.35 : 1} style={c.kind === "event" ? { animation: "dash 1s linear infinite" } : undefined} />;
      })}
      {bp.components.map(c => {
        const p = pos[c.id];
        if (!p) return null;
        const dim = highlight && c.id !== highlight && !neighbours.has(c.id);
        return (
          <g key={c.id} transform={`translate(${p.x},${p.y})`} opacity={dim ? 0.35 : 1}>
            <rect width={NODE_W} height={NODE_H} rx={10} fill="var(--surface)" stroke={c.id === highlight ? "var(--accent)" : "var(--border)"} strokeWidth={c.id === highlight ? 2 : 1} />
            <rect width={3} height={NODE_H - 20} x={0} y={10} rx={1.5} fill={`var(--k-${c.kind})`} />
            <foreignObject x={14} y={12} width={NODE_W - 24} height={NODE_H - 20}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, fontFamily: "var(--font-sans)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, fontWeight: 600, color: "var(--text)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><KindIcon kind={c.kind} size={15} />{c.name}</div>
                {!compact && <div style={{ fontSize: 12, color: "var(--text-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.technology || c.kind}</div>}
              </div>
            </foreignObject>
          </g>
        );
      })}
    </svg>
  );
}
