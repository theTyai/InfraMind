import { layoutDrawing, routePath, LINE_STYLE } from "./drawing";
import { downloadBlob, downloadText } from "./download";

// The downloaded drawing stays plain, so it prints well and opens in any editor.
const NODE_W = 196;
const NODE_H = 62;

const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function cssVar(name, fallback) {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** Standalone SVG of the system map with resolved colours (no foreignObject, so it rasterises cleanly). */
export function topologySvg(bp, mode) {
  const d = layoutDrawing(bp, mode, { nodeW: NODE_W, nodeH: NODE_H });
  const pad = 48,
    head = 34,
    block = 34;
  const width = Math.max(d.width + pad * 2, 900);
  const height = d.height + pad * 2 + head + block;
  const ink = cssVar("--text", "#1b1f1d"),
    bench = cssVar("--bg", "#dee2db"),
    module = cssVar("--module", "#272d2a"),
    dim = cssVar("--text-2", "#434a46");
  const cable = { "--c-request": "#ec3f86", "--c-data": "#3a58ee", "--c-event": "#c98700", "--c-auth": "#0d8374", "--c-flow": "#6b5a94" };
  const used = Object.entries(LINE_STYLE).filter(([k]) => bp.connections.some(c => c.kind === k));
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Hanken Grotesk, Segoe UI, sans-serif">`,
    `<rect width="100%" height="100%" fill="${bench}"/>`,
    `<text x="${pad}" y="${pad + 6}" fill="${ink}" font-size="24" font-weight="750">${esc(bp.project.name)}</text>`,
    `<g transform="translate(${(width - d.width) / 2},${pad + head})">`
  ];
  for (const c of d.columns) out.push(`<text x="${c.x}" y="16" fill="${dim}" font-size="13">${esc(c.label)}</text>`);
  for (const c of bp.connections) {
    const pts = d.edges[c.id];
    if (!pts) continue;
    const st = LINE_STYLE[c.kind] || LINE_STYLE.http;
    const color = cssVar(st.color, cable[st.color]);
    const [start, end] = [pts[0], pts[pts.length - 1]];
    out.push(
      `<path d="${routePath(pts, mode)}" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round"/>` +
        (st.stripe ? `<path d="${routePath(pts, mode)}" fill="none" stroke="#fff" stroke-opacity="0.75" stroke-width="1.6" stroke-dasharray="${st.stripe}"/>` : "") +
        [start, end].map(p => `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#fff" stroke="${color}" stroke-width="3"/>`).join("")
    );
  }
  for (const c of bp.components) {
    const p = d.nodes[c.id];
    if (!p) continue;
    out.push(
      `<g transform="translate(${p.x},${p.y})"><rect width="${NODE_W}" height="${NODE_H}" rx="10" fill="${module}"/>` +
        `<text x="16" y="27" fill="#fff" font-size="15" font-weight="700">${esc(clip(c.name, 22))}</text>` +
        `<text x="16" y="46" fill="#aab3ad" font-size="12">${esc(clip(c.technology || c.kind, 28))}</text><title>${esc(c.id)}</title></g>`
    );
  }
  out.push("</g>");
  used.forEach(([, st], i) =>
    out.push(
      `<g transform="translate(${pad + i * 170},${height - 34})"><path d="M0 0H26" stroke="${cssVar(st.color, cable[st.color])}" stroke-width="4.5" stroke-linecap="round"/><text x="36" y="5" fill="${dim}" font-size="13">${st.label}</text></g>`
    )
  );
  out.push("</svg>");
  return { svg: out.join(""), width, height };
}

export function downloadSvg(svg, filename) {
  downloadText(svg, filename, "image/svg+xml");
}

export async function downloadPng(svg, width, height, filename, scale = 2) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    await new Promise((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Could not render the diagram."));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
    if (!blob) throw new Error("Could not encode PNG.");
    downloadBlob(blob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
