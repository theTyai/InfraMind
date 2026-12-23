import { useWorkspace } from "../WorkspaceContext";
import { ModulesPage } from "./ModulesPage";
import { ModulePage } from "./ModulePage";
import { ClassesPage } from "./ClassesPage";
import { SequencesPage } from "./SequencesPage";
import { StatesPage } from "./StatesPage";

/** The low-level design: what each part is made of, down to one function. */
export default function LldWorkspace() {
  const { page, at, modules } = useWorkspace();
  const module = page === "modules" && modules.find(m => m.id === at);
  return (
    <div className="doc-scroll" key={`${page}/${at || ""}`}>
      {page === "modules" && (module ? <ModulePage module={module} /> : <ModulesPage />)}
      {page === "classes" && <ClassesPage />}
      {page === "sequences" && <SequencesPage />}
      {page === "states" && <StatesPage />}
    </div>
  );
}
