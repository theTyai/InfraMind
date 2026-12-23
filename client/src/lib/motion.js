import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
const media = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY) : null);

const KEY = "im-motion";
const watchers = new Set();
let paused = typeof document !== "undefined" && document.documentElement.dataset.motion === "off";

function watch(notify) {
  const m = media();
  m?.addEventListener?.("change", notify);
  watchers.add(notify);
  return () => {
    m?.removeEventListener?.("change", notify);
    watchers.delete(notify);
  };
}

/** Turns everything that moves by itself on or off, for this browser. */
export function setMotionPaused(next) {
  paused = next;
  document.documentElement.dataset.motion = next ? "off" : "on";
  try {
    localStorage.setItem(KEY, next ? "off" : "on");
  } catch {
    /* private mode */
  }
  watchers.forEach(notify => notify());
}
export const useMotionPaused = () =>
  useSyncExternalStore(
    watch,
    () => paused,
    () => false
  );

/** True when the visitor asked for less movement, in their system or with the pause button. */
export const useReducedMotion = () =>
  useSyncExternalStore(
    watch,
    () => paused || Boolean(media()?.matches),
    () => false
  );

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

/**
 * Moves through `count` steps by itself, `seconds` on each, and starts again at
 * the end. `within` runs from 0 to 1 inside a step. Picking a step plays it once
 * and stays there.
 */
export function useSteps(count, { seconds = 5, active = true } = {}) {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ step: 0, within: 0, picked: false });
  const { step, within, picked } = state;
  const running = active && !reduced && !(picked && within >= 1);
  useEffect(() => {
    if (!running) return;
    let last,
      frame = requestAnimationFrame(function tick(now) {
        const passed = Math.min(80, now - (last ?? now)) / 1000 / seconds;
        last = now;
        setState(s => {
          const next = s.within + passed;
          if (next < 1) return { ...s, within: next };
          return s.picked ? { ...s, within: 1 } : { step: (s.step + 1) % count, within: 0, picked: false };
        });
        frame = requestAnimationFrame(tick);
      });
    return () => cancelAnimationFrame(frame);
  }, [running, count, seconds]);
  const pick = useCallback(i => setState({ step: i, within: 0, picked: true }), []);
  return { step, within: reduced ? 1 : within, pick };
}

/** Calls `next` every so often while `on`, for sections that play by themselves until someone takes over. */
export function useEvery(ms, on, next) {
  const latest = useRef(next);
  latest.current = next;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!on || reduced) return;
    const t = setInterval(() => latest.current(), ms);
    return () => clearInterval(t);
  }, [ms, on, reduced]);
}
