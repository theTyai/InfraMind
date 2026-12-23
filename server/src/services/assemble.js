/**
 * Deterministic assembly of stage outputs into the canonical blueprint.
 *
 * Models refer to things inconsistently ("Order Service", "order-service",
 * "CMP-order-service"). Assembly assigns stable IDs and resolves every
 * reference against what actually exists. Anything that cannot be resolved is
 * dropped and reported in `notes` — never invented.
 */
import { COMPONENT_KINDS, CONNECTION_KINDS, AUTH_LEVELS, parseBlueprint, redactSecrets } from "@systemwright/engine";

export const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Build a resolver: given any spelling, return the canonical ID or null. */
export function resolver(items, keysOf) {
  const map = new Map();
  for (const item of items) for (const k of keysOf(item)) if (k) {
    const n = norm(k);
    if (n && !map.has(n)) map.set(n, item.id);
    const plural = n.endsWith("s") ? n.slice(0, -1) : `${n}s`;
    if (plural && !map.has(plural)) map.set(plural, item.id);
  }
  return (ref) => (ref == null ? null : map.get(norm(ref)) ?? null);
}

function uniqueId(prefix, base, taken) {
  let id = `${prefix}-${slug(base)}`;
  let n = 2;
  while (taken.has(id)) id = `${prefix}-${slug(base)}-${n++}`;
  taken.add(id);
  return id;
}

const KIND_ALIASES = {
  client: "frontend", web: "frontend", ui: "frontend", mobile: "frontend", spa: "frontend", app: "frontend",
  service: "backend", api: "backend", server: "backend", microservice: "backend", function: "backend", lambda: "backend",
  api_gateway: "gateway", proxy: "gateway", bff: "gateway",
  identity: "auth", authentication: "auth", auth_service: "auth",
  db: "database", datastore: "database", mongodb: "database", sql: "database", postgres: "database",
  redis: "cache", memcached: "cache",
  message_queue: "queue", broker: "queue", kafka: "queue", stream: "queue", pubsub: "queue", event_bus: "queue",
  job: "worker", jobs: "worker", cron: "worker", scheduler: "worker", background: "worker",
  blob: "storage", object_storage: "storage", s3: "storage", cdn: "storage", file_storage: "storage",
  third_party: "external", integration: "external", saas: "external", provider: "external",
  load_balancer: "loadbalancer", lb: "loadbalancer"
};
export const componentKind = (k) => (COMPONENT_KINDS.includes(k) ? k : KIND_ALIASES[k] || "backend");
const connectionKind = (k) => (CONNECTION_KINDS.includes(k) ? k : /db|data|query|sql|mongo/.test(k) ? "database" : /event|queue|publish|async|webhook/.test(k) ? "event" : /auth|token/.test(k) ? "auth" : /flow|stream|sync/.test(k) ? "dataflow" : "http");
const authLevel = (a) => (AUTH_LEVELS.includes(a) ? a : /none|anon|open/.test(a) ? "public" : /admin|staff|operator/.test(a) ? "admin" : /service|api_key|machine|internal/.test(a) ? "service" : "user");

export function assembleAnalysis(a) {
  const requirements = a.requirements.map((r, i) => ({
    id: `REQ-${i + 1}`,
    kind: /non/.test(r.kind) ? "non_functional" : "functional",
    title: r.title.slice(0, 200) || `Requirement ${i + 1}`,
    description: r.description,
    priority: ["must", "should", "could"].includes(r.priority) ? r.priority : /high|critical|p0|must/.test(r.priority) ? "must" : /low|nice|could|later/.test(r.priority) ? "could" : "should"
  }));
  const actors = a.actors.filter(x => x.name).map((x, i) => ({ id: `ACT-${i + 1}`, name: x.name.slice(0, 120), description: x.description, kind: x.kind === "system" ? "system" : "human", permissions: x.permissions }));
  return {
    project: { ...a.project, name: a.project.name.slice(0, 120) || "Untitled system" },
    requirements, actors,
    assumptions: a.assumptions.filter(Boolean).map((text, i) => ({ id: `ASM-${i + 1}`, text: text.slice(0, 600) })),
    risks: a.risks.filter(r => r.title).map((r, i) => ({ id: `RSK-${i + 1}`, ...r }))
  };
}

export function assembleDomains(d) {
  return {
    domains: d.domains.map((x, i) => ({ id: `DOM-${i + 1}`, ...x })),
    roadmap: d.roadmap.filter(m => m.name).map((m, i) => ({ id: `MS-${i + 1}`, ...m }))
  };
}

export function assembleComponents(c, bp, notes) {
  const taken = new Set();
  const reqIds = new Set(bp.requirements.map(r => r.id));
  const components = c.components.filter(x => x.name || x.key).map(x => ({
    id: uniqueId("CMP", x.key || x.name, taken),
    _key: x.key,
    name: (x.name || x.key).slice(0, 120),
    kind: componentKind(x.kind),
    technology: x.technology.slice(0, 120),
    description: x.description,
    responsibilities: x.responsibilities,
    requirements: x.requirements.filter(r => reqIds.has(r))
  }));
  const resolve = resolver(components, x => [x.id, x._key, x.name, x.id.replace(/^CMP-/, "")]);
  const connections = [];
  const seen = new Set();
  for (const e of c.connections) {
    const from = resolve(e.from), to = resolve(e.to);
    if (!from || !to || from === to) { notes.push(`Dropped connection "${e.from} → ${e.to}" (unknown component).`); continue; }
    const key = `${from}>${to}>${e.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    connections.push({ id: `CON-${connections.length + 1}`, from, to, kind: connectionKind(e.kind), label: e.label.slice(0, 200) });
  }
  for (const comp of components) delete comp._key;
  return {
    components, connections,
    decisions: c.decisions.filter(x => x.title || x.decision).map((x, i) => ({ id: `ADR-${i + 1}`, ...x, title: (x.title || x.decision).slice(0, 200) }))
  };
}

export function assembleCollections(c, bp, notes) {
  const taken = new Set();
  const resolveComp = resolver(bp.components, x => [x.id, x.name, x.id.replace(/^CMP-/, "")]);
  const stores = bp.components.filter(x => ["database", "cache", "storage"].includes(x.kind));
  const collections = c.collections.filter(x => x.name).map(x => {
    let component = resolveComp(x.store);
    if (!component && stores.length === 1) component = stores[0].id;
    const seenFields = new Set();
    const fields = x.fields.filter(f => f.name && !seenFields.has(f.name) && seenFields.add(f.name)).map(f => ({ ...f, name: f.name.slice(0, 80), type: f.type.slice(0, 200), description: f.description.slice(0, 400) }));
    return { id: uniqueId("COL", x.name, taken), name: x.name.slice(0, 80), description: x.description, component, fields, indexes: x.indexes.filter(ix => ix.fields.length) };
  });
  const resolveCol = resolver(collections, x => [x.id, x.name, x.id.replace(/^COL-/, "")]);
  for (const col of collections) for (const f of col.fields) {
    if (!f.ref) continue;
    const target = resolveCol(f.ref);
    if (!target) notes.push(`Cleared reference ${col.name}.${f.name} → "${f.ref}" (no such collection).`);
    f.ref = target;
  }
  return { collections };
}

export function assembleEndpoints(e, bp, notes) {
  const resolveComp = resolver(bp.components, x => [x.id, x.name, x.id.replace(/^CMP-/, "")]);
  const resolveCol = resolver(bp.collections, x => [x.id, x.name, x.id.replace(/^COL-/, "")]);
  const reqIds = new Set(bp.requirements.map(r => r.id));
  const sigs = new Set();
  const endpoints = [];
  for (const x of e.endpoints) {
    let path = "/" + x.path.trim().replace(/\{([^}]+)\}/g, ":$1").replace(/^\/+/, "").replace(/\/+$/, "").replace(/\s+/g, "-");
    const sig = `${x.method} ${path.toLowerCase().replace(/:[^/]+/g, ":")}`;
    if (sigs.has(sig)) { notes.push(`Dropped duplicate route ${x.method} ${path}.`); continue; }
    sigs.add(sig);
    const asObj = (v) => {
      if (v == null || v === "") return null;
      if (typeof v === "string") { try { return JSON.parse(v); } catch { return v; } }
      return v;
    };
    endpoints.push({
      id: `EP-${endpoints.length + 1}`,
      method: x.method, path: path.slice(0, 300),
      summary: x.summary.slice(0, 300), description: x.description,
      component: resolveComp(x.component),
      auth: authLevel(x.auth),
      collections: [...new Set(x.collections.map(resolveCol).filter(Boolean))],
      requirements: x.requirements.filter(r => reqIds.has(r)),
      idempotent: x.idempotent, rateLimited: x.rateLimited,
      query: x.query.filter(q => q.name),
      requestBody: asObj(x.requestBody),
      responses: x.responses.filter(r => r.status >= 100 && r.status <= 599).map(r => ({ status: r.status, description: r.description.slice(0, 300), body: asObj(r.body) }))
    });
  }
  return { endpoints };
}

export function assembleBehaviour(b, bp, notes) {
  const resolveActor = resolver(bp.actors, x => [x.id, x.name]);
  const resolveEp = resolver(bp.endpoints, x => [x.id, `${x.method} ${x.path}`, x.path]);
  const reqIds = new Set(bp.requirements.map(r => r.id));
  const workflows = b.workflows.filter(w => w.name && w.states.length).map((w, i) => {
    const stateId = (s) => slug(s).replace(/-/g, "_");
    const states = [];
    const seen = new Set();
    for (const s of w.states) {
      const id = stateId(s.id || s.name);
      if (seen.has(id)) continue;
      seen.add(id);
      states.push({ id, name: (s.name || s.id).slice(0, 120), terminal: s.terminal, failure: s.failure });
    }
    const initial = seen.has(stateId(w.initial)) ? stateId(w.initial) : states[0].id;
    return {
      id: `WF-${i + 1}`, name: w.name.slice(0, 160), description: w.description,
      actor: resolveActor(w.actor), initial, states,
      transitions: w.transitions.filter(t => t.event).map(t => ({
        from: stateId(t.from), to: stateId(t.to), event: t.event.slice(0, 120), guard: t.guard.slice(0, 300), action: t.action.slice(0, 300),
        endpoint: t.endpoint ? resolveEp(t.endpoint) : null
      })),
      scenarios: w.scenarios.filter(s => s.name).map(s => ({ name: s.name.slice(0, 160), events: s.events, expect: s.expect ? stateId(s.expect) : null, guards: {} })),
      requirements: w.requirements.filter(r => reqIds.has(r))
    };
  });
  const allIds = new Set([...bp.requirements, ...bp.endpoints, ...workflows, ...bp.components, ...bp.collections].map(x => x.id));
  const kinds = ["unit", "integration", "e2e", "contract", "load", "security"];
  const tests = b.tests.filter(t => t.name).map((t, i) => {
    const covers = t.covers.filter(c => allIds.has(c));
    if (covers.length < t.covers.length) notes.push(`Test "${t.name}" referenced ${t.covers.length - covers.length} unknown artifact(s); removed.`);
    return { id: `TST-${i + 1}`, name: t.name.slice(0, 200), kind: kinds.includes(t.kind) ? t.kind : "integration", covers, steps: t.steps };
  });
  return { workflows, tests };
}

/** Final structural validation; returns the parsed canonical blueprint. */
export function finalizeBlueprint(bp) {
  return parseBlueprint(redactSecrets({ schemaVersion: "3.0", ...bp }));
}
