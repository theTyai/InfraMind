/**
 * The implementation of a blueprint: every file of a working project, with the
 * design element, the document and the test behind each function.
 *
 * It is calculated, not stored, and the same blueprint always gives the same
 * files. What a developer changes afterwards is kept apart from it (sync.js).
 */
import { redactSecrets } from "../secrets.js";
import { contentHash } from "../hash.js";
import { buildClient } from "./client.js";
import { buildDocs, buildRoot, manifestFor } from "./docs.js";
import { readFacts } from "./facts.js";
import { PLATFORM } from "./platform.js";
import { buildServer } from "./server.js";
import { buildTests } from "./tests.js";

const cache = new WeakMap();
const ABOUT = {
  errors: "Errors with a status, and one way to send an answer.", undecided: "Marks rules the blueprint leaves open.", records: "Finding, listing and filtering records.", access: "Checks whom a record belongs to.",
  session: "Signed sessions in a cookie.", passwords: "Hashes and compares passwords.", tokens: "Random codes, secrets and addresses.", time: "Small calculations with time.", scheduling: "Open slots, in the time zone of the business.",
  states: "Refuses changes a flow does not allow.", queue: "Background jobs with retries, kept in MongoDB.", webhooks: "Checks the signature of a webhook.", seen: "Handles each webhook event once.", cache: "Keeps answers for a short time.",
  providers: "Calls outside services, and stands in for them in development.", signInLinks: "One-time links for signing in."
};

/** Follow imports from the written files and add the shared ones they need. */
function addPlatform(files) {
  const have = new Set(files.map(f => f.path));
  const queue = [...files];
  while (queue.length) {
    const f = queue.shift();
    for (const [, from] of f.content.matchAll(/(?:from|import)\s+"(\.[^"]+)"/g)) {
      const parts = f.path.split("/").slice(0, -1);
      for (const p of from.split("/")) if (p === "..") parts.pop(); else if (p !== ".") parts.push(p);
      const path = parts.join("/");
      if (have.has(path) || !PLATFORM[path]) continue;
      have.add(path);
      const name = path.split("/").at(-1).replace(/\.\w+$/, "");
      const made = { path, content: PLATFORM[path], kind: path.includes("/middleware/") ? "middleware" : path.startsWith("client/") ? "ui" : "platform", about: ABOUT[name] || firstComment(PLATFORM[path]), refs: [], module: null, functions: exported(PLATFORM[path]) };
      files.push(made);
      queue.push(made);
    }
  }
}
const firstComment = (text) => /\/\*\*\s*([^\n]*?)\s*(?:\*\/|\n)/.exec(text)?.[1].replace(/^\*\s*/, "") || "Shared code.";
const exported = (text) => [...text.matchAll(/^export (?:default )?(?:async )?(?:function|const|class) (\w+)/gm)].map(m => ({ name: m[1] }));

export function buildImplementation(bp) {
  if (cache.has(bp)) return cache.get(bp);
  const facts = readFacts(bp);
  const files = [];
  const decisions = [];
  const decide = (d) => {
    const same = decisions.find(x => x.title === d.title && x.file === d.file);
    if (same) { same.refs = [...new Set([...same.refs, ...d.refs.filter(Boolean)])]; return same; }
    const made = { kind: "decision", ...d, refs: [...new Set(d.refs.filter(Boolean))], id: `DEC-${decisions.filter(x => x.kind !== "adaptation").length + 1}` };
    if (made.kind === "adaptation") { facts.adaptations.push({ title: made.title, text: made.text, refs: made.refs }); return made; }
    decisions.push(made);
    return made;
  };
  const add = (path, content, info = {}) => {
    const i = files.findIndex(f => f.path === path);
    const file = { path, content: redactSecrets(content), kind: "other", about: "", refs: [], module: null, functions: [], ...info };
    file.refs = [...new Set(file.refs.filter(Boolean))];
    if (i >= 0) files[i] = file; else files.push(file);
  };
  const server = buildServer(facts, { decide, add });
  const client = buildClient(facts, server, { decide, add });
  const tests = buildTests(facts, server, client, { decide, add });
  addPlatform(files);
  const made = { files, decisions, adaptations: facts.adaptations, tests, facts, server, client, bp: facts.bp };
  buildRoot(made, { add });
  buildDocs(made, { add });
  const paths = new Set(files.map(f => f.path));
  for (const t of tests) t.files = t.files.filter(p => paths.has(p));
  // Where each function starts, and which tests exercise it.
  for (const f of files) {
    const lines = f.content.split("\n");
    f.functions = f.functions.map(fn => {
      const at = lines.findIndex(l => (fn.find ? l.includes(fn.find) : new RegExp(`(function|const|class|as|\\{) ${fn.name.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&")}\\b`).test(l)));
      const { find, ...rest } = fn;
      return { ...rest, line: at >= 0 ? at + 1 : null };
    });
    f.lines = lines.length - 1;
    f.tests = tests.filter(t => t.files.includes(f.path) || (f.kind === "test" && t.file === f.path)).map(t => t.id);
    f.hash = contentHash(f.content);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const hash = contentHash(files.map(f => [f.path, f.hash]));
  const result = { files, decisions, adaptations: facts.adaptations, tests, hash, blueprint: contentHash(bp), pages: client.pages, env: server.env };
  cache.set(bp, result);
  return result;
}
/** The files of a project folder, with your own changes in place and the record of what was generated. */
export const projectFiles = (impl, files = impl.files, version = null) => [...files.map(f => ({ path: f.path, content: f.content })), { path: ".systemwright/manifest.json", content: manifestFor(impl, version) }].sort((a, b) => a.path.localeCompare(b.path));
/** Path and text only, for downloads. */
export const toScaffold = (bp) => projectFiles(buildImplementation(bp));
export * from "./functions.js";
export * from "./sync.js";
export * from "./verify.js";
export * from "./trace.js";
