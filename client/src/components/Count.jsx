import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "../lib/motion";

/** A number that counts from where it was to where it is now, once it can be seen. */
export function Count({ value }) {
  const reduced = useReducedMotion();
  const [ref, seen] = useInView({ threshold: 0.5, once: true });
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (!seen || reduced) return;
    const start = from.current;
    let began,
      frame = requestAnimationFrame(function tick(now) {
        began ??= now;
        const t = Math.min(1, (now - began) / 700);
        from.current = Math.round(start + (value - start) * (1 - (1 - t) ** 3));
        setShown(from.current);
        if (t < 1) frame = requestAnimationFrame(tick);
      });
    return () => cancelAnimationFrame(frame);
  }, [value, seen, reduced]);
  return (
    <b ref={ref}>
      <span aria-hidden>{reduced ? value : shown}</span>
      <span className="sr-only">{value}</span>
    </b>
  );
}
