/** Low-level design: what each part is made of, and how requests, records and states map onto code. */
import { toMongooseModel, modelFileFor, routeFileFor } from "../exporters.js";
import { norm, sentenceList, sharedWords } from "../naming.js";
import {
  actorOf, allowedValues, bodyKeys, callerOf, collectionOf, componentOf, dataOps, endpointOf, failuresOf, isMongo, outsideCalls, successOf, testsFor, uniqueKeys
} from "./reading.js";
import { conflictOf, errorsOf, repositoryCall, requestLogic, say } from "./logic.js";
import { collectionsUnder, stackOf } from "./modules.js";

/** One request, from the screen to the collection: every place in the code that takes part. */
export function endpointTrace(bp, ep, modules) {
  const at = (layer, component = ep.component) => modules.find(m => m.layer === layer && (!component || m.component === component) && m.methods.some(x => x.endpoint === ep.id)) || null;
  const caller = callerOf(bp, ep);
  const controller = at("controller"), service = at("service");
  const ops = dataOps(bp, ep);
  const stop = (module, fallback) => (module ? { module: module.id, name: module.name, file: module.file, method: module.methods.find(x => x.endpoint === ep.id)?.name || null, source: module.source, starter: module.starter } : fallback || null);
  return {
    endpoint: ep.id,
    client: caller?.component.kind === "frontend" ? stop(modules.find(m => m.layer === "client" && m.component === caller.component.id && m.methods.some(x => x.endpoint === ep.id))) : null,
    caller: caller?.component.id || null,
    route: ep.component ? { file: routeFileFor(ep), handler: controller?.methods.find(x => x.endpoint === ep.id)?.name || null } : null,
    middleware: [ep.rateLimited && "strictLimiter", ep.auth !== "public" && "requireAuth", ep.auth === "admin" && 'requireRole("admin")', ep.idempotent && "requireIdempotencyKey"].filter(Boolean),
    controller: stop(controller), service: stop(service),
    data: ops.map(o => {
      const call = repositoryCall(modules, ep, o.collection, o.op);
      return { ...o, repository: call?.module.id || null, method: call?.name || null, model: modules.find(m => m.layer === "model" && m.collections.includes(o.collection))?.id || null };
    }),
    outside: outsideCalls(bp, ep),
    validation: bodyKeys(ep), success: successOf(ep), failures: errorsOf(bp, ep), declaredFailures: failuresOf(ep).length,
    workflows: (bp.workflows || []).filter(w => (w.transitions || []).some(t => t.endpoint === ep.id)).map(w => w.id),
    tests: testsFor(bp, [ep.id]).map(t => t.id), actor: actorOf(bp, ep)?.id || null
  };
}

/** One collection: its rules, and who reads and writes it. */
export function collectionMap(bp, col, modules) {
  const users = (bp.endpoints || []).filter(e => (e.collections || []).includes(col.id)).map(e => ({ endpoint: e.id, component: e.component, ops: dataOps(bp, e).filter(o => o.collection === col.id) }));
  const by = (op) => users.filter(u => u.ops.some(o => o.op === op)).map(u => u.endpoint);
  const owners = [...new Set(users.filter(u => u.ops.some(o => o.op !== "read")).map(u => u.component).filter(Boolean))];
  const mongo = isMongo(bp, col);
  const validation = (col.fields || []).filter(f => !f.primary && !/^(createdAt|updatedAt)$/.test(f.name)).flatMap(f => {
    const out = [];
    const values = allowedValues(f);
    if (f.required) out.push(`${f.name} must be present`);
    if (f.unique) out.push(`${f.name} must be unique`);
    if (values) out.push(`${f.name} must be ${sentenceList(values).replace(/ and ([^ ]+)$/, " or $1")}`);
    if (f.ref) out.push(`${f.name} must point at an existing record in ${collectionOf(bp, f.ref)?.name || f.ref}`);
    return out.map(t => say("specified", `${t}.`, [col.id]));
  });
  return {
    collection: col.id, owners, sharedWrites: owners.length > 1,
    create: by("insert"), read: by("read"), update: by("update"), remove: by("delete"),
    modules: modules.filter(m => m.collections.includes(col.id)).map(m => m.id),
    unique: uniqueKeys(col), validation,
    indexes: [
      ...(col.fields || []).filter(f => f.unique || f.index).map(f => ({ fields: [f.name], unique: f.unique })),
      ...(col.indexes || [])
    ],
    referencedBy: (bp.collections || []).filter(c => c !== col && (c.fields || []).some(f => f.ref === col.id)).map(c => c.id),
    file: mongo ? modelFileFor(col) : null, code: mongo ? toMongooseModel(col, bp) : null
  };
}

/** Records with a status of their own, and the flow that moves it, if one matches. */
export function statefulRecords(bp) {
  return (bp.collections || []).flatMap(col => (col.fields || []).filter(f => /^(status|state|stage|phase)$/i.test(f.name) && (allowedValues(f) || []).length > 1).map(f => {
    const values = allowedValues(f);
    const match = (bp.workflows || []).map(w => ({ w, hits: values.filter(v => w.states.some(s => norm(s.id) === norm(v) || norm(s.name) === norm(v))) })).sort((a, b) => b.hits.length - a.hits.length)[0];
    // One shared word such as “paid” says little. Half of the values, or two of them, do.
    const enough = match && match.hits.length >= Math.min(2, values.length) && match.hits.length * 3 >= values.length;
    return { collection: col.id, name: col.name, field: f.name, values, flow: enough ? match.w.id : null, covered: enough ? match.hits : [], missing: enough ? values.filter(v => !match.hits.includes(v)) : values };
  }));
}

/** Patterns the design really uses, each with the element that shows it. */
export function patternsOf(bp, component, modules) {
  const own = modules.filter(m => m.component === component.id);
  const eps = (bp.endpoints || []).filter(e => e.component === component.id);
  const out = [];
  const add = (name, why, source, refs = []) => out.push({ name, why, source, refs });
  const adr = (re) => (bp.decisions || []).find(d => re.test(`${d.title} ${d.decision}`));
  if (own.some(m => m.layer === "repository")) {
    const said = adr(/repositor|service layer|layered/i);
    add("Repository", "Keeps database calls in one place, so rules can be tested without a database.", said ? "specified" : "recommended", [said?.id, ...own.filter(m => m.layer === "repository").map(m => m.id)].filter(Boolean));
    add("Service layer", "Holds the business rules apart from HTTP, so jobs and requests can share them.", said ? "specified" : "recommended", own.filter(m => m.layer === "service").map(m => m.id));
  }
  if (eps.some(e => e.idempotent)) add("Idempotency key", "Makes it safe to send the same request twice.", "specified", eps.filter(e => e.idempotent).map(e => e.id));
  if (eps.some(e => e.rateLimited)) add("Rate limiting", "Slows down callers that guess or flood.", "specified", eps.filter(e => e.rateLimited).map(e => e.id));
  const out2 = (bp.connections || []).filter(c => c.from === component.id);
  const cache = out2.find(c => componentOf(bp, c.to)?.kind === "cache");
  if (cache) add("Cache-aside", `Reads look in ${componentOf(bp, cache.to).name} first and fill it when it is empty.`, "inferred", [cache.id]);
  const bus = out2.find(c => c.kind === "event" && ["queue", "worker"].includes(componentOf(bp, c.to)?.kind));
  if (bus) add("Publish and process later", "Slow work happens after the answer, and can be tried again.", "specified", [bus.id]);
  const optimistic = eps.map(e => [e, conflictOf(bp, e)]).find(([, c]) => c);
  if (optimistic) add("Unique index as a lock", `The database decides who gets the same ${sentenceList(optimistic[1].fields)}, without a separate lock.`, adr(/unique index/i) ? "specified" : "inferred", [optimistic[1].collection.id, adr(/unique index/i)?.id].filter(Boolean));
  const outside = own.filter(m => m.layer === "integration" && componentOf(bp, m.target)?.kind === "external");
  if (outside.length) add("Client for each outside service", "The rest of the code does not know how the service is called, so it can be replaced.", "recommended", outside.map(m => m.id));
  if ((bp.workflows || []).some(w => (w.transitions || []).some(t => endpointOf(bp, t.endpoint)?.component === component.id))) add("State machine", "Only the listed steps are allowed, so a record cannot reach a state it should not.", "specified", (bp.workflows || []).filter(w => (w.transitions || []).some(t => endpointOf(bp, t.endpoint)?.component === component.id)).map(w => w.id));
  for (const m of own) for (const p of m.patterns || []) if (!out.some(x => x.name.toLowerCase() === p.name.toLowerCase())) add(p.name, p.why, m.source, [m.id]);
  return out;
}

/** Everything about one module that a developer asks before changing it. */
export function moduleDetail(bp, module, modules) {
  const component = componentOf(bp, module.component);
  const eps = [...new Set(module.methods.map(m => m.endpoint).filter(Boolean))].map(id => endpointOf(bp, id)).filter(Boolean);
  const collections = collectionsUnder(modules, module.id);
  const usedBy = modules.filter(m => m.dependsOn.includes(module.id));
  const flows = (bp.workflows || []).filter(w => (w.transitions || []).some(t => eps.some(e => e.id === t.endpoint)));
  const requirements = [...new Set([...eps.flatMap(e => e.requirements || []), ...flows.flatMap(w => w.requirements || [])])];
  // A repository or model has no requests of its own; the tests of the requests that reach it still count.
  const reached = eps.length ? eps : (bp.endpoints || []).filter(e => module.collections.some(c => (e.collections || []).includes(c)) && (module.layer === "model" || e.component === module.component));
  return {
    module, component, stack: stackOf(bp, component), endpoints: eps, collections, usedBy: usedBy.map(m => m.id), dependsOn: module.dependsOn,
    workflows: flows.map(w => w.id), requirements,
    tests: testsFor(bp, [module.id, ...reached.map(e => e.id), ...(eps.length ? flows.map(w => w.id) : [])]).map(t => t.id),
    logic: module.layer === "service" ? eps.map(e => requestLogic(bp, e, modules)) : [],
    rules: [
      ...(module.rules || []).map(t => say(module.source, t, [module.id], { written: true, outdated: module.outdated.length > 0 })),
      ...(module.layer === "service" ? flows.flatMap(w => w.transitions.filter(t => t.guard && eps.some(e => e.id === t.endpoint)).map(t => say("specified", `“${t.event}” needs: ${t.guard}.`, [w.id]))) : []),
      ...(module.layer === "service" ? (bp.decisions || []).filter(d => sharedWords(`${d.title} ${d.decision}`, `${module.name} ${eps.map(e => `${e.path} ${e.summary}`).join(" ")}`).length > 1).map(d => say("specified", `${d.title}. ${d.decision}`, [d.id])) : [])
    ],
    errors: eps.flatMap(e => errorsOf(bp, e).map(x => ({ ...x, endpoint: e.id })))
  };
}
