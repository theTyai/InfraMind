import { useEffect, useMemo, useState } from "react";
import { Sparkles, MousePointerClick, FileJson, GitCompare, Radar, Check, X, Plus, Minus, PencilLine, ArrowRight, ShieldAlert, History, Info } from "lucide-react";
import { analyzeImpact, blastRadius, artifactName, type PatchOp, type ImpactEntry, type DiffEntry, type Finding, type CompilerSummary, type ArtifactCollectionKey, ARTIFACT_COLLECTIONS } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Badge, Button, EmptyState, IdChip, Segmented, Textarea, SearchInput, ConfirmDialog } from "../../components/ui";
import { CompilerBadge } from "../../components/common";
import { Projects, type AnalysisView, type ChangeView } from "../../lib/api";
import { useAuth, useToast } from "../../context/AppContext";
import { cx, timeAgo } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";

type Mode = "ai" | "pick" | "patch";
type Analysis = Pick<AnalysisView, "diff" | "description" | "changed" | "impact" | "compiler" | "risk">;

const EXAMPLES = [
  "Add a notifications service that emails users when an order ships",
  "Replace session cookies with OAuth 2.0 via an external identity provider",
  "Add a Redis cache in front of the product catalogue reads",
  "Remove the recommendations feature"
];

export default function ImpactWorkspace() {
  const w = useWorkspace();
  const { ai } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(w.mode === "demo" || !ai.configured ? "pick" : "ai");
  const [prompt, setPrompt] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(w.selection ? [w.selection] : []));
  const [pickQ, setPickQ] = useState("");
  const [patchText, setPatchText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [ops, setOps] = useState<PatchOp[] | null>(null);
  const [title, setTitle] = useState("");
  const [change, setChange] = useState<ChangeView | null>(null);
  const [history, setHistory] = useState<ChangeView[]>([]);
  const [confirm, setConfirm] = useState<"accept" | "reject" | null>(null);
  const canPersist = w.mode === "project" && w.viewingVersion == null;

  useEffect(() => { if (w.selection && w.graph.index.has(w.selection)) setPicked(p => (p.size ? p : new Set([w.selection!]))); }, [w.selection, w.graph]);
  const loadHistory = () => { if (w.projectId) Projects.changes(w.projectId).then(r => setHistory(r.changes)).catch(() => {}); };
  useEffect(loadHistory, [w.projectId, w.headVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const radius = useMemo(() => (picked.size ? blastRadius(w.blueprint, [...picked]) : null), [picked, w.blueprint]);
  const pickable = useMemo(() => [...w.graph.index.values()].filter(n => !pickQ.trim() || fuzzyScore(pickQ, `${n.id} ${n.name}`) > 0).slice(0, 200), [w.graph, pickQ]);

  const clear = () => { setAnalysis(null); setOps(null); setChange(null); setError(null); setTitle(""); };

  const previewLocal = (nextOps: PatchOp[], t: string) => {
    try {
      const a = analyzeImpact(w.blueprint, nextOps);
      setAnalysis(a); setOps(nextOps); setTitle(t); setChange(null); setError(null);
    } catch (e: any) { setError(e.message); setAnalysis(null); }
  };

  const proposeAi = async () => {
    if (!w.projectId || !prompt.trim()) return;
    setBusy(true); setError(null);
    try { const r = await Projects.proposeAi(w.projectId, prompt.trim()); setAnalysis(r.analysis); setChange(r.change); setOps(r.change.ops); setTitle(prompt.trim()); loadHistory(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  const removePicked = () => {
    const nextOps: PatchOp[] = [...picked].map(id => ({ op: "remove", collection: w.graph.index.get(id)!.collection, id }));
    previewLocal(nextOps, `Remove ${[...picked].join(", ")}`);
  };
  const previewPatch = () => {
    try {
      const parsed = JSON.parse(patchText);
      const list = Array.isArray(parsed) ? parsed : parsed.ops;
      if (!Array.isArray(list) || !list.length) throw new Error("Provide a JSON array of patch operations.");
      previewLocal(list, "Manual patch");
    } catch (e: any) { setError(e instanceof SyntaxError ? `Invalid JSON: ${e.message}` : e.message); }
  };
  /** Local previews become a server change request before they can be accepted. */
  const submit = async () => {
    if (!w.projectId || !ops) return null;
    const r = await Projects.proposeOps(w.projectId, "manual", title || "Manual change", ops);
    setChange(r.change); setAnalysis(r.analysis); loadHistory();
    return r.change;
  };
  const accept = async () => {
    setBusy(true);
    try {
      const c = change || (await submit());
      if (!c) return;
      const r = await Projects.accept(w.projectId!, c.id);
      toast("success", `Saved as v${r.revision.version}`, r.revision.summary);
      clear(); setPrompt(""); setPatchText("");
      await w.onReload();
    } catch (e: any) { toast("error", "Could not apply the change", e.message); if (/stale|head/i.test(e.message)) loadHistory(); }
    finally { setBusy(false); setConfirm(null); }
  };
  const reject = async () => {
    setBusy(true);
    try { if (change && change.status === "proposed") await Projects.reject(w.projectId!, change.id); toast("info", "Change rejected", "Nothing was saved."); clear(); loadHistory(); }
    catch (e: any) { toast("error", "Could not reject", e.message); }
    finally { setBusy(false); setConfirm(null); }
  };
  const openChange = async (c: ChangeView) => {
    if (!w.projectId) return;
    try {
      const r = await Projects.change(w.projectId, c.id);
      setChange(r.change); setOps(r.change.ops); setTitle(r.change.prompt || r.change.rationale);
      if (r.analysis) setAnalysis(r.analysis);
      else { setAnalysis(null); setError(r.change.status === "stale" ? "This change was proposed against an older version and can no longer be applied." : "No analysis is available for this change."); }
    } catch (e: any) { toast("error", "Could not open change", e.message); }
  };

  return (
    <div className="impact">
      {/* ── Left: propose ─────────────────────────────── */}
      <section aria-label="Propose a change">
        <div className="impact-col-title"><GitCompare />Propose a change</div>
        <Segmented label="Change mode" value={mode} onChange={m => { setMode(m); setError(null); }} options={[
          { id: "ai", label: "Describe", icon: <Sparkles /> }, { id: "pick", label: "Pick artifacts", icon: <MousePointerClick /> }, { id: "patch", label: "Patch", icon: <FileJson /> }
        ]} />
        {mode === "ai" && (
          w.mode === "demo" ? <div className="alert alert-info"><Info />Demos make zero AI calls. Use “Pick artifacts” or “Patch” to explore impact deterministically, or create a project from this demo to describe changes in plain English.</div>
          : !ai.configured ? <div className="alert alert-warning"><Info />AI is not configured on this server. Pick artifacts or write a patch instead.</div>
          : <>
            <Textarea rows={5} placeholder="Describe the change, e.g. “Add a notifications service that emails users when an order ships”." value={prompt} onChange={e => setPrompt(e.target.value)} disabled={!canPersist || busy} aria-label="Change description" />
            <div className="chips">{EXAMPLES.map(x => <button key={x} className="id-chip" style={{ height: "auto", padding: "2px 6px", textAlign: "left", fontFamily: "var(--font-sans)" }} onClick={() => setPrompt(x)}>{x}</button>)}</div>
            <Button variant="primary" icon={<Sparkles />} loading={busy} disabled={!prompt.trim() || !canPersist} onClick={proposeAi}>Analyse change</Button>
            <p className="faint" style={{ fontSize: 11 }}>The AI proposes patch operations only. InfraMind computes the diff, impact and compiler result deterministically, and nothing is saved until you accept.</p>
          </>
        )}
        {mode === "pick" && <>
          <p className="faint" style={{ fontSize: 12 }}>Choose artifacts to see their blast radius. Preview removing them to see the full diff and what the compiler would say.</p>
          <SearchInput placeholder="Filter artifacts" value={pickQ} onChange={e => setPickQ(e.target.value)} onClear={() => setPickQ("")} aria-label="Filter artifacts" />
          <div className="pick-list">
            {pickable.map(n => (
              <label key={n.id} className="pick-row">
                <input type="checkbox" checked={picked.has(n.id)} onChange={() => setPicked(s => { const x = new Set(s); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; })} />
                <span className="mono faint" style={{ fontSize: 11, width: 64 }}>{n.id}</span><span className="truncate">{n.name}</span>
              </label>
            ))}
          </div>
          <div className="row"><Button size="sm" variant="ghost" onClick={() => setPicked(new Set())} disabled={!picked.size}>Clear</Button><Button size="sm" icon={<Minus />} onClick={removePicked} disabled={!picked.size}>Preview removal</Button></div>
        </>}
        {mode === "patch" && <>
          <p className="faint" style={{ fontSize: 12 }}>Patch operations: <span className="mono">add</span>, <span className="mono">update</span>, <span className="mono">remove</span>, <span className="mono">project</span>. Removals cascade to references.</p>
          <Textarea rows={12} className="mono" style={{ fontSize: 12 }} value={patchText} onChange={e => setPatchText(e.target.value)} aria-label="Patch JSON"
            placeholder={`[\n  { "op": "update", "collection": "endpoints", "id": "EP-001",\n    "changes": { "rateLimited": true } }\n]`} />
          <Button icon={<GitCompare />} onClick={previewPatch} disabled={!patchText.trim()}>Preview patch</Button>
        </>}
        {error && <div className="alert alert-error"><ShieldAlert />{error}</div>}

        {w.mode === "project" && history.length > 0 && (
          <div className="stack" style={{ gap: 6, marginTop: 8 }}>
            <div className="section-title row"><History width={12} />Change requests</div>
            {history.slice(0, 12).map(c => (
              <button key={c.id} className="impact-row" style={{ cursor: "pointer", textAlign: "left" }} onClick={() => openChange(c)}>
                <Badge tone={c.status === "accepted" ? "success" : c.status === "rejected" ? "error" : c.status === "stale" ? "warning" : "accent"}>{c.status}</Badge>
                <span className="truncate grow">{c.prompt || c.rationale || c.diff.description}</span>
                <span className="faint" style={{ fontSize: 11 }}>{timeAgo(c.createdAt)}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ── Centre: diff ──────────────────────────────── */}
      <section aria-label="Proposed diff">
        {!analysis ? (
          radius && mode === "pick" ? <BlastRadius radius={radius} picked={[...picked]} /> :
          <EmptyState icon={<GitCompare />} title="No change proposed yet" body="Describe a change, pick artifacts, or paste a patch. You will see the exact diff here before anything is saved." />
        ) : <>
          <div className="row-between"><div className="impact-col-title"><GitCompare />Diff</div><span className="faint" style={{ fontSize: 12 }}>{analysis.diff.summary.added} added · {analysis.diff.summary.modified} modified · {analysis.diff.summary.removed} removed</span></div>
          {title && <p style={{ fontWeight: 500 }}>{title}</p>}
          {change?.rationale && <p className="muted" style={{ fontSize: 12 }}>{change.rationale}</p>}
          <p className="faint" style={{ fontSize: 12 }}>{analysis.description}</p>
          {analysis.diff.project.length > 0 && <DiffCard kind="modified" entry={{ id: "project", collection: "requirements", name: "Project brief", changes: analysis.diff.project }} />}
          {analysis.diff.added.map(e => <DiffCard key={e.id} kind="added" entry={e} />)}
          {analysis.diff.modified.map(e => <DiffCard key={e.id} kind="modified" entry={e} />)}
          {analysis.diff.removed.map(e => <DiffCard key={e.id} kind="removed" entry={e} />)}
          {analysis.diff.summary.total === 0 && <p className="faint">This change does not modify the blueprint.</p>}
        </>}
      </section>

      {/* ── Right: impact + decision ──────────────────── */}
      <section aria-label="Impact">
        {!analysis ? <EmptyState icon={<Radar />} title="Impact" body="Direct, transitive and potential impact appears here, with the compiler result before and after." /> : <>
          <div className="row-between"><div className="impact-col-title"><Radar />Impact</div><span className={`risk-${analysis.risk}`} style={{ fontWeight: 600, fontSize: 12, textTransform: "uppercase" }}>{analysis.risk} risk</span></div>
          <CompilerDelta before={analysis.compiler.before} after={analysis.compiler.after} />
          <ImpactGroup title="Direct" hint="Depend on a changed artifact" items={analysis.impact.direct} />
          <ImpactGroup title="Transitive" hint="Reached through other dependents" items={analysis.impact.transitive} />
          <ImpactGroup title="Potential" hint="Traceability links (requirements, tests, actors)" items={analysis.impact.potential} />
          <FindingList title="Introduced findings" items={analysis.compiler.introduced} tone="error" />
          <FindingList title="Resolved findings" items={analysis.compiler.resolved} tone="success" />
          <div style={{ marginTop: "auto", paddingTop: 8 }} className="stack">
            {w.mode === "demo" ? (
              <><div className="alert alert-info"><Info />Preview only. Demos are read-only and nothing is saved.</div><Button onClick={clear} icon={<X />}>Discard preview</Button></>
            ) : !canPersist ? (
              <div className="alert alert-warning"><Info />You are viewing an older version. Go back to the head to apply changes.</div>
            ) : change && change.status !== "proposed" ? (
              <div className="alert alert-info"><Info />This change is {change.status}{change.resultVersion ? ` (v${change.resultVersion})` : ""}.</div>
            ) : (
              <div className="row">
                <Button variant="ghost" icon={<X />} onClick={() => (change ? setConfirm("reject") : clear())} disabled={busy}>Reject</Button>
                <Button variant="primary" icon={<Check />} onClick={() => setConfirm("accept")} loading={busy} className="grow">Accept as v{w.headVersion + 1}</Button>
              </div>
            )}
          </div>
        </>}
      </section>
      <ConfirmDialog open={confirm === "accept"} onClose={() => setConfirm(null)} onConfirm={accept} loading={busy} title={`Create version ${w.headVersion + 1}?`}
        body={<>This applies {analysis?.diff.summary.total ?? 0} change(s) and saves a new immutable revision. The current v{w.headVersion} stays in history and can be restored.</>} confirmLabel="Accept change" />
      <ConfirmDialog open={confirm === "reject"} onClose={() => setConfirm(null)} onConfirm={reject} loading={busy} title="Reject this change?" body="The proposal is marked rejected and nothing changes in the blueprint." confirmLabel="Reject" danger />
    </div>
  );
}

function BlastRadius({ radius, picked }: { radius: ReturnType<typeof blastRadius>; picked: string[] }) {
  return <>
    <div className="impact-col-title"><Radar />Blast radius of {picked.length} artifact{picked.length === 1 ? "" : "s"}</div>
    <p className="faint" style={{ fontSize: 12 }}>Everything that depends on the selection, without changing anything.</p>
    <ImpactGroup title="Direct" hint="Depend on the selection" items={radius.direct} />
    <ImpactGroup title="Transitive" hint="Reached through other dependents" items={radius.transitive} />
    <ImpactGroup title="Potential" hint="Traceability links" items={radius.potential} />
  </>;
}

function ImpactGroup({ title, hint, items }: { title: string; hint: string; items: ImpactEntry[] }) {
  const { select } = useWorkspace();
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 8);
  return (
    <div className="impact-group">
      <div className="impact-group-head"><span>{title} <span className="faint" style={{ fontWeight: 400 }}>· {hint}</span></span><span className="mono">{items.length}</span></div>
      {items.length === 0 && <div className="faint" style={{ fontSize: 12 }}>None</div>}
      {shown.map(i => (
        <div key={i.id} className="impact-row">
          <IdChip id={i.id} onClick={() => select(i.id, { navigate: false })} />
          <span className={cx("truncate", i.removedInProposal && "diff-before")}>{i.name}</span>
          {i.via && <span className="via">via {i.via.kind.replace(/_/g, " ")} {i.via.to}</span>}
        </div>
      ))}
      {items.length > 8 && <button className="link-btn" onClick={() => setAll(a => !a)}>{all ? "Show less" : `Show all ${items.length}`}</button>}
    </div>
  );
}

function short(v: unknown) {
  if (v === undefined) return "—";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 240 ? `${s.slice(0, 240)}…` : s;
}

function DiffCard({ kind, entry }: { kind: "added" | "modified" | "removed"; entry: DiffEntry }) {
  const { select } = useWorkspace();
  const [open, setOpen] = useState(kind !== "removed");
  const label = ARTIFACT_COLLECTIONS.find(c => c.key === (entry.collection as ArtifactCollectionKey))?.singular || entry.collection;
  const Icon = kind === "added" ? Plus : kind === "removed" ? Minus : PencilLine;
  return (
    <div className={cx("diff-entry", kind)}>
      <button className="diff-entry-head" style={{ border: 0, background: "none", width: "100%", textAlign: "left" }} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <Icon width={14} color={kind === "added" ? "var(--success)" : kind === "removed" ? "var(--error)" : "var(--warning)"} />
        {entry.id !== "project" && <IdChip id={entry.id} onClick={kind !== "added" ? () => select(entry.id, { navigate: false }) : undefined} />}
        <span className="truncate grow"><strong>{entry.name || (entry.after ? artifactName(entry.after) : entry.id)}</strong> <span className="faint">{entry.id === "project" ? "" : label}</span></span>
        {entry.changes && <span className="faint" style={{ fontSize: 11 }}>{entry.changes.length} field{entry.changes.length === 1 ? "" : "s"}</span>}
      </button>
      {open && entry.changes?.map(c => (
        <div key={c.field} className="diff-field"><span className="faint">{c.field}</span><div><div className="diff-before">{short(c.before)}</div><div className="diff-after">{short(c.after)}</div></div></div>
      ))}
      {open && kind === "added" && entry.after && <div className="diff-field" style={{ gridTemplateColumns: "1fr" }}><span className="diff-after">{short(entry.after)}</span></div>}
    </div>
  );
}

function CompilerDelta({ before, after }: { before: CompilerSummary; after: CompilerSummary }) {
  return (
    <div className="card card-pad" style={{ padding: 12 }}>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <CompilerBadge summary={before} /><ArrowRight width={14} className="faint" /><CompilerBadge summary={after} />
      </div>
      <div className="faint" style={{ fontSize: 11, marginTop: 6 }}>Errors {before.errors} → {after.errors} · warnings {before.warnings} → {after.warnings} · health {before.health}% → {after.health}%</div>
    </div>
  );
}

function FindingList({ title, items, tone }: { title: string; items: Finding[]; tone: "error" | "success" }) {
  const { select } = useWorkspace();
  if (!items.length) return null;
  return (
    <div className="impact-group">
      <div className="impact-group-head"><span style={{ color: `var(--${tone})` }}>{title}</span><span className="mono">{items.length}</span></div>
      {items.map(f => (
        <div key={f.id} className="impact-row" style={{ alignItems: "flex-start" }}>
          <span className={`sev-dot sev-${f.severity}`} style={{ marginTop: 5 }} />
          <div className="grow"><div>{f.message}</div><div className="faint mono" style={{ fontSize: 10 }}>{f.ruleId}{f.artifactId ? ` · ` : ""}{f.artifactId && <button className="link-btn mono" style={{ fontSize: 10 }} onClick={() => select(f.artifactId!, { navigate: false })}>{f.artifactId}</button>}</div></div>
        </div>
      ))}
    </div>
  );
}
