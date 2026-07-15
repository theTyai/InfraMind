import { useEffect, useMemo, useState } from "react";
import { Package, History, Folder, FolderOpen, FileCode2, FileJson, FileText, Download, Eye, RotateCcw, GitCompare, ChevronRight } from "lucide-react";
import { toOpenApi, toMongooseModel, toMermaidTopology, toMermaidER, toMermaidState, toWorkflowDefinitions, toScaffold, diffBlueprints, describeDiff, type Blueprint, type BlueprintDiff } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Badge, Button, CodeBlock, ConfirmDialog, EmptyState, IconButton, Tabs, Spinner } from "../../components/ui";
import { CompilerBadge } from "../../components/common";
import { Projects, type RevisionView } from "../../lib/api";
import { downloadText, downloadZip, fileSlug } from "../../lib/download";
import { languageFor } from "../../lib/highlight";
import { cx, dateTime, timeAgo } from "../../lib/format";
import { useToast } from "../../context/AppContext";

type GenFile = { path: string; content: string };

export function buildFiles(bp: Blueprint): GenFile[] {
  const files: GenFile[] = [
    { path: "openapi.json", content: JSON.stringify(toOpenApi(bp), null, 2) },
    { path: "blueprint.json", content: JSON.stringify(bp, null, 2) },
    { path: "diagrams/topology.mmd", content: toMermaidTopology(bp) },
    { path: "diagrams/er.mmd", content: toMermaidER(bp) },
    ...bp.workflows.map(wf => ({ path: `diagrams/workflows/${wf.id.toLowerCase()}.mmd`, content: toMermaidState(wf) })),
    { path: "workflows/definitions.json", content: JSON.stringify(toWorkflowDefinitions(bp), null, 2) },
    ...bp.collections.map(c => ({ path: `schemas/${c.name}.js`, content: toMongooseModel(c, bp) })),
    ...toScaffold(bp).map(f => ({ path: `scaffold/${f.path}`, content: f.content }))
  ];
  return files;
}

type TreeNode = { name: string; path: string; children?: TreeNode[] };
function toTree(files: GenFile[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((p, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) node.children!.push({ name: p, path });
      else {
        let next = node.children!.find(c => c.name === p && c.children);
        if (!next) { next = { name: p, path, children: [] }; node.children!.push(next); }
        node = next;
      }
    });
  }
  const sort = (n: TreeNode[]): TreeNode[] => n.sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name)).map(x => (x.children ? { ...x, children: sort(x.children) } : x));
  return sort(root.children!);
}

export default function BuildWorkspace() {
  const [tab, setTab] = useState<"exports" | "history">(() => (sessionStorage.getItem("im-build-tab") as any) || "exports");
  useEffect(() => sessionStorage.setItem("im-build-tab", tab), [tab]);
  return (
    <>
      <div className="ws-subnav"><Tabs value={tab} onChange={setTab} tabs={[{ id: "exports", label: "Build artifacts", icon: <Package /> }, { id: "history", label: "History", icon: <History /> }]} /></div>
      {tab === "exports" ? <Exports /> : <HistoryView />}
    </>
  );
}

function Exports() {
  const { blueprint: bp, viewingVersion, headVersion, mode } = useWorkspace();
  const toast = useToast();
  const files = useMemo(() => buildFiles(bp), [bp]);
  const tree = useMemo(() => toTree(files), [files]);
  const [current, setCurrent] = useState("openapi.json");
  const [open, setOpen] = useState<Set<string>>(new Set(["schemas", "diagrams", "scaffold"]));
  const file = files.find(f => f.path === current) || files[0];
  const slug = fileSlug(bp.project.name);
  const version = mode === "demo" ? "demo" : `v${viewingVersion ?? headVersion}`;

  const renderNode = (n: TreeNode, depth: number): JSX.Element => n.children ? (
    <div key={n.path}>
      <button className="ft-row" style={{ paddingLeft: 6 + depth * 14 }} onClick={() => setOpen(s => { const x = new Set(s); x.has(n.path) ? x.delete(n.path) : x.add(n.path); return x; })} aria-expanded={open.has(n.path)}>
        <ChevronRight style={{ transform: open.has(n.path) ? "rotate(90deg)" : undefined, transition: "transform var(--t-fast)", width: 12 }} />{open.has(n.path) ? <FolderOpen /> : <Folder />}<span className="truncate">{n.name}</span>
      </button>
      {open.has(n.path) && n.children.map(c => renderNode(c, depth + 1))}
    </div>
  ) : (
    <button key={n.path} className={cx("ft-row", current === n.path && "active")} style={{ paddingLeft: 20 + depth * 14 }} onClick={() => setCurrent(n.path)}>
      {n.name.endsWith(".json") ? <FileJson /> : /\.(m?js|ts)$/.test(n.name) ? <FileCode2 /> : <FileText />}<span className="truncate">{n.name}</span>
    </button>
  );

  return (
    <div className="build">
      <div className="file-tree">
        <div className="row-between" style={{ padding: "4px 6px 8px" }}>
          <span className="section-title">{files.length} files</span>
          <Button size="sm" variant="primary" icon={<Download />} onClick={() => { downloadZip(files.map(f => ({ path: `${slug}/${f.path}`, content: f.content })), `${slug}-${version}.zip`); toast("success", "Zip downloaded", "Built in your browser."); }}>Download zip</Button>
        </div>
        {tree.map(n => renderNode(n, 0))}
      </div>
      <div className="file-view">
        {file && <CodeBlock title={<span className="mono">{file.path}</span>} lang={languageFor(file.path)} code={file.content} lineNumbers
          actions={<IconButton size="sm" label="Download file" onClick={() => downloadText(file.content, file.path.split("/").pop()!, file.path.endsWith(".json") ? "application/json" : "text/plain")}><Download /></IconButton>} />}
      </div>
    </div>
  );
}

function HistoryView() {
  const w = useWorkspace();
  const toast = useToast();
  const [revs, setRevs] = useState<RevisionView[] | null>(null);
  const [cmp, setCmp] = useState<number[]>([]);
  const [diff, setDiff] = useState<{ a: number; b: number; d: BlueprintDiff } | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [restore, setRestore] = useState<RevisionView | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!w.projectId) return;
    Projects.revisions(w.projectId).then(r => setRevs(r.revisions)).catch(e => { toast("error", "Could not load history", e.message); setRevs([]); });
  }, [w.projectId, w.headVersion, toast]);

  const compare = async () => {
    if (cmp.length !== 2 || !w.projectId) return;
    const [a, b] = [...cmp].sort((x, y) => x - y);
    setLoadingDiff(true);
    try {
      const [ra, rb] = await Promise.all([Projects.revision(w.projectId, a), Projects.revision(w.projectId, b)]);
      setDiff({ a, b, d: diffBlueprints(ra.revision.blueprint!, rb.revision.blueprint!) });
    } catch (e: any) { toast("error", "Compare failed", e.message); }
    finally { setLoadingDiff(false); }
  };
  const doRestore = async () => {
    if (!restore || !w.projectId) return;
    setBusy(true);
    try { const r = await Projects.restore(w.projectId, restore.version); toast("success", `Restored as v${r.revision.version}`, `Content of v${restore.version} is now the head.`); setRestore(null); w.viewVersion(null); await w.onReload(); }
    catch (e: any) { toast("error", "Restore failed", e.message); }
    finally { setBusy(false); }
  };

  if (w.mode === "demo") return <EmptyState icon={<History />} title="Demos have a single version" body="Create a project from this demo to get a full revision history with compare and restore." />;
  if (!revs) return <div style={{ flex: 1, display: "grid", placeItems: "center" }}><Spinner /></div>;

  return (
    <div className="split">
      <div className="split-list">
        <div className="split-list-head">
          <div className="row-between"><span className="section-title">{revs.length} revisions</span><Button size="sm" icon={<GitCompare />} disabled={cmp.length !== 2} loading={loadingDiff} onClick={compare}>Compare {cmp.length}/2</Button></div>
          <span className="faint" style={{ fontSize: 11 }}>Revisions are immutable. Restoring creates a new version.</span>
        </div>
        <div className="timeline">
          {revs.map(r => {
            const isHead = r.version === w.headVersion;
            return (
              <div key={r.id} className={cx("rev-item", isHead && "head")}>
                <span className={cx("tl-dot", r.source === "generate" ? "vio" : r.source === "restore" ? "acc" : r.source === "repair" ? "ok" : "")} />
                <div style={{ minWidth: 0 }}>
                  <div className="row"><strong>v{r.version}</strong><Badge>{r.source}</Badge>{isHead && <Badge tone="accent">head</Badge>}</div>
                  <div className="truncate" style={{ fontSize: 12 }} title={r.summary}>{r.summary}</div>
                  <div className="faint" style={{ fontSize: 11 }} title={dateTime(r.createdAt)}>{timeAgo(r.createdAt)}{r.author ? ` · ${r.author}` : ""}{r.diff ? ` · +${r.diff.added} ~${r.diff.modified} −${r.diff.removed}` : ""}</div>
                  <div className="row" style={{ marginTop: 6, gap: 4 }}>
                    <CompilerBadge summary={r.compiler} compact />
                    <IconButton size="sm" label="View this version" onClick={() => w.viewVersion(isHead ? null : r.version)}><Eye /></IconButton>
                    {!isHead && <IconButton size="sm" label="Restore as new version" onClick={() => setRestore(r)}><RotateCcw /></IconButton>}
                  </div>
                </div>
                <input type="checkbox" aria-label={`Select v${r.version} to compare`} checked={cmp.includes(r.version)} style={{ accentColor: "var(--accent)" }}
                  onChange={() => setCmp(c => (c.includes(r.version) ? c.filter(x => x !== r.version) : [...c, r.version].slice(-2)))} />
              </div>
            );
          })}
        </div>
      </div>
      <div className="split-detail">
        {!diff ? <EmptyState icon={<GitCompare />} title="Compare two versions" body="Tick two revisions on the left and press Compare to see exactly what changed between them." /> : <>
          <div className="ws-page-head"><div><h2>v{diff.a} → v{diff.b}</h2><p>{describeDiff(diff.d)}</p></div></div>
          {diff.d.summary.total === 0 && <p className="faint">These versions have identical content.</p>}
          {(["added", "modified", "removed"] as const).map(kind => diff.d[kind].length > 0 && (
            <div key={kind} className="stack" style={{ gap: 6 }}>
              <div className="section-title">{kind} · {diff.d[kind].length}</div>
              {diff.d[kind].map(e => (
                <div key={e.id} className={cx("diff-entry", kind)}>
                  <div className="diff-entry-head"><span className="id-chip">{e.id}</span><strong className="truncate">{e.name}</strong><span className="faint">{e.collection}</span></div>
                  {e.changes?.map(c => <div key={c.field} className="diff-field"><span className="faint">{c.field}</span><div><div className="diff-before">{JSON.stringify(c.before)?.slice(0, 240)}</div><div className="diff-after">{JSON.stringify(c.after)?.slice(0, 240)}</div></div></div>)}
                </div>
              ))}
            </div>
          ))}
          {diff.d.project.length > 0 && <div className="diff-entry modified"><div className="diff-entry-head"><strong>Project brief</strong></div>{diff.d.project.map(c => <div key={c.field} className="diff-field"><span className="faint">{c.field}</span><div><div className="diff-before">{JSON.stringify(c.before)}</div><div className="diff-after">{JSON.stringify(c.after)}</div></div></div>)}</div>}
        </>}
      </div>
      <ConfirmDialog open={!!restore} onClose={() => setRestore(null)} onConfirm={doRestore} loading={busy} title={`Restore v${restore?.version}?`}
        body={<>This creates <strong>v{w.headVersion + 1}</strong> with the content of v{restore?.version}. No history is lost.</>} confirmLabel="Restore as new version" />
    </div>
  );
}
