/**
 * Sequence diagrams from API contracts and flows.
 *
 * A sequence is `{ participants, items }`. An item is a message
 * `{ kind: "message", from, to, text, reply, async, source, refs }`, a note, or
 * an exit `{ kind: "exit", status, text, items }`: what is said instead when the
 * request fails at that point. Leaving out the exits gives the main run.
 */
import { mermaidId, mermaidText } from "../exporters.js";

import { callerOf, collectionOf, componentOf } from "./reading.js";
import { clientCall, repositoryCall, requestLogic, stageOf } from "./logic.js";

const message = (from, to, text, extra = {}) => ({ kind: "message", from, to, text, reply: false, async: false, source: "inferred", refs: [], ...extra });

/** One request, from the person to the database and back, through the modules that handle it. */
export function requestSequence(bp, ep, modules, logic = requestLogic(bp, ep, modules)) {
  const participants = [];
  const who = (id, name, kind, ref = id, extra = {}) => { if (!participants.some(p => p.id === id)) participants.push({ id, name, kind, ref, ...extra }); return id; };
  const items = [];
  const { caller, controller, service, errors, method } = logic;
  const exits = (stage) => errors.filter(e => stageOf(e.status, ep) === stage);

  const actor = logic.actor && logic.actor.kind !== "system" ? who(logic.actor.id, logic.actor.name, "actor") : null;
  const start = caller ? who(caller.component.id, caller.component.name, caller.component.kind) : who("caller", ep.auth === "public" ? "Any caller" : "Signed-in caller", "actor", null, { undefined: true });
  if (actor && caller?.component.kind === "frontend") items.push(message(actor, start, ep.summary || "Starts the request", { source: "specified", refs: [ep.id] }));
  const label = `${ep.method} ${ep.path}`;
  let at = start;
  const doors = [];
  const comp = logic.component;
  const entry = controller ? [controller.id, controller.name, "controller"] : [ep.component || "server", comp?.name || "Server", comp?.kind || "backend", ep.component];
  const out = (from, status, text, extra) => {
    const chain = doors.slice(doors.findIndex(d => d[0] === from));
    return chain.map(([place, before], i) => message(place, before, i === 0 && text ? `${status} ${text}` : String(status), { reply: true, ...extra }));
  };
  const exit = (from, e, through = []) => items.push({
    kind: "exit", status: e.status, text: e.text, source: e.source, declared: e.declared, refs: e.refs,
    items: [...through, ...out(from, e.status, e.text, { source: e.source, refs: e.refs })]
  });
  const pass = (to, refs = []) => {
    items.push(message(at, to, label, { source: "specified", refs: [ep.id, ...refs] }));
    doors.unshift([to, at]);
    at = to;
  };
  // Whoever is connected to the auth part checks the session, at the earliest point on the way in.
  const authLink = (part) => (bp.connections || []).find(c => c.from === part && componentOf(bp, c.to)?.kind === "auth" && c.to !== ep.component);
  let checked = ep.auth === "public";
  const checkSession = (place, part) => {
    const link = authLink(part);
    if (checked || (!link && part !== ep.component)) return;
    checked = true;
    if (link) {
      const auth = componentOf(bp, link.to);
      who(auth.id, auth.name, "auth");
      items.push(message(place, auth.id, link.label || "Verify session", { source: "specified", refs: [link.id] }), message(auth.id, place, ep.auth === "admin" ? "Administrator confirmed" : "Session is valid", { reply: true }));
    } else items.push(message(place, place, ep.auth === "admin" ? "Check session and role" : "Check session", { source: "specified", refs: [ep.id] }));
    for (const e of [...exits("session"), ...exits("permission")]) exit(place, e);
  };
  let limited = false;
  for (const link of caller?.route || []) {
    if (link.to === ep.component) continue;
    const gate = componentOf(bp, link.to);
    who(gate.id, gate.name, gate.kind);
    pass(gate.id, [link.id]);
    if (!limited && /rate|limit/i.test(`${gate.technology} ${gate.description}`)) { limited = true; for (const e of exits("limit")) exit(gate.id, e); }
    checkSession(gate.id, gate.id);
  }
  const door = who(...entry);
  pass(door);
  if (!limited) for (const e of exits("limit")) exit(door, e);
  checkSession(door, ep.component);
  const relay = (from, e) => (from === door ? [] : [message(from, door, e.text, { reply: true, source: e.source, refs: e.refs })]);

  if (ep.idempotent) items.push({ kind: "note", over: door, text: "A repeated Idempotency-Key gets the saved answer", source: "specified", refs: [ep.id] });
  if (logic.validation.length) items.push(message(door, door, "Check the input", { refs: [ep.id] }));
  for (const e of exits("input")) exit(door, e);

  const worker = service ? who(service.id, service.name, "service") : door;
  if (worker !== door) items.push(message(door, worker, `${method.name}(${method.params.map(p => p.replace(/^\{ (.*) \}$/, "input")).join(", ")})`, { refs: [service.id] }));

  const touch = (op) => {
    const clash = op.op !== "read" && logic.conflict?.collection.id === op.collection;
    const col = collectionOf(bp, op.collection);
    const call = repositoryCall(modules, ep, col.id, op.op);
    const store = componentOf(bp, col.component);
    const repo = call ? who(call.module.id, call.module.name, "repository") : worker;
    if (call) items.push(message(worker, repo, `${call.name}(${call.params.map(p => (p.startsWith("{") ? "query" : p)).join(", ")})`, { refs: [call.module.id, col.id] }));
    if (store) {
      who(store.id, store.name, store.kind);
      const verb = { read: "Find in", insert: "Add to", update: "Update", delete: "Delete from" }[op.op];
      items.push(message(repo, store.id, `${verb} ${col.name}`, { refs: [col.id], why: op.why }));
      if (clash) for (const e of exits("write")) exit(door, e, [message(store.id, repo, "Duplicate key", { reply: true, refs: [col.id] }), ...(repo === worker ? [] : [message(repo, worker, "Duplicate key", { reply: true })]), ...relay(worker, e)]);
      items.push(message(store.id, repo, op.op === "read" ? col.name : "Saved", { reply: true, refs: [col.id] }));
    }
    if (call) items.push(message(repo, worker, op.op === "read" ? call.returns.replace(" | null", "") : "Done", { reply: true, refs: [col.id] }));
  };
  const cached = logic.outside.find(o => o.kind === "cache");
  if (cached) {
    who(cached.component, cached.name, "cache");
    items.push(message(worker, cached.component, cached.label || "Look in the cache", { source: "specified", refs: [cached.connection], why: cached.why }), message(cached.component, worker, "Not cached yet", { reply: true }));
  }
  logic.reads.forEach(touch);
  for (const e of exits("read")) exit(door, e, relay(worker, e));
  for (const call of logic.outside.filter(o => !o.async && o.kind !== "cache")) {
    const { name } = clientCall(modules, ep, call);
    who(call.component, call.name, call.kind);
    items.push(message(worker, call.component, call.label || name, { refs: [call.connection], why: call.why }), message(call.component, worker, "Accepted", { reply: true, refs: [call.connection] }));
  }
  for (const e of exits("outside")) exit(door, e, relay(worker, e));
  // Without a unique rule behind it, a conflict is something the service notices before it saves.
  if (!logic.conflict) for (const e of exits("write")) exit(door, e, relay(worker, e));
  logic.writes.forEach(touch);
  for (const call of logic.outside.filter(o => o.async)) {
    who(call.component, call.name, call.kind);
    items.push(message(worker, call.component, call.label || "Hand on", { async: true, refs: [call.connection], why: call.why }));
  }
  const ok = (ep.responses || []).find(r => r.status >= 200 && r.status < 300);
  if (worker !== door) items.push(message(worker, door, method.returns || "Result", { reply: true, refs: [service.id] }));
  if (ok) items.push(...out(door, ok.status, ok.description, { source: "specified", refs: [ep.id] }));
  else items.push({ kind: "note", over: door, text: "The contract has no success answer", source: "undefined", refs: [ep.id] });

  return { id: ep.id, title: logic.title, subject: label, kind: "request", participants: ordered(participants), items, refs: [ep.id] };
}

const COLUMN = { actor: 0, frontend: 1, loadbalancer: 2, gateway: 3, controller: 4, auth: 5, backend: 6, service: 6, job: 6, repository: 7, integration: 7, cache: 8, database: 9, storage: 9, queue: 10, worker: 11, external: 12 };
const ordered = (list) => {
  // The one who starts always stands on the left, even an outside service calling a webhook.
  const [first, ...rest] = list;
  return first ? [first, ...rest.map((p, i) => [p, i]).sort((a, b) => (COLUMN[a[0].kind] ?? 6) - (COLUMN[b[0].kind] ?? 6) || a[1] - b[1]).map(x => x[0])] : [];
};

/** The events of the run that shows a flow at its best: its first test run, or the shortest way to a good end. */
export function mainEvents(flow) {
  const good = (flow.scenarios || []).find(s => !flow.states.find(x => x.id === s.expect)?.failure && s.events.length);
  if (good) return good.events;
  const seen = new Map([[flow.initial, null]]);
  const queue = [flow.initial];
  while (queue.length) {
    const at = queue.shift();
    const state = flow.states.find(s => s.id === at);
    if (state?.terminal && !state.failure) {
      const events = [];
      for (let t = seen.get(at); t; t = seen.get(t.from)) events.unshift(t.event);
      return events;
    }
    for (const t of flow.transitions || []) if (t.from === at && !seen.has(t.to)) { seen.set(t.to, t); queue.push(t.to); }
  }
  return [];
}

/** A whole flow between parts, with the ways it can go wrong at each step. */
export function flowSequence(bp, flow) {
  const participants = [];
  const who = (id, name, kind, ref = id, extra = {}) => { if (!participants.some(p => p.id === id)) participants.push({ id, name, kind, ref, ...extra }); return id; };
  const items = [];
  const actor = (bp.actors || []).find(a => a.id === flow.actor);
  const start = actor ? who(actor.id, actor.name, "actor") : who("someone", "Someone", "actor", null, { undefined: true });
  const nameOf = (id) => flow.states.find(s => s.id === id)?.name || id;
  let last = start;
  const act = (t, into) => {
    const ep = t.endpoint && (bp.endpoints || []).find(e => e.id === t.endpoint);
    if (!ep) {
      into.push({ kind: "note", over: last, text: `${t.event}${t.action ? `: ${t.action}` : ""}`, source: t.action ? "specified" : "undefined", refs: [flow.id], about: t.action ? null : "No request or part is linked to this step" });
      return last;
    }
    const caller = callerOf(bp, ep);
    const comp = componentOf(bp, ep.component);
    const screen = caller ? who(caller.component.id, caller.component.name, caller.component.kind) : start;
    if (screen !== start && caller.component.kind === "frontend") into.push(message(start, screen, t.event, { source: "specified", refs: [flow.id] }));
    const server = comp ? who(comp.id, comp.name, comp.kind) : screen;
    let at = screen;
    for (const link of caller?.route || []) if (link.to !== ep.component) {
      const gate = componentOf(bp, link.to);
      who(gate.id, gate.name, gate.kind);
      into.push(message(at, gate.id, `${ep.method} ${ep.path}`, { source: "specified", refs: [ep.id, link.id] }));
      at = gate.id;
    }
    into.push(message(at, server, `${ep.method} ${ep.path}`, { source: "specified", refs: [ep.id] }));
    if (t.action) into.push(message(server, server, t.action, { source: "specified", refs: [flow.id] }));
    return server;
  };
  const alternatives = (from, taken) => {
    for (const t of (flow.transitions || []).filter(x => x.from === from && x !== taken)) {
      const end = flow.states.find(s => s.id === t.to);
      if (t.to === from || (!t.guard && !end?.failure)) continue;
      const inner = [];
      const place = act(t, inner);
      inner.push({ kind: "note", over: place, text: nameOf(t.to), source: "specified", refs: [flow.id], state: t.to });
      items.push({ kind: "exit", status: null, text: t.guard ? `${t.event}, when ${t.guard}` : t.event, source: "specified", declared: true, refs: [flow.id], items: inner });
    }
  };
  let at = flow.initial;
  items.push({ kind: "note", over: start, text: nameOf(at), source: "specified", refs: [flow.id], state: at });
  for (const event of mainEvents(flow)) {
    const t = (flow.transitions || []).find(x => x.from === at && x.event === event);
    if (!t) break;
    alternatives(at, t);
    last = act(t, items);
    items.push({ kind: "note", over: last, text: nameOf(t.to), source: "specified", refs: [flow.id], state: t.to });
    at = t.to;
  }
  return { id: flow.id, title: flow.name, subject: flow.description, kind: "flow", participants: ordered(participants), items, refs: [flow.id, ...new Set((flow.transitions || []).map(t => t.endpoint).filter(Boolean))] };
}

/** Messages in the order they happen for one outcome: the main run, or the run that leaves at an exit. */
export function playOrder(sequence, exitIndex = null) {
  const out = [];
  for (const [i, item] of sequence.items.entries()) {
    if (item.kind !== "exit") { out.push(item); continue; }
    if (i === exitIndex) return [...out, ...item.items];
  }
  return out;
}

export function toMermaidSequence(sequence) {
  const lines = ["sequenceDiagram"];
  const text = (s) => mermaidText(String(s).replace(/[{}]/g, "").replace(/;/g, ",").replace(/#/g, "").trim());
  for (const p of sequence.participants) lines.push(`  ${p.kind === "actor" ? "actor" : "participant"} ${mermaidId(p.id)} as ${text(p.name)}`);
  const write = (item, depth) => {
    const pad = "  ".repeat(depth);
    if (item.kind === "note") lines.push(`${pad}Note over ${mermaidId(item.over)}: ${text(item.text)}`);
    else if (item.kind === "exit") {
      lines.push(`${pad}break ${text(`${item.status ? `${item.status} ` : ""}${item.text}`)}`);
      item.items.forEach(x => write(x, depth + 1));
      lines.push(`${pad}end`);
    } else lines.push(`${pad}${mermaidId(item.from)}${item.reply ? "-->>" : item.async ? "-)" : "->>"}${mermaidId(item.to)}: ${text(item.text)}`);
  };
  sequence.items.forEach(i => write(i, 1));
  return lines.join("\n");
}


