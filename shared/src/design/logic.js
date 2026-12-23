/**
 * What has to happen, in order, for one API request: checks, steps, reads,
 * writes, answers and everything that can go wrong. Each statement carries its
 * provenance, so nobody mistakes a rule's conclusion for something the
 * blueprint says.
 */
import { fieldJsonType, parseBody, valueJsonType } from "../contracts.js";
import { camel, norm, pascal, sentenceList, singularOf } from "../naming.js";
import {
  actorOf, allowedValues, bodyKeys, callerOf, collectionOf, componentOf, dataOps, failuresOf, isMongo, keyFor, outsideCalls, paramsOf, recordName, stepsUsing, successOf, testsFor, uniqueKeys, writesOf
} from "./reading.js";

export const say = (source, text, refs = [], extra = {}) => ({ source, text, refs: refs.filter(Boolean), ...extra });
const A = (word) => (/^[aeiou]/i.test(word) ? "an" : "a");
const plain = (t) => ({ any: "a value", array: "a list", object: "an object" })[t] || `${A(t)} ${t}`;
const spaced = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const stop = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
const sentence = (s) => (s ? stop(s.charAt(0).toUpperCase() + s.slice(1)) : "");

const STATUS_MEANING = { 400: "input", 422: "input", 401: "session", 403: "permission", 429: "limit", 404: "read", 410: "read", 409: "write", 402: "outside", 500: "outside", 502: "outside", 503: "outside", 504: "outside" };
/** The step of a request at which an answer with this status is given. */
export function stageOf(status, ep) {
  // Without a session check, 401 can only come from what was looked up. The same goes for 403 without a role check.
  if (status === 401 && ep?.auth === "public") return "read";
  if (status === 403 && ep && ep.auth !== "admin") return "read";
  return STATUS_MEANING[status] || (status >= 500 ? "outside" : "write");
}

/** Input checks that follow from the contract and the fields it is saved to. */
export function validationOf(bp, ep) {
  const cols = (ep.collections || []).map(id => collectionOf(bp, id)).filter(Boolean);
  const main = collectionOf(bp, writesOf(dataOps(bp, ep))[0]?.collection) || cols[0];
  const body = parseBody(ep.requestBody);
  const out = [];
  for (const key of bodyKeys(ep)) {
    const field = [main, ...cols].filter(Boolean).flatMap(c => (c.fields || []).filter(f => norm(f.name) === norm(key)).map(f => [c, f]))[0];
    if (!field) {
      const t = valueJsonType(body[key]);
      out.push(say("inferred", `${key} is ${plain(t)}, going by the example in the contract.`, [ep.id], { field: key }));
      continue;
    }
    const [col, f] = field;
    const target = f.ref && collectionOf(bp, f.ref);
    const values = allowedValues(f);
    const needed = f.required && (ep.method === "POST" || ep.method === "PUT") ? " is required and" : "";
    if (target) out.push(say("inferred", `${key}${needed} must be the ID of an existing ${spaced(recordName(target))}.`, [col.id, target.id], { field: key }));
    else if (values) out.push(say("inferred", `${key}${needed} must be one of ${sentenceList(values)}.`, [col.id], { field: key }));
    else out.push(say("inferred", `${key}${needed} must be ${/date|time/i.test(f.type) ? "a date" : plain(fieldJsonType(f))}.`, [col.id], { field: key }));
  }
  for (const q of ep.query || []) if (q.required) out.push(say("specified", `${q.name} is required in the address${q.description ? `: ${q.description}` : ""}.`, [ep.id], { field: q.name }));
  return out;
}

/** Answers the blueprint promises, plus the ones its own rules make unavoidable. */
export function errorsOf(bp, ep) {
  const declared = failuresOf(ep);
  const has = (...codes) => declared.some(r => codes.includes(r.status));
  const out = declared.map(r => say("specified", r.description || "No description in the contract.", [ep.id], { status: r.status, declared: true }));
  const implied = (status, text, refs = []) => out.push(say("inferred", text, [ep.id, ...refs], { status, declared: false }));
  const checks = validationOf(bp, ep);
  if (checks.length && !has(400, 422)) implied(400, "The input fails a check.");
  if (ep.auth !== "public" && !has(401)) implied(401, "There is no valid session.");
  if (ep.auth === "admin" && !has(403)) implied(403, "The person is signed in but is not an administrator.");
  const key = paramsOf(ep).at(-1);
  if (key && !has(404)) implied(404, `Nothing exists for this ${key}.`);
  const clash = conflictOf(bp, ep);
  if (clash && !has(409)) implied(409, `Another ${spaced(recordName(clash.collection))} already has the same ${sentenceList(clash.fields)}.`, [clash.collection.id]);
  if (ep.rateLimited && !has(429)) implied(429, "The caller tried too often.");
  return out.sort((a, b) => a.status - b.status);
}

/** The unique rule two simultaneous requests can run into, if any. */
export function conflictOf(bp, ep) {
  const keys = bodyKeys(ep).map(norm);
  for (const w of writesOf(dataOps(bp, ep))) {
    const col = collectionOf(bp, w.collection);
    const fields = uniqueKeys(col).find(k => (w.op === "insert" ? k.some(f => keys.includes(norm(f))) : k.some(f => keys.includes(norm(f)))));
    if (fields) return { collection: col, fields };
  }
  return null;
}

/** The flow steps a request takes when all goes well, and the ones the same event leads to otherwise. */
export function outcomesOf(bp, ep) {
  const uses = [], others = [];
  for (const u of stepsUsing(bp, ep)) (uses.some(x => x.flow === u.flow && x.step.from === u.step.from && x.step.event === u.step.event) ? others : uses).push(u);
  return { uses, others };
}
const stateName = (flow, id) => (flow.states || []).find(s => s.id === id)?.name || id;

/** Business logic of one request. `modules` are the design's modules. */
export function requestLogic(bp, ep, modules) {
  const component = componentOf(bp, ep.component);
  const service = modules.find(m => m.layer === "service" && m.component === ep.component && m.methods.some(x => x.endpoint === ep.id));
  const method = service?.methods.find(x => x.endpoint === ep.id) || null;
  const controller = modules.find(m => m.layer === "controller" && m.component === ep.component && m.methods.some(x => x.endpoint === ep.id));
  const written = method?.written ? { source: service.source, module: service.id, outdated: service.outdated.length > 0 } : null;
  const note = (list) => (written ? (list || []).map(t => say(written.source, sentence(t), [service.id], { written: true, outdated: written.outdated })) : []);
  const { uses, others } = outcomesOf(bp, ep);
  const actor = actorOf(bp, ep);
  const caller = callerOf(bp, ep);
  const ops = dataOps(bp, ep);
  const reads = ops.filter(o => o.op === "read"), writes = writesOf(ops);
  const outside = outsideCalls(bp, ep);
  const errors = errorsOf(bp, ep);
  const validation = validationOf(bp, ep);
  const ok = successOf(ep);
  const clash = conflictOf(bp, ep);
  const nameOf = (id) => collectionOf(bp, id)?.name || id;

  const trigger = [
    say("specified", `${ep.method} ${ep.path}`, [ep.id]),
    ...(caller ? [say("inferred", `Sent by ${caller.component.name}.`, [caller.component.id], { why: caller.why })] : [say("undefined", "No screen or outside service in the blueprint reaches this request.", [ep.id])]),
    ...uses.map(u => say("specified", `“${u.step.event}” in ${u.flow.name}.`, [u.flow.id]))
  ];
  const preconditions = [
    say("specified", ep.auth === "public" ? "Anyone may call it." : ep.auth === "user" ? "The person is signed in." : ep.auth === "admin" ? "The person is signed in as an administrator." : "The caller is another service with its own credentials.", [ep.id]),
    ...(ep.idempotent ? [say("specified", "The request carries an Idempotency-Key.", [ep.id])] : []),
    ...uses.filter(u => u.step.guard).map(u => say("specified", sentence(u.step.guard), [u.flow.id])),
    ...uses.filter(u => u.step.from !== u.flow.initial).map(u => say("inferred", `The ${spaced(u.flow.name)} is at “${stateName(u.flow, u.step.from)}”.`, [u.flow.id])),
    ...note(method?.preconditions)
  ].filter((p, i, all) => all.findIndex(x => x.text === p.text) === i);

  const derivedSteps = [
    ...(ep.rateLimited ? [say("specified", "Refuse the caller if it is over the rate limit.", [ep.id])] : []),
    ...(ep.auth !== "public" ? [say("specified", `Check the session${ep.auth === "admin" ? " and the administrator role" : ""}.`, [ep.id])] : []),
    ...(ep.idempotent ? [say("specified", "Return the saved answer if this key was used before.", [ep.id])] : []),
    ...(validation.length ? [say("inferred", "Check the input.", [ep.id])] : []),
    ...reads.map(o => say("inferred", `Read ${nameOf(o.collection)}.`, [o.collection], { why: o.why })),
    ...outside.filter(o => !o.async).map(o => say("inferred", `Call ${o.name}${o.label ? `: ${o.label}` : ""}.`, [o.connection, o.component], { why: o.why })),
    ...writes.map(o => say("inferred", `${{ insert: "Add to", update: "Update", delete: "Delete from" }[o.op]} ${nameOf(o.collection)}.`, [o.collection], { why: o.why })),
    ...uses.filter(u => u.step.action).map(u => say("specified", sentence(u.step.action), [u.flow.id])),
    ...outside.filter(o => o.async).map(o => say("inferred", `Hand on to ${o.name}${o.label ? `: ${o.label}` : ""}.`, [o.connection, o.component], { why: o.why })),
    ok ? say("specified", `Answer with ${ok.status}${ok.description ? `: ${ok.description}` : ""}.`, [ep.id]) : say("undefined", "The contract has no success answer.", [ep.id])
  ].filter((p, i, all) => all.findIndex(x => x.text === p.text) === i);
  const steps = written && method.steps?.length ? note(method.steps) : derivedSteps;

  const postconditions = [
    ...uses.map(u => say("specified", `${uses.length > 1 ? `On “${u.step.event}”, ` : ""}${u.flow.name} moves to “${stateName(u.flow, u.step.to)}”.`, [u.flow.id])),
    ...writes.map(o => say("inferred", `${nameOf(o.collection)} ${{ insert: "has one more record", update: "holds the new values", delete: "no longer has the record" }[o.op]}.`, [o.collection])),
    ...(!writes.length ? [say("inferred", "Nothing has changed.", [ep.id])] : []),
    ...note(method?.postconditions)
  ].filter((p, i, all) => all.findIndex(x => x.text === p.text) === i);

  const edgeCases = [
    ...others.map(u => say("specified", `${u.step.guard ? `If ${u.step.guard}, ` : ""}${u.flow.name} moves to “${stateName(u.flow, u.step.to)}” instead.${u.step.action ? ` ${sentence(u.step.action)}` : ""}`, [u.flow.id])),
    ...(clash ? [say("inferred", `Two requests ask for the same ${sentenceList(clash.fields)} at the same moment.`, [clash.collection.id])] : []),
    ...(ep.idempotent ? [say("inferred", "The caller loses the connection and sends the same request again.", [ep.id])] : []),
    ...uses.flatMap(u => u.flow.transitions.filter(t => t.from === u.step.from && t.event !== u.step.event && u.flow.states.find(s => s.id === t.to)?.failure).map(t => say("inferred", `“${t.event}” happens first and ends the flow at “${u.flow.states.find(s => s.id === t.to).name}”.`, [u.flow.id]))),
    ...outside.filter(o => !o.async && o.kind === "external").map(o => say("recommended", `${o.name} is slow or does not answer. Set a time limit and decide what the caller sees.`, [o.component])),
    ...note(method?.edgeCases)
  ].filter((p, i, all) => all.findIndex(x => x.text === p.text) === i);

  return {
    id: ep.id, endpoint: ep, component, service, controller, method, actor, caller, uses, others, written,
    title: ep.summary || `${ep.method} ${ep.path}`,
    trigger, preconditions, validation, steps, reads, writes, outside, postconditions, errors, edgeCases,
    conflict: clash, concurrency: concurrencyOf(), transaction: transactionOf(), rollback: rollbackOf(),
    tests: testsFor(bp, [ep.id, ...uses.map(u => u.flow.id)]),
    pseudocode: pseudocode(bp, modules, { ep, method, reads, writes, outside, errors, validation, ok, clash })
  };

  function concurrencyOf() {
    if (written && method.concurrency) return note([method.concurrency]);
    if (!writes.length) return [say("inferred", "It only reads, so any number of requests can run at once.", [ep.id])];
    const out = [];
    if (clash) out.push(say("inferred", `A unique index on ${sentenceList(clash.fields)} lets one request win. The other gets a duplicate key error, which becomes a 409.`, [clash.collection.id]));
    if (ep.idempotent) out.push(say("specified", "Requests with the same Idempotency-Key take effect once.", [ep.id]));
    const from = uses.map(u => u.flow.states.find(s => s.id === u.step.from)?.name).filter(Boolean);
    const target = collectionOf(bp, writes[0].collection);
    const status = (target.fields || []).find(f => /^(status|state)$/i.test(f.name));
    if (writes[0].op === "update" && status) out.push(say("recommended", `Update ${target.name} only while ${status.name} still has the value this step starts from${from.length ? ` (${[...new Set(from)].map(n => `“${n}”`).join(" or ")})` : ""}, so a second request cannot overwrite the first.`, [target.id]));
    return out.length ? out : [say("undefined", "The blueprint does not say what happens when two of these requests arrive at once.", [ep.id])];
  }
  function transactionOf() {
    if (written && method.transaction) return note([method.transaction]);
    if (!writes.length) return [say("inferred", "No transaction. Nothing is written.", [ep.id])];
    const mongo = isMongo(bp, collectionOf(bp, writes[0].collection));
    if (writes.length === 1) return [say("inferred", `One write to ${nameOf(writes[0].collection)}, which ${mongo ? "MongoDB" : "the database"} saves completely or not at all. No transaction is needed.`, [writes[0].collection])];
    return [say("recommended", `${writes.length} collections are written: ${sentenceList(writes.map(w => nameOf(w.collection)))}. Save them in one ${mongo ? "MongoDB " : ""}transaction, or order the writes so that a crash between them can be repaired.`, writes.map(w => w.collection))];
  }
  function rollbackOf() {
    if (written && method.rollback) return note([method.rollback]);
    const calls = outside.filter(o => !o.async);
    if (writes.length && calls.length) return [say("recommended", `If saving fails after ${sentenceList(calls.map(c => c.name))} ${calls.length > 1 ? "have" : "has"} answered, undo that call or repeat the save. A database cannot roll back another system.`, calls.map(c => c.component))];
    if (writes.length > 1) return [say("recommended", "With one transaction, every write is taken back if one fails.", writes.map(w => w.collection))];
    return [say("inferred", writes.length ? "Nothing to undo: the single write either happened or did not." : "Nothing to undo.", [ep.id])];
  }
}

/** The repository function that does this operation for this request. */
export const repositoryCall = (modules, ep, collection, op) => modules
  .filter(m => m.layer === "repository" && m.component === ep.component && m.collections.includes(collection))
  .flatMap(m => m.methods.map(x => ({ ...x, module: m })))
  .find(x => x.operations?.some(o => o.endpoint === ep.id && o.op === op)) || null;
/** The client function that uses this connection. */
export function clientCall(modules, ep, call) {
  const mod = modules.find(m => m.layer === "integration" && m.component === ep.component && m.methods.some(x => x.connection === call.connection));
  return { module: mod || null, client: mod?.name || `${call.name}Client`, name: mod?.methods.find(x => x.connection === call.connection)?.name || "call" };
}

function pseudocode(bp, modules, { ep, method, reads, writes, outside, errors, validation, ok, clash }) {
  const lines = [];
  const status = (...codes) => errors.find(e => codes.includes(e.status));
  const params = method?.params?.length ? method.params.join(", ") : "";
  const name = method?.name || camel(`${ep.method} ${ep.path}`);
  const put = (s = "", depth = 1) => lines.push(s ? `${"  ".repeat(depth)}${s}` : "");
  const varOf = (col) => camel(singularOf(col.name));
  lines.push(`async function ${name}(${params}) {`);
  if (validation.length) {
    const e = status(400, 422);
    put(`check(input) ${e ? `// or answer ${e.status}` : ""}`.trim());
    put();
  }
  const called = (args, fallback) => args.map(p => (p.startsWith("{") ? "query" : p)).join(", ") || fallback;
  const repo = (collection, op) => repositoryCall(modules, ep, collection, op);
  // `id` is only the ID in the address for the first record. The others are found through a link or the input.
  const main = collectionOf(bp, reads[0]?.collection);
  const argumentFor = (p, col) => {
    if (p !== "id") return p;
    const link = main && main !== col && (main.fields || []).find(f => f.ref === col.id);
    if (link) return `${varOf(main)}.${link.name}`;
    return !paramsOf(ep).includes("id") && bodyKeys(ep).includes(`${varOf(col)}Id`) ? `${varOf(col)}Id` : p;
  };
  const read = (o) => {
    const col = collectionOf(bp, o.collection);
    const m = repo(col.id, "read") || { name: `find${recordName(col)}ById`, params: ["id"], returns: "null" };
    const single = /null/.test(m.returns);
    const v = single ? varOf(col) : camel(col.name);
    put(`const ${v} = await ${varOf(col)}Repository.${m.name}(${called(m.params.map(p => argumentFor(p, col)), "")})`);
    const missing = status(404, 410);
    if (single && missing && (keyFor(ep, col) || writes[0]?.collection === col.id)) put(`if (!${v}) return ${missing.status} // ${missing.text}`);
  };
  reads.forEach(read);
  if (lines.at(-1)) put();
  for (const e of errors.filter(x => x.declared && x.status === 403)) put(`if (!allowed) return ${e.status} // ${e.text}`);
  for (const o of outside.filter(x => !x.async)) {
    const e = errors.find(x => stageOf(x.status, ep) === "outside");
    const { client, name: call } = clientCall(modules, ep, o);
    put(`const ${camel(o.name)}Result = await ${camel(client)}.${call}(input)`);
    put(`if (${camel(o.name)}Result.failed) return ${e ? `${e.status} // ${e.text}` : "error // the contract has no answer for this"}`);
  }
  if (!clash) for (const e of errors.filter(x => x.declared && stageOf(x.status, ep) === "write")) put(`if (conflict) return ${e.status} // ${e.text}`);
  for (const o of writes) {
    const col = collectionOf(bp, o.collection);
    const conflict = clash?.collection.id === col.id ? status(409) : null;
    const m = repo(col.id, o.op) || { name: `${o.op}${recordName(col)}`, params: ["data"] };
    put(`const ${{ insert: "saved", update: "updated", delete: "removed" }[o.op]}${recordName(col)} = await ${varOf(col)}Repository.${m.name}(${called(m.params, "")})${conflict ? ` // duplicate key: answer ${conflict.status}` : ""}`);
  }
  for (const o of outside.filter(x => x.async)) {
    const { client, name: call } = clientCall(modules, ep, o);
    put(`await ${camel(client)}.${call}(result)`);
  }
  if (lines.at(-1)) put();
  put(`return ${ok ? ok.status : "???"}${ok?.body && typeof ok.body === "object" && !Array.isArray(ok.body) ? `, { ${Object.keys(ok.body).join(", ")} }` : ""}`);
  lines.push("}");
  return lines.join("\n");
}
