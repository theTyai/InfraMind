import { lazy, Suspense } from "react";
import { useWorkspace } from "../WorkspaceContext";
import { Spinner } from "../../components/ui";

const TopologyCanvas = lazy(() => import("./TopologyCanvas"));
const SchemaExplorer = lazy(() => import("./SchemaExplorer"));
const ApiExplorer = lazy(() => import("./ApiExplorer"));
const WorkflowSimulator = lazy(() => import("./WorkflowSimulator"));

/** The four design pages: system map, data, API and flows. */
export default function ArchitectureWorkspace() {
  const { archView } = useWorkspace();
  return (
    <div className="arch">
      <Suspense
        fallback={
          <div className="center-fill">
            <Spinner />
          </div>
        }
      >
        {archView === "topology" && <TopologyCanvas />}
        {archView === "database" && <SchemaExplorer />}
        {archView === "api" && <ApiExplorer />}
        {archView === "workflows" && <WorkflowSimulator />}
      </Suspense>
    </div>
  );
}
