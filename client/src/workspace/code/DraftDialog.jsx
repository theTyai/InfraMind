import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { DiffText } from "./YourVersion";
import { Button, Dialog, Field, Textarea } from "../../components/ui";
import { Projects } from "../../lib/api";
import { useAuth } from "../../context/AppContext";

/** The AI writes one function. You see it next to the present one, and it goes to the editor only if you say so. */
export function DraftDialog({ file, fn, onClose, onUse }) {
  const { projectId, headVersion } = useWorkspace();
  const { impl } = useCode();
  const { ai } = useAuth();
  const open = impl.decisions.find(d => d.file === file.path && d.fn === fn);
  const [wish, setWish] = useState("");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setDraft(await Projects.draftFunction(projectId, { path: file.path, fn, wish, version: headVersion }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Suggest ${fn}()`}
      width={760}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={draft ? undefined : "primary"} icon={<Sparkles />} loading={busy} disabled={!ai.configured} onClick={ask}>
            {draft ? "Ask again" : "Ask the AI"}
          </Button>
          {draft && (
            <Button variant="primary" onClick={() => onUse(draft.content)}>
              Open it in the editor
            </Button>
          )}
        </>
      }
    >
      <div className="stack">
        {open && <p>{open.text}</p>}
        <Field label="How should it work?" hint="For example: a learner may ask for the certificate when every lesson is finished.">
          {id => <Textarea id={id} rows={3} value={wish} onChange={e => setWish(e.target.value)} autoFocus />}
        </Field>
        {!ai.configured && <p className="muted">This server has no AI key yet, so you have to write this one yourself.</p>}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {draft && (
          <>
            <p>{draft.explanation}</p>
            <DiffText before={file.content} after={draft.content} context={2} />
            <p className="muted">It was checked for syntax, names it may use and its arguments. Nobody has run it, so test it before you rely on it.</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
