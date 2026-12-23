import { Check, X } from "lucide-react";
import { cx } from "../lib/format";

/** The nine stages of a generation in everyday words: a short name, and what is going on while it runs. */
export const STAGE_WORDS = {
  requirements: ["Read your idea", "Reading your idea and listing what it needs"],
  domains: ["Find the topics", "Sorting the needs into topics"],
  components: ["Choose the parts", "Choosing the parts and connecting them"],
  database: ["Shape the data", "Deciding what gets stored"],
  api: ["Write the API", "Writing the requests each part answers"],
  architecture: ["Map the flows", "Working out each flow, step by step"],
  design: ["Write the detail", "Writing the steps and failure handling inside the main services"],
  validation: ["Check it all", "Checking that everything fits together"],
  compile: ["Save it", "Saving the first version"]
};

/** The stages as points on one line. The line is lit as far as the work has really come. */
export function StageRack({ stages }) {
  return (
    <ol className="rack" aria-label="Stages">
      {stages.map(s => (
        <li key={s.id} className={s.status} aria-current={s.status === "active" ? "step" : undefined}>
          <span className="rack-lamp" aria-hidden>
            {s.status === "completed" && <Check />}
            {s.status === "failed" && <X />}
          </span>
          <span className={cx("rack-name")}>{STAGE_WORDS[s.id]?.[0] || s.label}</span>
        </li>
      ))}
    </ol>
  );
}
