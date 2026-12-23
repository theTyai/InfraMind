import { z } from "zod";
import { applyPatch, analyzeImpact, PatchError, redactSecrets, ARTIFACT_COLLECTIONS } from "@systemwright/engine";
import { chatJson, AiError } from "./ai/openrouter.js";
import { quoted, SYSTEM } from "./ai/prompts.js";
import { mergeOps, pickTargets, withBasis, writeDesign } from "./design.js";

const OpsResponse = z.object({
  rationale: z.string().default(""),
  ops: z.array(z.object({
    op: z.enum(["add", "update", "remove", "project"]),
    collection: z.string().optional(),
    id: z.string().optional(),
    value: z.record(z.string(), z.any()).optional(),
    changes: z.record(z.string(), z.any()).optional()
  }).passthrough()).min(1)
});

const COLLECTIONS = ARTIFACT_COLLECTIONS.map(c => `${c.key} (${c.prefix}-…)`).join(", ");

/** Fingerprints mean nothing to a model, and it must not copy them. */
const forModel = (bp) => ({ ...bp, modules: (bp.modules || []).map(({ basis, ...m }) => m) });

function prompt(bp, request) {
  return `Current blueprint (canonical JSON):
${quoted("blueprint", JSON.stringify(forModel(bp)))}

Requested change:
${quoted("request", request)}

Express the change as a minimal list of patch operations on the blueprint.
Operations:
- {"op":"add","collection":"<collection>","value":{...full artifact with a new unique id...}}
- {"op":"update","collection":"<collection>","id":"<existing id>","changes":{...top-level keys to replace...}}
- {"op":"remove","collection":"<collection>","id":"<existing id>"}
- {"op":"project","changes":{...project brief keys...}}
Collections: ${COLLECTIONS}.
Rules: keep existing IDs; new IDs follow the prefix convention and must not collide; "update" replaces whole top-level values (send the full new array for fields, transitions, etc.); keep references consistent (connections, endpoint.component, endpoint.collections, field.ref, workflow transitions); do not change unrelated artifacts. "modules" holds written detail about code: if your change makes some of it wrong, update that text too.
Return JSON: {"rationale":"what changes and why, in 2-4 sentences","ops":[...]}`;
}

/** Ask the model for a patch, verify it applies, and compute impact. Never persists. */
export async function proposeAiChange(bp, request, { signal } = {}) {
  let res = await chatJson({ system: SYSTEM, user: prompt(bp, request), schema: OpsResponse, signal });
  try {
    applyPatch(bp, res.ops);
  } catch (err) {
    if (!(err instanceof PatchError)) throw err;
    res = await chatJson({
      system: SYSTEM,
      user: `${prompt(bp, request)}\n\nYour previous patch was rejected: ${err.message}\nPrevious patch: ${JSON.stringify(res.ops).slice(0, 8000)}\nReturn a corrected patch.`,
      schema: OpsResponse, signal
    });
    try { applyPatch(bp, res.ops); } catch (err2) {
      throw new AiError(`The AI could not produce a valid patch: ${err2.message}`, { code: "invalid_patch" });
    }
  }
  // Whatever the model writes about code is advice until a person says otherwise.
  const ops = withBasis(bp, res.ops, { source: "recommended" });
  return { rationale: redactSecrets(res.rationale), ops, analysis: analyzeImpact(bp, ops) };
}

/** Write implementation detail for these modules, as a change to look at first. */
export async function proposeDesign(bp, ids, { signal } = {}) {
  const targets = pickTargets(bp, ids);
  if (!targets.length) throw new AiError("These modules have no functions to describe.", { code: "nothing_to_do" });
  const notes = [];
  const modules = redactSecrets(await writeDesign(o => chatJson({ system: SYSTEM, signal, ...o }), bp, targets, notes));
  if (!modules.length) throw new AiError("The AI answer did not match any of these functions. Try again.", { code: "invalid_patch" });
  const ops = withBasis(bp, mergeOps(bp, modules));
  return { rationale: `Adds steps, edge cases and rollback for ${modules.map(m => m.name).join(", ")}. This is advice from the AI, not something the brief asked for.`, ops, analysis: analyzeImpact(bp, ops) };
}
