import { downloadPng, downloadSvg } from "./exportDiagram";

const COPY = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "font-family", "font-size", "font-weight", "font-style", "text-anchor"];

/** A copy of a drawing on the page that looks the same anywhere: every style it gets from the stylesheet is written into it. */
export function standaloneSvg(svg) {
  const copy = svg.cloneNode(true);
  const from = [svg, ...svg.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
  from.forEach((el, i) => {
    const style = getComputedStyle(el);
    to[i].removeAttribute("class");
    if (el !== svg) to[i].setAttribute("style", COPY.map(k => `${k}:${style.getPropertyValue(k)}`).join(";"));
  });
  const box = svg.viewBox.baseVal;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", box.width);
  copy.setAttribute("height", box.height);
  copy.removeAttribute("style");
  const back = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: box.width, height: box.height, fill: getComputedStyle(document.documentElement).getPropertyValue("--bench").trim() || "#fff" })) back.setAttribute(k, v);
  copy.insertBefore(back, copy.firstChild);
  return { svg: new XMLSerializer().serializeToString(copy), width: box.width, height: box.height };
}

/** Saves a drawing as a picture. `kind` is svg or png. */
export async function saveDrawing(svg, kind, name) {
  const out = standaloneSvg(svg);
  if (kind === "svg") downloadSvg(out.svg, `${name}.svg`);
  else await downloadPng(out.svg, out.width, out.height, `${name}.png`);
  return `${name}.${kind}`;
}
