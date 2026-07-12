import type { Blueprint } from "@inframind/engine";
import { layoutTopology, NODE_W, NODE_H, type LayoutMode } from "./layout";
import { downloadBlob, downloadText } from "./download";

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export const EDGE_STYLE: Record<string, { color: string; dash?: string; label: string }> = {
  http: { color: "--accent", label: "HTTP / RPC" },
  database: { color: "--k-database", label: "Database access" },
  event: { color: "--warning", dash: "6 4", label: "Async event" },
  auth: { color: "--k-auth", dash: "2 3", label: "Auth / identity" },
  dataflow: { color: "--text-3", dash: "6 4", label: "Data flow" }
};

/** Standalone SVG of the topology with resolved theme colours (no foreignObject, so it rasterises cleanly). */
export function topologySvg(bp: Blueprint, mode: LayoutMode): { svg: string; width: number; height: number } {
  const pos = layoutTopology(bp, mode);
  const xs = Object.values(pos).map(p => p.x), ys = Object.values(pos).map(p => p.y);
  const minX = Math.min(0, ...xs), minY = Math.min(0, ...ys);
  const pad = 40;
  const width = Math.max(...xs, 0) - minX + NODE_W + pad * 2;
  const height = Math.max(...ys, 0) - minY + NODE_H + pad * 2 + 30;
  const P = (id: string) => ({ x: pos[id].x - minX + pad, y: pos[id].y - minY + pad + 30 });
  const bg = cssVar("--bg", "#090b10"), surface = cssVar("--surface", "#141923"), border = cssVar("--border", "#252b36");
  const text = cssVar("--text", "#e8ecf3"), text3 = cssVar("--text-3", "#687386");
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Inter, Segoe UI, sans-serif">`);
  parts.push(`<rect width="100%" height="100%" fill="${bg}"/>`);
  parts.push(`<text x="${pad}" y="${pad}" fill="${text}" font-size="16" font-weight="600">${esc(bp.project.name)} · architecture</text>`);
  const markers = new Set<string>();
  for (const c of bp.connections) {
    if (!pos[c.from] || !pos[c.to]) continue;
    const st = EDGE_STYLE[c.kind] || EDGE_STYLE.http;
    const color = cssVar(st.color, "#6c8cff");
    const mid = `m-${c.kind}`;
    if (!markers.has(mid)) { markers.add(mid); parts.push(`<defs><marker id="${mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker></defs>`); }
    const a = P(c.from), b = P(c.to);
    let d: string;
    if (mode === "TB") d = `M${a.x + NODE_W / 2},${a.y + NODE_H} C${a.x + NODE_W / 2},${a.y + NODE_H + 40} ${b.x + NODE_W / 2},${b.y - 40} ${b.x + NODE_W / 2},${b.y}`;
    else if (b.x > a.x + NODE_W / 2) d = `M${a.x + NODE_W},${a.y + NODE_H / 2} C${a.x + NODE_W + 50},${a.y + NODE_H / 2} ${b.x - 50},${b.y + NODE_H / 2} ${b.x},${b.y + NODE_H / 2}`;
    else d = `M${a.x + NODE_W / 2},${a.y + NODE_H} C${a.x + NODE_W / 2},${a.y + NODE_H + 60} ${b.x + NODE_W / 2},${b.y + NODE_H + 60} ${b.x + NODE_W / 2},${b.y + NODE_H}`;
    parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""} marker-end="url(#${mid})"/>`);
  }
  for (const c of bp.components) {
    if (!pos[c.id]) continue;
    const p = P(c.id);
    const kc = cssVar(`--k-${c.kind}`, "#6c8cff");
    parts.push(`<g transform="translate(${p.x},${p.y})"><rect width="${NODE_W}" height="${NODE_H}" rx="8" fill="${surface}" stroke="${border}"/>`
      + `<rect width="3" height="${NODE_H}" rx="1.5" fill="${kc}"/>`
      + `<text x="14" y="28" fill="${text}" font-size="13" font-weight="600">${esc(clip(c.name, 28))}</text>`
      + `<text x="14" y="48" fill="${text3}" font-size="11">${esc(clip(c.technology || c.kind, 34))}</text>`
      + `<text x="14" y="66" fill="${kc}" font-size="10" font-family="JetBrains Mono, monospace">${esc(c.id)} · ${esc(c.kind)}</text></g>`);
  }
  parts.push("</svg>");
  return { svg: parts.join(""), width, height };
}

export function downloadSvg(svg: string, filename: string) {
  downloadText(svg, filename, "image/svg+xml");
}

export async function downloadPng(svg: string, width: number, height: number, filename: string, scale = 2) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("Could not render the diagram.")); img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("Could not encode PNG.");
    downloadBlob(blob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
