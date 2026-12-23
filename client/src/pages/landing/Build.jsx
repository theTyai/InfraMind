import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, CircleCheck, FileCode2, Folder } from "lucide-react";
import { applyEdits, buildImplementation, KIND_LABEL, recordedRun, standingOf, traceOf } from "@systemwright/engine";
import { DEMOS, RECORDED } from "@systemwright/engine/demos";
import { highlight } from "../../lib/highlight";
import { useInView } from "../../lib/motion";
import { cx } from "../../lib/format";

const BP = DEMOS.find((d) => d.slug === "slotwise").blueprint;
const PICKS = [
  { id: "EP-5", label: "Confirm a booking", kind: "API request", show: "service" },
  { id: "COL-bookings", label: "bookings", kind: "Collection", show: "model" },
  { id: "WF-1", label: "Booking lifecycle", kind: "Workflow", show: "workflow" },
  { id: "CMP-twilio", label: "Twilio", kind: "Outside service", show: "integration" }
];
const LINES = 26;

/** The files a design turns into, with the code and the tests behind each element. */
export function Build() {
  const [ref, seen] = useInView({ threshold: 0.25, once: true });
  const [picked, setPicked] = useState(PICKS[0]);
  const [open, setOpen] = useState(null);
  const made = useMemo(() => {
    if (!seen) return null;
    const impl = buildImplementation(BP);
    return { impl, standing: standingOf(impl, applyEdits(impl), recordedRun(impl, RECORDED.slotwise)), run: recordedRun(impl, RECORDED.slotwise) };
  }, [seen]);
  const trace = useMemo(() => made && traceOf(BP, made.impl, picked.id), [made, picked]);
  const files = trace?.files.filter((f) => !["config", "platform", "seed"].includes(f.kind)).slice(0, 11) || [];
  const path = open && files.some((f) => f.path === open) ? open : files.find((f) => f.kind === picked.show)?.path || files[0]?.path;
  const file = made?.impl.files.find((f) => f.path === path);
  const from = file ? Math.max(0, startOf(file, trace.files.find((f) => f.path === path)) - 1) : 0;
  const code = file ? file.content.split("\n").slice(from, from + LINES).join("\n").trimEnd() : "";
  const state = made && path && made.standing.get(path);
  const passed = made?.run?.tests.filter((t) => t.result === "passed").length;
  return (
    <section className="made" ref={ref}>
      <div className="container">
        <h2>The design becomes a project that runs</h2>
        <p className="made-lead">Not a folder of empty files. Routes, rules, models, screens and tests are written from the design, and every one of them knows which part of the design it came from.</p>
        <div className={cx("made-desk", seen && "seen")}>
          <div className="made-from">
            <h3>In the design</h3>
            {PICKS.map((p) => (
              <button key={p.id} aria-pressed={p.id === picked.id} onClick={() => { setPicked(p); setOpen(null); }}>
                <strong>{p.label}</strong><span>{p.kind}</span>
              </button>
            ))}
          </div>
          <div className="made-tree" key={picked.id}>
            <h3>In the project</h3>
            <Tree files={files} path={path} onOpen={setOpen} />
          </div>
          <div className="made-code" key={path}>
            {file && (
              <>
                <header>
                  <span className="mono truncate" title={path}>{path.split("/").slice(-2).join("/")}</span>
                  <span>{KIND_LABEL[file.kind]}</span>
                </header>
                <pre tabIndex={0} aria-label={`Code of ${path}`}><code>{highlight(code, "js")}</code></pre>
                <footer>
                  {state?.state === "tested" ? <><CircleCheck aria-hidden /> Tests that use this file passed in the recorded run.</> : state?.state === "built" ? <><CircleCheck aria-hidden /> Loaded and built in the recorded run.</> : <>{file.about}</>}
                </footer>
              </>
            )}
          </div>
        </div>
        {made && (
          <p className="made-proof">
            {made.impl.files.length} files for {BP.project.name}.{" "}
            {passed ? `We built this exact project and ran its tests against MongoDB: ${passed} passed. ` : ""}
            {made.impl.decisions.length} questions the design leaves open are listed for you instead of being guessed. <Link className="text-link" to="/demo/slotwise/code">Look through the project</Link>
          </p>
        )}
      </div>
    </section>
  );
}

const startOf = (file, traced) => {
  const fn = traced?.functions.find((f) => f.line) || file.functions.find((f) => f.line);
  if (!fn || fn.line < 14) return /^import /m.test(file.content) ? file.content.split("\n").findIndex((l) => l && !/^import /.test(l)) + 1 : 1;
  return Math.max(1, fn.line - 1);
};

function Tree({ files, path, onOpen }) {
  const rows = [];
  const seen = new Set();
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const dirs = f.path.split("/").slice(0, -1);
    const folder = dirs.join("/");
    if (!seen.has(folder)) { seen.add(folder); rows.push({ folder, short: dirs.slice(-3).join("/"), side: dirs[0] }); }
    rows.push(f);
  }
  return (
    <ul>
      {rows.map((r, i) => (r.folder ? (
        <li key={r.folder} className="folder" style={{ "--i": i }} title={r.folder}><Folder aria-hidden />{r.short}</li>
      ) : (
        <li key={r.path} style={{ "--i": i }}>
          <button aria-current={r.path === path || undefined} onClick={() => onOpen(r.path)}><FileCode2 aria-hidden />{r.path.split("/").at(-1)}{r.path === path && <ChevronRight aria-hidden />}</button>
        </li>
      )))}
    </ul>
  );
}
