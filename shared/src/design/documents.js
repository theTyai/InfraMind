/**
 * Every document the design produces, and what a change does to them.
 *
 * Documents are projections: they are built from the blueprint each time, so
 * they are always current for the version they are built from. Only text that a
 * person or the AI has written for a module can fall behind, and that is
 * reported as `outdated`.
 */
import { contentHash } from "../hash.js";
import { indexArtifacts } from "../graph.js";
import { buildHld } from "./hld.js";
import { LAYER_LABEL, designModules, stackOf } from "./modules.js";
import { endpointTrace, collectionMap, moduleDetail, statefulRecords } from "./lld.js";
import { flowSequence, requestSequence } from "./sequences.js";
import { classView, systemView } from "./views.js";

export const DOCUMENT_GROUPS = [
  { id: "hld", label: "High-level design" },
  { id: "module", label: "Modules" },
  { id: "class", label: "Class and module diagrams" },
  { id: "sequence", label: "Sequence diagrams" },
  { id: "state", label: "State diagrams" },
  { id: "api", label: "API implementation" },
  { id: "data", label: "Database implementation" }
];

/** Every ID mentioned anywhere inside a value. */
function mentioned(value, known, out = new Set()) {
  if (typeof value === "string") { if (known.has(value)) out.add(value); }
  else if (Array.isArray(value)) for (const v of value) mentioned(v, known, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) mentioned(v, known, out);
  return out;
}

export function designDocuments(bp, modules = designModules(bp)) {
  const { index } = indexArtifacts({ ...bp, modules });
  const docs = [];
  const add = (id, group, title, content, extra = {}) => docs.push({ id, group, title, refs: [...mentioned(content, index)], hash: contentHash(content), outdated: false, ...extra });
  for (const s of buildHld(bp, modules)) {
    const views = s.blocks.filter(b => b.type === "diagram").map(b => (b.view === "er" ? (bp.collections || []).map(c => [c.id, c.name, c.fields]) : systemView(bp, b.view, { modules })));
    add(`hld/${s.id}`, "hld", s.title, [s.blocks, views]);
  }
  for (const m of modules) {
    const d = moduleDetail(bp, m, modules);
    const { basis, ...shown } = m;
    add(`module/${m.id}`, "module", m.name, { module: shown, logic: d.logic.map(l => ({ ...l, tests: l.tests.map(t => t.id) })), rules: d.rules, usedBy: d.usedBy, tests: d.tests, workflows: d.workflows }, { ref: m.id, layer: LAYER_LABEL[m.layer], written: m.written, outdated: m.outdated.length > 0 });
  }
  for (const c of bp.components || []) if (modules.some(m => m.component === c.id)) add(`class/${c.id}`, "class", c.name, classView(bp, modules, c.id, stackOf(bp, c).style), { ref: c.id });
  for (const e of bp.endpoints || []) {
    const name = `${e.method} ${e.path}`;
    add(`sequence/${e.id}`, "sequence", name, requestSequence(bp, e, modules), { ref: e.id });
    add(`api/${e.id}`, "api", name, endpointTrace(bp, e, modules), { ref: e.id });
  }
  for (const w of bp.workflows || []) {
    add(`sequence/${w.id}`, "sequence", w.name, flowSequence(bp, w), { ref: w.id });
    add(`state/${w.id}`, "state", w.name, { flow: w, records: statefulRecords(bp).filter(s => s.flow === w.id) }, { ref: w.id });
  }
  for (const c of bp.collections || []) add(`data/${c.id}`, "data", c.name, { fields: c.fields, map: collectionMap(bp, c, modules) }, { ref: c.id });
  return docs;
}

/** What a change means for the implementation and its documents. */
export function analyzeDesignChange(base, next, changedIds) {
  const before = designModules(base), after = designModules(next);
  const was = new Map(before.map(m => [m.id, m])), is = new Map(after.map(m => [m.id, m]));
  const plain = ({ outdated, basis, ...m }) => contentHash(m);
  const brief = (m) => ({ id: m.id, name: m.name, layer: m.layer, component: m.component, file: m.file });
  // Only what an implementation is written against asks for another look. A renamed test or a reworded part does not.
  const counts = new Set([base, next].flatMap(b => [...(b.endpoints || []), ...(b.collections || []), ...(b.workflows || []), ...(b.modules || [])].map(a => a.id)));
  const changed = new Set([...changedIds].filter(id => counts.has(id)));
  const touches = (m) => [...m.collections, ...m.methods.map(x => x.endpoint)].some(id => changed.has(id));
  const modules = [];
  for (const m of after) {
    if (!was.has(m.id)) modules.push({ ...brief(m), change: "added" });
    else if (plain(was.get(m.id)) !== plain(m)) modules.push({ ...brief(m), change: "changed" });
    else if (touches(m)) modules.push({ ...brief(m), change: "check" });
  }
  for (const m of before) if (!is.has(m.id)) modules.push({ ...brief(m), change: "removed" });

  const docsBefore = new Map(designDocuments(base, before).map(d => [d.id, d])), docsAfter = designDocuments(next, after);
  const nowIds = new Set(docsAfter.map(d => d.id));
  const documents = [];
  const put = (d, change) => documents.push({ id: d.id, group: d.group, title: d.title, change });
  for (const d of docsAfter) {
    const old = docsBefore.get(d.id);
    if (!old) put(d, "added");
    else if (old.hash !== d.hash) put(d, "changed");
    else if (d.group !== "hld" && d.refs.some(r => changed.has(r))) put(d, "check");
  }
  for (const d of docsBefore.values()) if (!nowIds.has(d.id)) put(d, "removed");
  // Written text that was fine before and no longer matches what it describes.
  const outdated = after.filter(m => m.outdated.length && !was.get(m.id)?.outdated.length).map(m => ({ ...brief(m), because: m.outdated }));
  return { modules, documents, outdated };
}
