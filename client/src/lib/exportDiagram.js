import { downloadBlob, downloadText } from "./download";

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
