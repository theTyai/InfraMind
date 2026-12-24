import { useRef, useState } from "react";
import { hasConflicts } from "@systemwright/engine";
import { useCode } from "./CodeContext";
import { Button } from "../../components/ui";
import { useToast } from "../../context/AppContext";

/** A plain editor for one file. What you save here is yours: the generator never writes over it. */
export function FileEditor({ file, text: start, onDone }) {
  const { save } = useCode();
  const toast = useToast();
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const area = useRef(null);
  const gutter = useRef(null);
  const conflicts = hasConflicts(text);
  const dirty = text !== file.content;
  const lines = text.split("\n").length;
  const store = async () => {
    setBusy(true);
    try {
      const edit = await save(file.path, text);
      toast(edit?.problem ? "warning" : "success", edit ? "Saved" : "Back to the generated file", edit?.problem ? `It does not read as correct code yet: ${edit.problem}` : edit ? "Your version is used in downloads from now on." : "Your text is the same as the generated one.");
      onDone();
    } catch (e) {
      toast("error", "Could not save", e.message);
    } finally {
      setBusy(false);
    }
  };
  const keys = e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (dirty && !conflicts) store();
    }
    // Two spaces, as in the rest of the project. Escape first lets the keyboard leave the field.
    if (e.key === "Tab" && !e.shiftKey && !area.current.dataset.leave) {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b } = area.current;
      setText(t => `${t.slice(0, a)}  ${t.slice(b)}`);
      requestAnimationFrame(() => area.current?.setSelectionRange(a + 2, a + 2));
    }
    if (e.key === "Escape") area.current.dataset.leave = "yes";
  };
  return (
    <div className="file-editor">
      <div className="file-editor-area">
        <pre aria-hidden ref={gutter}>
          {Array.from({ length: lines }, (_, i) => i + 1).join("\n")}
        </pre>
        <textarea
          ref={area}
          value={text}
          onChange={e => setText(e.target.value)}
          onScroll={e => (gutter.current.scrollTop = e.currentTarget.scrollTop)}
          onKeyDown={keys}
          onBlur={() => delete area.current?.dataset.leave}
          spellCheck={false}
          wrap="off"
          aria-label={`Edit ${file.path}`}
          autoFocus
        />
      </div>
      <footer>
        <p>{conflicts ? "Both versions changed the same lines. Choose between the marked parts and delete the markers." : "SystemWright keeps this text and checks that it reads as code. It runs only on your computer."}</p>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {dirty ? "Leave without saving" : "Close"}
        </Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!dirty || conflicts} onClick={store}>
          Save your version
        </Button>
      </footer>
    </div>
  );
}
