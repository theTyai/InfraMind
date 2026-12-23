import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { lineDiff, merge3 } from "@systemwright/engine";
import { useCode } from "./CodeContext";
import { Button, ConfirmDialog, Segmented } from "../../components/ui";
import { useToast } from "../../context/AppContext";
import { cx, plural } from "../../lib/format";

export function YourVersion({ mode, onMode }) {
  return (
    <Segmented
      label="Version to show"
      value={mode}
      onChange={onMode}
      options={[
        { id: "read", label: "Yours" },
        { id: "generated", label: "Generated" },
        { id: "diff", label: "Difference" }
      ]}
    />
  );
}

/** The blueprint moved on after you changed this file. Nothing happens until you choose. */
export function Behind({ file, onMerge }) {
  const { save, drop } = useCode();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [sure, setSure] = useState(false);
  const merged = useMemo(() => merge3(file.edit.base, file.content, file.generated), [file]);
  const run = async (name, act, done) => {
    setBusy(name);
    try {
      await act();
      toast("success", done);
    } catch (e) {
      toast("error", "That did not work", e.message);
    } finally {
      setBusy(null);
      setSure(false);
    }
  };
  return (
    <div className="file-behind" role="status">
      <RefreshCw aria-hidden />
      <div className="grow">
        <strong>The blueprint changed this file after you did.</strong>
        <p>
          {merged.conflicts
            ? `Your changes and the new ones meet in ${plural(merged.conflicts, "place")}. Look at them side by side and choose.`
            : "Your changes and the new ones are in different places, so they fit together."}
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={() => onMerge(merged.text)}>
        {merged.conflicts ? "Put them together" : "See them together"}
      </Button>
      <Button size="sm" loading={busy === "keep"} onClick={() => run("keep", () => save(file.path, file.content), "Kept your version")}>
        Keep mine
      </Button>
      <Button size="sm" onClick={() => setSure(true)}>
        Take the new one
      </Button>
      <ConfirmDialog
        open={sure}
        onClose={() => setSure(false)}
        loading={busy === "drop"}
        onConfirm={() => run("drop", () => drop(file.path), "The generated file is back")}
        danger
        title="Give up your version of this file?"
        body="Your changes to this file are deleted and the new generated file takes their place. This cannot be undone."
        confirmLabel="Delete my version"
      />
    </div>
  );
}

/** Two texts as one, with what went and what came. Long stretches that stayed the same are folded. */
export function DiffText({ before, after, context = 3 }) {
  const rows = useMemo(() => {
    const all = lineDiff(before, after);
    const near = all.map(() => false);
    all.forEach((l, i) => l.kind !== "same" && near.fill(true, Math.max(0, i - context), i + context + 1));
    const out = [];
    for (let i = 0; i < all.length; i++) {
      if (near[i]) out.push(all[i]);
      else {
        let n = 0;
        while (i + n < all.length && !near[i + n]) n++;
        out.push({ kind: "gap", n });
        i += n - 1;
      }
    }
    return out;
  }, [before, after, context]);
  if (!rows.some(r => r.kind === "added" || r.kind === "removed")) return <p className="muted diff-none">Nothing is different.</p>;
  return (
    <pre className="diff-text" tabIndex={0} aria-label="Difference">
      <code>
        {rows.map((r, i) =>
          r.kind === "gap" ? (
            <span key={i} className="diff-gap">
              {plural(r.n, "line")} the same
            </span>
          ) : (
            <span key={i} className={cx("dl", r.kind)}>
              <i aria-hidden>{r.before ?? ""}</i>
              <i aria-hidden>{r.after ?? ""}</i>
              <b aria-label={r.kind === "added" ? "added" : r.kind === "removed" ? "removed" : undefined}>{r.kind === "added" ? "+" : r.kind === "removed" ? "-" : " "}</b>
              <span>{r.text || " "}</span>
            </span>
          )
        )}
      </code>
    </pre>
  );
}
