/** From an element of the blueprint to its documents, files, functions and tests, and back. */
import { designModules } from "../design/modules.js";

const SETS = [["requirements", "requirement"], ["components", "component"], ["connections", "connection"], ["collections", "collection"], ["endpoints", "endpoint"], ["workflows", "workflow"], ["decisions", "decision"], ["tests", "test"]];
export function kindOf(bp, id) {
  if (/^MOD-/.test(id)) return "module";
  return SETS.find(([key]) => (bp[key] || []).some(x => x.id === id))?.[1] || null;
}

/** Every element an element stands for in the code: a requirement is there through its requests. */
function reach(bp, id) {
  const ids = new Set([id]);
  if (kindOf(bp, id) === "requirement") {
    for (const e of bp.endpoints || []) if ((e.requirements || []).includes(id)) ids.add(e.id);
    for (const w of bp.workflows || []) if ((w.requirements || []).includes(id)) ids.add(w.id);
  }
  if (kindOf(bp, id) === "workflow") for (const t of bp.workflows.find(w => w.id === id).transitions || []) if (t.endpoint) ids.add(t.endpoint);
  return ids;
}

/** Documents that describe an element, as places in the workspace. */
export function documentsOf(bp, id) {
  const kind = kindOf(bp, id);
  const hld = (text) => ({ doc: "hld", text });
  const lld = (text) => ({ doc: "lld", text });
  return {
    requirement: [hld("Requirements")], component: [hld("Components")], connection: [hld("Communication")],
    collection: [hld("Data"), { doc: "data", text: "Database schema" }], endpoint: [lld("Business logic"), { doc: "api", text: "API reference" }, { doc: "sequence", text: "Sequence diagram" }],
    workflow: [hld("Communication"), { doc: "workflows", text: "Workflow" }], module: [lld("Modules"), { doc: "classes", text: "Class diagram" }],
    decision: [hld("Decisions")], test: [{ doc: "testing", text: "Testing" }]
  }[kind] || [];
}

export function traceOf(bp, impl, id) {
  const ids = reach(bp, id);
  const mod = kindOf(bp, id) === "module" ? id : null;
  // Middleware belongs to every part that uses it, so it is found by its file.
  const at = mod && designModules(bp).find(m => m.id === mod)?.file;
  const files = impl.files.filter(f => f.kind !== "doc" && f.kind !== "test" && (mod ? f.module === mod || f.path === at : [...ids].some(x => f.refs.includes(x) || f.functions.some(fn => fn.endpoint === x)))).map(f => {
    const functions = f.functions.filter(fn => (mod ? true : [...ids].some(x => fn.endpoint === x || fn.workflow === x)));
    return { path: f.path, kind: f.kind, about: f.about, functions: functions.length ? functions : [] };
  });
  const paths = new Set(files.filter(f => mod || f.functions.length).map(f => f.path));
  const tests = impl.tests.filter(t => t.covers.some(c => ids.has(c)) || (mod && t.files.some(p => paths.has(p))));
  return { id, kind: kindOf(bp, id), documents: documentsOf(bp, id), files: files.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)), tests, decisions: impl.decisions.filter(d => d.refs.some(r => ids.has(r)) || (mod && paths.has(d.file))) };
}
const ORDER = ["page", "api", "route", "validator", "controller", "service", "policy", "workflow", "repository", "model", "integration", "job", "middleware", "platform", "seed", "config"];
export const KIND_LABEL = {
  page: "Page", api: "API client", ui: "Interface part", route: "Route", validator: "Input check", controller: "Controller", service: "Service", policy: "Policy", workflow: "Flow", repository: "Repository", model: "Model",
  integration: "Integration", job: "Background job", middleware: "Middleware", platform: "Shared code", seed: "Sample data", config: "Settings", test: "Test", doc: "Document", tool: "Tool", own: "Your file", other: "File"
};

/** The elements one file comes from. */
export function sourcesOf(bp, impl, path) {
  const f = impl.files.find(x => x.path === path);
  if (!f) return [];
  const ids = [...new Set([...f.refs, ...f.functions.map(x => x.endpoint).filter(Boolean), f.module].filter(Boolean))];
  const named = new Map([...SETS.flatMap(([key]) => bp[key] || []), ...designModules(bp)].map(x => [x.id, x]));
  return ids.filter(id => named.has(id)).map(id => ({ id, kind: kindOf(bp, id), item: named.get(id) }));
}

/** How much of the design has code, and how much of that has a test. */
export function implementationCoverage(bp, impl) {
  const row = (key, label, items) => {
    const list = items.map(x => { const t = traceOf(bp, impl, x.id); return { id: x.id, name: x.title || x.name || `${x.method} ${x.path}`, files: t.files.length, tests: t.tests.filter(y => !y.planned).length, planned: t.tests.filter(y => y.planned).length, decisions: t.decisions.length }; });
    return { key, label, items: list, total: list.length, built: list.filter(x => x.files).length, tested: list.filter(x => x.tests).length };
  };
  return [
    row("requirements", "Requirements", bp.requirements || []), row("components", "Components", (bp.components || []).filter(c => ["frontend", "backend", "gateway", "auth", "worker"].includes(c.kind))),
    row("endpoints", "API requests", bp.endpoints || []), row("collections", "Collections", bp.collections || []), row("workflows", "Workflows", bp.workflows || []), row("modules", "Modules", designModules(bp))
  ];
}
