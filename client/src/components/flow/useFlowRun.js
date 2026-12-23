import { useCallback, useEffect, useMemo, useState } from "react";
import { availableEvents, createSimulation, dispatch, transitionKey } from "@systemwright/engine";

/** A run worth watching: the first written test run, or the shortest way to a finish. */
export function mainRun(wf) {
  if (wf.scenarios?.length) return wf.scenarios[0];
  const via = new Map([[wf.initial, null]]);
  const queue = [wf.initial];
  while (queue.length) {
    const at = queue.shift();
    if (at !== wf.initial && wf.states.find(s => s.id === at)?.terminal) {
      const events = [];
      for (let t = via.get(at); t; t = via.get(t.from)) events.unshift(t.event);
      return { name: "Shortest way through", events, guards: {} };
    }
    for (const t of availableEvents(wf, at))
      if (!via.has(t.to)) {
        via.set(t.to, t);
        queue.push(t.to);
      }
  }
  return null;
}

/** Walks a flow one step at a time, letting each move play out before it counts. */
export function useFlowRun(wf, { active = true } = {}) {
  const [sim, setSim] = useState(() => createSimulation(wf));
  const [past, setPast] = useState([]);
  const [move, setMove] = useState(null); // { index, run, next }
  const [script, setScript] = useState(null); // { name, events, guards, at }

  const indexOf = h => wf.transitions.findIndex(t => t.from === h.from && t.to === h.state && t.event === h.event);

  const fire = useCallback(
    (event, guards) => {
      const next = dispatch(wf, sim, event, guards);
      const step = next.history[next.history.length - 1];
      if (step.rejected) return setSim(next);
      setMove({ index: indexOf(step), run: Date.now(), next });
    },
    [wf, sim] // eslint-disable-line react-hooks/exhaustive-deps
  );
  /** Take exactly this transition, even when others share its event. */
  const choose = t => {
    if (move) return;
    setScript(null);
    const guards = Object.fromEntries(wf.transitions.filter(o => o.from === t.from && o.event === t.event).map(o => [transitionKey(o), o === t]));
    fire(t.event, guards);
  };
  const arrive = () => {
    if (!move) return;
    setPast(p => [...p, sim]);
    setSim(move.next);
    setMove(null);
  };
  const reset = () => {
    setSim(createSimulation(wf));
    setPast([]);
    setMove(null);
    setScript(null);
  };
  const undo = () => {
    if (!past.length) return;
    setSim(past[past.length - 1]);
    setPast(p => p.slice(0, -1));
    setMove(null);
    setScript(null);
  };
  const play = run => {
    reset();
    setScript({ ...run, at: 0 });
  };

  const waiting = script && !move && script.at < script.events.length;
  useEffect(() => {
    if (!waiting || !active) return;
    const t = setTimeout(
      () => {
        fire(script.events[script.at], script.guards || {});
        setScript(s => s && { ...s, at: s.at + 1 });
      },
      script.at ? 750 : 450
    );
    return () => clearTimeout(t);
  }, [waiting, active, script, fire]);

  const visited = useMemo(() => new Set(sim.history.map(h => h.state)), [sim]);
  const taken = useMemo(() => new Set(sim.history.filter(h => h.event && !h.rejected).map(indexOf)), [sim]); // eslint-disable-line react-hooks/exhaustive-deps

  return { sim, move, choose, arrive, reset, undo, play, visited, taken, playing: Boolean(waiting || (script && move)), script, canUndo: past.length > 0 };
}
