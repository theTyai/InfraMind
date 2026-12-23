/**
 * Blueprint patches.
 *
 * Every change to a stored blueprint (AI change request, compiler repair,
 * manual edit, restore) is expressed as a list of operations so that it can be
 * previewed, diffed, impact-analysed and then explicitly accepted or rejected.
 *
 *   { op: "add",    collection: "endpoints", value: { id: "EP-9", ... } }
 *   { op: "update", collection: "components", id: "CMP-api", changes: { technology: "Fastify" } }
 *   { op: "remove", collection: "collections", id: "COL-cart" }
 *   { op: "project", changes: { summary: "..." } }          // brief fields
 *
 * `update` is a shallow merge of top-level artifact keys; to change one field of
 * a collection send the whole new `fields` array.
 */
import { ARTIFACT_COLLECTIONS, parseBlueprint } from "./schema.js";

const COLLECTION_KEYS = new Set(ARTIFACT_COLLECTIONS.map(c => c.key));

export class PatchError extends Error {
  constructor(message, opIndex) {
    super(opIndex === undefined ? message : `Operation ${opIndex + 1}: ${message}`);
    this.name = "PatchError";
    this.opIndex = opIndex;
  }
}

const clone = (v) => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/**
 * Apply operations to a blueprint and return a new, schema-validated blueprint.
 * The input is never mutated. Throws PatchError on an invalid operation.
 */
export function applyPatch(blueprint, ops, { cascade = true } = {}) {
  if (!Array.isArray(ops)) throw new PatchError("Patch must be an array of operations.");
  const bp = clone(blueprint);
  ops.forEach((op, i) => {
    if (!op || typeof op !== "object") throw new PatchError("Operation must be an object.", i);
    if (op.op === "project") {
      if (!op.changes || typeof op.changes !== "object") throw new PatchError("project op needs `changes`.", i);
      bp.project = { ...bp.project, ...op.changes };
      return;
    }
    if (!COLLECTION_KEYS.has(op.collection)) throw new PatchError(`Unknown collection "${op.collection}".`, i);
    const list = bp[op.collection] || (bp[op.collection] = []);
    if (op.op === "add") {
      if (!op.value?.id) throw new PatchError("add op needs a value with an id.", i);
      if (list.some(a => a.id === op.value.id)) throw new PatchError(`"${op.value.id}" already exists.`, i);
      list.push(clone(op.value));
    } else if (op.op === "update") {
      const idx = list.findIndex(a => a.id === op.id);
      if (idx < 0) throw new PatchError(`"${op.id}" does not exist in ${op.collection}.`, i);
      if (!op.changes || typeof op.changes !== "object") throw new PatchError("update op needs `changes`.", i);
      if ("id" in op.changes && op.changes.id !== op.id) throw new PatchError("IDs are immutable; remove and add instead.", i);
      list[idx] = { ...list[idx], ...clone(op.changes) };
    } else if (op.op === "remove") {
      const idx = list.findIndex(a => a.id === op.id);
      if (idx < 0) throw new PatchError(`"${op.id}" does not exist in ${op.collection}.`, i);
      list.splice(idx, 1);
      if (cascade) cascadeRemoval(bp, op.collection, op.id);
    } else {
      throw new PatchError(`Unknown op "${op.op}".`, i);
    }
  });
  try {
    return parseBlueprint(bp);
  } catch (err) {
    const issue = err.issues?.[0];
    throw new PatchError(`Result is not a valid blueprint${issue ? `: ${issue.path.join(".")} ${issue.message}` : ""}.`);
  }
}

/**
 * When an artifact is removed, drop references to it so the result stays
 * referentially sound. Connections touching a removed component are removed
 * entirely; ID lists simply lose the entry; nullable refs become null.
 */
function cascadeRemoval(bp, collection, id) {
  const dropFrom = (arr) => (Array.isArray(arr) ? arr.filter(x => x !== id) : arr);
  if (collection === "components") {
    bp.connections = (bp.connections || []).filter(c => c.from !== id && c.to !== id);
    for (const col of bp.collections || []) if (col.component === id) col.component = null;
    for (const ep of bp.endpoints || []) if (ep.component === id) ep.component = null;
  }
  if (collection === "collections") {
    for (const col of bp.collections || []) for (const f of col.fields || []) if (f.ref === id) f.ref = null;
    for (const ep of bp.endpoints || []) ep.collections = dropFrom(ep.collections);
  }
  if (collection === "requirements") {
    for (const key of ["components", "endpoints", "workflows"]) for (const a of bp[key] || []) a.requirements = dropFrom(a.requirements);
  }
  if (collection === "endpoints") {
    for (const wf of bp.workflows || []) for (const t of wf.transitions || []) if (t.endpoint === id) t.endpoint = null;
  }
  const modules = bp.modules || [];
  if (collection === "components") {
    // Modules live inside a component, so they go with it.
    const gone = new Set(modules.filter(m => m.component === id).map(m => m.id));
    if (gone.size) bp.modules = modules.filter(m => !gone.has(m.id)).map(m => ({ ...m, dependsOn: m.dependsOn.filter(x => !gone.has(x)) }));
  }
  if (collection === "collections") for (const m of modules) m.collections = dropFrom(m.collections);
  if (collection === "modules") for (const m of modules) m.dependsOn = dropFrom(m.dependsOn);
  // A method that answered a request that no longer exists has nothing left to describe.
  if (collection === "endpoints") for (const m of modules) if ((m.methods || []).some(x => x.endpoint === id)) m.methods = m.methods.filter(x => x.endpoint !== id);
  if (collection === "actors") {
    for (const wf of bp.workflows || []) if (wf.actor === id) wf.actor = null;
  }
  for (const t of bp.tests || []) t.covers = dropFrom(t.covers);
}

/** IDs touched by a patch, grouped by kind of change. */
export function touchedIds(ops) {
  const added = [], modified = [], removed = [];
  for (const op of ops || []) {
    if (op.op === "add" && op.value?.id) added.push(op.value.id);
    else if (op.op === "update") modified.push(op.id);
    else if (op.op === "remove") removed.push(op.id);
  }
  return { added, modified, removed };
}

/** Allocate the next free ID for a prefix, e.g. nextId(bp, "EP") -> "EP-14". */
export function nextId(bp, prefix) {
  let max = 0;
  for (const { key } of ARTIFACT_COLLECTIONS) {
    for (const a of bp[key] || []) {
      const m = new RegExp(`^${prefix}-(\\d+)$`).exec(a.id || "");
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return `${prefix}-${max + 1}`;
}
