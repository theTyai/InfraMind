import { useMemo } from "react";
import { PencilLine } from "lucide-react";
import { buildImplementation, compareImplementations, contentHash, merge3 } from "@systemwright/engine";
import { useCode } from "../code/CodeContext";
import { CodeChanges } from "../code/CodeChanges";
import { plural } from "../../lib/format";

/**
 * What a change to the blueprint does to the code, worked out by writing the code for both.
 * A file a developer changed is never replaced: this says how the two versions would meet.
 */
export function useCodeReach(after) {
  const { impl, edits } = useCode();
  return useMemo(() => {
    if (!after) return null;
    const next = buildImplementation(after);
    const diff = compareImplementations(impl, next);
    const kept = new Map();
    for (const e of edits) {
      const change = diff.files.find(f => f.path === e.path);
      if (!change) continue;
      const now = next.files.find(f => f.path === e.path);
      const conflicts = now && contentHash(e.base) !== now.hash ? merge3(e.base, e.content, now.content).conflicts : 0;
      kept.set(e.path, !now ? "Yours is kept" : conflicts ? `Yours is kept, ${plural(conflicts, "place")} to settle` : "Yours is kept, both fit together");
    }
    return { before: impl, after: next, diff, kept };
  }, [after, impl, edits]);
}

export function CodeReach({ reach }) {
  const { diff, before, after, kept } = reach;
  return (
    <section className="stack code-reach" aria-label="Code">
      <h3>What it does to the code</h3>
      {kept.size > 0 && (
        <div className="alert alert-info">
          <PencilLine />
          <span>
            You changed {plural(kept.size, "of these files", "of these files")}. Your version stays in use, and you decide afterwards how to bring the two together.
          </span>
        </div>
      )}
      <CodeChanges diff={diff} before={before} after={after} edited={kept} />
    </section>
  );
}
