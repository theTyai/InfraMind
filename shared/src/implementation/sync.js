/**
 * Keeps a developer's changes and new versions of the generated code apart.
 * Nothing here overwrites anything: it compares, and offers a merge.
 */
import { contentHash } from "../hash.js";

const split = (text) => String(text).split("\n");

/** The lines two texts share, as pairs of positions (longest common subsequence). */
function matches(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start, m = endB - start;
  const pairs = Array.from({ length: start }, (_, i) => [i, i]);
  if (n && m && n * m < 4e6) {
    const w = m + 1, table = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i * w + j] = a[start + i] === b[start + j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[start + i] === b[start + j]) pairs.push([start + i++, start + j++]);
      else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) i++; else j++;
    }
  }
  for (let i = 0; endA + i < a.length; i++) pairs.push([endA + i, endB + i]);
  return pairs;
}

/** What changed between two texts, line by line: `same`, `removed` or `added`. */
export function lineDiff(before, after) {
  const a = split(before), b = split(after), out = [];
  let i = 0, j = 0;
  for (const [x, y] of [...matches(a, b), [a.length, b.length]]) {
    while (i < x) out.push({ kind: "removed", text: a[i], before: ++i });
    while (j < y) out.push({ kind: "added", text: b[j], after: ++j });
    if (x < a.length) out.push({ kind: "same", text: a[x], before: ++i, after: ++j });
  }
  return out;
}

export const CONFLICT = { mine: "<<<<<<< your version", middle: "=======", theirs: ">>>>>>> new version" };
/** Combines your version and a new one, given the text both started from. */
export function merge3(base, mine, theirs) {
  const o = split(base), a = split(mine), b = split(theirs);
  const inA = new Map(matches(o, a)), inB = new Map(matches(o, b));
  const out = [];
  let conflicts = 0, i = 0, x = 0, y = 0;
  const same = (p, q) => p.length === q.length && p.every((l, k) => l === q[k]);
  while (i <= o.length) {
    let stop = i;
    while (stop < o.length && !(inA.has(stop) && inB.has(stop))) stop++;
    const untilA = stop < o.length ? inA.get(stop) : a.length, untilB = stop < o.length ? inB.get(stop) : b.length;
    const was = o.slice(i, stop), left = a.slice(x, untilA), right = b.slice(y, untilB);
    if (same(left, right) || same(right, was)) out.push(...left);
    else if (same(left, was)) out.push(...right);
    else { conflicts++; out.push(CONFLICT.mine, ...left, CONFLICT.middle, ...right, CONFLICT.theirs); }
    if (stop === o.length) break;
    out.push(o[stop]);
    i = stop + 1; x = untilA + 1; y = untilB + 1;
  }
  return { text: out.join("\n"), conflicts };
}
export const hasConflicts = (text) => split(text).some(l => l === CONFLICT.mine || l === CONFLICT.theirs);

/** Which files, functions and tests differ between two implementations. */
export function compareImplementations(before, after) {
  const old = new Map(before.files.map(f => [f.path, f])), now = new Map(after.files.map(f => [f.path, f]));
  const files = [];
  for (const f of after.files) {
    const was = old.get(f.path);
    if (!was) files.push({ path: f.path, kind: f.kind, change: "added", refs: f.refs, functions: f.functions.map(x => x.name) });
    else if (was.hash !== f.hash) files.push({ path: f.path, kind: f.kind, change: "changed", refs: [...new Set([...was.refs, ...f.refs])], functions: changedFunctions(was, f) });
  }
  for (const f of before.files) if (!now.has(f.path)) files.push({ path: f.path, kind: f.kind, change: "removed", refs: f.refs, functions: f.functions.map(x => x.name) });
  const names = (list) => new Map(list.map(t => [`${t.file} ${t.name}`, t]));
  const testsBefore = names(before.tests), testsAfter = names(after.tests);
  const touched = new Set(files.map(f => f.path));
  return {
    files,
    tests: {
      added: after.tests.filter(t => !testsBefore.has(`${t.file} ${t.name}`)),
      removed: before.tests.filter(t => !testsAfter.has(`${t.file} ${t.name}`)),
      again: after.tests.filter(t => testsBefore.has(`${t.file} ${t.name}`) && !t.planned && t.files.some(p => touched.has(p)))
    },
    decisions: { added: after.decisions.filter(d => !before.decisions.some(x => x.title === d.title)), removed: before.decisions.filter(d => !after.decisions.some(x => x.title === d.title)) }
  };
}
/** Function by function, going by where each one starts. */
function changedFunctions(before, after) {
  const pieces = (f) => {
    const lines = split(f.content);
    // The comment above a function belongs to it.
    const top = (line) => { while (line > 1 && /^\s*(\/\*\*|\*|\/\/)/.test(lines[line - 2])) line--; return line; };
    const starts = f.functions.filter(x => x.line).map(x => ({ name: x.name, line: top(x.line) })).sort((a, b) => a.line - b.line);
    return new Map(starts.map((s, i) => [s.name, lines.slice(s.line - 1, (starts[i + 1]?.line || lines.length + 1) - 1).join("\n").trim()]));
  };
  const a = pieces(before), b = pieces(after);
  return [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
}

/**
 * How each file stands when a developer's changes are laid over it.
 * An edit remembers the generated text it was based on, so a newer version of
 * the generated file is noticed instead of being lost under the edit.
 */
export function applyEdits(impl, edits = []) {
  const byPath = new Map(edits.map(e => [e.path, e]));
  const files = impl.files.map(f => {
    const e = byPath.get(f.path);
    if (!e) return { ...f, state: "generated", generated: f.content };
    byPath.delete(f.path);
    const behind = contentHash(e.base) !== f.hash;
    return { ...f, content: e.content, generated: f.content, edit: e, state: behind ? "behind" : "edited", hash: contentHash(e.content), lines: split(e.content).length - 1 };
  });
  for (const e of byPath.values()) files.push({ path: e.path, content: e.content, generated: null, edit: e, kind: "own", about: "The blueprint no longer leads to this file. Your version is kept.", refs: [], module: null, functions: [], tests: [], state: "kept", hash: contentHash(e.content), lines: split(e.content).length - 1 });
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
