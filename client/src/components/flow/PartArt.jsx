import { cx } from "../../lib/format";

/**
 * Every part of a system is a module you could patch into a rack. Each kind has
 * its own face, drawn 152 by 60, that shows what the part does. The moving bits
 * only run while the module is busy.
 */
export const FACE_W = 152;
export const FACE_H = 60;

const Screen = () => (
  <>
    <rect className="i-line" x="14" y="9" width="92" height="46" rx="4" />
    <path className="i-line" d="M14 19H106" />
    <circle className="i-fill" cx="20" cy="14" r="1.8" />
    <circle className="i-fill" cx="26" cy="14" r="1.8" />
    <rect className="i-hot go-blink" x="20" y="25" width="30" height="24" rx="2" />
    <path className="i-line" d="M57 28H98M57 35H92M57 42H98M57 49H78" />
    <path className="i-fill go-nudge" d="M118 26v20l5-4.6 3.6 7.8 3.8-1.8-3.6-7.6 6.8-.6z" />
  </>
);
const Switch = () => (
  <>
    <path className="i-line" d="M12 14H42M12 30H40M12 46H42M110 14H140M112 30H140M110 46H140" />
    <circle className="i-fill" cx="76" cy="30" r="24" />
    <g className="go-turn">
      <circle className="i-none" cx="76" cy="30" r="24" />
      <rect className="i-paper" x="73" y="8" width="6" height="22" rx="3" />
    </g>
  </>
);
const Splitter = () => (
  <>
    <path className="i-line bold" d="M14 30H56C76 30 72 12 96 12M56 30H96M56 30C76 30 72 48 96 48" />
    <circle className="i-fill" cx="56" cy="30" r="8" />
    {[12, 30, 48].map((y, i) => (
      <rect key={y} className="i-fill go-blink" style={{ animationDelay: `${i * 0.2}s` }} x="98" y={y - 7} width="38" height="14" rx="3" />
    ))}
  </>
);
const Lock = () => (
  <>
    <circle className="i-fill" cx="38" cy="30" r="23" />
    <g className="go-turn slow">
      <circle className="i-none" cx="38" cy="30" r="23" />
      <circle className="i-paper" cx="38" cy="25" r="6" />
      <path className="i-paper" d="M35.4 27h5.2l3 15h-11.2z" />
    </g>
    {[0, 1, 2, 3].map(i => (
      <circle key={i} className={cx(i < 3 ? "i-fill" : "i-line", "go-blink")} style={{ animationDelay: `${i * 0.14}s` }} cx={80 + i * 18} cy="22" r="5.5" />
    ))}
    <path className="i-line bold" d="M75 42H138" />
  </>
);
const Service = () => (
  <>
    {[26, 60].map((x, i) => (
      <g key={x}>
        <circle className="i-fill" cx={x} cy="26" r="14" />
        <path className={cx("i-paper-line", !i && "go-turn")} d={i ? `M${x} 26L${x + 8} 17` : `M${x} 26V14`} style={{ transformOrigin: `${x}px 26px` }} />
        <path className="i-line" d={`M${x - 10} 50H${x + 10}`} />
      </g>
    ))}
    {[34, 22, 42, 28, 38, 18].map((h, i) => (
      <rect key={i} className="i-fill go-level" style={{ animationDelay: `${i * -0.17}s` }} x={90 + i * 9} y={51 - h} width="5.5" height={h} />
    ))}
  </>
);
const reel = x => (
  <g key={x}>
    <circle className="i-fill" cx={x} cy="28" r="20" />
    <g className="go-reel" style={{ transformOrigin: `${x}px 28px` }}>
      <circle className="i-none" cx={x} cy="28" r="20" />
      {[0, 120, 240].map(a => (
        <circle key={a} className="i-face" r="5" cx={x + 11 * Math.cos((a * Math.PI) / 180)} cy={28 + 11 * Math.sin((a * Math.PI) / 180)} />
      ))}
    </g>
  </g>
);
const Tape = () => (
  <>
    {[42, 110].map(reel)}
    <path className="i-line bold" d="M42 51H110" />
    <rect className="i-fill" x="68" y="45" width="16" height="11" rx="2" />
  </>
);
const Line = () => (
  <>
    <path className="i-line bold" d="M10 47H142" />
    <g className="go-belt">
      {[0, 1, 2, 3, 4].map(i => (
        <rect key={i} className={i === 4 ? "i-hot" : "i-fill"} x={14 + i * 25} y="19" width="19" height="22" rx="3" />
      ))}
    </g>
    <path className="i-line" d="M14 10H34M118 10h18m-5-4 5 4-5 4" />
  </>
);
const Platters = () => (
  <>
    {[42, 29, 16].map((y, i) => (
      <g key={y}>
        <path className="i-fill" d={`M14 ${y}v6c0 5 14 8 30 8s30-3 30-8v-6z`} />
        <ellipse className={i === 2 ? "i-face-line" : "i-fill"} cx="44" cy={y} rx="30" ry="8" />
      </g>
    ))}
    {[12, 24, 36, 48].map((y, i) => (
      <g key={y}>
        <rect className="i-fill" x="90" y={y - 3} width="6" height="6" />
        <path className="i-line go-write" style={{ animationDelay: `${i * 0.18}s` }} d={`M103 ${y}H${[138, 128, 138, 120][i]}`} pathLength="1" />
      </g>
    ))}
  </>
);
const Quick = () => (
  <>
    <path className="i-fill go-blink" d="M44 4 22 33h14l-5 23 24-31H40z" />
    {[0, 1, 2].flatMap(r =>
      [0, 1, 2, 3].map(c => (
        <rect key={`${r}${c}`} className={(r * 4 + c) % 3 ? "i-fill" : "i-line"} x={76 + c * 17} y={9 + r * 15} width="12" height="11" rx="2" />
      ))
    )}
  </>
);
const Drawers = () => (
  <>
    {[0, 1, 2].flatMap(c =>
      [0, 1].map(r => (
        <g key={`${c}${r}`} className={c === 1 && r === 0 ? "go-nudge" : undefined}>
          <rect className={c === 1 && r === 0 ? "i-fill" : "i-line"} x={14 + c * 43} y={8 + r * 24} width="37" height="19" rx="3" />
          <path className={c === 1 && r === 0 ? "i-paper-line" : "i-line bold"} d={`M${27 + c * 43} ${18 + r * 24}h11`} />
        </g>
      ))
    )}
  </>
);
const World = () => (
  <>
    <circle className="i-line bold" cx="46" cy="30" r="22" />
    <path className="i-line" d="M24 30H68M28 18H64M28 42H64" />
    <ellipse className="i-line go-spin-flat" cx="46" cy="30" rx="10" ry="22" />
    <path className="i-line bold go-nudge" d="M92 40 122 12M104 10h20v20" />
  </>
);

const FACES = {
  frontend: Screen,
  gateway: Switch,
  loadbalancer: Splitter,
  auth: Lock,
  backend: Service,
  worker: Tape,
  queue: Line,
  database: Platters,
  cache: Quick,
  storage: Drawers,
  external: World
};

export function Face({ kind }) {
  const Art = FACES[kind] || Service;
  const known = FACES[kind] ? kind : "backend";
  return (
    <g className="face" style={{ "--face": `var(--f-${known})` }} aria-hidden>
      <rect className="face-plate" width={FACE_W} height={FACE_H} rx="6" />
      <Art />
    </g>
  );
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** A module at 168 by 116, or without its name when `small` (168 by 76). */
export function Module({ kind, name, tech, small, lamp }) {
  const h = small ? 76 : 116;
  return (
    <g className={cx("mod", kind === "external" && "outside")}>
      <rect className="mod-edge" y="4" width="168" height={h} rx="12" />
      <rect className="mod-body" width="168" height={h} rx="12" />
      <g transform="translate(8 8)">
        <Face kind={kind} />
      </g>
      {!small && (
        <>
          <text className="mod-name" x="12" y="88">
            {clip(name, 20)}
          </text>
          <text className="mod-tech" x="12" y="105">
            {clip(tech || "", 25)}
          </text>
        </>
      )}
      {lamp && <circle className={cx("mod-lamp", lamp)} cx="155" cy="101" r="5" />}
    </g>
  );
}

/** One module on its own. */
export function PartPicture({ kind, size = 96, className }) {
  return (
    <svg className={cx("part-picture", className)} viewBox="0 0 168 81" width={size} aria-hidden>
      <Module kind={kind} small />
    </svg>
  );
}
