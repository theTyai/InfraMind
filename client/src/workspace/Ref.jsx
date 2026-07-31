import {
  Boxes,
  Braces,
  Database,
  FlaskConical,
  Lightbulb,
  ListChecks,
  Share2,
  Users,
  Workflow,
  TriangleAlert,
  Flag,
  HelpCircle
} from "lucide-react";
import { useWorkspace } from "./WorkspaceContext";
import { KindIcon } from "../components/common";
import { MethodBadge } from "../components/ui";

/** What each kind of item is called in the interface. */
export const ITEM_LABEL = {
  requirements: { one: "Requirement", many: "Requirements", icon: ListChecks },
  actors: { one: "Person or role", many: "People and roles", icon: Users },
  components: { one: "Part", many: "Parts", icon: Boxes },
  connections: { one: "Connection", many: "Connections", icon: Share2 },
  collections: { one: "Data collection", many: "Data", icon: Database },
  endpoints: { one: "API endpoint", many: "API endpoints", icon: Braces },
  workflows: { one: "Flow", many: "Flows", icon: Workflow },
  tests: { one: "Test", many: "Tests", icon: FlaskConical },
  decisions: { one: "Decision", many: "Decisions", icon: Lightbulb },
  assumptions: { one: "Assumption", many: "Assumptions", icon: HelpCircle },
  risks: { one: "Risk", many: "Risks", icon: TriangleAlert },
  roadmap: { one: "Milestone", many: "Roadmap", icon: Flag }
};

/** A link to another item, by name. The ID stays in the tooltip. */
export function Ref({ id, navigate, quiet, note }) {
  const { graph, select } = useWorkspace();
  const n = graph.index.get(id);
  if (!n)
    return (
      <span className="ref missing" title="This item does not exist">
        {id}
      </span>
    );
  const Icon = ITEM_LABEL[n.collection].icon;
  return (
    <button className="ref" title={id} onClick={() => select(id, { navigate, quiet })}>
      {n.collection === "components" ? (
        <KindIcon kind={n.artifact.kind} size={15} />
      ) : n.collection === "endpoints" ? (
        <MethodBadge method={n.artifact.method} />
      ) : (
        <Icon className="ref-icon" />
      )}
      <span className="truncate">{n.collection === "endpoints" ? n.artifact.path : n.name}</span>
      {note && <span className="ref-note">{note}</span>}
    </button>
  );
}
