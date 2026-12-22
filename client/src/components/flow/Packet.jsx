import { useEffect, useRef } from "react";
import { thingIcon } from "../../lib/pictograms";

const SPEED = 230; // drawing units per second
const ease = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Something travelling along a line, leaving a bright trail. Remount it (with a key) to send it again. */
export function Packet({ d, about, frozen, reduced, onArrive, scale = 1 }) {
  const track = useRef(null);
  const token = useRef(null);
  const progress = useRef(0);
  const arrived = useRef(onArrive);
  arrived.current = onArrive;
  const Icon = thingIcon(about);

  useEffect(() => {
    const path = track.current;
    const length = path?.getTotalLength?.() || 0;
    if (!length) {
      const t = setTimeout(() => arrived.current?.());
      return () => clearTimeout(t);
    }
    const place = t => {
      const at = path.getPointAtLength(length * t);
      token.current.setAttribute("transform", `translate(${at.x} ${at.y}) scale(${scale})`);
      path.style.strokeDasharray = `${length * t} ${length}`;
    };
    if (reduced) {
      place(1);
      arrived.current?.();
      return;
    }
    place(ease(progress.current));
    if (frozen || progress.current >= 1) return;
    const duration = Math.min(2600, Math.max(850, (length / SPEED) * 1000));
    let last,
      frame = requestAnimationFrame(function tick(now) {
        // Cap the gap so a tab that was in the background does not jump ahead.
        progress.current = Math.min(1, progress.current + Math.min(50, now - (last ?? now)) / duration);
        last = now;
        place(ease(progress.current));
        if (progress.current < 1) frame = requestAnimationFrame(tick);
        else arrived.current?.();
      });
    return () => cancelAnimationFrame(frame);
  }, [d, frozen, reduced, scale]);

  return (
    <g className="packet" aria-hidden>
      <path ref={track} d={d} className="packet-trail" />
      <g ref={token}>
        <circle r="20" className="packet-halo" />
        <circle r="15" className="packet-body" />
        <Icon x={-9} y={-9} width={18} height={18} strokeWidth={2.1} />
      </g>
    </g>
  );
}

/** A light that runs through a cable for as long as it is shown. */
export function Traffic({ d, points, order = 0, tone }) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const seconds = Math.max(1.6, length / 85);
  return (
    <circle r="3.6" className="traffic" style={tone && { fill: tone }} aria-hidden>
      <animateMotion path={d} dur={`${seconds.toFixed(2)}s`} begin={`${(-((order * 0.61) % 1) * seconds).toFixed(2)}s`} repeatCount="indefinite" />
    </circle>
  );
}
