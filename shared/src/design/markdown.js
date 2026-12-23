/** The design as Markdown files, for a repository or a wiki. */
import { PROVENANCE } from "../schema.js";
import { toMermaidER, toMermaidState } from "../exporters.js";
import { artifactName, indexArtifacts } from "../graph.js";
import { sentenceList } from "../naming.js";
import { buildHld } from "./hld.js";
import { LAYER_LABEL, designModules, stackOf } from "./modules.js";
import { collectionMap, endpointTrace, moduleDetail, patternsOf } from "./lld.js";
import { flowSequence, requestSequence, toMermaidSequence } from "./sequences.js";
import { classView, systemView, toMermaidClass, toMermaidView } from "./views.js";

const mark = (s) => (s.source === "specified" ? "" : ` _(${PROVENANCE[s.source].label.toLowerCase()})_`);
const bullet = (s) => `- ${s.text}${mark(s)}`;
const fence = (code) => ["```mermaid", code, "```", ""];
const pipe = (t) => String(t).replace(/\|/g, "\\|").replace(/\n/g, " ");
const LEGEND = "Statements without a label come straight from the blueprint. _Inferred_ ones follow from it, _recommended_ ones are advice, and _not yet defined_ marks a gap.";

export function hldMarkdown(bp, modules = designModules(bp)) {
  const out = [`# ${bp.project.name}: high-level design`, "", LEGEND, ""];
  for (const s of buildHld(bp, modules)) {
    out.push(`## ${s.number}. ${s.title}`, "", s.about, "");
    for (const b of s.blocks) {
      if (b.title) out.push(`### ${b.title}`, "");
      if (b.type === "diagram") out.push(...fence(b.view === "er" ? toMermaidER(bp) : toMermaidView(systemView(bp, b.view, { modules }))));
      if (b.type === "statements") out.push(...b.items.map(bullet), "");
      if (b.type === "table") {
        if (!b.rows.length) { out.push(b.empty || "Nothing yet.", ""); continue; }
        out.push(`| ${b.columns.join(" | ")} |`, `|${b.columns.map(() => " --- |").join("")}`, ...b.rows.map(r => `| ${r.cells.map(c => pipe(c.text ?? c)).join(" | ")} |`), "");
        if (b.note) out.push(b.note, "");
      }
      if (b.type === "records") {
        if (!b.items.length) out.push(b.empty, "");
        for (const r of b.items) {
          out.push(`### ${r.title}`, "");
          if (r.tech) out.push(`${r.tag}, ${r.tech}`, "");
          for (const p of r.parts) out.push(`**${p.label}**`, "", ...p.items.map(bullet), "");
        }
      }
    }
  }
  return out.join("\n").trimEnd() + "\n";
}

export function lldMarkdown(bp, modules = designModules(bp)) {
  const names = indexArtifacts({ ...bp, modules }).index;
  const name = (id) => artifactName(names.get(id)?.artifact) || id;
  const out = [`# ${bp.project.name}: low-level design`, "", LEGEND, ""];
  for (const c of bp.components || []) {
    const own = modules.filter(m => m.component === c.id);
    if (!own.length) continue;
    const { style } = stackOf(bp, c);
    out.push(`## ${c.name}`, "", ...fence(toMermaidClass(classView(bp, modules, c.id, style))));
    const patterns = patternsOf(bp, c, modules);
    if (patterns.length) out.push("### Patterns", "", ...patterns.map(p => bullet({ source: p.source, text: `**${p.name}.** ${p.why}` })), "");
    for (const m of own) {
      const d = moduleDetail(bp, m, modules);
      out.push(`### ${m.name}`, "", `${LAYER_LABEL[m.layer]}, \`${m.file}\``, "", m.responsibility, "");
      if (m.outdated.length) out.push(`> The written detail here is older than ${sentenceList(m.outdated.map(name))}.`, "");
      if (m.methods.length) out.push(...m.methods.map(x => `- \`${x.name}(${x.params.join(", ")})\`${x.returns ? ` returns \`${x.returns}\`` : ""}${x.summary ? `. ${x.summary}` : ""}`), "");
      if (m.dependsOn.length) out.push(`Uses ${sentenceList(m.dependsOn.map(name))}.`, "");
      if (d.rules.length) out.push("**Rules**", "", ...d.rules.map(bullet), "");
      for (const l of d.logic) {
        out.push(`#### ${l.title}`, "");
        const part = (label, items) => { const list = (Array.isArray(items) ? items : [items]).filter(Boolean); if (list.length) out.push(`**${label}**`, "", ...list.map(bullet), ""); };
        part("Starts with", l.trigger); part("Before it runs", l.preconditions); part("Input checks", l.validation);
        if (l.steps.length) out.push("**Steps**", "", ...l.steps.map((s, i) => `${i + 1}. ${s.text}${mark(s)}`), "");
        part("Afterwards", l.postconditions);
        part("Errors", l.errors.map(e => ({ ...e, text: `${e.status}: ${e.text}` })));
        part("Edge cases", l.edgeCases); part("Same time", l.concurrency); part("Transaction", l.transaction); part("Undo", l.rollback);
        out.push("```text", l.pseudocode, "```", "");
      }
    }
  }
  if ((bp.collections || []).length) {
    out.push("## Database", "");
    for (const c of bp.collections) {
      const m = collectionMap(bp, c, modules);
      out.push(`### ${c.name}`, "", c.description || "", "", ...m.validation.map(bullet), ...m.indexes.map(i => `- Index on ${i.fields.join(", ")}${i.unique ? " (unique)" : ""}`), "");
      if (m.owners.length) out.push(`Written by ${sentenceList(m.owners.map(name))}.`, "");
    }
  }
  if ((bp.endpoints || []).length) {
    out.push("## API implementation", "", "| Request | Controller | Service | Data |", "| --- | --- | --- | --- |");
    for (const e of bp.endpoints) {
      const t = endpointTrace(bp, e, modules);
      out.push(`| ${e.method} ${pipe(e.path)} | ${t.controller ? `${t.controller.name}.${t.controller.method}` : "Not yet defined"} | ${t.service ? `${t.service.name}.${t.service.method}` : "Not yet defined"} | ${t.data.map(d => `${d.method ? d.method : d.op} (${name(d.collection)})`).join(", ") || "None"} |`);
    }
    out.push("");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** Everything as files, ready to sit next to the code. */
export function designFiles(bp, modules = designModules(bp)) {
  const files = [{ path: "docs/design/hld.md", content: hldMarkdown(bp, modules) }, { path: "docs/design/lld.md", content: lldMarkdown(bp, modules) }];
  for (const level of ["context", "container", "deployment", "dataflow"]) files.push({ path: `docs/design/${level}.mmd`, content: `${toMermaidView(systemView(bp, level, { modules }))}\n` });
  for (const e of bp.endpoints || []) files.push({ path: `docs/design/sequences/${e.id.toLowerCase()}.mmd`, content: `${toMermaidSequence(requestSequence(bp, e, modules))}\n` });
  for (const w of bp.workflows || []) {
    files.push({ path: `docs/design/sequences/${w.id.toLowerCase()}.mmd`, content: `${toMermaidSequence(flowSequence(bp, w))}\n` });
    files.push({ path: `docs/design/states/${w.id.toLowerCase()}.mmd`, content: `${toMermaidState(w)}\n` });
  }
  return files;
}
