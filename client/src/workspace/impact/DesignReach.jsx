import { useState } from "react";
import { FileWarning } from "lucide-react";
import { DOCUMENT_GROUPS } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { DocLink } from "../DocumentLinks";
import { Badge } from "../../components/ui";
import { LAYER_ONE, LayerIcon } from "../../components/diagram/LayerIcon";
import { plural } from "../../lib/format";

const TONE = { added: "success", changed: "info", removed: "error" };
const WORD = { added: "New", changed: "Changes", check: "Look again", removed: "Goes away" };
const RANK = { removed: 0, changed: 1, added: 2, check: 3 };
const byChange = (a, b) => RANK[a.change] - RANK[b.change];

/** What a change means for the modules and the design documents. */
export function DesignReach({ design }) {
  const { graph, go } = useWorkspace();
  const [all, setAll] = useState(false);
  const { modules, documents, outdated } = design;
  if (!modules.length && !documents.length) return null;
  const files = [...modules].sort(byChange);
  const shown = all ? files : files.slice(0, 8);
  return (
    <section className="stack design-reach" aria-label="Design documents">
      <h3>What it does to the design documents</h3>
      {outdated.length > 0 && (
        <div className="alert alert-warning">
          <FileWarning />
          <span>
            The written detail of {outdated.map(o => o.name || o.title).join(", ")} was made for the old design. It will be marked out of date until someone reviews it or has it written again.
          </span>
        </div>
      )}
      {files.length > 0 && (
        <div className="doc-table">
          <table>
            <thead>
              <tr>
                <th>Module</th>
                <th>File</th>
                <th>What happens</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(m => (
                <tr key={m.id}>
                  <td>
                    <button className="trace-name" disabled={!graph.index.has(m.id)} onClick={() => go("lld", "modules", { at: m.id })} title={LAYER_ONE[m.layer]}>
                      <LayerIcon layer={m.layer} /> {m.name}
                    </button>
                  </td>
                  <td>
                    <code>{m.file}</code>
                  </td>
                  <td>
                    <Badge tone={TONE[m.change]}>{WORD[m.change]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {files.length > 8 && (
        <button className="link-btn" onClick={() => setAll(a => !a)}>
          {all ? "Show fewer" : `Show all ${files.length} modules`}
        </button>
      )}
      {documents.length > 0 && (
        <>
          <p className="muted">{plural(documents.length, "document")} would read differently or need another look. They follow the blueprint, so they update when you save.</p>
          <div className="reach">
            {DOCUMENT_GROUPS.filter(g => documents.some(d => d.group === g.id)).map(g => (
              <details key={g.id} className="insp-docs">
                <summary>
                  {g.label} <span className="count">{documents.filter(d => d.group === g.id).length}</span>
                </summary>
                {documents
                  .filter(d => d.group === g.id)
                  .sort(byChange)
                  .map(d =>
                    d.change === "added" ? (
                      <p key={d.id} className="doc-new">
                        {d.title} <Badge tone="success">New</Badge>
                      </p>
                    ) : (
                      <DocLink key={d.id} doc={d} note={<Badge tone={TONE[d.change]}>{WORD[d.change]}</Badge>} />
                    )
                  )}
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
