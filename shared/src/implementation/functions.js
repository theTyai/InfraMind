/**
 * One function inside a generated file: where it is, what replacing it gives,
 * and whether a proposed body keeps to what the file already offers.
 * This reads text. Nothing here runs the code.
 */
const START = (name) => new RegExp(`^export (?:default )?(?:async )?function ${name.replace(/\$/g, "\\$")}\\(`);

/** The lines of a top-level function, or null. Generated files close them with a brace of their own. */
export function functionIn(content, name) {
  const lines = String(content).split("\n");
  const start = lines.findIndex(l => START(name).test(l));
  if (start < 0) return null;
  const oneLine = /\}\s*$/.test(lines[start]) && lines[start].split("{").length === lines[start].split("}").length;
  const end = oneLine ? start : lines.findIndex((l, i) => i > start && l === "}");
  return end < 0 ? null : { start: start + 1, end: end + 1, head: lines[start], text: lines.slice(start, end + 1).join("\n") };
}

export function replaceFunction(content, name, code) {
  const at = functionIn(content, name);
  if (!at) return null;
  const lines = String(content).split("\n");
  return [...lines.slice(0, at.start - 1), ...String(code).trim().split("\n"), ...lines.slice(at.end)].join("\n");
}

/** The code without what is only text, so that words in comments and messages are not taken for calls. */
const bare = (code) => code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""').replace(/`(?:[^`\\]|\\.)*`/g, (t) => `\`${[...t.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1]).join(" ")}\``);
const WORDS = new Set("if for while switch catch return typeof await async function new throw super of in else do delete void yield case".split(" "));
const BUILT_IN = new Set("Array Boolean Date Error Intl JSON Map Math Number Object Promise RegExp Set String Symbol BigInt URL URLSearchParams isFinite isNaN parseFloat parseInt encodeURIComponent decodeURIComponent structuredClone Buffer setTimeout clearTimeout".split(" "));
const BANNED = [
  [/\bimport\s*\(|\brequire\s*\(|^\s*import\s/m, "It may not load other code."], [/\bprocess\s*[.[]/, "Settings belong in config.js, not in a rule."],
  [/\beval\s*\(|\bFunction\s*\(|\bglobalThis\b|\bchild_process\b/, "It may not run text as code."], [/\bfetch\s*\(/, "Outside services are called by an integration, not here."]
];

/** Why a proposed function cannot take the place of the one in the file. An empty list means it can. */
export function checkFunction(content, name, code) {
  const now = functionIn(content, name);
  if (!now) return [`There is no function ${name} in this file.`];
  const made = String(code).trim();
  const problems = [];
  const head = made.split("\n")[0];
  const signature = (l) => l.replace(/\s+/g, " ").replace(/\{.*$/, "").replace(/\b_(?=\w)/g, "").replace("export async function", "export function").trim();
  if (!START(name).test(head)) problems.push(`It must be the function ${name}, starting with “export”.`);
  else if (signature(head) !== signature(now.head)) problems.push(`It must take the same arguments: ${signature(now.head).replace(/^export function /, "")}.`);
  if (/^export /m.test(made.split("\n").slice(1).join("\n")) || functionIn(made, name)?.text !== made) problems.push("It must be one function and nothing after it.");
  const text = bare(made);
  for (const [re, why] of BANNED) if (re.test(text)) problems.push(why);
  // Every function it calls has to exist: in this file, in its imports, or in the language.
  const file = bare(content);
  const known = new Set([...now.head.matchAll(/\w+/g)].map(m => m[0]));
  for (const m of file.matchAll(/\b(?:function|const|let|class)\s+(\w+)/g)) known.add(m[1]);
  for (const [, clause] of String(content).matchAll(/^import\s+([^;]*?)\s+from\s/gm)) for (const w of clause.matchAll(/\b(\w+)\b(?!\s+as\b)/g)) known.add(w[1]);
  for (const m of text.matchAll(/\b(?:const|let|function)\s+(\w+)/g)) known.add(m[1]);
  for (const m of text.matchAll(/\b(?:const|let)\s*[{[]([^}\]]*)[}\]]/g)) for (const w of m[1].matchAll(/\w+/g)) known.add(w[0]);
  for (const m of text.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/g)) for (const w of m[1].matchAll(/\w+/g)) known.add(w[0]);
  const missing = new Set([...text.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]).filter(w => !WORDS.has(w) && !BUILT_IN.has(w) && !known.has(w)));
  for (const m of text.matchAll(/(?<![.\w$])([A-Z]\w*|\w+Repository)\s*\./g)) if (!BUILT_IN.has(m[1]) && !known.has(m[1])) missing.add(m[1]);
  if (missing.size) problems.push(`These names are not available in this file: ${[...missing].join(", ")}.`);
  return problems;
}
