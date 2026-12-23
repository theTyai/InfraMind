/**
 * Checks on the text of an implementation, without running it: do the imports
 * lead somewhere, is every request registered, does the client only call what
 * the contract has. Whether it builds and whether tests pass is a different
 * question, answered only by a recorded run (`readVerification`).
 */
import { designModules } from "../design/modules.js";
import { modelFileFor } from "../exporters.js";

const resolve = (from, spec) => {
  const parts = from.split("/").slice(0, -1);
  for (const p of spec.split("/")) if (p === "..") parts.pop(); else if (p !== ".") parts.push(p);
  return parts.join("/");
};
const isCode = (f) => /\.(m?js|jsx)$/.test(f.path);
const exportsOf = (text) => {
  const names = new Set([...text.matchAll(/^export (?:async )?(?:function|const|class|let) (\w+)/gm)].map(m => m[1]));
  for (const [, list] of text.matchAll(/^export \{([^}]*)\}/gm)) for (const part of list.split(",")) { const name = part.trim().split(/\s+as\s+/).at(-1); if (name) names.add(name); }
  if (/^export default /m.test(text)) names.add("default");
  return names;
};
const shape = (path) => path.replace(/:\w+|\{[^}]+\}|\$\{[^}]*\}+/g, "{}").replace(/\)\}/g, "");

export function checkImplementation(bp, files) {
  const byPath = new Map(files.map(f => [f.path, f]));
  const known = new Map(files.filter(isCode).map(f => [f.path, exportsOf(f.content)]));
  const checks = [];
  const check = (id, title, total, problems) => checks.push({ id, title, total, problems, ok: problems.length === 0 });

  const broken = [];
  let imports = 0;
  for (const f of files.filter(isCode)) for (const [, clause, spec] of f.content.matchAll(/^(?:import|export)\s+(?:([^"';]*?)\s+from\s+)?"(\.[^"]+)";/gm)) {
    imports++;
    const to = resolve(f.path, spec);
    if (!byPath.has(to)) { broken.push({ file: f.path, text: `${spec} does not exist.` }); continue; }
    const names = /\{([^}]*)\}/.exec(clause || "")?.[1].split(",").map(x => x.trim().split(/\s+as\s+/)[0]).filter(Boolean) || [];
    if (/^\w+\s*(,|$)/.test(clause || "") && !/^\*/.test(clause) && !clause.startsWith("{")) names.push("default");
    for (const n of names) if (known.has(to) && !known.get(to).has(n)) broken.push({ file: f.path, text: `${to.split("/").at(-1)} does not export ${n}.` });
  }
  check("imports", "Every import leads to a file that exports it", imports, broken);

  const registered = new Map();
  for (const f of files.filter(x => /\/routes\//.test(x.path))) for (const [, method, path] of f.content.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)) registered.set(`${method.toUpperCase()} ${shape(path)}`, f.path);
  const wanted = new Map((bp.endpoints || []).map(e => [`${e.method} ${shape(e.path)}`, e]));
  check("routes", "Every request in the contract is registered", wanted.size, [...wanted].filter(([k]) => !registered.has(k)).map(([, e]) => ({ ref: e.id, text: `${e.method} ${e.path} has no route.` })));
  check("undocumented", "No request is registered that the contract does not have", registered.size, [...registered].filter(([k]) => !wanted.has(k) && !/ \/api\/session/.test(k)).map(([k, file]) => ({ file, text: `${k} is not in the blueprint.` })));

  const app = byPath.get("server/src/app.js")?.content || "";
  const routeFiles = files.filter(f => /\/routes\/.*\.js$/.test(f.path));
  check("mounted", "Every route file is used by the server", routeFiles.length, routeFiles.filter(f => !app.includes(`/routes/${f.path.split("/").at(-1)}"`)).map(f => ({ file: f.path, text: "The server does not load it." })));

  const models = new Set(files.flatMap(f => [...f.content.matchAll(/mongoose\.model\("(\w+)"/g)].map(m => m[1])));
  const refs = files.flatMap(f => [...f.content.matchAll(/\bref: "(\w+)"/g)].map(m => ({ file: f.path, name: m[1] })));
  check("references", "Every reference between collections has a model", refs.length, refs.filter(r => !models.has(r.name)).map(r => ({ file: r.file, text: `There is no model ${r.name}.` })));
  check("models", "Every collection has a model", (bp.collections || []).length, (bp.collections || []).filter(c => !byPath.has(modelFileFor(c))).map(c => ({ ref: c.id, text: `${c.name} has no model file.` })));

  const calls = files.filter(f => f.path.startsWith("client/")).flatMap(f => [...f.content.matchAll(/request\("([A-Z]+)", (?:"([^"]+)"|`([^`]+)`)/g)].map(m => ({ file: f.path, key: `${m[1]} ${shape(m[2] || m[3])}` })));
  check("client", "The client only calls requests that exist", calls.length, calls.filter(c => !registered.has(c.key)).map(c => ({ file: c.file, text: `${c.key} has no route.` })));

  const env = new Set((byPath.get("server/.env.example")?.content || "").split("\n").map(l => /^([A-Z_0-9]+)=/.exec(l)?.[1]).filter(Boolean));
  const used = new Map();
  for (const f of files.filter(x => x.path.startsWith("server/src/"))) {
    for (const [, n] of f.content.matchAll(/process\.env\.([A-Z_0-9]+)/g)) used.set(n, f.path);
    for (const [, n] of f.content.matchAll(/required\("([A-Z_0-9]+)"/g)) used.set(n, f.path);
  }
  const optional = new Set(["NODE_ENV", "SHIPPO_CARRIER_ACCOUNT"]);
  check("settings", "Every setting the server reads is in .env.example", used.size, [...used].filter(([n]) => !env.has(n) && !optional.has(n)).map(([n, file]) => ({ file, text: `${n} is missing in .env.example.` })));

  const modules = designModules(bp);
  const paths = new Set(files.flatMap(f => [f.path]));
  // Two screens can plan the same request. It is written once.
  const written = new Set(files.filter(f => f.kind === "api").flatMap(f => (f.functions || []).map(x => x.endpoint)));
  const byModule = new Set(files.map(f => f.module).filter(Boolean));
  check("modules", "Every module of the low-level design has a file", modules.length, modules.filter(m => !byModule.has(m.id) && !paths.has(m.file) && !(m.layer === "client" && m.methods.length && m.methods.some(x => written.has(x.endpoint)))).map(m => ({ ref: m.id, text: `${m.name} has no file.` })));
  return checks;
}

/** A recorded run from `npm run verify`, checked against the files it claims to describe. */
export function readVerification(input) {
  const r = typeof input === "string" ? JSON.parse(input) : input;
  if (!r || typeof r !== "object" || !Array.isArray(r.steps) || !Array.isArray(r.tests) || !r.files || typeof r.files !== "object") throw new Error("This is not a verification.json file.");
  return {
    at: String(r.at || ""), node: String(r.node || ""), implementation: String(r.implementation || ""), blueprintVersion: r.blueprintVersion ?? null,
    steps: r.steps.slice(0, 50).map(s => ({ name: String(s.name), ok: s.ok === true })),
    tests: r.tests.slice(0, 5000).map(t => ({ part: String(t.part || "server"), name: String(t.name), result: ["passed", "failed", "todo", "skip"].includes(t.result) ? t.result : "failed" })),
    files: Object.fromEntries(Object.entries(r.files).slice(0, 5000).map(([k, v]) => [String(k), String(v)]))
  };
}

/** A saved run of a demo, which describes one exact implementation. Null when the code has changed since. */
export function recordedRun(impl, r) {
  if (!r || r.implementation !== impl.hash) return null;
  return { at: r.at, node: r.node, implementation: r.implementation, blueprintVersion: null, steps: r.steps, tests: r.tests.map(([part, name, result]) => ({ part, name, result })), files: Object.fromEntries(impl.files.map(f => [f.path, f.hash])) };
}

export const FILE_STATES = {
  generated: { label: "Generated", about: "Written from the blueprint. Not run yet." },
  built: { label: "Build verified", about: "Unchanged since a recorded run in which everything loaded and built." },
  tested: { label: "Tests passed", about: "Unchanged since a recorded run in which the tests that cover it passed." },
  failing: { label: "Tests failed", about: "A test that covers it failed in the recorded run." },
  config: { label: "Needs configuration", about: "Works with made-up answers until the service has its keys." },
  decision: { label: "Decision needed", about: "The blueprint leaves something open here." }
};
/**
 * What may be said about each file. A run only counts for files that are still
 * the same, together with everything they import.
 */
export function standingOf(impl, files, run = null) {
  const byPath = new Map(files.map(f => [f.path, f]));
  const decided = new Map();
  for (const d of impl.decisions) decided.set(d.file, [...(decided.get(d.file) || []), d]);
  const fresh = (path, seen = new Set()) => {
    if (seen.has(path)) return true;
    seen.add(path);
    const f = byPath.get(path);
    if (!f || run.files[path] !== f.hash) return false;
    return [...f.content.matchAll(/^(?:import|export)[^"';]*"(\.[^"]+)";/gm)].every(([, spec]) => fresh(resolve(path, spec), seen));
  };
  const results = new Map((run?.tests || []).map(t => [t.name, t.result]));
  const ran = run && run.steps.length > 0;
  const loads = ran && run.steps.filter(s => !/tests/i.test(s.name)).every(s => s.ok);
  return new Map(files.map(f => {
    const flags = [];
    if (decided.has(f.path)) flags.push("decision");
    if (f.kind === "integration" && /\bready\(/.test(f.content)) flags.push("config");
    let state = "generated";
    if (ran && isCode(f) && fresh(f.path)) {
      if (loads) state = "built";
      const covering = f.kind === "test" ? impl.tests.filter(t => t.file === f.path && !t.planned) : impl.tests.filter(t => t.files.includes(f.path) && !t.planned);
      const outcome = covering.filter(t => { const file = byPath.get(t.file); return file && run.files[t.file] === file.hash; }).map(t => results.get(t.name)).filter(Boolean);
      if (outcome.includes("failed")) state = "failing";
      else if (outcome.includes("passed") && outcome.every(o => o === "passed")) state = "tested";
    }
    return [f.path, { state, flags, decisions: decided.get(f.path) || [] }];
  }));
}
