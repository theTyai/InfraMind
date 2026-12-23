import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "../code/CodeContext";
import { Standing } from "../code/Standing";
import { PAGES } from "../pages";
import { Button, MethodBadge } from "../../components/ui";
import { plural } from "../../lib/format";

/** Which group of checks speaks for which document. */
const CHECKED_BY = { database: ["data"], api: ["api", "sec"], workflows: ["flow"], topology: ["graph"], hld: ["design"], tests: ["trace"] };
const RESULT = ["tested", "built", "failing", "generated"];

/** The documents that come from the blueprint and the code written from it, each with what is known about it. */
export function DesignDocuments() {
  const { blueprint: bp, report, modules, go, mode, headVersion, viewingVersion } = useWorkspace();
  const { files, impl, standing, run } = useCode();
  const old = modules.filter(m => m.outdated.length).length;
  const docs = [
    ["topology", plural(bp.components.length, "part"), bp.components.length],
    ["hld", "13 sections", 1],
    ["modules", `${plural(modules.length, "module")}, ${plural(modules.reduce((n, m) => n + m.methods.length, 0), "function")}`, modules.length],
    ["classes", plural(new Set(modules.map(m => m.component)).size, "diagram"), modules.length],
    ["sequences", plural(bp.endpoints.length + bp.workflows.length, "diagram"), bp.endpoints.length + bp.workflows.length],
    ["states", plural(bp.workflows.length, "diagram"), bp.workflows.length],
    ["database", plural(bp.collections.length, "collection"), bp.collections.length],
    ["api", plural(bp.endpoints.length, "request"), bp.endpoints.length],
    ["workflows", plural(bp.workflows.length, "flow"), bp.workflows.length],
    ["tests", plural(impl.tests.filter(t => !t.planned).length, "test"), impl.tests.length]
  ];
  const stateOf = (id, has) => {
    if (!has) return { word: "Nothing in it yet", Icon: CircleDashed, tone: "none" };
    if (id === "modules" && old) return { word: `${old} out of date`, Icon: AlertTriangle, tone: "warn" };
    const found = report.findings.filter(f => CHECKED_BY[id]?.includes(f.suite));
    const bad = found.filter(f => f.severity === "error").length, look = found.filter(f => f.severity === "warning").length;
    if (bad) return { word: `${plural(bad, "problem")} to fix`, Icon: XCircle, tone: "bad" };
    if (look) return { word: `Ready, ${look} to review`, Icon: AlertTriangle, tone: "warn" };
    return { word: "Ready", Icon: CheckCircle2, tone: "ok" };
  };
  const counts = useMemo(() => {
    const n = {};
    for (const f of files) {
      const s = standing.get(f.path);
      if (s) n[s.state] = (n[s.state] || 0) + 1;
      if (["edited", "behind", "kept"].includes(f.state)) n[f.state] = (n[f.state] || 0) + 1;
    }
    return n;
  }, [files, standing]);
  const version = mode === "demo" ? "" : ` version ${viewingVersion ?? headVersion}`;
  return (
    <section className="ov-papers">
      <div>
        <h2>Design documents</h2>
        <p className="muted">All of them are read from the blueprint{version}, so they always agree with each other.</p>
        <ul>
          {docs.map(([id, size, has]) => {
            const P = PAGES[id], s = stateOf(id, has);
            return (
              <li key={id}>
                <button onClick={() => go(P.ws, P.sub)}>
                  <P.icon aria-hidden />
                  <strong>{P.label}</strong>
                  <span>{size}</span>
                  <span className={`ov-state ${s.tone}`}>
                    <s.Icon aria-hidden />
                    {s.word}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="ov-code">
        <h2>Implementation</h2>
        <p className="muted">{plural(files.length, "file")} written from the blueprint{run ? "" : ". Nothing has been run yet"}.</p>
        <ul>
          {[...RESULT, "edited", "behind"].filter(s => counts[s]).map(s => (
            <li key={s}>
              <Standing of={s} />
              <span>{plural(counts[s], "file")}</span>
            </li>
          ))}
          {impl.decisions.length > 0 && (
            <li>
              <Standing of="decision" />
              <button className="link-btn" onClick={() => go("code", "decisions")}>
                {plural(impl.decisions.length, "question")}
              </button>
            </li>
          )}
        </ul>
        {bp.endpoints.length > 0 && (
          <div className="ov-follow">
            <h3>Follow a request to its tests</h3>
            {bp.endpoints.slice(0, 4).map(ep => (
              <button key={ep.id} onClick={() => go("code", "trace", { at: ep.id })}>
                <MethodBadge method={ep.method} />
                <span className="mono truncate">{ep.path}</span>
              </button>
            ))}
          </div>
        )}
        <Button onClick={() => go("code", "files")}>Open the code</Button>
      </div>
    </section>
  );
}
