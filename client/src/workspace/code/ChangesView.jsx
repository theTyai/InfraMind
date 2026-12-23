import { useEffect, useMemo, useState } from "react";
import { Download, History } from "lucide-react";
import { buildImplementation, compareImplementations } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { CodeChanges } from "./CodeChanges";
import { Button, EmptyState, Spinner } from "../../components/ui";
import { Projects } from "../../lib/api";
import { useToast } from "../../context/AppContext";
import { downloadZip, fileSlug } from "../../lib/download";
import { plural, timeAgo } from "../../lib/format";

/** What to copy into a project folder that was downloaded at an earlier version. */
export function ChangesView() {
  const { mode, projectId, headVersion, viewingVersion, blueprint: bp } = useWorkspace();
  const { impl, byPath } = useCode();
  const toast = useToast();
  const now = viewingVersion ?? headVersion;
  const [revs, setRevs] = useState(null);
  const [from, setFrom] = useState(null);
  const [old, setOld] = useState(null);
  useEffect(() => {
    if (mode !== "project") return;
    let live = true;
    Projects.revisions(projectId)
      .then(({ revisions }) => {
        if (!live) return;
        const list = revisions.filter(r => r.version < now);
        setRevs(list);
        setFrom(list[0]?.version ?? null);
      })
      .catch(e => live && (setRevs([]), toast("error", "Could not load the versions", e.message)));
    return () => {
      live = false;
    };
  }, [mode, projectId, now, toast]);
  useEffect(() => {
    if (!from) return;
    let live = true;
    setOld(null);
    Projects.revision(projectId, from)
      .then(r => live && setOld(buildImplementation(r.revision.blueprint)))
      .catch(e => live && toast("error", "Could not load that version", e.message));
    return () => {
      live = false;
    };
  }, [from, projectId, toast]);
  const diff = useMemo(() => old && compareImplementations(old, impl), [old, impl]);
  if (mode === "demo") return <EmptyState icon={<History />} title="Examples have one version" body="In your own project you see here which files a new version changed, and you can download only those." />;
  if (!revs)
    return (
      <div className="center-fill">
        <Spinner />
      </div>
    );
  if (!revs.length) return <EmptyState icon={<History />} title="This is the first version" body="After you accept a change, you see here which files it changed, and you can download only those." />;
  const slug = fileSlug(bp.project.name);
  const files = diff?.files.filter(f => f.change !== "removed") || [];
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>What changed in the code</h2>
          <p>If you downloaded the project at an earlier version, these are the files to bring over. Files you changed here are included as you left them.</p>
        </div>
        <select className="select" value={from ?? ""} onChange={e => setFrom(Number(e.target.value))} aria-label="Compare with">
          {revs.map(r => (
            <option key={r.version} value={r.version}>
              Since version {r.version}, {timeAgo(r.createdAt)}
            </option>
          ))}
        </select>
        <Button
          icon={<Download />}
          disabled={!files.length}
          onClick={() => {
            downloadZip(
              files.map(f => ({ path: `${slug}/${f.path}`, content: byPath.get(f.path).content })),
              `${slug}-v${from}-to-v${now}.zip`
            );
            toast("success", `Downloaded ${plural(files.length, "file")}`);
          }}
        >
          Download these
        </Button>
      </header>
      {!diff ? <Spinner /> : <CodeChanges diff={diff} before={old} after={impl} />}
    </article>
  );
}
