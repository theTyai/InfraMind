import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { applyEdits, buildImplementation, recordedRun, standingOf } from "@systemwright/engine";
import { RECORDED } from "@systemwright/engine/demos";
import { useWorkspace } from "../WorkspaceContext";
import { Projects } from "../../lib/api";

const CodeCtx = createContext(null);
/** The implementation: generated files with your changes over them, and what may be said about each. */
export const useCode = () => useContext(CodeCtx);

const NOTHING = [];
export function CodeProvider({ children }) {
  const { blueprint, mode, projectId, viewingVersion, headVersion } = useWorkspace();
  const old = viewingVersion != null;
  const [kept, setKept] = useState({ edits: NOTHING, run: null, loading: mode === "project", error: null });
  const load = useCallback(async () => {
    if (mode !== "project") return;
    try {
      const { edits, run } = await Projects.code(projectId);
      setKept({ edits, run, loading: false, error: null });
    } catch (e) {
      setKept(k => ({ ...k, loading: false, error: e.message }));
    }
  }, [mode, projectId]);
  useEffect(() => {
    load();
  }, [load]);

  const impl = useMemo(() => buildImplementation(blueprint), [blueprint]);
  // An old version is shown as it was generated. Your changes belong to the current one.
  const edits = old ? NOTHING : kept.edits;
  const files = useMemo(() => applyEdits(impl, edits), [impl, edits]);
  // Without a run of your own, the one Systemwright made of exactly this code still counts.
  const ours = useMemo(() => Object.values(RECORDED).map(r => recordedRun(impl, r)).find(Boolean) || null, [impl]);
  const run = kept.run || ours;
  const standing = useMemo(() => standingOf(impl, files, run), [impl, files, run]);
  const byPath = useMemo(() => new Map(files.map(f => [f.path, f])), [files]);

  const put = edit => setKept(k => ({ ...k, edits: edit ? [...k.edits.filter(e => e.path !== edit.path), edit] : k.edits }));
  const save = async (path, content) => {
    const seen = kept.edits.find(e => e.path === path)?.hash ?? null;
    const { edit } = await Projects.saveFile(projectId, { path, content, version: headVersion, seen });
    if (edit) put(edit);
    else setKept(k => ({ ...k, edits: k.edits.filter(e => e.path !== path) }));
    return edit;
  };
  const drop = async path => {
    await Projects.dropFile(projectId, path);
    setKept(k => ({ ...k, edits: k.edits.filter(e => e.path !== path) }));
  };
  const saveRun = async record => {
    const { run: saved } = await Projects.saveRun(projectId, record);
    setKept(k => ({ ...k, run: saved }));
    return saved;
  };
  const dropRun = async () => {
    await Projects.dropRun(projectId);
    setKept(k => ({ ...k, run: null }));
  };
  const why = mode === "demo" ? "Copy this example to your projects to change its code." : old ? "Go to the current version to change its code." : kept.error ? `Your changes could not be loaded: ${kept.error}` : null;
  const value = { impl, files, byPath, standing, run, ownRun: Boolean(kept.run), edits, loading: kept.loading, error: kept.error, canEdit: !why && !kept.loading, why, save, drop, saveRun, dropRun, reload: load };
  return <CodeCtx.Provider value={value}>{children}</CodeCtx.Provider>;
}
