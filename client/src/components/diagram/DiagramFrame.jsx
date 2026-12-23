import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Code2, Copy, Download, FileCode2, Image as ImageIcon, Maximize2, Minimize2, Minus, Plus, Scan, Spline } from "lucide-react";
import { CodeBlock, Dropdown, IconButton, Segmented } from "../ui";
import { useToast } from "../../context/AppContext";
import { copyText, downloadText, fileSlug } from "../../lib/download";
import { saveDrawing } from "../../lib/exportSvg";
import { cx } from "../../lib/format";

const clamp = k => Math.max(0.25, Math.min(3, k));

/**
 * Holds one drawing: move it, zoom it, open it full screen, read it as Mermaid
 * text or take it with you. `source` is the Mermaid text, `tools` are extra
 * controls that belong to this drawing, `footer` sits under it.
 */
export function DiagramFrame({ title, source, tools, footer, children, name, height, className }) {
  const toast = useToast();
  const [mode, setMode] = useState("visual");
  const [full, setFull] = useState(false);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [moving, setMoving] = useState(false);
  const area = useRef(null);
  const touched = useRef(false);
  const file = fileSlug(name || title);

  const fit = useCallback(() => {
    const box = area.current;
    const svg = box?.querySelector(".df-move > svg");
    if (!svg || !box.clientWidth) return;
    const w = Number(svg.getAttribute("width")) || 1, h = Number(svg.getAttribute("height")) || 1;
    setSize(s => (s.w === w && s.h === h ? s : { w, h }));
    // Small text helps nobody, so a wide drawing starts at its left edge instead of shrinking further.
    const k = Math.max(0.72, Math.min(1.15, (box.clientWidth - 24) / w, full || height === "fill" ? (box.clientHeight - 24) / h : 9));
    setView({ k, x: Math.max(12, (box.clientWidth - w * k) / 2), y: full || height === "fill" ? Math.max(12, (box.clientHeight - h * k) / 2) : 12 });
  }, [full, height]);

  useLayoutEffect(() => {
    touched.current = false;
    fit();
  }, [fit, name, mode]);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !area.current) return;
    const watch = new ResizeObserver(() => !touched.current && fit());
    watch.observe(area.current);
    return () => watch.disconnect();
  }, [fit, mode]);
  useEffect(() => {
    if (!full) return;
    const h = e => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setFull(false));
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [full]);

  const zoom = useCallback((by, at) => {
    touched.current = true;
    const box = area.current.getBoundingClientRect();
    const p = at || { x: box.width / 2, y: box.height / 2 };
    setView(v => {
      const k = clamp(v.k * by);
      return { k, x: p.x - ((p.x - v.x) / v.k) * k, y: p.y - ((p.y - v.y) / v.k) * k };
    });
  }, []);
  // The wheel scrolls the page as usual. With Ctrl, or a pinch on a trackpad, it zooms.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const wheel = e => {
      if (!e.ctrlKey && !e.metaKey && !full) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0022), { x: e.clientX - box.left, y: e.clientY - box.top });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, full, mode]);

  const drag = e => {
    if (e.button !== 0 || e.target.closest("[role=button], button")) return;
    const start = { x: e.clientX, y: e.clientY, v: view };
    touched.current = true;
    setMoving(true);
    const move = ev => setView({ ...start.v, x: start.v.x + ev.clientX - start.x, y: start.v.y + ev.clientY - start.y });
    const up = () => {
      setMoving(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const keys = e => {
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (e.target !== e.currentTarget) return;
    if (step) {
      e.preventDefault();
      touched.current = true;
      setView(v => ({ ...v, x: v.x + step[0], y: v.y + step[1] }));
    } else if (e.key === "+" || e.key === "=") zoom(1.2);
    else if (e.key === "-") zoom(1 / 1.2);
    else if (e.key === "0") fit();
  };

  const save = async kind => {
    try {
      toast("success", `Downloaded ${await saveDrawing(area.current.querySelector(".df-move > svg"), kind, file)}`);
    } catch (e) {
      toast("error", "Download failed", e.message);
    }
  };
  const fill = height === "fill" || full;
  return (
    <figure className={cx("diagram-frame", full && "fullscreen", fill && "fill", className)}>
      <figcaption>
        <strong className="truncate">{title}</strong>
        {tools}
        <span className="grow" />
        {source && (
          <Segmented
            label="Show as"
            value={mode}
            onChange={setMode}
            options={[
              { id: "visual", label: "Diagram", icon: <Spline /> },
              { id: "source", label: "Mermaid", icon: <Code2 /> }
            ]}
          />
        )}
        {mode === "visual" && (
          <span className="df-zoom hide-sm" role="group" aria-label="Zoom">
            <IconButton size="sm" label="Zoom out" onClick={() => zoom(1 / 1.2)}>
              <Minus />
            </IconButton>
            <button className="df-percent" onClick={() => ((touched.current = false), fit())} title="Fit to the space">
              {Math.round(view.k * 100)}%
            </button>
            <IconButton size="sm" label="Zoom in" onClick={() => zoom(1.2)}>
              <Plus />
            </IconButton>
          </span>
        )}
        <Dropdown
          align="end"
          items={[
            ...(mode === "visual"
              ? [
                  { label: "Fit to the space", icon: <Scan />, onSelect: () => ((touched.current = false), fit()) },
                  { separator: true },
                  { label: "Picture (PNG)", icon: <ImageIcon />, onSelect: () => save("png") },
                  { label: "Vector (SVG)", icon: <FileCode2 />, onSelect: () => save("svg") }
                ]
              : []),
            ...(source
              ? [
                  { label: "Mermaid file", icon: <Code2 />, onSelect: () => downloadText(source, `${file}.mmd`) },
                  { label: "Copy as Mermaid", icon: <Copy />, onSelect: async () => (await copyText(source), toast("success", "Copied")) }
                ]
              : [])
          ]}
          trigger={p => (
            <IconButton size="sm" label="Download this diagram" {...p}>
              <Download />
            </IconButton>
          )}
        />
        <IconButton size="sm" label={full ? "Leave full screen" : "Full screen"} shortcut={full ? "Esc" : undefined} onClick={() => setFull(f => !f)}>
          {full ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
      </figcaption>
      {mode === "source" ? (
        <div className="df-source">
          <CodeBlock code={source} lang="mermaid" lineNumbers maxHeight={fill ? 4000 : 520} />
        </div>
      ) : (
        <div
          ref={area}
          className={cx("df-area bench-surface", moving && "moving")}
          style={fill ? undefined : { height: size.h ? Math.min(height || 620, size.h * view.k + 24) : height || 320 }}
          onPointerDown={drag}
          onKeyDown={keys}
          tabIndex={0}
          role="group"
          aria-label={`${title}. Drag to move, plus and minus to zoom, 0 to fit.`}
        >
          <div className="df-move" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            {children}
          </div>
        </div>
      )}
      {footer}
    </figure>
  );
}
