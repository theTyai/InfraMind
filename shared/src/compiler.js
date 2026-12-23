/**
 * Deterministic Design Compiler.
 *
 * "The AI proposes, the compiler verifies, the human approves."
 *
 * Seven rule suites run over the canonical blueprint. Every rule reports exactly
 * one of: pass | fail | warn | not_evaluated — a rule with nothing to check is
 * `not_evaluated`, never a fabricated pass. Findings carry a stable ID, the
 * affected artifact and, where a safe mechanical fix exists, a *proposed*
 * repair expressed as patch operations. The compiler never applies repairs.
 */
import { buildGraph, findCycles } from "./graph.js";
import { analyzeWorkflow, runScenario } from "./workflow.js";
import { reachableFrom, typeMismatches, unmatchedRequestFields } from "./contracts.js";
import { findSecrets } from "./secrets.js";
import { coverage } from "./coverage.js";
import { designModules } from "./design/modules.js";
import { statefulRecords } from "./design/lld.js";
import { dataOps, outsideCalls } from "./design/reading.js";
import { errorsOf } from "./design/logic.js";

export const COMPILER_VERSION = "2.2.0";

export const SUITES = [
  { id: "graph", name: "Graph Integrity", description: "IDs are unique, every reference resolves, and the topology is connected." },
  { id: "trace", name: "Traceability", description: "Requirements are implemented by artifacts and verified by tests." },
  { id: "api", name: "API Collisions", description: "Routes are well-formed, unique and served by an appropriate component." },
  { id: "data", name: "Data Reference Integrity", description: "Collection references resolve, are indexed and are actually used." },
  { id: "flow", name: "Workflow Guard Paths", description: "State machines are reachable, terminate, are deterministic and handle failure." },
  { id: "sec", name: "Security & Reliability", description: "Mutations are authenticated, sensitive data is not exposed, risky calls are idempotent." },
  { id: "design", name: "Design documents", description: "Important operations say how they fail, flows can be drawn, and written detail matches the design." }
];

const DATA_KINDS = new Set(["database", "cache", "storage"]);
const SERVING_KINDS = new Set(["backend", "gateway", "auth", "worker", "external"]);
const PUBLIC_MUTATION_OK = /\/(auth|login|signin|signup|register|logout|signout|password|forgot|reset|verify|webhooks?|public|health|oauth|callback|contact|newsletter|subscribe)\b/i;
const SENSITIVE_KEY = /^(password|passwordhash|password_hash|secret|apikey|api_key|privatekey|private_key|hash|salt|cvv|cardnumber|card_number|ssn)$/i;

export function normalizePath(path) {
  return String(path || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/:[A-Za-z_][\w]*/g, "{}")
    .replace(/\{[^}]*\}/g, "{}")
    .toLowerCase() || "/";
}

function findingId(ruleId, artifactId, extra = "") {
  return `${ruleId}:${artifactId || "*"}${extra ? `:${extra}` : ""}`;
}

/** Collect JSON object keys recursively (for response-body scanning). */
function deepKeys(value, out = new Set(), depth = 0) {
  if (depth > 8 || value == null) return out;
  if (Array.isArray(value)) { value.forEach(v => deepKeys(v, out, depth + 1)); return out; }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) { out.add(k); deepKeys(v, out, depth + 1); }
  } else if (typeof value === "string" && /^[\s]*[{[]/.test(value)) {
    try { deepKeys(JSON.parse(value), out, depth + 1); } catch { /* not JSON */ }
  }
  return out;
}

/** Rule definitions. `run(ctx)` returns { status, findings }. */
export const RULES = [
  // ───────────────────────────── Graph Integrity ─────────────────────────────
  {
    id: "GRAPH-001", suite: "graph", severity: "error", title: "Artifact IDs are unique",
    run({ graph }) {
      if (graph.index.size === 0) return ne();
      const f = [...new Set(graph.duplicates)].map(id => finding(this, id, `ID "${id}" is used by more than one artifact.`, "Rename one of the artifacts so every ID is unique."));
      return result(f);
    }
  },
  {
    id: "GRAPH-002", suite: "graph", severity: "error", title: "Every reference resolves",
    run({ bp, graph }) {
      const dangling = graph.edges.filter(e => e.dangling && e.kind !== "references" && e.kind !== "uses_data");
      if (!graph.edges.length) return ne();
      const f = dangling.map(e => {
        const missing = graph.index.has(e.from) ? e.to : e.from;
        const owner = graph.index.has(e.from) ? e.from : (e.sourceRef || e.from);
        return finding(this, e.sourceRef || owner, `${e.sourceRef || owner} ${e.kind.replace("_", " ")} "${missing}", which does not exist.`,
          "Remove the reference or create the missing artifact.", repairDangling(bp, e, missing), missing);
      });
      return result(f);
    }
  },
  {
    id: "GRAPH-003", suite: "graph", severity: "warning", title: "No isolated components",
    run({ bp }) {
      const comps = bp.components || [];
      if (comps.length < 2) return ne();
      const linked = new Set((bp.connections || []).flatMap(c => [c.from, c.to]));
      const f = comps.filter(c => !linked.has(c.id)).map(c => finding(this, c.id, `${c.name} has no connections to any other component.`, "Connect it to the components it talks to, or remove it if it is not needed."));
      return result(f);
    }
  },
  {
    id: "GRAPH-004", suite: "graph", severity: "warning", title: "No synchronous call cycles",
    run({ bp }) {
      if ((bp.connections || []).length === 0) return ne();
      const f = findCycles(bp).map(cycle => finding(this, cycle[0], `Synchronous call cycle: ${[...cycle, cycle[0]].join(" → ")}.`, "Break the cycle with an event/queue or by moving shared logic into one component.", null, cycle.join(">")));
      return result(f);
    }
  },
  {
    id: "GRAPH-005", suite: "graph", severity: "warning", title: "Collections live in a data store",
    run({ bp, graph }) {
      const cols = bp.collections || [];
      if (!cols.length) return ne();
      const stores = (bp.components || []).filter(c => DATA_KINDS.has(c.kind));
      const f = [];
      for (const col of cols) {
        const host = col.component ? graph.index.get(col.component)?.artifact : null;
        if (!col.component) {
          f.push(finding(this, col.id, `Collection ${col.name} is not assigned to a database component.`, "Assign it to the database that stores it.",
            stores.length === 1 ? repair(`Store ${col.name} in ${stores[0].name}`, [{ op: "update", collection: "collections", id: col.id, changes: { component: stores[0].id } }]) : null));
        } else if (host && !DATA_KINDS.has(host.kind)) {
          f.push(finding(this, col.id, `Collection ${col.name} is assigned to ${host.name}, which is a ${host.kind}, not a data store.`, "Assign it to a database, cache or storage component."));
        }
      }
      return result(f);
    }
  },
  {
    id: "GRAPH-006", suite: "graph", severity: "warning", title: "API parts can reach the data they use",
    run({ bp, graph }) {
      const cols = new Map((bp.collections || []).map(c => [c.id, c]));
      const uses = (bp.endpoints || []).flatMap(e => (e.component && graph.index.has(e.component) ? (e.collections || []) : [])
        .map(id => ({ part: e.component, store: cols.get(id)?.component, col: cols.get(id) }))
        .filter(u => u.store && graph.index.has(u.store) && u.store !== u.part));
      if (!uses.length || !(bp.connections || []).length) return ne();
      const missing = new Map();
      for (const u of uses) {
        if (reachableFrom(bp, u.part).has(u.store)) continue;
        const key = `${u.part}>${u.store}`;
        if (!missing.has(key)) missing.set(key, { ...u, names: new Set() });
        missing.get(key).names.add(u.col.name);
      }
      const taken = new Set((bp.connections || []).map(c => c.id));
      const f = [...missing.values()].map(u => {
        const part = graph.index.get(u.part).name, store = graph.index.get(u.store).name;
        let n = taken.size + 1;
        while (taken.has(`CON-${n}`)) n += 1;
        return finding(this, u.part, `${part} uses ${[...u.names].join(", ")}, but nothing connects it to ${store}, where that is stored.`, "Connect the two parts, or move the API requests to a part that has access.",
          repair(`Connect ${part} to ${store}`, [{ op: "add", collection: "connections", value: { id: `CON-${n}`, from: u.part, to: u.store, kind: "database", label: "reads and writes" } }]), u.store);
      });
      return result(f);
    }
  },

  // ───────────────────────────── Traceability ────────────────────────────────
  {
    id: "TRACE-001", suite: "trace", severity: "warning", title: "Must-have requirements are implemented",
    run({ bp, graph }) {
      const reqs = (bp.requirements || []).filter(r => r.priority === "must");
      if (!reqs.length) return ne();
      const f = reqs.filter(r => !(graph.incoming.get(r.id) || []).some(e => e.kind === "implements"))
        .map(r => finding(this, r.id, `${r.id} "${r.title}" is not implemented by any component, endpoint or workflow.`, "Link the components, endpoints or workflows that deliver this requirement."));
      return result(f);
    }
  },
  {
    id: "TRACE-002", suite: "trace", severity: "warning", title: "Functional requirements are verified by tests",
    run({ bp, graph }) {
      const reqs = (bp.requirements || []).filter(r => r.kind === "functional");
      if (!reqs.length) return ne();
      const f = [];
      for (const r of reqs) {
        const implementers = (graph.incoming.get(r.id) || []).filter(e => e.kind === "implements").map(e => e.from);
        const targets = new Set([r.id, ...implementers]);
        const covered = (bp.tests || []).some(t => (t.covers || []).some(c => targets.has(c)));
        if (!covered) f.push(finding(this, r.id, `${r.id} "${r.title}" has no test covering it or anything that implements it.`, "Add an acceptance or integration test that covers this requirement."));
      }
      return result(f);
    }
  },
  {
    id: "TRACE-003", suite: "trace", severity: "info", title: "Endpoints trace back to requirements",
    run({ bp }) {
      const eps = bp.endpoints || [];
      if (!eps.length || !(bp.requirements || []).length) return ne();
      const f = eps.filter(e => !(e.requirements || []).length && !/health|status|metrics/i.test(e.path))
        .map(e => finding(this, e.id, `${e.method} ${e.path} is not linked to any requirement.`, "Link it to the requirement it serves, or question whether it is needed."));
      return result(f);
    }
  },
  {
    id: "TRACE-004", suite: "trace", severity: "info", title: "Actors participate in workflows",
    run({ bp }) {
      const actors = (bp.actors || []).filter(a => a.kind !== "system");
      if (!actors.length || !(bp.workflows || []).length) return ne();
      const used = new Set((bp.workflows || []).map(w => w.actor).filter(Boolean));
      const f = actors.filter(a => !used.has(a.id)).map(a => finding(this, a.id, `${a.name} is not the actor of any workflow.`, "Model at least one workflow for this actor, or drop the actor."));
      return result(f);
    }
  },

  // ───────────────────────────── API Collisions ──────────────────────────────
  {
    id: "API-001", suite: "api", severity: "error", title: "Route signatures are unique",
    run({ bp }) {
      const eps = bp.endpoints || [];
      if (!eps.length) return ne();
      const seen = new Map();
      const f = [];
      for (const e of eps) {
        const sig = `${e.method} ${normalizePath(e.path)}`;
        if (seen.has(sig)) {
          const first = seen.get(sig);
          f.push(finding(this, e.id, `${e.method} ${e.path} collides with ${first.id} (${first.method} ${first.path}).`, "Merge the two endpoints or change one route.",
            repair(`Remove duplicate ${e.id}`, [{ op: "remove", collection: "endpoints", id: e.id }])));
        } else seen.set(sig, e);
      }
      return result(f);
    }
  },
  {
    id: "API-002", suite: "api", severity: "error", title: "Routes are well-formed",
    run({ bp }) {
      const eps = bp.endpoints || [];
      if (!eps.length) return ne();
      const f = [];
      for (const e of eps) {
        const clean = "/" + String(e.path || "").trim().replace(/\s+/g, "-").replace(/^\/+/, "").replace(/\/+$/, "").replace(/\/{2,}/g, "/");
        if (clean !== e.path) {
          f.push(finding(this, e.id, `Route "${e.path}" is not normalised (expected "${clean}").`, "Use an absolute path with no spaces, double or trailing slashes.",
            repair(`Normalise route to ${clean}`, [{ op: "update", collection: "endpoints", id: e.id, changes: { path: clean } }])));
        }
      }
      return result(f);
    }
  },
  {
    id: "API-003", suite: "api", severity: "warning", title: "No parameter routes shadow static routes",
    run({ bp }) {
      const eps = bp.endpoints || [];
      if (eps.length < 2) return ne();
      const f = [];
      const segs = (p) => String(p).replace(/\/+$/, "").split("/");
      const isParam = (s) => s.startsWith(":") || /^\{.*\}$/.test(s);
      for (const a of eps) for (const b of eps) {
        if (a === b || a.method !== b.method) continue;
        const sa = segs(a.path), sb = segs(b.path);
        if (sa.length !== sb.length) continue;
        let shadows = false, ok = true;
        for (let i = 0; i < sa.length; i++) {
          if (sa[i] === sb[i]) continue;
          if (isParam(sa[i]) && !isParam(sb[i])) { shadows = true; continue; }
          ok = false; break;
        }
        if (ok && shadows) f.push(finding(this, b.id, `${b.method} ${b.path} can be captured by ${a.method} ${a.path} depending on route order.`, `Register ${b.path} before ${a.path}, or rename the static segment.`, null, a.id));
      }
      return result(f);
    }
  },
  {
    id: "API-004", suite: "api", severity: "error", title: "Endpoints are served by a backend component",
    run({ bp, graph }) {
      const eps = bp.endpoints || [];
      if (!eps.length || !(bp.components || []).length) return ne();
      const backends = (bp.components || []).filter(c => c.kind === "backend");
      const f = [];
      for (const e of eps) {
        const host = e.component ? graph.index.get(e.component)?.artifact : null;
        if (!e.component) {
          f.push(finding(this, e.id, `${e.method} ${e.path} is not assigned to a serving component.`, "Assign the backend or gateway that serves it.",
            backends.length === 1 ? repair(`Serve from ${backends[0].name}`, [{ op: "update", collection: "endpoints", id: e.id, changes: { component: backends[0].id } }]) : null));
        } else if (host && !SERVING_KINDS.has(host.kind)) {
          f.push(finding(this, e.id, `${e.method} ${e.path} is served by ${host.name} (${host.kind}), which cannot serve HTTP routes.`, "Move it to a backend, gateway or auth service."));
        }
      }
      return result(f);
    }
  },
  {
    id: "API-005", suite: "api", severity: "warning", title: "Contracts declare bodies and success responses",
    run({ bp }) {
      const eps = bp.endpoints || [];
      if (!eps.length) return ne();
      const f = [];
      for (const e of eps) {
        if (["POST", "PUT", "PATCH"].includes(e.method) && (e.requestBody == null || e.requestBody === "")) {
          f.push(finding(this, e.id, `${e.method} ${e.path} has no request body contract.`, "Describe the JSON payload this endpoint accepts.", null, "body"));
        }
        if (!(e.responses || []).some(r => r.status >= 200 && r.status < 300)) {
          f.push(finding(this, e.id, `${e.method} ${e.path} declares no 2xx success response.`, "Add the success status code and response shape.",
            repair(`Add ${e.method === "POST" ? 201 : e.method === "DELETE" ? 204 : 200} response`, [{ op: "update", collection: "endpoints", id: e.id, changes: { responses: [...(e.responses || []), { status: e.method === "POST" ? 201 : e.method === "DELETE" ? 204 : 200, description: "Success", body: null }] } }]), "2xx"));
        }
      }
      return result(f);
    }
  },
  {
    id: "API-006", suite: "api", severity: "warning", title: "Contracts match the data model",
    run({ bp }) {
      const eps = (bp.endpoints || []).filter(e => (e.collections || []).length);
      if (!eps.length) return ne();
      const f = eps.flatMap(e => typeMismatches(bp, e).map(m => finding(this, e.id,
        `${e.method} ${e.path} has "${m.key}" as ${m.actual} in the ${m.where}, but ${m.collection.name}.${m.field.name} is stored as ${m.field.type}.`,
        "Use the same type in the contract and in the collection.", null, `${m.where}.${m.key}`)));
      return result(f);
    }
  },
  {
    id: "API-007", suite: "api", severity: "info", title: "Request fields are stored somewhere",
    run({ bp }) {
      const eps = (bp.endpoints || []).filter(e => (e.collections || []).length && e.requestBody);
      if (!eps.length) return ne();
      const f = eps.map(e => [e, unmatchedRequestFields(bp, e)]).filter(([, keys]) => keys.length).map(([e, keys]) => finding(this, e.id,
        `${e.method} ${e.path} accepts ${keys.join(", ")}, which none of its collections store under that name.`, "Add the missing fields, or check that the request only uses them in passing."));
      return result(f);
    }
  },

  // ───────────────────────────── Data Reference Integrity ────────────────────
  {
    id: "DATA-001", suite: "data", severity: "error", title: "Field references resolve",
    run({ bp, graph }) {
      const cols = bp.collections || [];
      if (!cols.length) return ne();
      const byName = new Map(cols.map(c => [c.name.toLowerCase(), c]));
      const f = [];
      for (const col of cols) for (const field of col.fields || []) {
        if (!field.ref || graph.index.get(field.ref)?.collection === "collections") continue;
        const guess = byName.get(String(field.ref).replace(/^COL-/i, "").toLowerCase()) || byName.get(String(field.ref).toLowerCase());
        const fields = (col.fields || []).map(x => x === field ? { ...x, ref: guess ? guess.id : null } : x);
        f.push(finding(this, col.id, `${col.name}.${field.name} references "${field.ref}", which is not a collection.`,
          guess ? `Point the reference at ${guess.id}.` : "Fix or clear the reference.",
          repair(guess ? `Point ${col.name}.${field.name} at ${guess.id}` : `Clear reference on ${col.name}.${field.name}`, [{ op: "update", collection: "collections", id: col.id, changes: { fields } }]), field.name));
      }
      for (const e of bp.endpoints || []) for (const c of e.collections || []) {
        if (graph.index.get(c)?.collection !== "collections") {
          f.push(finding(this, e.id, `${e.method} ${e.path} uses "${c}", which is not a collection.`, "Remove or correct the collection reference.",
            repair(`Drop "${c}" from ${e.id}`, [{ op: "update", collection: "endpoints", id: e.id, changes: { collections: e.collections.filter(x => x !== c) } }]), c));
        }
      }
      for (const m of bp.modules || []) for (const c of m.collections || []) {
        if (graph.index.get(c)?.collection !== "collections") {
          f.push(finding(this, m.id, `${m.name} uses "${c}", which is not a collection.`, "Remove or correct the collection reference.",
            repair(`Drop "${c}" from ${m.id}`, [{ op: "update", collection: "modules", id: m.id, changes: { collections: m.collections.filter(x => x !== c) } }]), c));
        }
      }
      return result(f);
    }
  },
  {
    id: "DATA-002", suite: "data", severity: "error", title: "Field names are unique per collection",
    run({ bp }) {
      const cols = bp.collections || [];
      if (!cols.length) return ne();
      const f = [];
      for (const col of cols) {
        const seen = new Set();
        for (const field of col.fields || []) {
          if (seen.has(field.name)) f.push(finding(this, col.id, `${col.name} defines "${field.name}" more than once.`, "Remove or rename the duplicate field.", null, field.name));
          seen.add(field.name);
        }
      }
      return result(f);
    }
  },
  {
    id: "DATA-003", suite: "data", severity: "warning", title: "Reference fields are indexed",
    run({ bp }) {
      const refs = (bp.collections || []).flatMap(c => (c.fields || []).filter(f => f.ref).map(f => [c, f]));
      if (!refs.length) return ne();
      const f = [];
      for (const [col, field] of refs) {
        const inCompound = (col.indexes || []).some(ix => ix.fields[0] === field.name);
        if (!field.index && !field.unique && !field.primary && !inCompound) {
          const fields = col.fields.map(x => x === field ? { ...x, index: true } : x);
          f.push(finding(this, col.id, `${col.name}.${field.name} references another collection but is not indexed.`, "Index foreign keys used in lookups.",
            repair(`Index ${col.name}.${field.name}`, [{ op: "update", collection: "collections", id: col.id, changes: { fields } }]), field.name));
        }
      }
      return result(f);
    }
  },
  {
    id: "DATA-004", suite: "data", severity: "warning", title: "Collections are used by endpoints",
    run({ bp }) {
      const cols = bp.collections || [];
      if (!cols.length || !(bp.endpoints || []).length) return ne();
      const used = new Set((bp.endpoints || []).flatMap(e => e.collections || []));
      const referenced = new Set(cols.flatMap(c => (c.fields || []).map(f => f.ref).filter(Boolean)));
      const f = cols.filter(c => !used.has(c.id) && !referenced.has(c.id))
        .map(c => finding(this, c.id, `${c.name} is never read or written by an endpoint and nothing references it.`, "Expose it through an endpoint, reference it, or remove it."));
      return result(f);
    }
  },
  {
    id: "DATA-005", suite: "data", severity: "warning", title: "Natural keys are unique",
    run({ bp }) {
      const candidates = (bp.collections || []).flatMap(c => (c.fields || []).filter(f => /^(email|username|slug|sku|handle)$/i.test(f.name)).map(f => [c, f]));
      if (!candidates.length) return ne();
      const f = [];
      for (const [col, field] of candidates) {
        const inUnique = (col.indexes || []).some(ix => ix.unique && ix.fields.includes(field.name));
        if (!field.unique && !inUnique) {
          const fields = col.fields.map(x => x === field ? { ...x, unique: true } : x);
          f.push(finding(this, col.id, `${col.name}.${field.name} looks like a natural key but is not unique.`, "Add a unique index (or a compound unique index with the tenant key).",
            repair(`Make ${col.name}.${field.name} unique`, [{ op: "update", collection: "collections", id: col.id, changes: { fields } }]), field.name));
        }
      }
      return result(f);
    }
  },

  // ───────────────────────────── Workflow Guard Paths ────────────────────────
  {
    id: "FLOW-001", suite: "flow", severity: "error", title: "Transitions reference declared states",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).flatMap(w => flows.get(w.id).unknownStates.map(s => finding(this, w.id, `${w.name} references undeclared state "${s}".`, "Declare the state or fix the transition.", null, s)));
      return result(f);
    }
  },
  {
    id: "FLOW-002", suite: "flow", severity: "warning", title: "Every state is reachable",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).flatMap(w => flows.get(w.id).unreachable.map(s => finding(this, w.id, `State "${s}" in ${w.name} can never be reached from "${w.initial}".`, "Add a transition into it or remove it.", null, s)));
      return result(f);
    }
  },
  {
    id: "FLOW-003", suite: "flow", severity: "error", title: "No dead-end states",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).flatMap(w => flows.get(w.id).deadEnds.map(s => finding(this, w.id, `State "${s}" in ${w.name} has no way out and is not terminal.`, "Add an outgoing transition or mark it terminal.", null, s)));
      return result(f);
    }
  },
  {
    id: "FLOW-004", suite: "flow", severity: "error", title: "A terminal state is reachable",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).filter(w => !flows.get(w.id).terminalReachable).map(w => finding(this, w.id, `${w.name} can never finish: no terminal state is reachable.`, "Mark the final state(s) terminal and connect them."));
      return result(f);
    }
  },
  {
    id: "FLOW-005", suite: "flow", severity: "error", title: "Transitions are deterministic",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).flatMap(w => flows.get(w.id).nondeterministic.map(n => finding(this, w.id, `In ${w.name}, "${n.event}" from "${n.from}" can go to ${n.targets.join(" or ")} without a distinguishing guard.`, "Add mutually exclusive guards to each transition.", null, `${n.from}|${n.event}`)));
      return result(f);
    }
  },
  {
    id: "FLOW-006", suite: "flow", severity: "warning", title: "Failure paths are modelled",
    run({ bp, flows }) {
      if (!(bp.workflows || []).length) return ne();
      const f = (bp.workflows || []).filter(w => !flows.get(w.id).hasFailurePath).map(w => finding(this, w.id, `${w.name} only models the happy path.`, "Add a failure/cancelled state or guarded transitions for invalid input, timeouts and declines."));
      return result(f);
    }
  },
  {
    id: "FLOW-007", suite: "flow", severity: "error", title: "Scenarios reach their expected state",
    run({ bp }) {
      const withScenarios = (bp.workflows || []).filter(w => (w.scenarios || []).length);
      if (!withScenarios.length) return ne();
      const f = [];
      for (const w of withScenarios) for (const s of w.scenarios) {
        const r = runScenario(w, s);
        if (!r.passed) f.push(finding(this, w.id, `Scenario "${s.name}" in ${w.name} ended in "${r.finalState}"${s.expect ? ` instead of "${s.expect}"` : ""}${r.rejected.length ? ` (${r.rejected[0].note})` : ""}.`, "Fix the transitions or the scenario's event list.", null, s.name));
      }
      return result(f);
    }
  },

  // ───────────────────────────── Security & Reliability ──────────────────────
  {
    id: "SEC-001", suite: "sec", severity: "error", title: "Mutations require authentication",
    run({ bp }) {
      const muts = (bp.endpoints || []).filter(e => e.method !== "GET");
      if (!muts.length) return ne();
      const f = muts.filter(e => e.auth === "public" && !PUBLIC_MUTATION_OK.test(e.path))
        .map(e => finding(this, e.id, `${e.method} ${e.path} changes data but is public.`, "Require an authenticated user (or document why it must be public).",
          repair(`Require auth on ${e.method} ${e.path}`, [{ op: "update", collection: "endpoints", id: e.id, changes: { auth: "user" } }])));
      return result(f);
    }
  },
  {
    id: "SEC-002", suite: "sec", severity: "warning", title: "Admin routes require the admin role",
    run({ bp }) {
      const admin = (bp.endpoints || []).filter(e => /\/admin(\/|$)/i.test(e.path));
      if (!admin.length) return ne();
      const f = admin.filter(e => e.auth !== "admin").map(e => finding(this, e.id, `${e.method} ${e.path} is an admin route but only requires "${e.auth}".`, "Restrict it to administrators.",
        repair(`Restrict ${e.path} to admins`, [{ op: "update", collection: "endpoints", id: e.id, changes: { auth: "admin" } }])));
      return result(f);
    }
  },
  {
    id: "SEC-003", suite: "sec", severity: "warning", title: "Payment and order creation is idempotent",
    run({ bp }) {
      const risky = (bp.endpoints || []).filter(e => ["POST", "PUT", "PATCH"].includes(e.method) && (
        /(pay|checkout|charge|transfer|refund|invoice|subscription|purchase)/i.test(e.path) ||
        (e.method === "POST" && /\/(orders|bookings|reservations|transactions|enrollments)\/?$/i.test(e.path))));
      if (!risky.length) return ne();
      const f = risky.filter(e => !e.idempotent).map(e => finding(this, e.id, `${e.method} ${e.path} moves money or creates orders but is not idempotent.`, "Accept an Idempotency-Key header so retries cannot double-charge.",
        repair(`Make ${e.method} ${e.path} idempotent`, [{ op: "update", collection: "endpoints", id: e.id, changes: { idempotent: true } }])));
      return result(f);
    }
  },
  {
    id: "SEC-004", suite: "sec", severity: "warning", title: "Credential endpoints are rate limited",
    run({ bp }) {
      const cred = (bp.endpoints || []).filter(e => e.method !== "GET" && /(login|signin|signup|register|password|forgot|reset|otp|verify)/i.test(e.path));
      if (!cred.length) return ne();
      const f = cred.filter(e => !e.rateLimited).map(e => finding(this, e.id, `${e.method} ${e.path} handles credentials without rate limiting.`, "Rate limit by IP and account to slow down credential stuffing.",
        repair(`Rate limit ${e.path}`, [{ op: "update", collection: "endpoints", id: e.id, changes: { rateLimited: true } }])));
      return result(f);
    }
  },
  {
    id: "SEC-005", suite: "sec", severity: "error", title: "Responses do not expose secrets",
    run({ bp }) {
      const eps = (bp.endpoints || []).filter(e => (e.responses || []).some(r => r.body != null));
      if (!eps.length) return ne();
      const f = [];
      for (const e of eps) {
        const keys = new Set();
        for (const r of e.responses || []) deepKeys(r.body, keys);
        const leaked = [...keys].filter(k => SENSITIVE_KEY.test(k));
        if (leaked.length) f.push(finding(this, e.id, `${e.method} ${e.path} returns sensitive field(s): ${leaked.join(", ")}.`, "Strip secrets and hashes from response DTOs."));
      }
      return result(f);
    }
  },
  {
    id: "SEC-006", suite: "sec", severity: "warning", title: "Authenticated APIs have an identity provider",
    run({ bp }) {
      const needsAuth = (bp.endpoints || []).some(e => e.auth !== "public");
      if (!needsAuth) return ne();
      const hasAuth = (bp.components || []).some(c => c.kind === "auth" || (c.kind === "external" && /auth|identity|oauth|clerk|okta|cognito|firebase/i.test(`${c.name} ${c.technology}`)));
      const hasAuthEndpoint = (bp.endpoints || []).some(e => /\/(auth|login|signin|session)/i.test(e.path));
      if (hasAuth || hasAuthEndpoint) return result([]);
      return result([finding(this, null, "Endpoints require authentication but no auth component or sign-in endpoint exists.", "Add an auth service (or external identity provider) and a sign-in endpoint.")]);
    }
  },
  {
    id: "SEC-007", suite: "sec", severity: "error", title: "Clients never talk to data stores directly",
    run({ bp, graph }) {
      const conns = bp.connections || [];
      if (!conns.length) return ne();
      const f = conns.filter(c => {
        const from = graph.index.get(c.from)?.artifact, to = graph.index.get(c.to)?.artifact;
        return from?.kind === "frontend" && to && DATA_KINDS.has(to.kind) && to.kind !== "storage";
      }).map(c => finding(this, c.id, `${graph.index.get(c.from).name} connects directly to ${graph.index.get(c.to).name}.`, "Route data access through a backend that enforces authorisation.",
        repair(`Remove direct link ${c.from} → ${c.to}`, [{ op: "remove", collection: "connections", id: c.id }])));
      return result(f);
    }
  },
  {
    id: "SEC-008", suite: "sec", severity: "error", title: "No real credentials in the blueprint",
    run({ bp, graph }) {
      if (!graph.index.size) return ne();
      const f = [...graph.index.values()].map(n => [n.id, n.name, findSecrets(n.artifact)]).filter(([, , found]) => found.length)
        .map(([id, , found]) => finding(this, id, `${id} contains what looks like a real ${found.join(" and ")}.`, "Remove it here and replace it wherever it is in use, because it has been shared. Generated files leave it out."));
      const brief = findSecrets(bp.project);
      if (brief.length) f.push(finding(this, null, `The project summary contains what looks like a real ${brief.join(" and ")}.`, "Remove it here and replace it wherever it is in use. Generated files leave it out."));
      return result(f);
    }
  },

  // ───────────────────────────── Design Documents ─────────────────────────────
  {
    id: "DOC-001", suite: "design", severity: "warning", title: "Important operations say how they fail",
    run({ bp }) {
      const matters = (bp.endpoints || []).filter(e => e.method !== "GET" && (e.idempotent || outsideCalls(bp, e).length || new Set(dataOps(bp, e).filter(o => o.op !== "read").map(o => o.collection)).size > 1));
      if (!matters.length) return ne();
      return result(matters.filter(e => !(e.responses || []).some(r => r.status >= 400)).map(e => {
        const likely = errorsOf(bp, e).filter(x => !x.declared).map(x => ({ status: x.status, description: x.text, body: null }));
        return finding(this, e.id, `${e.method} ${e.path} changes important data, but its contract has no error answers.`, "Say what the caller gets when the input is wrong, the record is gone or an outside service fails.",
          likely.length ? repair(`Add the ${likely.map(x => x.status).join(", ")} answers its rules already imply`, [{ op: "update", collection: "endpoints", id: e.id, changes: { responses: [...(e.responses || []), ...likely] } }]) : null);
      }));
    }
  },
  {
    id: "DOC-002", suite: "design", severity: "warning", title: "Flows people start can be drawn as a sequence",
    run({ bp }) {
      const people = new Set((bp.actors || []).filter(a => a.kind !== "system").map(a => a.id));
      const flows = (bp.workflows || []).filter(w => people.has(w.actor) && (w.transitions || []).length);
      if (!flows.length || !(bp.endpoints || []).length) return ne();
      return result(flows.filter(w => !w.transitions.some(t => t.endpoint)).map(w => finding(this, w.id, `No step of ${w.name} is linked to an API request, so its sequence diagram would be empty.`, "Link the steps a person takes to the requests that carry them out.")));
    }
  },
  {
    id: "DOC-003", suite: "design", severity: "info", title: "Record statuses match their flow",
    run({ bp }) {
      const records = statefulRecords(bp).filter(s => s.flow);
      if (!records.length) return ne();
      const flowName = (id) => bp.workflows.find(w => w.id === id)?.name || id;
      return result(records.filter(s => s.missing.length).map(s => finding(this, s.collection, `${s.name}.${s.field} can be ${s.missing.join(", ")}, but ${flowName(s.flow)} never says how a record gets there.`, "Add the missing steps to the flow, or remove the values nobody uses.", null, s.field)));
    }
  },
  {
    id: "DOC-004", suite: "design", severity: "warning", title: "Written detail matches the current design",
    run({ bp, graph }) {
      const written = (bp.modules || []).filter(m => Object.keys(m.basis || {}).length);
      if (!written.length) return ne();
      return result(designModules(bp).filter(m => m.outdated.length).map(m => {
        const names = m.outdated.map(id => graph.index.get(id)?.name || id);
        return finding(this, m.id, `The written detail of ${m.name} is older than ${names.join(", ")}.`, "Read it again next to the current design, then rewrite it or mark it as reviewed.");
      }));
    }
  },
  {
    id: "DOC-005", suite: "design", severity: "error", title: "Functions live in the part that answers the request",
    run({ bp, graph }) {
      const owned = (bp.modules || []).filter(m => m.component && ["controller", "service"].includes(m.layer)).flatMap(m => (m.methods || []).filter(x => x.endpoint && graph.index.get(x.endpoint)?.artifact.component).map(x => [m, x, graph.index.get(x.endpoint).artifact]));
      if (!owned.length) return ne();
      const part = (id) => graph.index.get(id)?.name || id;
      return result(owned.filter(([m, , e]) => m.component !== e.component).map(([m, x, e]) => finding(this, m.id, `${m.name}.${x.name} answers ${e.method} ${e.path}, which belongs to ${part(e.component)}, but the module is in ${part(m.component)}.`, "Move the function to the part that serves the request.", null, e.id)));
    }
  },
  {
    id: "DOC-006", suite: "design", severity: "warning", title: "Modules depend in one direction",
    run({ bp }) {
      if (!(bp.modules || []).some(m => (m.dependsOn || []).length)) return ne();
      const depth = { client: 0, middleware: 0, controller: 1, job: 1, service: 2, repository: 3, integration: 3, model: 4 };
      const all = new Map(designModules(bp).map(m => [m.id, m]));
      const f = [];
      for (const m of bp.modules) for (const id of m.dependsOn || []) {
        const other = all.get(id);
        if (!other || other.layer === "middleware" || depth[other.layer] >= depth[m.layer]) continue;
        f.push(finding(this, m.id, `${m.name} (${m.layer}) uses ${other.name} (${other.layer}), which sits above it.`, "Let the upper layer call the lower one, or move the shared code down.",
          repair(`Remove the link from ${m.name} to ${other.name}`, [{ op: "update", collection: "modules", id: m.id, changes: { dependsOn: m.dependsOn.filter(x => x !== id) } }]), id));
      }
      return result(f);
    }
  }
];

// ── helpers bound to rules ──────────────────────────────────────────────────
function finding(rule, artifactId, message, suggestion, repairProposal = null, extra = "") {
  const id = findingId(rule.id, artifactId, extra);
  return {
    id,
    ruleId: rule.id,
    suite: rule.suite,
    severity: rule.severity,
    title: rule.title,
    message,
    artifactId: artifactId || null,
    suggestion,
    repair: repairProposal ? { ...repairProposal, id: `fix:${id}` } : null
  };
}
function repair(title, ops) { return { title, ops }; }
function ne() { return { status: "not_evaluated", findings: [] }; }
function result(findings) { return { status: null, findings }; }

function repairDangling(bp, edge, missing) {
  if (edge.kind === "calls" && edge.sourceRef) return repair(`Remove broken connection ${edge.sourceRef}`, [{ op: "remove", collection: "connections", id: edge.sourceRef }]);
  const owner = edge.from;
  const listFields = { implements: "requirements", covers: "covers" };
  for (const key of ["components", "endpoints", "workflows", "tests", "collections", "modules"]) {
    const a = (bp[key] || []).find(x => x.id === owner);
    if (!a) continue;
    const field = listFields[edge.kind];
    if (field && Array.isArray(a[field])) return repair(`Drop "${missing}" from ${owner}`, [{ op: "update", collection: key, id: owner, changes: { [field]: a[field].filter(x => x !== missing) } }]);
    if (["served_by", "hosted_in", "part_of"].includes(edge.kind)) return repair(`Clear component on ${owner}`, [{ op: "update", collection: key, id: owner, changes: { component: null } }]);
    if (edge.kind === "performed_by") return repair(`Clear actor on ${owner}`, [{ op: "update", collection: key, id: owner, changes: { actor: null } }]);
    if (edge.kind === "uses_module") return repair(`Drop "${missing}" from ${owner}`, [{ op: "update", collection: key, id: owner, changes: { dependsOn: a.dependsOn.filter(x => x !== missing) } }]);
    if (edge.kind === "handles") return repair(`Remove the function for "${missing}" from ${owner}`, [{ op: "update", collection: key, id: owner, changes: { methods: a.methods.filter(m => m.endpoint !== missing) } }]);
    if (edge.kind === "uses_endpoint") return repair(`Unlink endpoint "${missing}" in ${owner}`, [{ op: "update", collection: key, id: owner, changes: { transitions: a.transitions.map(t => t.endpoint === missing ? { ...t, endpoint: null } : t) } }]);
  }
  return null;
}

/**
 * Compile a blueprint. Pure and deterministic: same input, same output.
 * @returns {{ compilerVersion, status, health, counts, suites, rules, findings, repairs }}
 */
export function compile(bp) {
  const graph = buildGraph(bp);
  const flows = new Map((bp.workflows || []).map(w => [w.id, analyzeWorkflow(w)]));
  const ctx = { bp, graph, flows };
  const rules = [];
  const findings = [];
  for (const rule of RULES) {
    let r;
    try { r = rule.run.call(rule, ctx); } catch (err) {
      r = { status: "not_evaluated", findings: [], error: String(err?.message || err) };
    }
    const status = r.status || (r.findings.length === 0 ? "pass" : rule.severity === "error" ? "fail" : "warn");
    rules.push({ id: rule.id, suite: rule.suite, title: rule.title, severity: rule.severity, status, findingCount: r.findings.length, error: r.error || null });
    findings.push(...r.findings);
  }
  const suites = SUITES.map(s => {
    const sr = rules.filter(r => r.suite === s.id);
    const evaluated = sr.filter(r => r.status !== "not_evaluated");
    const failed = sr.filter(r => r.status === "fail").length;
    const warned = sr.filter(r => r.status === "warn").length;
    return {
      ...s,
      checks: sr.length,
      evaluated: evaluated.length,
      passed: sr.filter(r => r.status === "pass").length,
      failed,
      warnings: warned,
      notEvaluated: sr.length - evaluated.length,
      verification: evaluated.length === 0 ? "not_evaluated" : failed > 0 ? "unverified" : "verified"
    };
  });
  const evaluated = rules.filter(r => r.status !== "not_evaluated");
  const passed = rules.filter(r => r.status === "pass").length;
  const errors = findings.filter(f => f.severity === "error").length;
  const warnings = findings.filter(f => f.severity === "warning").length;
  const infos = findings.filter(f => f.severity === "info").length;
  // Health: share of evaluated rules that pass, with warn rules counting half.
  const warnRules = rules.filter(r => r.status === "warn").length;
  const health = evaluated.length ? Math.round(((passed + warnRules * 0.5) / evaluated.length) * 100) : 0;
  return {
    compilerVersion: COMPILER_VERSION,
    status: evaluated.length === 0 ? "not_evaluated" : errors > 0 ? "failed" : warnings > 0 ? "warnings" : "verified",
    health,
    coverage: coverage(bp),
    counts: { rules: rules.length, evaluated: evaluated.length, passed, errors, warnings, infos },
    suites,
    rules,
    findings,
    repairs: findings.filter(f => f.repair).map(f => ({ ...f.repair, findingId: f.id, ruleId: f.ruleId, artifactId: f.artifactId, severity: f.severity }))
  };
}

/** Compact summary stored on revisions/projects. */
export function summarize(report) {
  return {
    status: report.status,
    health: report.health,
    errors: report.counts.errors,
    warnings: report.counts.warnings,
    passed: report.counts.passed,
    evaluated: report.counts.evaluated,
    rules: report.counts.rules,
    coverage: report.coverage.percent,
    compilerVersion: report.compilerVersion
  };
}
