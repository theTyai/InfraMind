import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Copy, Download, Files, PencilLine } from "lucide-react";
import { KIND_LABEL, sourcesOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { FileIcon } from "./FileIcon";
import { Standing, factsOf, stateInfo } from "./Standing";
import { CodeText } from "./CodeText";
import { FileEditor } from "./FileEditor";
import { Behind, DiffText, YourVersion } from "./YourVersion";
import { DraftDialog } from "./DraftDialog";
import { Links } from "../design/parts";
import { TestsOf } from "../documents/InCode";
import { Button, EmptyState, IconButton, SearchInput } from "../../components/ui";
import { useToast } from "../../context/AppContext";
import { copyText, downloadText } from "../../lib/download";
import { fuzzyScore } from "../../lib/fuzzy";
import { cx } from "../../lib/format";

const FILTERS = [
  ["all", "All files"],
  ["mine", "Changed by you"],
  ["decision", "Decision needed"],
  ["config", "Needs configuration"],
  ["tested", "Tests passed"],
  ["built", "Build verified"],
  ["generated", "Generated, not run"],
  ["failing", "Tests failed"]
];
const matches = (f, filter, standing) => {
  if (filter === "all") return true;
  if (filter === "mine") return f.state !== "generated";
  const s = standing.get(f.path);
  return s.state === filter || s.flags.includes(filter);
};

function toTree(files) {
  const root = { children: new Map() };
  for (const f of files) {
    let node = root;
    const parts = f.path.split("/");
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (!node.children.has(name)) node.children.set(name, i === parts.length - 1 ? { name, path, file: f } : { name, path, children: new Map() });
      node = node.children.get(name);
    });
  }
  const list = n => [...n.children.values()].sort((a, b) => Boolean(b.children) - Boolean(a.children) || a.name.localeCompare(b.name)).map(x => (x.children ? { ...x, children: list(x) } : x));
  return list(root);
}

/** The file a person most likely wants to see first: a service with something in it. */
const firstOf = files => (files.filter(f => f.kind === "service").sort((a, b) => b.functions.length - a.functions.length)[0] || files.find(f => f.kind === "route") || files[0])?.path;

export function FilesView() {
  const { at, fn, go } = useWorkspace();
  const { files, byPath, standing } = useCode();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const path = byPath.has(at) ? at : firstOf(files);
  const file = byPath.get(path);
  const [open, setOpen] = useState(() => new Set(["server", "server/src"]));
  useEffect(() => {
    // The folders above the file on screen are always open.
    const parts = path.split("/").slice(0, -1);
    setOpen(s => new Set([...s, ...parts.map((_, i) => parts.slice(0, i + 1).join("/"))]));
  }, [path]);
  const shown = useMemo(() => files.filter(f => matches(f, filter, standing) && (!q.trim() || fuzzyScore(q, `${f.path} ${f.functions.map(x => x.name).join(" ")}`) > 0)), [files, filter, standing, q]);
  const tree = useMemo(() => toTree(shown), [shown]);
  const narrow = q.trim() || filter !== "all";
  const box = useRef(null);
  useEffect(() => {
    box.current?.querySelector("[aria-current=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [path, open]);
  const row = (n, depth) => {
    if (!n.children) {
      const facts = factsOf(n.file, standing);
      return (
        <li key={n.path} role="none">
          <button role="treeitem" className="code-row" style={{ "--depth": depth }} aria-current={n.path === path} title={n.file.about} onClick={() => go("code", "files", { at: n.path })}>
            <FileIcon kind={n.file.kind} />
            <span className="truncate">{n.name}</span>
            {facts.filter(x => x !== "generated").slice(0, 2).map(x => <Standing key={x} of={x} mark />)}
          </button>
        </li>
      );
    }
    const isOpen = narrow || open.has(n.path);
    return (
      <li key={n.path} role="none">
        <button
          role="treeitem"
          className="code-row folder"
          style={{ "--depth": depth }}
          aria-expanded={isOpen}
          onClick={() =>
            setOpen(s => {
              const next = new Set(s);
              next.has(n.path) ? next.delete(n.path) : next.add(n.path);
              return next;
            })
          }
        >
          <ChevronRight className={cx("chev", isOpen && "open")} aria-hidden />
          <span className="truncate">{n.name}</span>
        </button>
        {isOpen && <ul role="group">{n.children.map(c => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  const present = FILTERS.filter(([id]) => id === "all" || files.some(f => matches(f, id, standing)));
  return (
    <div className="files-view">
      <aside className="code-tree" aria-label="Files">
        <div className="code-tree-head">
          <SearchInput placeholder="Find a file or function" value={q} onChange={e => setQ(e.target.value)} onClear={() => setQ("")} aria-label="Find a file or function" />
          <select className="select" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Files to show">
            {present.map(([id, label]) => (
              <option key={id} value={id}>
                {label} ({files.filter(f => matches(f, id, standing)).length})
              </option>
            ))}
          </select>
        </div>
        <ul role="tree" aria-label="Files of the project" ref={box}>
          {tree.map(n => row(n, 0))}
          {!tree.length && <li className="muted code-none">No file matches.</li>}
        </ul>
      </aside>
      {file ? <FileView key={file.path} file={file} fn={fn} /> : <EmptyState icon={<Files />} title="No code yet" body="Add an endpoint or a collection to the blueprint and its files appear here." />}
    </div>
  );
}

function FileView({ file, fn }) {
  const { go } = useWorkspace();
  const code = useCode();
  const toast = useToast();
  const [mode, setMode] = useState("read");
  const [draft, setDraft] = useState(null);
  const [asking, setAsking] = useState(null);
  const mine = file.state !== "generated";
  // A function is named in the address, or a test by its name, or a line by its number.
  const spot = useMemo(() => {
    if (!fn) return null;
    const lines = file.content.split("\n");
    if (/^\d+$/.test(fn)) return { from: Number(fn), to: Number(fn) };
    const known = file.functions.find(f => f.name === fn)?.line;
    let from = known && lines[known - 1]?.includes(fn.split(" ")[0]) ? known : lines.findIndex(l => l.includes(`function ${fn}(`) || l.includes(`const ${fn} `)) + 1;
    if (!from) from = lines.findIndex(l => l.includes(fn)) + 1;
    if (!from) return null;
    const close = /^\s*/.exec(lines[from - 1])[0];
    let to = from;
    if (!/;\s*$/.test(lines[from - 1])) while (to < lines.length && !(lines[to].startsWith(`${close}}`) || lines[to].startsWith(`${close}]`) || lines[to].startsWith(`${close})`))) to++;
    return { from, to: Math.min(lines.length, to + (to > from || !/;\s*$/.test(lines[from - 1]) ? 1 : 0)) };
  }, [fn, file]);
  const edit = text => {
    setDraft(text ?? file.content);
    setMode("edit");
  };
  return (
    <div className="file-stage">
      <section className="file-main" aria-label={file.path}>
        <header className="file-head">
          <h2 className="mono">
            <span className="hide-md">{file.path.split("/").slice(0, -1).join("/")}/</span>
            <b>{file.path.split("/").pop()}</b>
          </h2>
          <span className="grow" />
          {mode !== "edit" && (
            <>
              {mine && file.generated !== null && <YourVersion mode={mode} onMode={setMode} />}
              <Button size="sm" variant="ghost" icon={<PencilLine />} disabled={!code.canEdit} title={code.why || undefined} onClick={() => edit()}>
                Edit
              </Button>
              <IconButton size="sm" label="Copy" onClick={async () => (await copyText(file.content), toast("success", "Copied"))}>
                <Copy />
              </IconButton>
              <IconButton size="sm" label="Download this file" onClick={() => downloadText(file.content, file.path.split("/").pop())}>
                <Download />
              </IconButton>
            </>
          )}
        </header>
        {file.edit?.problem && mode !== "edit" && (
          <p className="file-problem" role="status">
            This file does not read as correct code yet: {file.edit.problem}
          </p>
        )}
        {file.state === "behind" && mode !== "edit" && <Behind file={file} onMerge={edit} />}
        {mode === "edit" ? (
          <FileEditor
            file={file}
            text={draft}
            onDone={() => {
              setMode("read");
              setDraft(null);
            }}
          />
        ) : mode === "diff" ? (
          <DiffText before={file.generated} after={file.content} />
        ) : (
          <CodeText key={mode} path={file.path} text={mode === "generated" ? file.generated : file.content} spot={mode === "generated" ? null : spot} />
        )}
      </section>
      <About file={file} fn={fn} onFunction={name => go("code", "files", { at: file.path, fn: name })} onAsk={setAsking} />
      {asking && (
        <DraftDialog
          file={file}
          fn={asking}
          onClose={() => setAsking(null)}
          onUse={text => {
            setAsking(null);
            edit(text);
          }}
        />
      )}
    </div>
  );
}

/** Why this file exists, what may be said about it, and what is around it. */
function About({ file, fn, onFunction, onAsk }) {
  const { blueprint: bp } = useWorkspace();
  const { impl, standing, canEdit } = useCode();
  const from = useMemo(() => sourcesOf(bp, impl, file.path), [bp, impl, file.path]);
  const tests = impl.tests.filter(t => (file.kind === "test" ? t.file === file.path : t.files.includes(file.path)));
  const facts = factsOf(file, standing);
  const decisions = standing.get(file.path)?.decisions || [];
  const canAsk = canEdit && /^server\/src\/.*\.js$/.test(file.path);
  return (
    <aside className="file-about" aria-label="About this file">
      <p className="file-kind">{KIND_LABEL[file.kind] || KIND_LABEL.other}</p>
      <p>{file.about}</p>
      <ul className="file-facts">
        {facts.map(x => (
          <li key={x}>
            <Standing of={x} />
            <p>{stateInfo(x).about}</p>
          </li>
        ))}
      </ul>
      {decisions.length > 0 && (
        <section>
          <h3>For you to decide</h3>
          {decisions.map(d => (
            <div key={d.id} className="decide-item">
              <strong>{d.title}</strong>
              <p>{d.text}</p>
              <div className="row wrap">
                {d.fn && (
                  <button className="link-btn" onClick={() => onFunction(d.fn)}>
                    Show it
                  </button>
                )}
                {d.fn && canAsk && /^\w+$/.test(d.fn) && (
                  <button className="link-btn ai" onClick={() => onAsk(d.fn)}>
                    Have the AI suggest it
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
      )}
      {from.length > 0 && (
        <section>
          <h3>Comes from</h3>
          <Links ids={from.map(x => x.id)} most={7} />
        </section>
      )}
      {file.functions.length > 0 && file.kind !== "test" && (
        <section>
          <h3>
            Functions <span className="count">{file.functions.length}</span>
          </h3>
          <ul className="fn-list">
            {file.functions.map(f => (
              <li key={f.name}>
                <button aria-current={fn === f.name || undefined} onClick={() => onFunction(f.name)}>
                  {f.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!["doc", "config", "tool"].includes(file.kind) && (
        <section>
          <h3>{file.kind === "test" ? "Tests in it" : "Tests that reach it"}</h3>
          <TestsOf tests={tests} />
        </section>
      )}
    </aside>
  );
}
