import { useEffect, useMemo, useState } from "react";
import { BookOpen, Code2, Copy, Download, FileText, Printer } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { Button, CodeBlock, Dropdown, Segmented } from "../../components/ui";
import { useToast } from "../../context/AppContext";
import { copyText, downloadText, fileSlug } from "../../lib/download";
import { languageFor } from "../../lib/highlight";
import { cx } from "../../lib/format";

/**
 * Every engineering document can be read, seen as source, taken away and
 * printed in the same way. A page only says what its files are:
 *   usePaper([{ name: "hld.md", label: "High-level design", text: () => "…" }], [bp])
 */
export function usePaper(files, deps) {
  const { setPaper } = useWorkspace();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the page says when its files change
  const paper = useMemo(() => (files?.length ? { files: files.filter(Boolean) } : null), deps);
  useEffect(() => {
    setPaper(paper);
    return () => setPaper(null);
  }, [paper, setPaper]);
}

const typeOf = name => (name.endsWith(".json") ? "application/json" : name.endsWith(".md") ? "text/markdown" : "text/plain");

/** Prints the document on screen. Folded parts are opened for it and folded again afterwards. */
export function printPaper() {
  const folded = [...document.querySelectorAll("#main details:not([open])")];
  folded.forEach(d => (d.open = true));
  const back = () => {
    folded.forEach(d => (d.open = false));
    window.removeEventListener("afterprint", back);
  };
  window.addEventListener("afterprint", back);
  window.dispatchEvent(new Event("im-print"));
  // One frame, so that drawings that wait to be scrolled to are there.
  setTimeout(() => window.print(), 350);
}

export function PaperTools() {
  const { paper, asSource, setAsSource, blueprint: bp } = useWorkspace();
  const toast = useToast();
  if (!paper) return null;
  const slug = fileSlug(bp.project.name);
  const save = f => {
    const name = f.name.split("/").pop();
    downloadText(f.text(), f.keep ? name : `${slug}.${name}`, typeOf(name));
    toast("success", `Downloaded ${name}`);
  };
  return (
    <div className="paper-tools">
      <Segmented
        label="Show as"
        value={asSource ? "source" : "read"}
        onChange={v => setAsSource(v === "source")}
        options={[
          { id: "read", label: "Read", icon: <BookOpen />, title: "The document, laid out for reading" },
          { id: "source", label: "Source", icon: <Code2 />, title: "The same document as text" }
        ]}
      />
      <Dropdown
        align="end"
        items={[
          ...paper.files.map(f => ({ label: f.label || f.name, icon: <FileText />, onSelect: () => save(f) })),
          { separator: true },
          { label: `Copy ${paper.files[0].name.split("/").pop()}`, icon: <Copy />, onSelect: async () => (await copyText(paper.files[0].text()), toast("success", "Copied")) },
          { label: "Print or save as PDF", icon: <Printer />, onSelect: () => (setAsSource(false), printPaper()) }
        ]}
        trigger={p => (
          <Button size="sm" variant="ghost" icon={<Download />} aria-label="Export this document" {...p}>
            <span className="hide-sm">Export</span>
          </Button>
        )}
      />
    </div>
  );
}

/** The same document as text. */
export function PaperSource({ paper }) {
  const [at, setAt] = useState(0);
  const file = paper.files[Math.min(at, paper.files.length - 1)];
  const text = useMemo(() => file.text(), [file]);
  return (
    <div className="paper-source">
      {paper.files.length > 1 && (
        <div className="paper-files" role="group" aria-label="Files of this document">
          {paper.files.map((f, i) => (
            <button key={f.name} aria-pressed={f === file} className={cx(f === file && "current")} onClick={() => setAt(i)}>
              {f.name.split("/").pop()}
            </button>
          ))}
        </div>
      )}
      <CodeBlock title={<span className="mono">{file.name}</span>} lang={languageFor(file.name)} code={text} lineNumbers />
    </div>
  );
}
