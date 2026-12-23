/**
 * The modules behind the blueprint: which files, functions and dependencies
 * each part needs to do what the design says.
 *
 * They are derived from the API contracts, the collections and the connections,
 * so every older blueprint has them too. Text a person or the AI has written
 * (`blueprint.modules`) is laid over the derived module with the same ID, and
 * anything not written there keeps coming from the blueprint.
 */
import { contentHash } from "../hash.js";
import { modelFileFor } from "../exporters.js";
import { camel, kebab, pascal, sharedWords, singularOf } from "../naming.js";
import {
  SERVING, bodyKeys, collectionOf, componentOf, consumedBy, dataOps, endpointOf, keyFor, longNameFor, methodNameFor, outsideCalls, paramsOf, recordName, resourceOf, successOf
} from "./reading.js";

/** How each stack arranges its code. `style` decides between class and module diagrams. */
const STACKS = [
  { id: "nest", test: /nest/i, label: "NestJS", style: "class", file: (l, r) => `src/${kebab(r)}/${kebab(r)}.${l === "model" ? "schema" : l}.ts` },
  { id: "spring", test: /spring|java\b|kotlin/i, label: "Spring", style: "class", file: (l, r) => `src/main/java/app/${l}/${pascal(r)}${pascal(l)}.java` },
  { id: "dotnet", test: /\.net|c#|asp/i, label: ".NET", style: "class", file: (l, r) => `src/${pascal(l)}s/${pascal(r)}${pascal(l)}.cs` },
  { id: "laravel", test: /laravel|php/i, label: "Laravel", style: "class", file: (l, r) => (l === "controller" ? `app/Http/Controllers/${pascal(r)}Controller.php` : `app/${pascal(l)}s/${pascal(r)}${l === "model" ? "" : pascal(l)}.php`) },
  { id: "rails", test: /rails|ruby/i, label: "Rails", style: "class", file: (l, r) => `app/${l}s/${kebab(r).replace(/-/g, "_")}_${l}.rb` },
  { id: "python", test: /python|fastapi|django|flask/i, label: "Python", style: "module", file: (l, r) => `app/${l === "controller" ? "routers" : `${l}s`}/${kebab(r).replace(/-/g, "_")}.py` },
  { id: "go", test: /\bgo\b|golang|\bgin\b|fiber/i, label: "Go", style: "module", file: (l, r) => `internal/${kebab(r).replace(/-/g, "")}/${l}.go` },
  { id: "node", test: /./, label: "Node.js", style: "module", file: null }
];
const LAYER_FOLDER = { controller: "controllers", service: "services", repository: "repositories", integration: "integrations", job: "jobs", middleware: "middleware", model: "models" };

export function stackOf(bp, component) {
  const own = component?.technology || "";
  const text = STACKS.slice(0, -1).some(s => s.test.test(own)) || /node|express|fastify|koa|javascript/i.test(own) ? own : `${own} ${component?.kind === "frontend" ? "" : bp.project?.stack?.backend || ""}`;
  return STACKS.find(s => s.test.test(text)) || STACKS.at(-1);
}

const LAYER_TITLE = { controller: "Controller", service: "Service", repository: "Repository", model: "Model", integration: "Client", job: "Jobs", middleware: "", client: "Api" };
const LAYER_ORDER = ["client", "middleware", "controller", "service", "job", "repository", "integration", "model"];
export const LAYER_LABEL = {
  client: "API clients", middleware: "Middleware", controller: "Controllers", service: "Services", job: "Jobs", repository: "Repositories", integration: "Integrations", model: "Models"
};

/** The function a repository needs for one operation on one collection. */
function repositoryMethod(bp, ep, col, op) {
  const name = recordName(col);
  const params = paramsOf(ep);
  const key = keyFor(ep, col) || (op !== "read" ? params.at(-1) : null);
  if (op === "insert") return { name: `insert${name}`, params: ["data"], returns: name };
  if (op === "update") return { name: `update${name}`, params: [key || "id", "changes"], returns: `${name} | null` };
  if (op === "delete") return { name: `delete${name}`, params: [key || "id"], returns: "boolean" };
  const has = (k) => (col.fields || []).some(f => f.name === k);
  const find = (by) => ({ name: `find${name}By${pascal(by)}`, params: [by], returns: `${name} | null` });
  if (key) return find(has(key) ? key : "id");
  if (ep.method !== "GET") {
    // Without an ID in the address, a unique field in the request finds the record.
    const unique = bodyKeys(ep).find(k => (col.fields || []).some(f => f.unique && f.name === k)) || bodyKeys(ep).find(k => /^(email|username|phone|slug|code)$/i.test(k) && has(k));
    if (unique) return find(unique);
    if (bodyKeys(ep).some(k => k === `${camel(name)}Id`)) return find("id");
  }
  // A second record used with the first: the first one points at it.
  const main = params.length ? collectionOf(bp, dataOps(bp, ep)[0]?.collection) : null;
  if (main && main !== col && (main.fields || []).some(f => f.ref === col.id)) return find("id");
  return { name: `find${pascal(col.name)}`, params: [ep.query?.length ? `{ ${ep.query.map(q => q.name).join(", ")} }` : "filter"], returns: `${name}[]` };
}

function add(modules, base) {
  if (!modules.has(base.id)) modules.set(base.id, {
    methods: [], rules: [], dependsOn: [], collections: [], patterns: [], responsibility: "", source: "inferred", written: false, starter: false, ...base
  });
  return modules.get(base.id);
}
const link = (mod, id) => { if (id !== mod.id && !mod.dependsOn.includes(id)) mod.dependsOn.push(id); };
const method = (mod, m, longer = null) => {
  const found = mod.methods.find(x => x.name === m.name && (x.endpoint || null) === (m.endpoint || null));
  if (found) return found;
  // Two requests can lead to the same words. The second one says what sets it apart.
  const taken = name => mod.methods.some(x => x.name === name);
  const name = !m.endpoint || !taken(m.name) ? m.name : longer && !taken(longer) ? longer : `${m.name}${pascal(m.endpoint.replace(/^EP-/, ""))}`;
  const made = { params: [], returns: "", summary: "", internal: false, endpoint: null, operations: [], ...m, name };
  mod.methods.push(made);
  return made;
};

export function deriveModules(bp) {
  const modules = new Map();
  const servers = (bp.components || []).filter(c => (bp.endpoints || []).some(e => e.component === c.id) && SERVING.has(c.kind) && c.kind !== "external");
  const shared = servers.length <= 1;
  const short = (id) => id.replace(/^CMP-/, "");
  const fileFor = (comp, layer, key) => {
    const stack = stackOf(bp, comp);
    if (stack.file) return stack.file(layer, key);
    return `server/src/${shared ? "" : `${kebab(comp.name)}/`}${LAYER_FOLDER[layer]}/${kebab(key)}${layer === "middleware" ? "" : `.${layer === "integration" ? "client" : layer}`}.js`;
  };
  const make = (comp, layer, key, extra = {}) => add(modules, {
    id: `MOD-${short(comp.id)}-${kebab(key)}-${layer}`, name: `${pascal(key)}${LAYER_TITLE[layer]}`, layer, component: comp.id, file: fileFor(comp, layer, key), ...extra
  });

  for (const comp of servers) {
    const eps = bp.endpoints.filter(e => e.component === comp.id);
    const guard = (key, file, responsibility) => make(comp, "middleware", key, stackOf(bp, comp).file ? { responsibility } : { file, responsibility, starter: true });
    for (const ep of eps) {
      const res = resourceOf(bp, ep);
      const name = methodNameFor(bp, ep);
      const ok = successOf(ep);
      const controller = make(comp, "controller", res.name);
      const service = make(comp, "service", res.name);
      link(controller, service.id);
      const args = [...paramsOf(ep), ...(bodyKeys(ep).length ? [`{ ${bodyKeys(ep).join(", ")} }`] : ep.query?.length ? [`{ ${ep.query.map(q => q.name).join(", ")} }`] : [])];
      const shape = ok?.body && typeof ok.body === "object" && !Array.isArray(ok.body) ? `{ ${Object.keys(ok.body).join(", ")} }` : "";
      const made = method(service, { name, endpoint: ep.id, params: [...(ep.auth === "public" ? [] : ["user"]), ...args], returns: shape || (ok ? "nothing" : ""), summary: ep.summary }, longNameFor(bp, ep));
      method(controller, { name: made.name, endpoint: ep.id, params: ["req", "res"], returns: ok ? String(ok.status) : "", summary: `${ep.method} ${ep.path}` });

      if (ep.auth !== "public") {
        const auth = guard("Auth", "server/src/middleware/auth.js", "Checks who is calling and what they may do.");
        method(auth, { name: "requireAuth", params: ["req", "res", "next"], summary: "Refuses requests without a valid session." });
        if (ep.auth === "admin") method(auth, { name: "requireRole", params: ["role"], summary: "Refuses people without this role." });
        link(controller, auth.id);
      }
      if (ep.rateLimited) {
        const limit = guard("RateLimit", "server/src/middleware/rateLimit.js", "Slows down callers that try too often.");
        method(limit, { name: "strictLimiter", params: ["req", "res", "next"], summary: "Refuses callers that are over the limit." });
        link(controller, limit.id);
      }
      if (ep.idempotent) {
        const once = guard("Idempotency", "server/src/middleware/idempotency.js", "Makes sure a repeated request runs once.");
        method(once, { name: "requireIdempotencyKey", params: ["req", "res", "next"], summary: "Recognises a request that was sent before." });
        link(controller, once.id);
      }
      for (const op of dataOps(bp, ep)) {
        const col = collectionOf(bp, op.collection);
        const record = recordName(col);
        const repo = make(comp, "repository", record, { responsibility: `The only place in ${comp.name} that reads and writes ${col.name}.` });
        if (!repo.collections.includes(col.id)) repo.collections.push(col.id);
        const m = method(repo, { ...repositoryMethod(bp, ep, col, op.op), summary: "" });
        if (!m.operations.some(o => o.endpoint === ep.id && o.op === op.op)) m.operations.push({ ...op, endpoint: ep.id });
        link(service, repo.id);
        const model = make(comp, "model", record, {
          id: `MOD-${col.id.replace(/^COL-/, "")}-model`, component: col.component && !shared ? col.component : comp.id,
          responsibility: col.description || `The shape and rules of ${col.name}.`,
          ...(stackOf(bp, comp).file ? {} : { file: modelFileFor(col), starter: true })
        });
        if (!model.collections.includes(col.id)) model.collections.push(col.id);
        link(repo, model.id);
      }
      for (const call of outsideCalls(bp, ep)) link(service, integration(comp, call.connection).id);
    }
    for (const mod of modules.values()) if (mod.component === comp.id && ["controller", "service"].includes(mod.layer) && !mod.responsibility) {
      const n = mod.methods.length;
      const about = singularOf(mod.name.replace(/(Controller|Service)$/, "")).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      mod.responsibility = mod.layer === "controller"
        ? `Receives the ${n === 1 ? "request" : `${n} requests`} about ${about}, checks the input and sends the answer.`
        : `Holds the rules about ${about}: ${[...new Set(mod.methods.map(m => m.summary).filter(Boolean))].slice(0, 3).map(s => s.charAt(0).toLowerCase() + s.slice(1)).join("; ") || "see its functions"}.`;
    }
  }

  function integration(comp, connectionId) {
    const c = bp.connections.find(x => x.id === connectionId);
    const target = componentOf(bp, c.to);
    const mod = make(comp, "integration", target.name.replace(/\b(api|service|sms|connect)\b/gi, "").trim() || target.name, { responsibility: `Talks to ${target.name}${target.technology && target.technology !== target.name ? ` (${target.technology})` : ""}.` });
    mod.target = target.id;
    const words = String(c.label || "").split(/[,/&]| and /)[0].trim();
    const plain = words.replace(/\b(api|rest|https?|calls?|webhooks?|sdk)\b/gi, "").trim();
    method(mod, { name: plain && !new RegExp(`^${target.name}$`, "i").test(plain) ? camel(c.kind === "event" && !/^(publish|send|schedule|enqueue|produce|notify)/i.test(plain) ? `publish ${plain}` : plain) : `call${pascal(target.name)}`, params: ["input"], summary: c.label, connection: c.id });
    return mod;
  }
  for (const comp of bp.components || []) if (["backend", "gateway", "auth", "worker"].includes(comp.kind)) {
    for (const c of (bp.connections || []).filter(x => x.from === comp.id)) {
      const target = componentOf(bp, c.to);
      if (target && ["external", "queue", "worker", "storage", "cache", "backend"].includes(target.kind) && (comp.kind !== "gateway" || target.kind !== "backend")) integration(comp, c.id);
    }
  }

  // Background parts work on what arrives on their connections and on the flows nobody starts by hand.
  for (const comp of (bp.components || []).filter(c => c.kind === "worker")) {
    const inbound = (bp.connections || []).filter(c => c.to === comp.id);
    const systems = new Set((bp.actors || []).filter(a => a.kind === "system").map(a => a.id));
    const flows = (bp.workflows || []).filter(w => systems.has(w.actor) && ((w.requirements || []).some(r => (comp.requirements || []).includes(r)) || sharedWords(`${w.name} ${w.description}`, `${comp.name} ${comp.description}`).length));
    const duties = comp.responsibilities || [];
    if (!inbound.length && !flows.length && !duties.length) continue;
    const jobs = make(comp, "job", comp.name, { name: `${pascal(comp.name)}Jobs`, responsibility: comp.description });
    for (const c of inbound) method(jobs, { name: `on${pascal(c.label || "message")}`, params: ["message"], summary: `Handles “${c.label || "messages"}” from ${componentOf(bp, c.from)?.name || c.from}.`, connection: c.id });
    for (const w of flows) method(jobs, { name: `run${pascal(w.name)}`, params: ["job"], summary: w.description, workflow: w.id });
    for (const d of duties) method(jobs, { name: camel(d), params: [], summary: d, internal: true });
    for (const mod of modules.values()) if (mod.component === comp.id && mod.layer === "integration") link(jobs, mod.id);
    for (const c of (bp.connections || []).filter(x => x.from === comp.id && componentOf(bp, x.to)?.kind === "database"))
      for (const col of (bp.collections || []).filter(x => x.component === c.to && sharedWords(`${c.label} ${comp.description}`, `${x.name} ${x.description}`).length)) if (!jobs.collections.includes(col.id)) jobs.collections.push(col.id);
  }

  for (const screen of (bp.components || []).filter(c => c.kind === "frontend")) {
    for (const ep of consumedBy(bp, screen)) {
      const res = resourceOf(bp, ep);
      const mod = make(screen, "client", res.name, { file: `client/src/${(bp.components || []).filter(c => c.kind === "frontend").length > 1 ? `${kebab(screen.name)}/` : ""}api/${kebab(res.name)}.js`, responsibility: `Calls the API about ${res.name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} for ${screen.name}.` });
      method(mod, { name: methodNameFor(bp, ep), endpoint: ep.id, params: [...paramsOf(ep), ...(bodyKeys(ep).length ? ["body"] : ep.query?.length ? ["query"] : [])], returns: "Promise", summary: `${ep.method} ${ep.path}` }, longNameFor(bp, ep));
    }
  }
  return [...modules.values()];
}

/** Fingerprints of everything a module's text depends on, by artifact ID. */
export function basisOf(bp, module) {
  const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]));
  const basis = {};
  const endpoints = new Set((module.methods || []).map(m => m.endpoint).filter(Boolean));
  const collections = new Set(module.collections || []);
  for (const id of endpoints) {
    const ep = endpointOf(bp, id);
    if (!ep) continue;
    basis[id] = contentHash(pick(ep, ["method", "path", "component", "auth", "collections", "idempotent", "rateLimited", "query", "requestBody", "responses"]));
    for (const c of ep.collections || []) collections.add(c);
    for (const w of bp.workflows || []) {
      const steps = (w.transitions || []).filter(t => t.endpoint === id);
      if (steps.length) basis[w.id] = contentHash([basis[w.id] || "", steps, (w.states || []).filter(s => steps.some(t => t.from === s.id || t.to === s.id))]);
    }
  }
  for (const id of collections) {
    const col = collectionOf(bp, id);
    if (col) basis[id] = contentHash(pick(col, ["name", "fields", "indexes"]));
  }
  const comp = componentOf(bp, module.component);
  if (comp) basis[comp.id] = contentHash(pick(comp, ["kind", "technology"]));
  return basis;
}

/** Which of the things this text was written from have changed or gone since. */
export function outdatedReasons(bp, written, full = written) {
  const known = written.basis || {};
  if (!Object.keys(known).length) return [];
  const now = basisOf(bp, full);
  return Object.keys(known).filter(id => known[id] !== now[id]);
}

/** Mark written modules as up to date with this blueprint. */
export function stampModules(bp, ids = null) {
  const derived = new Map(deriveModules(bp).map(m => [m.id, m]));
  return { ...bp, modules: (bp.modules || []).map(m => (ids && !ids.includes(m.id) ? m : { ...m, basis: basisOf(bp, joinModule(derived.get(m.id), m)) })) };
}

function joinModule(base, written) {
  if (!base) return { operations: [], starter: false, ...written, collections: written.collections || [], dependsOn: written.dependsOn || [], methods: (written.methods || []).map(m => ({ operations: [], ...m })) };
  const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  const taken = new Set();
  const methods = base.methods.map(m => {
    const i = (written.methods || []).findIndex((x, n) => !taken.has(n) && (x.endpoint ? x.endpoint === m.endpoint : x.name === m.name));
    if (i < 0) return m;
    taken.add(i);
    const w = written.methods[i];
    const said = Object.fromEntries(Object.entries(w).filter(([, v]) => (Array.isArray(v) ? v.length : v !== "" && v !== null && v !== false)));
    return { ...m, ...said, endpoint: m.endpoint, operations: m.operations, written: true };
  });
  for (const [i, w] of (written.methods || []).entries()) if (!taken.has(i)) methods.push({ operations: [], ...w, written: true });
  return {
    ...base, ...written,
    name: written.name || base.name, file: written.file || base.file, component: written.component || base.component,
    responsibility: written.responsibility || base.responsibility,
    dependsOn: union(base.dependsOn, written.dependsOn), collections: union(base.collections, written.collections), methods
  };
}

/** Every module of the system, derived and written, in the order a request passes through them. */
export function designModules(bp) {
  const written = new Map((bp.modules || []).map(m => [m.id, m]));
  const order = new Map((bp.components || []).map((c, i) => [c.id, i]));
  const all = deriveModules(bp).map(d => (written.has(d.id) ? finish(joinModule(d, written.get(d.id)), written.get(d.id)) : finish(d, null)));
  const have = new Set(all.map(m => m.id));
  for (const w of bp.modules || []) if (!have.has(w.id)) all.push(finish(joinModule(null, w), w));
  function finish(full, own) {
    const outdated = own ? outdatedReasons(bp, own, full) : [];
    return { ...full, written: Boolean(own), outdated };
  }
  return all.sort((a, b) => (order.get(a.component) ?? 99) - (order.get(b.component) ?? 99) || LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer) || a.name.localeCompare(b.name));
}

/** The same blueprint with every module written out, so the dependency graph reaches down to them. */
export const withModules = (bp, modules = designModules(bp)) => ({ ...bp, modules });

/** Collections a module touches itself or through the modules it uses. */
export function collectionsUnder(modules, id, seen = new Set()) {
  const mod = modules.find(m => m.id === id);
  if (!mod || seen.has(id)) return [];
  seen.add(id);
  return [...new Set([...mod.collections, ...mod.dependsOn.flatMap(x => collectionsUnder(modules, x, seen))])];
}

