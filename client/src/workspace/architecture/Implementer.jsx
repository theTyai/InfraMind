import { useMemo } from "react";
import { traceOf } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "../code/CodeContext";
import { FileLink } from "../documents/InCode";

/** The function that does the work of a request. */
export function Implementer({ ep }) {
  const { blueprint: bp } = useWorkspace();
  const { impl } = useCode();
  const service = useMemo(() => {
    const files = traceOf(bp, impl, ep.id).files;
    return files.find(f => f.kind === "service" && f.functions.length) || files.find(f => f.kind === "controller" && f.functions.length);
  }, [bp, impl, ep.id]);
  if (!service) return null;
  return (
    <p className="implementer">
      Done by <FileLink path={service.path} fn={service.functions[0].name} kind={service.kind} />
    </p>
  );
}
