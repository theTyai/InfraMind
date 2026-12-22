import { useEffect, useMemo, useState } from "react";
import {
  History,
  Folder,
  FolderOpen,
  FileCode2,
  FileJson,
  FileText,
  Download,
  Eye,
  RotateCcw,
  GitCompare,
  ChevronRight
} from "lucide-react";
import {
  toOpenApi,
  toMongooseModel,
  toMermaidTopology,
  toMermaidER,
  toMermaidState,
  toWorkflowDefinitions,
  toScaffold,
  diffBlueprints,
  redactSecrets
} from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { ITEM_LABEL } from "../Ref";
import { Badge, Button, CodeBlock, ConfirmDialog, EmptyState, IconButton, Spinner } from "../../components/ui";
import { CompilerBadge } from "../../components/common";
import { Projects } from "../../lib/api";
import { downloadText, downloadZip, fileSlug } from "../../lib/download";
import { languageFor } from "../../lib/highlight";
import { cx, dateTime, plural, summariseDiff, timeAgo } from "../../lib/format";
import { useToast } from "../../context/AppContext";

export function buildFiles(bp) {
  const files = [
    { path: "openapi.json", content: JSON.stringify(toOpenApi(bp), null, 2) },
    { path: "blueprint.json", content: JSON.stringify(bp, null, 2) },
    { path: "diagrams/topology.mmd", content: toMermaidTopology(bp) },
    { path: "diagrams/er.mmd", content: toMermaidER(bp) },
    ...bp.workflows.map(wf => ({ path: `diagrams/workflows/${wf.id.toLowerCase()}.mmd`, content: toMermaidState(wf) })),
    { path: "workflows/definitions.json", content: JSON.stringify(toWorkflowDefinitions(bp), null, 2) },
    ...bp.collections.map(c => ({ path: `schemas/${c.name}.js`, content: toMongooseModel(c, bp) })),
    ...toScaffold(bp).map(f => ({ path: `scaffold/${f.path}`, content: f.content }))
  ];
  // Files get shared, so a password or key pasted into a description must not travel with them.
  return files.map(f => ({ ...f, content: redactSecrets(f.content) }));
}

function toTree(files) {
  const root = { name: "", path: "", children: [] };
  for (const f of files) {
    const parts = f.path.split("/");
    let node = root;
    parts.forEach((p, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) node.children.push({ name: p, path });
      else {
        let next = node.children.find(c => c.name === p && c.children);
        if (!next) {
          next = { name: p, path, children: [] };
          node.children.push(next);
        }
        node = next;
      }
    });
  }
  const sort = n =>
    n
      .sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name))
      .map(x => (x.children ? { ...x, children: sort(x.children) } : x));
  return sort(root.children);
}

export default function BuildWorkspace() {
  const { buildView } = useWorkspace();
  return buildView === "versions" ? <HistoryView /> : <Exports />;
}

function Exports() {
  const { blueprint: bp, viewingVersion, headVersion, mode } = useWorkspace();
  const toast = useToast();
  const files = useMemo(() => buildFiles(bp), [bp]);
  const tree = useMemo(() => toTree(files), [files]);
  const [current, setCurrent] = useState("openapi.json");
  const [open, setOpen] = useState(new Set(["schemas", "diagrams", "scaffold"]));
  const file = files.find(f => f.path === current) || files[0];
  const slug = fileSlug(bp.project.name);
  const version = mode === "demo" ? "example" : `v${viewingVersion ?? headVersion}`;

  const renderNode = (n, depth) =>
    n.children ? (
      <div key={n.path}>
        <button
          className="ft-row"
          style={{ paddingLeft: 6 + depth * 14 }}
          onClick={() =>
            setOpen(s => {
              const x = new Set(s);
              x.has(n.path) ? x.delete(n.path) : x.add(n.path);
              return x;
            })
          }
          aria-expanded={open.has(n.path)}
        >
          <ChevronRight
            style={{ transform: open.has(n.path) ? "rotate(90deg)" : undefined, transition: "transform var(--t-fast)", width: 12 }}
          />
          {open.has(n.path) ? <FolderOpen /> : <Folder />}
          <span className="truncate">{n.name}</span>
        </button>
        {open.has(n.path) && n.children.map(c => renderNode(c, depth + 1))}
      </div>
    ) : (
      <button
        key={n.path}
        className={cx("ft-row", current === n.path && "active")}
        style={{ paddingLeft: 20 + depth * 14 }}
        onClick={() => setCurrent(n.path)}
      >
        {n.name.endsWith(".json") ? <FileJson /> : /\.(m?js|ts)$/.test(n.name) ? <FileCode2 /> : <FileText />}
        <span className="truncate">{n.name}</span>
      </button>
    );

  return (
    <div className="build">
      <div className="file-tree">
        <div className="row-between" style={{ padding: "4px 6px 8px" }}>
          <span className="muted">{files.length} files</span>
          <Button
            variant="primary"
            icon={<Download />}
            onClick={() => {
              downloadZip(
                files.map(f => ({ path: `${slug}/${f.path}`, content: f.content })),
                `${slug}-${version}.zip`
              );
              toast("success", "Files downloaded");
            }}
          >
            Download all
          </Button>
        </div>
        {tree.map(n => renderNode(n, 0))}
      </div>
      <div className="file-view">
        {file && (
          <CodeBlock
            title={<span className="mono">{file.path}</span>}
            lang={languageFor(file.path)}
            code={file.content}
            lineNumbers
            actions={
              <IconButton
                size="sm"
                label="Download file"
                onClick={() =>
                  downloadText(file.content, file.path.split("/").pop(), file.path.endsWith(".json") ? "application/json" : "text/plain")
                }
              >
                <Download />
              </IconButton>
            }
          />
        )}
      </div>
    </div>
  );
}

function HistoryView() {
  const w = useWorkspace();
  const toast = useToast();
  const [revs, setRevs] = useState(null);
  const [cmp, setCmp] = useState([]);
  const [diff, setDiff] = useState(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [restore, setRestore] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!w.projectId) return;
    Projects.revisions(w.projectId)
      .then(r => setRevs(r.revisions))
      .catch(e => {
        toast("error", "Could not load history", e.message);
        setRevs([]);
      });
  }, [w.projectId, w.headVersion, toast]);

  const compare = async () => {
    if (cmp.length !== 2 || !w.projectId) return;
    const [a, b] = [...cmp].sort((x, y) => x - y);
    setLoadingDiff(true);
    try {
      const [ra, rb] = await Promise.all([Projects.revision(w.projectId, a), Projects.revision(w.projectId, b)]);
      setDiff({ a, b, d: diffBlueprints(ra.revision.blueprint, rb.revision.blueprint) });
    } catch (e) {
      toast("error", "Compare failed", e.message);
    } finally {
      setLoadingDiff(false);
    }
  };
  const doRestore = async () => {
    if (!restore || !w.projectId) return;
    setBusy(true);
    try {
      const r = await Projects.restore(w.projectId, restore.version);
      toast("success", `Version ${restore.version} is back`, `Saved as version ${r.revision.version}.`);
      setRestore(null);
      w.viewVersion(null);
      await w.onReload();
    } catch (e) {
      toast("error", "Could not bring it back", e.message);
    } finally {
      setBusy(false);
    }
  };

  if (w.mode === "demo")
    return (
      <EmptyState
        icon={<History />}
        title="Examples have one version"
        body="Copy it to your projects, and every change you save becomes a version you can compare or bring back."
      />
    );
  if (!revs)
    return (
      <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
        <Spinner />
      </div>
    );

  return (
    <div className="split">
      <div className="split-list">
        <div className="split-list-head">
          <div className="row-between">
            <span className="section-title">{plural(revs.length, "version")}</span>
            <Button size="sm" icon={<GitCompare />} disabled={cmp.length !== 2} loading={loadingDiff} onClick={compare}>
              Compare
            </Button>
          </div>
          <span className="muted">Tick two versions to compare them. Bringing one back never deletes the others.</span>
        </div>
        <div className="timeline">
          {revs.map(r => {
            const isHead = r.version === w.headVersion;
            return (
              <div key={r.id} className={cx("rev-item", isHead && "head")}>
                <span
                  className={cx(
                    "tl-dot",
                    r.source === "generate" ? "vio" : r.source === "restore" ? "acc" : r.source === "repair" ? "ok" : ""
                  )}
                />
                <div style={{ minWidth: 0 }}>
                  <div className="row">
                    <strong>Version {r.version}</strong>
                                        {isHead && <Badge tone="accent">Current</Badge>}
                  </div>
                  <div className="truncate" title={r.summary}>
                    {r.summary}
                  </div>
                  <div className="muted" title={dateTime(r.createdAt)}>
                    {timeAgo(r.createdAt)}
                    {r.author ? ` by ${r.author}` : ""}
                  </div>
                  <div className="row wrap" style={{ marginTop: 8 }}>
                    <CompilerBadge summary={r.compiler} compact />
                    {!isHead && (
                      <>
                        <Button size="sm" icon={<Eye />} onClick={() => w.viewVersion(r.version)}>
                          Look at it
                        </Button>
                        <Button size="sm" icon={<RotateCcw />} onClick={() => setRestore(r)}>
                          Bring back
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  aria-label={`Compare version ${r.version}`}
                  checked={cmp.includes(r.version)}
                                    onChange={() => setCmp(c => (c.includes(r.version) ? c.filter(x => x !== r.version) : [...c, r.version].slice(-2)))}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="split-detail">
        {!diff ? (
          <EmptyState
            icon={<GitCompare />}
            title="Compare two versions"
            body="Tick two on the left and press Compare to see exactly what changed."
          />
        ) : (
          <>
            <div className="ws-page-head">
              <div>
                <h2>
                  From version {diff.a} to version {diff.b}
                </h2>
                <p>{summariseDiff(diff.d.summary)}</p>
              </div>
            </div>
            {diff.d.summary.total === 0 && <p className="faint">These versions have identical content.</p>}
            {["added", "modified", "removed"].map(
              kind =>
                diff.d[kind].length > 0 && (
                  <div key={kind} className="stack" style={{ gap: 6 }}>
                    <div className="section-title">
                      {kind === "modified" ? "Edited" : kind === "added" ? "Added" : "Removed"}: {diff.d[kind].length}
                    </div>
                    {diff.d[kind].map(e => (
                      <div key={e.id} className={cx("diff-entry", kind)}>
                        <div className="diff-entry-head">
                                                    <strong className="truncate">{e.name}</strong>
                          <span className="muted">{ITEM_LABEL[e.collection]?.one}</span>
                        </div>
                        {e.changes?.map(c => (
                          <div key={c.field} className="diff-field">
                            <span className="faint">{c.field}</span>
                            <div>
                              <div className="diff-before">{JSON.stringify(c.before)?.slice(0, 240)}</div>
                              <div className="diff-after">{JSON.stringify(c.after)?.slice(0, 240)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )
            )}
            {diff.d.project.length > 0 && (
              <div className="diff-entry modified">
                <div className="diff-entry-head">
                  <strong>Project summary</strong>
                </div>
                {diff.d.project.map(c => (
                  <div key={c.field} className="diff-field">
                    <span className="faint">{c.field}</span>
                    <div>
                      <div className="diff-before">{JSON.stringify(c.before)}</div>
                      <div className="diff-after">{JSON.stringify(c.after)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={!!restore}
        onClose={() => setRestore(null)}
        onConfirm={doRestore}
        loading={busy}
        title={`Bring back version ${restore?.version}?`}
        body={
          <>
            It is saved as version {w.headVersion + 1}. Nothing in your history is lost.
          </>
        }
        confirmLabel="Bring it back"
      />
    </div>
  );
}
