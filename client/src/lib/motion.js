import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
const media = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY) : null);

/** True when the visitor asked their system for less movement. */
export function useReducedMotion() {
  return useSyncExternalStore(
    notify => {
      const m = media();
      m?.addEventListener?.("change", notify);
      return () => m?.removeEventListener?.("change", notify);
    },
    () => Boolean(media()?.matches),
    () => false
  );
}

/** Whether an element is on screen, so nothing animates where nobody can see it. */
export function useInView(options) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  const { threshold = 0.25, once = false } = options || {};
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting);
        if (entry.isIntersecting && once) io.disconnect();
      },
      { threshold }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold, once]);
  return [ref, inView];
}

const HOLD = 1100;

/**
 * Plays a list of steps one after another. A step ends when its packet arrives,
 * then rests long enough to read the caption before the next one starts.
 */
export function usePlayer(count, { auto = false, loop = false, active = true } = {}) {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ index: 0, running: auto, frozen: false, run: 0 });
  const [resting, setResting] = useState(false);
  const { index, running, frozen, run } = state;
  const playing = running && !frozen && !reduced;

  const go = useCallback(i => {
    setResting(false);
    setState(s => ({ index: i, running: false, frozen: false, run: s.run + 1 }));
  }, []);
  const restart = useCallback(() => {
    setResting(false);
    setState(s => ({ index: 0, running: true, frozen: false, run: s.run + 1 }));
  }, []);
  const toggle = () => {
    if (playing) return setState(s => ({ ...s, frozen: true }));
    if (frozen) return setState(s => ({ ...s, frozen: false, running: true }));
    if (index >= count - 1) return restart();
    setResting(false);
    setState(s => ({ index: s.index + 1, running: true, frozen: false, run: s.run + 1 }));
  };
  const arrive = useCallback(() => setResting(true), []);

  useEffect(() => {
    if (!resting || !playing || !active) return;
    const last = index >= count - 1;
    const t = setTimeout(
      () => {
        setResting(false);
        setState(s => {
          if (!last) return { ...s, index: s.index + 1, run: s.run + 1 };
          return loop ? { ...s, index: 0, run: s.run + 1 } : { ...s, running: false };
        });
      },
      last ? HOLD * 2 : HOLD
    );
    return () => clearTimeout(t);
  }, [resting, playing, active, index, count, loop]);

  return { index, run, playing, frozen: frozen || !active, resting, reduced, count, go, toggle, restart, arrive };
}

/** Follows a media query. */
export function useMedia(query) {
  const [matches, setMatches] = useState(() => Boolean(typeof window !== "undefined" && window.matchMedia?.(query)?.matches));
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list?.addEventListener) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** How far the page has been scrolled through a tall section, from 0 to 1. The page itself scrolls as usual. */
export function useScrollThrough() {
  const ref = useRef(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const room = box.height - window.innerHeight;
      const next = room > 0 ? Math.min(1, Math.max(0, -box.top / room)) : 1;
      // Whole percents are enough, and save drawing again for every pixel.
      setProgress(Math.round(next * 100) / 100);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);
  return [ref, progress];
}
