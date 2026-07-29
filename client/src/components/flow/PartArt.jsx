import { cx } from "../../lib/format";

/**
 * Small isometric pictures, one for each kind of part.
 * World axes: x runs down-right, y runs down-left, z runs up.
 */
const COS = 0.866,
  SIN = 0.5;
export const iso = (x, y, z = 0) => [(x - y) * COS, (x + y) * SIN - z];
const n = v => Math.round(v * 100) / 100;
const pts = list => list.map(p => iso(...p).map(n).join(",")).join(" ");

/** Transforms that lay a flat drawing onto one face of a box. */
const onTop = (x, y, z) => {
  const [e, f] = iso(x, y, z);
  return `matrix(${COS} ${SIN} ${-COS} ${SIN} ${n(e)} ${n(f)})`;
};
/** Face looking down-left (constant y): u runs along x, v runs down. */
const onLeft = (x, y, z) => {
  const [e, f] = iso(x, y, z);
  return `matrix(${COS} ${SIN} 0 1 ${n(e)} ${n(f)})`;
};
/** Face looking down-right (constant x): u runs from front to back, v runs down. */
const onRight = (x, y, z) => {
  const [e, f] = iso(x, y, z);
  return `matrix(${COS} ${-SIN} 0 1 ${n(e)} ${n(f)})`;
};

/** A box whose base corner is x,y,z. */
function Box({ x, y, z = 0, w, d, h, className }) {
  const X = x + w,
    Y = y + d,
    Z = z + h;
  return (
    <g className={cx("a-box", className)}>
      <polygon className="a-left" points={pts([[x, Y, Z], [X, Y, Z], [X, Y, z], [x, Y, z]])} />
      <polygon className="a-right" points={pts([[X, Y, Z], [X, y, Z], [X, y, z], [X, Y, z]])} />
      <polygon className="a-top" points={pts([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]])} />
    </g>
  );
}
/** An upright cylinder centred on x,y. */
function Drum({ x = 0, y = 0, z = 0, r, h }) {
  const [cx0, base] = iso(x, y, z);
  const rx = n(r * 1.2247),
    ry = n(r * 0.7071),
    top = base - h;
  return (
    <g>
      <path className="a-left" d={`M${n(cx0 - rx)},${n(top)} V${n(base)} A${rx},${ry} 0 0 0 ${n(cx0)},${n(base + ry)} V${n(top)}Z`} />
      <path className="a-right" d={`M${n(cx0 + rx)},${n(top)} V${n(base)} A${rx},${ry} 0 0 1 ${n(cx0)},${n(base + ry)} V${n(top)}Z`} />
      <ellipse className="a-top" cx={n(cx0)} cy={n(top)} rx={rx} ry={ry} />
    </g>
  );
}
const Slab = () => <Box x={-27} y={-27} z={-4} w={54} d={54} h={4} className="a-slab" />;

const Screen = () => (
  <>
    <Box x={-7} y={-7} w={14} d={8} h={5} />
    <Box x={-24} y={-6} z={4} w={48} d={4} h={36} />
    <g transform={onLeft(-24, -2, 40)}>
      <rect className="a-glass" x="3" y="3" width="42" height="30" />
      <path className="a-ink" d="M3 9H45" />
      <circle className="a-dot" cx="6.6" cy="6" r="1.2" />
      <circle className="a-dot" cx="10.6" cy="6" r="1.2" />
      <rect className="a-lit a-blink" x="7" y="13" width="17" height="15" />
      <path className="a-ink bold" d="M28 15H41M28 20H41M28 25H36" />
    </g>
    <Box x={-17} y={12} w={32} d={11} h={2} />
  </>
);
const Gate = () => (
  <>
    <g transform={onTop(0, 0, 0)}>
      <path className="a-ink" strokeDasharray="5 4" d="M-26 0H26" />
    </g>
    <Box x={-5} y={-24} w={10} d={9} h={34} />
    <Box x={-5} y={15} w={10} d={9} h={34} />
    <Box x={-7} y={-26} z={34} w={14} d={52} h={8} />
    <g transform={onRight(7, 26, 42)}>
      <path className="a-lit-line" d="M18 4H34M30 1.4L34 4L30 6.6" />
    </g>
  </>
);
const Splitter = () => (
  <>
    <g transform={onTop(0, 0, 0)}>
      <path className="a-ink bold" d="M-18 0H16M0 0V-19H16M0 0V19H16" />
    </g>
    <Box x={-25} y={-9} w={18} d={18} h={22} />
    <Box x={13} y={-24} w={11} d={11} h={11} />
    <Box x={13} y={-5} w={11} d={11} h={11} />
    <Box x={13} y={14} w={11} d={11} h={11} />
  </>
);
const Padlock = () => {
  const [ax, ay] = iso(-10, 8, 25);
  const [bx, by] = iso(10, 8, 25);
  return (
    <>
      <path className="a-shackle under" d={`M${ax},${ay} v-10 C${ax},${ay - 26} ${bx},${by - 26} ${bx},${by - 10} v10`} />
      <path className="a-shackle" d={`M${ax},${ay} v-10 C${ax},${ay - 26} ${bx},${by - 26} ${bx},${by - 10} v10`} />
      <Box x={-18} y={-2} w={36} d={16} h={26} />
      <g transform={onLeft(-18, 14, 26)}>
        <circle className="a-lit a-blink" cx="18" cy="11" r="4" />
        <path className="a-lit a-blink" d="M16.4 12H19.6L20.6 20H15.4Z" />
      </g>
    </>
  );
};
const Rack = () => (
  <>
    <Box x={-18} y={-18} w={36} d={36} h={46} />
    <g transform={onLeft(-18, 18, 46)}>
      {[0, 1, 2].map(i => (
        <g key={i} transform={`translate(4 ${5 + i * 13})`}>
          <rect className="a-glass" width="28" height="9" />
          <circle className="a-lit a-blink" style={{ animationDelay: `${i * -0.7}s` }} cx="4.6" cy="4.5" r="1.7" />
          <path className="a-ink" d="M10 4.5H24" />
        </g>
      ))}
    </g>
    <g transform={onRight(18, 18, 46)}>
      <path className="a-ink" d="M5 9H31M5 14H31M5 19H31M5 24H31" />
    </g>
  </>
);
const COG = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4;
  const p = (r, t) => `${n(Math.cos(a + t) * r)},${n(Math.sin(a + t) * r)}`;
  return `${i ? "L" : "M"}${p(11, -0.26)} L${p(15.5, -0.17)} L${p(15.5, 0.17)} L${p(11, 0.26)}`;
}).join(" ");
const Machine = () => (
  <>
    <Box x={-21} y={-21} w={42} d={42} h={20} />
    <g transform={onLeft(-21, 21, 20)}>
      <path className="a-ink bold" d="M5 7H18M5 12H14" />
      <circle className="a-lit a-blink" cx="35" cy="9.5" r="2.4" />
    </g>
    {[20, 25].map((z, i) => (
      <g key={z} transform={onTop(0, 0, z)}>
        <g className="a-spin">
          <path className={i ? "a-cog" : "a-cog under"} d={`${COG}Z`} />
          {i > 0 && <circle className="a-hole" r="5" />}
        </g>
      </g>
    ))}
  </>
);
const Conveyor = () => (
  <>
    <Box x={-27} y={-11} w={54} d={22} h={12} />
    <g transform={onLeft(-27, 11, 12)}>
      {[7, 17, 27, 37, 47].map(x => (
        <circle key={x} className="a-ink fillless" cx={x} cy="6" r="3" />
      ))}
    </g>
    <g className="a-belt">
      {[-31, -13, 5].map(x => (
        <g key={x} className="a-parcel">
          <Box x={x} y={-6} z={12} w={12} d={12} h={11} />
        </g>
      ))}
    </g>
  </>
);
const Disks = () => (
  <>
    {[0, 14, 28].map((z, i) => (
      <g key={z}>
        <Drum z={z} r={19} h={12} />
        <circle className="a-lit a-blink" style={{ animationDelay: `${i * -0.5}s` }} cx={-13} cy={n(-z + 5)} r="1.7" />
      </g>
    ))}
  </>
);
const Chip = () => (
  <>
    <g transform={onTop(0, 0, 0)}>
      <path className="a-ink bold" d="M-25 -12H25M-25 0H25M-25 12H25M-12 -25V25M0 -25V25M12 -25V25" />
    </g>
    <Box x={-18} y={-18} w={36} d={36} h={10} />
    <g transform={onTop(0, 0, 10)}>
      <rect className="a-ink fillless" x="-13" y="-13" width="26" height="26" />
    </g>
    <path className="a-lit a-bolt" d="M3 -44L-10 -22H-1L-5 -5L10 -28H1Z" />
  </>
);
const Crates = () => (
  <>
    {[
      [-22, -8, 0],
      [0, -20, 0],
      [0, 2, 0],
      [-10, -8, 20]
    ].map(([x, y, z]) => (
      <g key={`${x}${y}${z}`}>
        <Box x={x} y={y} z={z} w={20} d={20} h={20} />
        <g transform={onLeft(x, y + 20, z + 20)}>
          <path className="a-ink" d="M0 5H20M7 9H13" />
        </g>
      </g>
    ))}
  </>
);
const Planet = () => (
  <>
    <Drum r={10} h={5} />
    <g transform="translate(0 -31)">
      <circle className="a-globe" r="22" />
      <path className="a-ink" d="M-22 0H22M-19 -11H19M-19 11H19" />
      <ellipse className="a-ink fillless" rx="9" ry="22" />
      <path className="a-ink" d="M0 -22V22" />
    </g>
    <g className="a-orbit">
      <ellipse className="a-ink fillless" cx="0" cy="-31" rx="33" ry="10" transform="rotate(-18 0 -31)" />
    </g>
  </>
);

const ART = {
  frontend: Screen,
  gateway: Gate,
  loadbalancer: Splitter,
  auth: Padlock,
  backend: Rack,
  worker: Machine,
  queue: Conveyor,
  database: Disks,
  cache: Chip,
  storage: Crates,
  external: Planet
};
const HOLDS_DATA = new Set(["database", "cache", "storage"]);

/** The picture as an SVG group. Its slab is centred on 0,0 and it stands about 60 high. */
export function PartArt({ kind }) {
  const Shape = ART[kind] || Rack;
  return (
    <g className={cx("art", HOLDS_DATA.has(kind) && "holds-data", kind === "external" && "outside")} aria-hidden>
      <Slab />
      <Shape />
    </g>
  );
}

/** The same picture on its own. */
export function PartPicture({ kind, size = 72, className }) {
  return (
    <svg className={className} viewBox="-50 -66 100 100" width={size} height={size} aria-hidden>
      <PartArt kind={kind} />
    </svg>
  );
}
