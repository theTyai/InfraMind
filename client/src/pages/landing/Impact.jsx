import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { analyzeImpact, buildImplementation, compareImplementations } from "@systemwright/engine";
import { Button } from "../../components/ui";
import { useInView } from "../../lib/motion";
import { cx } from "../../lib/format";
import { BOOKING, CHANGE, CHANGE_WORDS, changedBooking } from "./booking";

const ROW = 40, TOP = 46, X = [0, 262, 548, 910], W = [206, 226, 300, 290];

/** Works out how far one sentence reaches, with the same analysis the workspace uses. */
function reach() {
  const after = changedBooking();
  const analysis = analyzeImpact(BOOKING, CHANGE);
  const before = buildImplementation(BOOKING), next = buildImplementation(after);
  const code = compareImplementations(before, next);
  const direct = new Set(["CMP-email", "EP-5", "WF-1"]);
  const design = [
    ...after.components.filter((c) => ["CMP-email", "CMP-notify", "CMP-booking"].includes(c.id)).map((c) => ({ id: c.id, text: c.name, kind: "part", state: c.id === "CMP-email" ? "new" : "" })),
    { id: "EP-5", text: "POST confirm", kind: "request" }, { id: "WF-1", text: "Booking", kind: "workflow" }
  ].map((d) => ({ ...d, direct: direct.has(d.id) }));
  const modules = analysis.design.modules.map((m) => ({ id: m.id, text: m.name, state: m.change === "added" ? "new" : m.change === "check" ? "look" : "", direct: m.change !== "check", from: m.component === "CMP-notify" ? (m.layer === "integration" ? ["CMP-email", "CMP-notify"] : ["CMP-notify"]) : m.component === "CMP-booking" ? ["CMP-booking", "EP-5"] : ["EP-5"], file: m.file }));
  const source = code.files.filter((f) => f.kind !== "doc" && f.kind !== "test" && f.kind !== "config");
  const files = source.map((f) => ({
    id: f.path, text: f.path.split("/").at(-1), title: f.path, state: f.change === "added" ? "new" : "", direct: true,
    from: modules.some((m) => m.file === f.path) ? modules.filter((m) => m.file === f.path).map((m) => m.id) : f.kind === "workflow" ? ["WF-1"] : f.kind === "policy" ? modules.filter((m) => /Jobs$/.test(m.text)).map((m) => m.id) : f.kind === "route" ? ["EP-5"] : modules.filter((m) => /Api$/.test(m.text)).map((m) => m.id)
  }));
  const testFiles = [...new Set([...code.tests.added, ...code.tests.again].map((t) => t.file))];
  const tests = testFiles.map((path) => {
    const list = [...code.tests.added, ...code.tests.again].filter((t) => t.file === path);
    return { id: path, text: path.split("/").at(-1), title: path, note: `${list.length}`, direct: false, state: "again", from: files.filter((f) => list.some((t) => t.files.includes(f.id))).map((f) => f.id) };
  });
  return { columns: [design, modules, files, tests], documents: code.files.filter((f) => f.kind === "doc").length, changed: code.files.length, total: next.files.length, again: code.tests.again.length + code.tests.added.length };
}

const HEADS = ["Design", "Modules", "Files", "Tests to run again"];

/** One sentence, and everything it touches. */
export function Impact() {
  const [ref, seen] = useInView({ threshold: 0.3, once: true });
  const [shown, setShown] = useState(false);
  const [over, setOver] = useState(null);
  const r = useMemo(() => (seen ? reach() : null), [seen]);
  const rows = r ? Math.max(...r.columns.map((c) => c.length)) : 9;
  const height = TOP + rows * ROW + 8;
  const place = (col, i, n) => TOP + ((rows - n) * ROW) / 2 + i * ROW;
  const spots = useMemo(() => {
    const m = new Map();
    r?.columns.forEach((c, col) => c.forEach((x, i) => m.set(x.id, { col, y: place(col, i, c.length) + 15 })));
    return m;
  }, [r]); // eslint-disable-line react-hooks/exhaustive-deps
  const linked = useMemo(() => {
    if (!over || !r) return null;
    const all = r.columns.flat(), set = new Set([over]);
    for (let grew = true; grew;) { grew = false; for (const x of all) for (const f of x.from || []) if (set.has(f) && !set.has(x.id) && spots.get(x.id).col > spots.get(over).col) { set.add(x.id); grew = true; } }
    const back = [over];
    while (back.length) { const id = back.pop(); for (const f of all.find((x) => x.id === id)?.from || []) if (!set.has(f)) { set.add(f); back.push(f); } }
    return set;
  }, [over, r, spots]);
  return (
    <section className="ripple" id="change" ref={ref}>
      <div className="container">
        <h2>See what a change touches before you make it</h2>
        <div className="ripple-ask">
          <blockquote>{CHANGE_WORDS}</blockquote>
          {shown ? <Button size="lg" icon={<RotateCcw />} onClick={() => setShown(false)}>Start over</Button> : <Button size="lg" variant="primary" onClick={() => setShown(true)}>Show what it changes</Button>}
        </div>
        <div className={cx("ripple-stage", shown && "shown", linked && "linked")}>
          {r && (
            <svg viewBox={`-6 0 1212 ${height}`} role="img" aria-label={`The change touches ${r.changed} of ${r.total} files`}>
              {r.columns.map((c, col) => c.flatMap((x) => (x.from || []).filter((f) => spots.has(f)).map((f) => {
                const a = spots.get(f), b = spots.get(x.id), x1 = X[a.col] + W[a.col], x2 = X[b.col], mid = (x2 - x1) / 2;
                return <path key={`${f}>${x.id}`} className={cx("ripple-line", !x.direct && "indirect", linked && (linked.has(f) && linked.has(x.id) ? "on" : "off"))} style={{ "--col": col }} pathLength="1" d={`M${x1} ${a.y}C${x1 + mid} ${a.y} ${x2 - mid} ${b.y} ${x2} ${b.y}`} />;
              })))}
              {r.columns.map((c, col) => (
                <g key={col}>
                  <text className="ripple-head" x={X[col]} y="18">{HEADS[col]}</text>
                  {c.map((x, i) => (
                    <g key={x.id} transform={`translate(${X[col]} ${place(col, i, c.length)})`}>
                      <g className={cx("ripple-item", x.direct ? "direct" : "indirect", x.state, linked && (linked.has(x.id) ? "on" : "off"))} style={{ "--col": col, "--i": i }} onPointerEnter={() => shown && setOver(x.id)} onPointerLeave={() => setOver(null)}>
                        <title>{x.title || x.text}</title>
                        <rect width={W[col]} height="30" rx="4" />
                        <text x="12" y="20" className={col > 0 ? "mono" : undefined}>{x.text}</text>
                        {(x.note || x.state === "new") && <text className="ripple-note" x={W[col] - 12} y="20" textAnchor="end">{x.note || "new"}</text>}
                      </g>
                    </g>
                  ))}
                </g>
              ))}
            </svg>
          )}
        </div>
        {r && (
          <div className={cx("ripple-sum", shown && "shown")} aria-live="polite">
            {shown ? (
              <p><b>{r.changed} of {r.total} files</b> change, {r.documents} of them documents, and {r.again} tests should run again. The other {r.total - r.changed} files stay as they are, and so does anything you edited yourself.</p>
            ) : <p>Nothing is changed yet. The sentence is compared with the design of the booking app above.</p>}
            {shown && <ul className="ripple-key"><li className="direct">Changes</li><li className="indirect">Needs another look</li></ul>}
          </div>
        )}
      </div>
    </section>
  );
}
