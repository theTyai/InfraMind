import { Download, FolderDown, PencilLine } from "lucide-react";
import { projectFiles } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { FilesView } from "./FilesView";
import { TraceView } from "./TraceView";
import { CoverageView } from "./CoverageView";
import { ChecksView } from "./ChecksView";
import { ChangesView } from "./ChangesView";
import { DecisionsView } from "./DecisionsView";
import { Button, Dropdown, Tabs } from "../../components/ui";
import { useToast } from "../../context/AppContext";
import { downloadZip, fileSlug } from "../../lib/download";
import { plural } from "../../lib/format";

const VIEWS = [
  { id: "files", label: "Files" },
  { id: "trace", label: "Design to test" },
  { id: "coverage", label: "Coverage" },
  { id: "checks", label: "Checks" },
  { id: "decisions", label: "For you to decide" },
  { id: "changes", label: "Since a version" }
];

/** The code of the project, and how every piece of it leads back to the design. */
export default function CodeWorkspace() {
  const { sub, go, blueprint: bp, mode, headVersion, viewingVersion } = useWorkspace();
  const { files, impl, edits } = useCode();
  const toast = useToast();
  const view = VIEWS.some(v => v.id === sub) ? sub : "files";
  const slug = fileSlug(bp.project.name);
  const version = mode === "demo" ? null : (viewingVersion ?? headVersion);
  const save = (list, name) => {
    downloadZip(
      list.map(f => ({ path: `${slug}/${f.path}`, content: f.content })),
      `${name}.zip`
    );
    toast("success", `Downloaded ${plural(list.length, "file")}`);
  };
  const behind = files.filter(f => f.state === "behind").length;
  const counts = { files: files.length, decisions: impl.decisions.length || undefined };
  return (
    <div className="codebase">
      <header className="codebase-bar">
        <Tabs label="Views of the code" value={view} onChange={id => go("code", id)} tabs={VIEWS.map(v => ({ ...v, count: counts[v.id] }))} />
        <span className="grow" />
        {behind > 0 && (
          <button className="link-btn warn" onClick={() => go("code", "files", { at: files.find(f => f.state === "behind").path })}>
            {plural(behind, "file")} out of step
          </button>
        )}
        <Dropdown
          align="end"
          items={[
            { label: `Whole project (${files.length} files)`, icon: <FolderDown />, onSelect: () => save(projectFiles(impl, files, version), `${slug}${version ? `-v${version}` : ""}`) },
            { label: `Only what you changed (${edits.length})`, icon: <PencilLine />, disabled: !edits.length, onSelect: () => save(edits, `${slug}-changes`) }
          ]}
          trigger={p => (
            <Button size="sm" variant="primary" icon={<Download />} {...p}>
              Download
            </Button>
          )}
        />
      </header>
      <div className="codebase-view" key={view}>
        {view === "files" && <FilesView />}
        {view === "trace" && <TraceView />}
        {view === "coverage" && <CoverageView />}
        {view === "checks" && <ChecksView />}
        {view === "decisions" && <DecisionsView />}
        {view === "changes" && <ChangesView />}
      </div>
    </div>
  );
}
