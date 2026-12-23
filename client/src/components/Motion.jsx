import { createContext, useContext, useId } from "react";
import { AnimatePresence, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import { useInView, useMotionPaused } from "../lib/motion";
import { cx } from "../lib/format";

/**
 * The motion system. Drawings carry a signal that sweeps through them by itself
 * (`lib/sweep`). Parts and panels move on calm springs. Text only rises a little. Page content arrives with plain CSS (`arrive`, `reveal`), so it is
 * there even if this code never loads; springs are for things people touch.
 */
export const SPRING = {
  plug: { type: "spring", stiffness: 380, damping: 32 },
  panel: { type: "spring", stiffness: 340, damping: 36 },
  mark: { type: "spring", stiffness: 520, damping: 38 },
  loose: { type: "spring", stiffness: 70, damping: 9, mass: 0.8 }
};

const features = () => import("../lib/motionFeatures").then(x => x.default);

/** Wraps the app once. Movement follows the visitor's system setting and the pause button. */
export function MotionRoot({ children }) {
  const paused = useMotionPaused();
  return (
    <LazyMotion features={features}>
      <MotionConfig reducedMotion={paused ? "always" : "user"} transition={SPRING.panel}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/** Comes into place once, when it is scrolled to. Its children can follow one by one with `--i`. */
export function Reveal({ as: Tag = "div", className, children, ...rest }) {
  const [ref, seen] = useInView({ threshold: 0.12, once: true });
  return (
    <Tag ref={ref} className={cx("reveal", seen && "seen", className)} {...rest}>
      {children}
    </Tag>
  );
}

/** A marker that slides between the items of one group. Render it inside the current item. */
const MarkGroup = createContext("mark");
export function Marks({ children }) {
  const id = useId();
  return <MarkGroup.Provider value={id}>{children}</MarkGroup.Provider>;
}
export function Mark({ className }) {
  return <m.span aria-hidden className={className} layoutId={useContext(MarkGroup)} transition={SPRING.mark} />;
}

/** Shade and a panel over the page. `kind` picks how the panel arrives. */
const ARRIVE = {
  dialog: { away: { opacity: 0, y: 26, scale: 0.96 }, here: { opacity: 1, y: 0, scale: 1 } },
  drawer: { away: { x: "100%" }, here: { x: 0 } }
};
export function Over({ open, onClose, kind = "dialog", place, children }) {
  const box = ARRIVE[kind];
  return (
    <AnimatePresence>
      {open && (
        <m.div key="shade" className="overlay" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} />
      )}
      {open && (
        <m.div key="place" className={place} initial={box.away} animate={box.here} exit={{ ...box.away, transition: { duration: 0.14 } }} transition={SPRING.panel}>
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

export { m, AnimatePresence };
