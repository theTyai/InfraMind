/**
 * Semantic diff between two blueprints, keyed by stable artifact IDs.
 * Used for revision comparison, change-request previews and repair previews.
 */
import { ARTIFACT_COLLECTIONS } from "./schema.js";
import { artifactName } from "./graph.js";

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** Field-level changes between two versions of one artifact. */
export function fieldChanges(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes = [];
  for (const key of keys) {
    if (key === "id") continue;
    if (stable(before[key]) !== stable(after[key])) changes.push({ field: key, before: before[key] ?? null, after: after[key] ?? null });
  }
  return changes;
}

/**
 * @returns {{ added: Entry[], modified: Entry[], removed: Entry[], project: FieldChange[], summary: {...} }}
 * Entry: { id, collection, name, before?, after?, changes? }
 */
export function diffBlueprints(before, after) {
  const added = [], modified = [], removed = [];
  for (const { key } of ARTIFACT_COLLECTIONS) {
    const a = new Map((before?.[key] || []).map(x => [x.id, x]));
    const b = new Map((after?.[key] || []).map(x => [x.id, x]));
    for (const [id, item] of b) {
      if (!a.has(id)) added.push({ id, collection: key, name: artifactName(item), after: item });
      else {
        const changes = fieldChanges(a.get(id), item);
        if (changes.length) modified.push({ id, collection: key, name: artifactName(item), before: a.get(id), after: item, changes });
      }
    }
    for (const [id, item] of a) if (!b.has(id)) removed.push({ id, collection: key, name: artifactName(item), before: item });
  }
  const project = fieldChanges(before?.project, after?.project);
  return {
    added, modified, removed, project,
    summary: { added: added.length, modified: modified.length, removed: removed.length, projectFields: project.length, total: added.length + modified.length + removed.length + (project.length ? 1 : 0) }
  };
}

/** One-line human summary, e.g. "+2 endpoints, ~1 component, −1 collection". */
export function describeDiff(diff) {
  const parts = [];
  const count = (list, sign) => {
    const by = {};
    for (const e of list) by[e.collection] = (by[e.collection] || 0) + 1;
    for (const [k, n] of Object.entries(by)) {
      const meta = ARTIFACT_COLLECTIONS.find(c => c.key === k);
      parts.push(`${sign}${n} ${n === 1 ? meta.singular.toLowerCase() : meta.label.toLowerCase()}`);
    }
  };
  count(diff.added, "+");
  count(diff.modified, "~");
  count(diff.removed, "−");
  if (diff.project.length) parts.push("~project brief");
  return parts.join(", ") || "No changes";
}
