import { cx } from "../../lib/format";
import { LINE_STYLE } from "../../lib/drawing";

/** A line between two parts, with a socket at each end. `at` is when the sweep passes, in seconds. */
export function Cable({ d, points, kind = "http", state, index = 0, at = 0, thin, children }) {
  const style = LINE_STYLE[kind] || LINE_STYLE.http;
  const start = points[0],
    end = points[points.length - 1];
  return (
    <g className={cx("cable", thin && "thin", state)} style={{ "--cable": `var(${style.color})`, "--i": index, "--at": at }}>
      <path className="cable-core" d={d} pathLength="1" />
      {style.stripe && !thin && <path className="cable-stripe" d={d} strokeDasharray={style.stripe} />}
      <path className="cable-pulse" d={d} pathLength="1" />
      <Plug at={start} />
      <Plug at={end} />
      {children}
    </g>
  );
}

function Plug({ at }) {
  return (
    <g className="plug" transform={`translate(${at.x} ${at.y})`}>
      <circle className="plug-ring" r="3.4" />
    </g>
  );
}
