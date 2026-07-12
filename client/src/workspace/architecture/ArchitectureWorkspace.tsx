import { lazy, Suspense } from "react";
import { Network, Database, Braces, Workflow } from "lucide-react";
import { useWorkspace, type ArchView } from "../WorkspaceContext";
import { Tabs, Spinner } from "../../components/ui";

const TopologyCanvas = lazy(() => import("./TopologyCanvas"));
const SchemaExplorer = lazy(() => import("./SchemaExplorer"));
const ApiExplorer = lazy(() => import("./ApiExplorer"));
const WorkflowSimulator = lazy(() => import("./WorkflowSimulator"));

export default function ArchitectureWorkspace() {
  const { archView, go, blueprint: bp } = useWorkspace();
  return (
    <>
      <div className="ws-subnav">
        <Tabs<ArchView> value={archView} onChange={v => go("architecture", v)} tabs={[
          { id: "topology", label: "Topology", icon: <Network />, count: bp.components.length },
          { id: "database", label: "Database", icon: <Database />, count: bp.collections.length },
          { id: "api", label: "API", icon: <Braces />, count: bp.endpoints.length },
          { id: "workflows", label: "Workflows", icon: <Workflow />, count: bp.workflows.length }
        ]} />
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Suspense fallback={<div style={{ flex: 1, display: "grid", placeItems: "center" }}><Spinner /></div>}>
          {archView === "topology" && <TopologyCanvas />}
          {archView === "database" && <SchemaExplorer />}
          {archView === "api" && <ApiExplorer />}
          {archView === "workflows" && <WorkflowSimulator />}
        </Suspense>
      </div>
    </>
  );
}
