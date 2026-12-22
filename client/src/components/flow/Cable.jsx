import { cx } from "../../lib/format";
import { LINE_STYLE } from "../../lib/drawing";

/** A patch cable: shadow, jacket, coloured core with its stripe, and a plug at each end. */
export function Cable({ d, points, kind = "http", state, index = 0, thin, children }) {
  const style = LINE_STYLE[kind] || LINE_STYLE.http;
  const start = points[0],
    end = points[points.length - 1];
  return (
    <g className={cx("cable", thin && "thin", state)} style={{ "--cable": `var(${style.color})`, "--i": index }}>
      <path className="cable-shade" d={d} pathLength="1" />
      <path className="cable-core" d={d} pathLength="1" />
      {style.stripe && !thin && <path className="cable-stripe" d={d} strokeDasharray={style.stripe} />}
      <Plug at={start} />
      <Plug at={end} />
      {children}
    </g>
  );
}

function Plug({ at }) {
  return (
    <g className="plug" transform={`translate(${at.x} ${at.y})`}>
      <circle className="plug-ring" r="6.5" />
      <circle className="plug-tip" r="2.6" />
    </g>
  );
}
