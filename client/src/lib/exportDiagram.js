import { layoutDrawing, routePath, LINE_STYLE } from "./drawing";
import { downloadBlob, downloadText } from "./download";

// The downloaded drawing stays plain, so it prints well and opens in any editor.
const NODE_W = 190;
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
    block = 54;
  const width = Math.max(d.width + pad * 2, 640);
  const height = d.height + pad * 2 + head + block;
  const line = cssVar("--sheet-line", "#cfe0ff"),
    sheet = cssVar("--sheet", "#123f94"),
    part = cssVar("--sheet-part", "#1a4ba6"),
    dim = cssVar("--sheet-text-2", "#bcd2fb");
  const fallback = { "--sheet-line": "#cfe0ff", "--sheet-data": "#8ce6c8" };
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Archivo, Segoe UI, sans-serif">`,
    `<rect width="100%" height="100%" fill="${sheet}"/>`,
    `<rect x="16" y="16" width="${width - 32}" height="${height - 32}" fill="none" stroke="${line}" stroke-width="1.5"/>`,
    `<text x="${pad}" y="${pad + 6}" fill="#fff" font-size="20" font-weight="650">${esc(bp.project.name)}</text>`,
    `<g transform="translate(${(width - d.width) / 2},${pad + head})">`
  ];
  for (const c of d.columns) out.push(`<text x="${c.x}" y="16" fill="${dim}" font-size="13">${esc(c.label)}</text>`);
  for (const c of bp.connections) {
    const pts = d.edges[c.id];
    if (!pts) continue;
    const st = LINE_STYLE[c.kind] || LINE_STYLE.http;
    const color = cssVar(st.color, fallback[st.color]);
    const end = pts[pts.length - 1];
    out.push(
      `<path d="${routePath(pts, mode)}" fill="none" stroke="${color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}/><circle cx="${end.x}" cy="${end.y}" r="3.4" fill="${color}"/>`
    );
  }
  for (const c of bp.components) {
    const p = d.nodes[c.id];
    if (!p) continue;
    out.push(
      `<g transform="translate(${p.x},${p.y})"><rect width="${NODE_W}" height="${NODE_H}" rx="3" fill="${part}" stroke="${line}" stroke-width="1.4"/>` +
        `<text x="12" y="26" fill="#fff" font-size="14" font-weight="650">${esc(clip(c.name, 22))}</text>` +
        `<text x="12" y="46" fill="${dim}" font-size="12">${esc(clip(c.technology || c.kind, 28))}</text><title>${esc(c.id)}</title></g>`
    );
  }
  out.push("</g>");
  const cells = [
    ["Drawing", "System map"],
    ["Parts", String(bp.components.length)],
    ["Connections", String(bp.connections.length)]
  ];
  cells.forEach(([k, v], i) =>
    out.push(
      `<g transform="translate(${width - 16 - (cells.length - i) * 130},${height - 16 - block})"><rect width="130" height="${block}" fill="${sheet}" stroke="${line}" stroke-width="1.5"/><text x="12" y="21" fill="${dim}" font-size="12">${k}</text><text x="12" y="41" fill="#fff" font-size="15" font-weight="650">${v}</text></g>`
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
