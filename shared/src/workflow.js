/**
 * Deterministic workflow (state machine) simulator.
 *
 * Guards are human-readable conditions. During simulation the caller decides
 * whether each guard holds via `guardValues` ({ "<from>|<event>|<to>": boolean });
 * an unspecified guard is assumed to hold, which mirrors the happy path.
 */

export function transitionKey(t) {
  return `${t.from}|${t.event}|${t.to}`;
}

export function createSimulation(workflow) {
  return {
    workflowId: workflow.id,
    current: workflow.initial,
    history: [{ step: 0, state: workflow.initial, event: null, note: "Started" }],
    status: stateStatus(workflow, workflow.initial)
  };
}

function stateStatus(workflow, stateId) {
  const st = workflow.states.find(s => s.id === stateId);
  if (!st) return "invalid";
  if (st.failure) return "failed";
  if (st.terminal) return "completed";
  return "running";
}

/** Events that can be dispatched from the current state, with their guards. */
export function availableEvents(workflow, stateId) {
  return (workflow.transitions || []).filter(t => t.from === stateId);
}

/**
 * Dispatch an event. Returns a new simulation object; never throws.
 * If several transitions match, the first one whose guard holds wins.
 */
export function dispatch(workflow, sim, event, guardValues = {}) {
  const candidates = (workflow.transitions || []).filter(t => t.from === sim.current && t.event === event);
  const step = sim.history.length;
  if (sim.status === "completed" || sim.status === "failed") {
    return { ...sim, history: [...sim.history, { step, state: sim.current, event, rejected: true, note: `Workflow already ${sim.status}.` }] };
  }
  if (!candidates.length) {
    return { ...sim, history: [...sim.history, { step, state: sim.current, event, rejected: true, note: `No transition for "${event}" from ${sim.current}.` }] };
  }
  const chosen = candidates.find(t => !t.guard || guardValues[transitionKey(t)] !== false);
  if (!chosen) {
    return { ...sim, history: [...sim.history, { step, state: sim.current, event, rejected: true, note: `Guard blocked: ${candidates.map(c => c.guard).join(" / ")}` }] };
  }
  return {
    ...sim,
    current: chosen.to,
    status: stateStatus(workflow, chosen.to),
    history: [...sim.history, {
      step, state: chosen.to, from: chosen.from, event,
      guard: chosen.guard || "", action: chosen.action || "", endpoint: chosen.endpoint || null,
      note: chosen.action || `Moved to ${chosen.to}`
    }]
  };
}

/** Run a scenario (list of events) from the initial state. */
export function runScenario(workflow, scenario, guardValues = {}) {
  // A scenario may pin guard outcomes, e.g. { "learning|submit_quiz|quiz_failed": false }.
  const guards = { ...(scenario.guards || {}), ...guardValues };
  let sim = createSimulation(workflow);
  for (const ev of scenario.events || []) sim = dispatch(workflow, sim, ev, guards);
  const rejected = sim.history.filter(h => h.rejected);
  return {
    sim,
    finalState: sim.current,
    passed: rejected.length === 0 && (!scenario.expect || sim.current === scenario.expect),
    rejected
  };
}

/** Static analysis used by the compiler and the simulator UI. */
export function analyzeWorkflow(workflow) {
  const stateIds = new Set(workflow.states.map(s => s.id));
  const unknownStates = [];
  if (!stateIds.has(workflow.initial)) unknownStates.push(workflow.initial);
  for (const t of workflow.transitions || []) {
    if (!stateIds.has(t.from)) unknownStates.push(t.from);
    if (!stateIds.has(t.to)) unknownStates.push(t.to);
  }
  const reachable = new Set();
  const queue = stateIds.has(workflow.initial) ? [workflow.initial] : [];
  while (queue.length) {
    const s = queue.shift();
    if (reachable.has(s)) continue;
    reachable.add(s);
    for (const t of workflow.transitions || []) if (t.from === s && stateIds.has(t.to)) queue.push(t.to);
  }
  const terminal = workflow.states.filter(s => s.terminal || s.failure).map(s => s.id);
  const deadEnds = workflow.states
    .filter(s => !s.terminal && !s.failure && !(workflow.transitions || []).some(t => t.from === s.id))
    .map(s => s.id);
  const unreachable = workflow.states.filter(s => !reachable.has(s.id)).map(s => s.id);
  const groups = new Map();
  for (const t of workflow.transitions || []) {
    const k = `${t.from}|${t.event}`;
    groups.set(k, [...(groups.get(k) || []), t]);
  }
  const nondeterministic = [...groups.values()]
    .filter(g => g.length > 1 && g.filter(t => !t.guard).length > 0)
    .map(g => ({ from: g[0].from, event: g[0].event, targets: g.map(t => t.to) }));
  return {
    unknownStates: [...new Set(unknownStates)],
    reachable: [...reachable],
    unreachable,
    deadEnds,
    terminalReachable: terminal.some(t => reachable.has(t)),
    hasFailurePath: workflow.states.some(s => s.failure) || (workflow.transitions || []).some(t => t.guard),
    nondeterministic
  };
}
