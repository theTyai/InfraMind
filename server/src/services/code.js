/**
 * The implementation of a project, seen from the server.
 *
 * Generated files are calculated from the blueprint and never stored. Only what
 * a developer changed is kept, together with the generated text it was based
 * on, so a new version of the blueprint can never overwrite it. Code is stored
 * and compared here. It is never run.
 */
import vm from "node:vm";
import { z } from "zod";
import { buildImplementation, checkFunction, functionIn, hasConflicts, replaceFunction, sourcesOf } from "@systemwright/engine";
import { chatJson } from "./ai/openrouter.js";
import { quoted, SYSTEM } from "./ai/prompts.js";

/** Reads a JavaScript file without running it. Returns the first mistake, or null. */
export function syntaxProblem(path, content) {
  if (hasConflicts(content)) return "Two versions still have to be put together here.";
  if (path.endsWith(".json")) {
    try { JSON.parse(content); return null; } catch (err) { return err.message; }
  }
  if (!/\.m?js$/.test(path)) return null;
  const blank = (t) => t.replace(/[^\n]/g, "");
  const script = content.replace(/^import\s[^;]*;/gm, blank).replace(/^export\s*(?:\*|\{)[^;]*;/gm, blank)
    .replace(/^export default (?=(?:async )?function|class)/gm, "").replace(/^export default /gm, "void ").replace(/^export /gm, "").replace(/\bimport\.meta\b/g, "({})");
  try {
    // Compiled only. The script is never started.
    new vm.Script(`(async () => {${script}\n})`, { filename: path });
    return null;
  } catch (err) {
    const line = /:(\d+)\n/.exec(String(err.stack))?.[1];
    return `${err.message}${line ? ` on line ${line}` : ""}`;
  }
}

const itemText = (s) => {
  const { id, kind, item } = s;
  const { basis, ...rest } = item;
  return `${kind} ${id}: ${JSON.stringify(rest).slice(0, 2500)}`;
};

/** Ask the model for one function. What comes back is checked before anybody sees it. */
export async function draftFunction(bp, file, content, name, wish, { signal } = {}) {
  const impl = buildImplementation(bp);
  const now = functionIn(content, name);
  const open = impl.decisions.filter(d => d.file === file.path && (!d.fn || d.fn === name));
  const about = sourcesOf(bp, impl, file.path).slice(0, 12).map(itemText).join("\n");
  const models = file.path.startsWith("server/") ? impl.files.filter(f => f.kind === "model" && (content.includes(f.path.split("/").pop().replace(".js", "")) || f.refs.some(r => file.refs.includes(r)))).slice(0, 4) : [];
  const schema = z.object({ code: z.string().min(1).max(12000), explanation: z.string().max(1500).default("") }).superRefine((v, ctx) => {
    const problems = checkFunction(content, name, v.code);
    const wrong = problems.length ? null : syntaxProblem(file.path, replaceFunction(content, name, v.code));
    for (const message of wrong ? [wrong] : problems) ctx.addIssue({ code: "custom", path: ["code"], message });
  });
  const out = await chatJson({
    system: SYSTEM, signal, schema,
    user: `Write one function of an existing Node.js project.

The file ${file.path}:
${quoted("context", content)}

The function to write is ${name}. It is now:
${quoted("context", now.text)}
${open.length ? `\nWhat the design leaves open:\n${quoted("context", open.map(d => `${d.title}. ${d.text}`).join("\n"))}` : ""}
Parts of the design it belongs to:
${quoted("context", about || "None.")}
${models.length ? `\nThe records it can read:\n${quoted("context", models.map(m => m.content).join("\n\n"))}` : ""}
What the developer wants:
${quoted("request", wish || "Do what the design describes.")}

Rules:
- Return the whole function, starting with "export", with the same name and the same arguments. Nothing before or after it.
- Use only what this file already imports or defines. Do not import, fetch or read settings.
- Refuse with HttpError only if the file imports it. Do not invent fields: use the ones shown above.
- If the design does not say enough, do the careful thing and say so in the explanation.
Return JSON: {"code":"export async function ${name}(...) {\\n  ...\\n}","explanation":"what it does and what you assumed, in 1-3 sentences"}`
  });
  return { code: out.code.trim(), content: replaceFunction(content, name, out.code), explanation: out.explanation };
}
