import { NODE_H, NODE_W } from "../../lib/drawing";
import { cx } from "../../lib/format";
import { TechIcon } from "../diagram/TechIcon";
import { toneOf } from "../diagram/SystemDiagram";

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** One part of a system: what it is, its name and what it is built with. Only the icon when `small`. */
export function Module({ kind, name, tech, small, lamp, w = NODE_W, h = NODE_H }) {
  const icon = small ? Math.round(h * 0.46) : 20;
  const box = { width: w, height: h, rx: small ? 4 : 5 };
  return (
    <g className={cx("mod", toneOf(kind), kind === "external" && "outside")}>
      <rect className="mod-body" {...box} />
      <rect className="mod-edge" {...box} />
      {kind !== "external" && <path className="mod-tone" d={`M1.5 6V${h - 6}`} />}
      <rect className="mod-ping" {...box} aria-hidden />
      <g className="mod-icon" transform={`translate(${small ? (w - icon) / 2 : 14} ${(h - icon) / 2})`}>
        <TechIcon technology={tech} kind={kind} size={icon} />
      </g>
      {!small && (
        <>
          <text className="mod-name" x="45" y={h / 2 - 3}>
            {clip(name, 17)}
          </text>
          <text className="mod-tech" x="45" y={h / 2 + 14}>
            {clip(tech || "", 22)}
          </text>
        </>
      )}
      {lamp && <circle className={cx("mod-lamp", lamp)} cx={w - 12} cy="12" r="4" />}
    </g>
  );
}

/** One part on its own. */
export function PartPicture({ kind, size = 96, className }) {
  return (
    <svg className={cx("part-picture", className)} viewBox="-1 -1 100 49" width={size} aria-hidden>
      <Module kind={kind} small w={98} h={47} />
    </svg>
  );
}
