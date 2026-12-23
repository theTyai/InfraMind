import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Sparkles, Check, X, Plus, Minus, PencilLine, ShieldAlert, History, Info, ChevronDown } from "lucide-react";
import { analyzeImpact, applyPatch, artifactName, blastRadius } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref, ITEM_LABEL } from "../Ref";
import { ImpactMap, Consequences } from "./ImpactMap";
import { FieldChange } from "./FieldChange";
import { DesignReach } from "./DesignReach";
import { CodeReach, useCodeReach } from "./CodeReach";
import { SystemDrawing } from "../../components/Bench";
import { Badge, Button, Dial, Segmented, Textarea, SearchInput, ConfirmDialog } from "../../components/ui";
import { Delta } from "../../components/Delta";
import { Projects } from "../../lib/api";
import { useAuth, useToast } from "../../context/AppContext";
import { cx, healthReading, plainMessage, plural, summariseDiff, timeAgo } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";

const EXAMPLES = [
  "Add a notifications service that emails users when an order ships",
  "Replace session cookies with OAuth 2.0 via an external identity provider",
  "Add a Redis cache in front of the product catalogue reads",
  "Remove the recommendations feature"
];

const PICK_ORDER = ["components", "collections", "endpoints", "modules", "workflows", "requirements", "actors", "tests"];

export default function ImpactWorkspace() {
  const w = useWorkspace();
  const { ai } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState(w.mode === "demo" || !ai.configured ? "pick" : "ai");
  const [prompt, setPrompt] = useState("");
  const [picked, setPicked] = useState(() => new Set(w.selection ? [w.selection] : []));
  const [pickQ, setPickQ] = useState("");
  const [patchText, setPatchText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [ops, setOps] = useState(null);
  const [title, setTitle] = useState("");
  const [change, setChange] = useState(null);
  const [history, setHistory] = useState([]);
  const [allChanges, setAllChanges] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [view, setView] = useState("now");
  // What the last accepted change did to the code, until something else is looked at.
  const [saved, setSaved] = useState(null);
  const canPersist = w.mode === "project" && w.viewingVersion == null;

  useEffect(() => {
    if (w.selection && w.graph.index.has(w.selection)) setPicked(p => (p.size ? p : new Set([w.selection])));
  }, [w.selection, w.graph]);
  const loadHistory = () => {
    if (w.projectId)
      Projects.changes(w.projectId)
        .then(r => setHistory(r.changes))
        .catch(() => {});
  };
  useEffect(loadHistory, [w.projectId, w.headVersion]);  

  // A change made elsewhere, for example detail written by the AI, opens here by its address.
  useEffect(() => {
    if (w.at && w.projectId) openChange({ id: w.at });
  }, [w.at, w.projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const radius = useMemo(() => (picked.size ? blastRadius(w.blueprint, [...picked]) : null), [picked, w.blueprint]);
  const pickable = useMemo(
    () =>
      PICK_ORDER.map(key => ({
        key,
        items: [...w.graph.index.values()].filter(
          n => n.collection === key && (key !== "modules" || w.blueprint.modules?.some(m => m.id === n.id)) && (!pickQ.trim() || fuzzyScore(pickQ, `${n.id} ${n.name}`) > 0)
        )
      })).filter(g => g.items.length),
    [w.graph, w.blueprint, pickQ]
  );
  const togglePick = id => {
    clear();
    setMode("pick");
    setPicked(s => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const clear = () => {
    setSaved(null);
    setView("now");
    setAnalysis(null);
    setOps(null);
    setChange(null);
    setError(null);
    setTitle("");
  };

  const previewLocal = (nextOps, t) => {
    try {
      const a = analyzeImpact(w.blueprint, nextOps);
      setAnalysis(a);
      setOps(nextOps);
      setTitle(t);
      setChange(null);
      setError(null);
    } catch (e) {
      setError(e.message);
      setAnalysis(null);
    }
  };

  const proposeAi = async () => {
    if (!w.projectId || !prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await Projects.proposeAi(w.projectId, prompt.trim());
      setAnalysis(r.analysis);
      setChange(r.change);
      setOps(r.change.ops);
      setTitle(prompt.trim());
      loadHistory();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const removePicked = () => {
    const nextOps = [...picked].map(id => ({ op: "remove", collection: w.graph.index.get(id).collection, id }));
    previewLocal(nextOps, `Remove ${[...picked].map(id => w.graph.index.get(id).name).join(", ")}`);
  };
  const previewPatch = () => {
    try {
      const parsed = JSON.parse(patchText);
      const list = Array.isArray(parsed) ? parsed : parsed.ops;
      if (!Array.isArray(list) || !list.length) throw new Error("This needs a JSON list of changes.");
      previewLocal(list, "Edited by hand");
    } catch (e) {
      setError(e instanceof SyntaxError ? `Invalid JSON: ${e.message}` : e.message);
    }
  };
  /** Local previews become a server change request before they can be accepted. */
  const submit = async () => {
    if (!w.projectId || !ops) return null;
    const r = await Projects.proposeOps(w.projectId, "manual", title || "Manual change", ops);
    setChange(r.change);
    setAnalysis(r.analysis);
    loadHistory();
    return r.change;
  };
  const accept = async () => {
    setBusy(true);
    try {
      const c = change || (await submit());
      if (!c) return;
      const r = await Projects.accept(w.projectId, c.id);
      toast("success", `Saved as version ${r.revision.version}`, r.revision.summary);
      clear();
      setPrompt("");
      setPatchText("");
      setPicked(new Set());
      await w.onReload();
      if (code) setSaved({ version: r.revision.version, files: code.diff.files.filter(f => f.kind !== "doc").length, tests: code.diff.tests.again.length + code.diff.tests.added.length, kept: [...code.kept.keys()] });
    } catch (e) {
      toast("error", "Could not apply the change", e.message);
      if (/stale|head/i.test(e.message)) loadHistory();
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };
  const reject = async () => {
    setBusy(true);
    try {
      if (change && change.status === "proposed") await Projects.reject(w.projectId, change.id);
      toast("info", "Change discarded", "Nothing was saved.");
      clear();
      loadHistory();
    } catch (e) {
      toast("error", "Could not discard it", e.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };
  const openChange = async c => {
    if (!w.projectId) return;
    try {
      const r = await Projects.change(w.projectId, c.id);
      setChange(r.change);
      setOps(r.change.ops);
      setTitle(r.change.prompt || r.change.rationale);
      if (r.analysis) setAnalysis(r.analysis);
      else {
        setAnalysis(null);
        setError(
          r.change.status === "stale"
            ? "This change was proposed against an older version and can no longer be applied."
            : "No analysis is available for this change."
        );
      }
    } catch (e) {
      toast("error", "Could not open change", e.message);
    }
  };

  // Which parts to mark on the drawing: blue for what changes, amber for what that reaches.
  const drawing = useMemo(() => {
    const isPart = id => w.blueprint.components.some(c => c.id === id);
    if (analysis) {
      const { modified, removed } = analysis.diff;
      const owner = e => (isPart(e.id) ? e.id : w.graph.index.get(e.id)?.artifact.component);
      return {
        marked: [...modified, ...removed].map(owner).filter(Boolean),
        affected: [...analysis.impact.direct, ...analysis.impact.transitive].map(x => x.id).filter(isPart),
        removed: removed.map(e => e.id).filter(isPart)
      };
    }
    return {
      marked: [...picked].map(id => (isPart(id) ? id : w.graph.index.get(id)?.artifact.component)).filter(Boolean),
      affected: radius ? [...radius.direct, ...radius.transitive].map(x => x.id).filter(isPart) : []
    };
  }, [analysis, picked, radius, w.blueprint, w.graph]);

  // The same system with the change made, to compare with.
  const after = useMemo(() => {
    if (!analysis || !ops) return null;
    try {
      const bp = applyPatch(w.blueprint, ops);
      const owner = e => (e.collection === "components" ? e.id : w.graph.index.get(e.id)?.artifact.component || e.after?.component);
      return { bp, marked: [...analysis.diff.added, ...analysis.diff.modified].map(owner).filter(id => bp.components.some(c => c.id === id)) };
    } catch {
      return null;
    }
  }, [analysis, ops, w.blueprint, w.graph]);
  const code = useCodeReach(after?.bp);
  const showAfter = view === "after" && after;

  const changes = analysis ? ["removed", "added", "modified"].flatMap(kind => analysis.diff[kind].map(entry => ({ kind, entry }))) : [];
  const shownChanges = allChanges ? changes : changes.slice(0, 6);
  const reach = analysis?.impact || radius;
  const reachCount = reach ? reach.direct.length + reach.transitive.length : 0;
  const breaks = analysis ? analysis.breaking.filter(b => b.level === "breaking").length : 0;
  const pickedOne = picked.size === 1 ? w.graph.index.get([...picked][0]) : null;
  const pickedNames = [...picked].map(id => w.graph.index.get(id)?.name).filter(Boolean);

  return (
    <div className="impact">
      <section className="impact-ask" aria-label="Your change">
        <h2>What do you want to change?</h2>
        <Segmented
          label="How to describe the change"
          value={mode}
          onChange={m => {
            setMode(m);
            setError(null);
          }}
          options={[
            { id: "ai", label: "Describe it" },
            { id: "pick", label: "Pick items" },
            { id: "patch", label: "Advanced" }
          ]}
        />
        {mode === "ai" &&
          (w.mode === "demo" ? (
            <div className="alert alert-info">
              <Info />
              <span>
                Describing changes in words needs your own project. In this example you can <strong>pick items</strong>, or click parts of the
                map.
              </span>
            </div>
          ) : !ai.configured ? (
            <div className="alert alert-warning">
              <Info />
              <span>This server has no AI key yet, so it can't read a description. Pick items instead.</span>
            </div>
          ) : (
            <>
              <Textarea
                rows={4}
                placeholder="Email customers when their order ships"
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                disabled={!canPersist || busy}
                aria-label="Describe the change"
              />
              <Button variant="primary" icon={<Sparkles />} loading={busy} disabled={!prompt.trim() || !canPersist} onClick={proposeAi}>
                Show me what changes
              </Button>
              <div className="stack">
                <span className="muted">Or try one of these:</span>
                {EXAMPLES.map(x => (
                  <button key={x} className="chip" onClick={() => setPrompt(x)}>
                    {x}
                  </button>
                ))}
              </div>
            </>
          ))}
        {mode === "pick" && (
          <>
            <p className="muted">Tick what you want to change, or click it on the map.</p>
            <SearchInput
              placeholder="Find by name"
              value={pickQ}
              onChange={e => setPickQ(e.target.value)}
              onClear={() => setPickQ("")}
              aria-label="Find by name"
            />
            <div className="pick-list">
              {pickable.map(g => (
                <fieldset key={g.key}>
                  <legend>{ITEM_LABEL[g.key].many}</legend>
                  {g.items.map(n => (
                    <label key={n.id} className="pick-row" title={n.id}>
                      <input type="checkbox" checked={picked.has(n.id)} onChange={() => togglePick(n.id)} />
                      <span className="truncate">{n.name}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              {pickable.length === 0 && <p className="muted pick-none">Nothing has that name.</p>}
            </div>
            <div className="row">
              <Button icon={<Minus />} onClick={removePicked} disabled={!picked.size}>
                Preview removing {picked.size > 1 ? `these ${picked.size}` : "it"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  clear();
                  setPicked(new Set());
                }}
                disabled={!picked.size}
              >
                Clear
              </Button>
            </div>
            {pickedOne?.collection === "collections" && (
              <FieldChange key={pickedOne.artifact.id} collection={pickedOne.artifact} onPreview={previewLocal} />
            )}
          </>
        )}
        {mode === "patch" && (
          <>
            <p className="muted">
              Write the exact edits as JSON. Each one is an <span className="mono">add</span>, <span className="mono">update</span>,{" "}
              <span className="mono">remove</span> or <span className="mono">project</span> operation.
            </p>
            <Textarea
              rows={10}
              className="mono"
              value={patchText}
              onChange={e => setPatchText(e.target.value)}
              aria-label="Changes as JSON"
              placeholder={`[\n  { "op": "update", "collection": "endpoints",\n    "id": "EP-001",\n    "changes": { "rateLimited": true } }\n]`}
            />
            <Button onClick={previewPatch} disabled={!patchText.trim()}>
              Preview changes
            </Button>
          </>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            <ShieldAlert />
            {error}
          </div>
        )}

        {w.mode === "project" && history.length > 0 && (
          <div className="stack past-changes">
            <h3>
              <History aria-hidden />
              Earlier changes
            </h3>
            {history.slice(0, 12).map(c => (
              <button key={c.id} className="past-change" onClick={() => openChange(c)}>
                <span className="truncate">{c.prompt || c.rationale || c.diff.description}</span>
                <span className="muted">
                  {CHANGE_STATUS[c.status] || c.status}, {timeAgo(c.createdAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="impact-result" aria-label="What it affects" aria-live="polite">
        <header className="verdict">
          <h2>
            {analysis
              ? title || "Your change"
              : picked.size
                ? `Changing ${pickedNames.length > 2 ? `these ${pickedNames.length} items` : pickedNames.join(" and ")}`
                : "Click a part to see what depends on it"}
          </h2>
          {analysis ? (
            <p>
              {summariseDiff(analysis.diff.summary)} {reachCount ? `${plural(reachCount, "other item")} would need a second look.` : "Nothing else is affected."}
            </p>
          ) : picked.size ? (
            <p>
              {reachCount
                ? `${plural(radius.direct.length, "item")} ${radius.direct.length === 1 ? "relies" : "rely"} on it directly${radius.transitive.length ? `, and ${radius.transitive.length} more indirectly` : ""}.`
                : "Nothing relies on it, so it is safe to change."}
            </p>
          ) : (
            <p>Blue marks what you change. Amber marks what that affects.</p>
          )}
          {change?.rationale && <p>{change.rationale}</p>}
        </header>

        {saved && !analysis && <Saved {...saved} />}

        <div className="impact-stage bench-surface">
          {after && (
            <Segmented
              label="Show the system"
              value={view}
              onChange={setView}
              options={[
                { id: "now", label: "What it touches" },
                { id: "after", label: "After the change" }
              ]}
            />
          )}
          {showAfter ? (
            <SystemDrawing key="after" bp={after.bp} marked={after.marked} plot />
          ) : (
            <SystemDrawing bp={w.blueprint} marked={drawing.marked} affected={drawing.affected} removed={drawing.removed} onPick={togglePick} />
          )}
        </div>

        {analysis && (
          <div className="decide">
            <Reading title="Now" summary={analysis.compiler.before} />
            <Reading title="After" summary={analysis.compiler.after} />
            <div className="decide-words">
              <h3>
                {analysis.compiler.introduced.length
                  ? `It brings ${plural(analysis.compiler.introduced.length, "new finding")}`
                  : analysis.compiler.resolved.length
                    ? `It clears up ${plural(analysis.compiler.resolved.length, "finding")}`
                    : "The checks see no difference"}
              </h3>
              {w.mode === "demo" ? (
                <>
                  <p>This is a preview. Examples can't be changed.</p>
                  <Button onClick={clear}>Discard preview</Button>
                </>
              ) : !canPersist ? (
                <p>You are looking at an old version. Go to the current one to save changes.</p>
              ) : change && change.status !== "proposed" ? (
                <p>
                  {CHANGE_STATUS[change.status]}
                  {change.resultVersion ? ` as version ${change.resultVersion}` : ""}.
                </p>
              ) : (
                <div className="row wrap">
                  <Button variant="primary" icon={<Check />} onClick={() => setConfirm("accept")} loading={busy}>
                    Save as version {w.headVersion + 1}
                  </Button>
                  <Button icon={<X />} onClick={() => (change ? setConfirm("reject") : clear())} disabled={busy}>
                    Discard
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {analysis && <Consequences analysis={analysis} />}
        {analysis && <ImpactMap analysis={analysis} />}
        {code && <CodeReach reach={code} />}
        {analysis?.design && <DesignReach design={analysis.design} />}
        {analysis && (
          <div className="stack">
            <h3>What changes</h3>
            {analysis.diff.project.length > 0 && (
              <DiffCard kind="modified" entry={{ id: "project", name: "Project summary", changes: analysis.diff.project }} />
            )}
            {shownChanges.map(c => (
              <DiffCard key={c.entry.id} kind={c.kind} entry={c.entry} />
            ))}
            {changes.length > 6 && (
              <button className="link-btn" onClick={() => setAllChanges(a => !a)}>
                {allChanges ? "Show fewer" : `Show all ${changes.length} changes`}
              </button>
            )}
            {analysis.diff.summary.total === 0 && <p className="muted">This would not change anything.</p>}
          </div>
        )}
        {analysis && <FindingList title="New problems this causes" items={analysis.compiler.introduced} />}
        {analysis && <FindingList title="Problems this fixes" items={analysis.compiler.resolved} />}
        {reach && (
          <div className="reach">
            <ReachGroup title="Affected directly" items={reach.direct} />
            <ReachGroup title="Affected indirectly" items={reach.transitive} />
            <ReachGroup title="Worth checking" items={reach.potential} />
          </div>
        )}
      </section>
      <ConfirmDialog
        open={confirm === "accept"}
        onClose={() => setConfirm(null)}
        onConfirm={accept}
        loading={busy}
        title={`Save as version ${w.headVersion + 1}?`}
        body={
          <>
            {breaks > 0 && (
              <p className="confirm-breaks">
                <strong>{breaks === 1 ? "1 thing breaks" : `${breaks} things break`}</strong> for people or records that already rely on it.
              </p>
            )}
            <p>Version {w.headVersion} stays in your history, so you can always go back.</p>
          </>
        }
        confirmLabel={breaks ? "Save anyway" : "Save change"}
      />
      <ConfirmDialog
        open={confirm === "reject"}
        onClose={() => setConfirm(null)}
        onConfirm={reject}
        loading={busy}
        title="Discard this change?"
        body="Your blueprint stays as it is."
        confirmLabel="Discard"
        danger
      />
    </div>
  );
}

/** After a change is saved: what is left to do in the code. */
function Saved({ version, files, tests, kept }) {
  const { go } = useWorkspace();
  return (
    <div className="saved-change" role="status">
      <CheckCircle2 aria-hidden />
      <div className="grow">
        <h3>Version {version} is saved</h3>
        <p>
          {files ? `${plural(files, "code file")} changed with it${tests ? `, and ${plural(tests, "test")} should be run again` : ""}.` : "The code stays the same."}
          {kept.length > 0 && ` Your own changes to ${plural(kept.length, "file")} are kept.`}
        </p>
      </div>
      {kept.length > 0 && (
        <Button variant="primary" onClick={() => go("code", "files", { at: kept[0] })}>
          Bring them together
        </Button>
      )}
      {files > 0 && <Button onClick={() => go("code", "changes")}>See the changed files</Button>}
    </div>
  );
}

function Reading({ title, summary }) {
  const { errors = 0, warnings = 0, passed = 0, evaluated = 0 } = summary || {};
  return (
    <div className="reading-dial">
      <Dial value={healthReading({ errors, passed, evaluated })} width={132} label={`${title}: ${plural(errors, "problem")}, ${warnings} to review`} />
      <strong>{title}</strong>
      <span>{errors ? `${plural(errors, "problem")}` : warnings ? `${warnings} to review` : "No problems"}</span>
    </div>
  );
}

const CHANGE_STATUS = { proposed: "Waiting for you", accepted: "Saved", rejected: "Discarded", stale: "Out of date" };

function ReachGroup({ title, items }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 8);
  return (
    <div>
      <h3>
        {title} <span className="muted">{items.length}</span>
      </h3>
      <div className="refs">
        {shown.map(i => (
          <Ref key={i.id} id={i.id} />
        ))}
      </div>
      {items.length > 8 && (
        <button className="link-btn" onClick={() => setAll(a => !a)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

function short(v) {
  if (v === undefined || v === "") return "(empty)";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 240 ? `${s.slice(0, 240)}…` : s;
}

const DIFF_ICON = { added: Plus, removed: Minus, modified: PencilLine };
const DIFF_WORD = { added: "Added", removed: "Removed", modified: "Edited" };

function DiffCard({ kind, entry }) {
  const [open, setOpen] = useState(false);
  const Icon = DIFF_ICON[kind];
  const label = ITEM_LABEL[entry.collection]?.one;
  const hasDetail = entry.changes?.length > 0 || (kind === "added" && entry.after);
  return (
    <div className={cx("diff-entry", kind)}>
      <button className="diff-entry-head" onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={!hasDetail}>
        <Icon aria-hidden />
        <span className="grow truncate">
          <strong>{entry.name || (entry.after ? artifactName(entry.after) : entry.id)}</strong> {label && <span className="muted">{label}</span>}
        </span>
        <Badge>{DIFF_WORD[kind]}</Badge>
        {hasDetail && <ChevronDown className={cx("chev", open && "open")} aria-hidden />}
      </button>
      {open &&
        entry.changes?.map(c => (
          <Delta key={c.field} field={c.field} before={c.before} after={c.after} />
        ))}
      {open && kind === "added" && entry.after && <div className="diff-field single diff-added">{short(entry.after)}</div>}
    </div>
  );
}

function FindingList({ title, items }) {
  if (!items.length) return null;
  return (
    <div className="stack">
      <h3>{title}</h3>
      <ul className="plain-list">
        {items.map(f => (
          <li key={f.id}>
            <span className={`sev-dot sev-${f.severity}`} />
            {plainMessage(f.message)}
          </li>
        ))}
      </ul>
    </div>
  );
}
