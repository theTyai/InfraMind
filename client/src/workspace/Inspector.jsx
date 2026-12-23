import { useMemo } from "react";
import { X, AlertTriangle, XCircle, Info, KeyRound, Link2, Lock, Repeat, Gauge, GitCompare } from "lucide-react";
import { itemStanding, neighbourhood } from "@systemwright/engine";
import { useWorkspace } from "./WorkspaceContext";
import { Ref, ITEM_LABEL } from "./Ref";
import { Links, Source } from "./design/parts";
import { KIND_LABEL } from "../components/common";
import { LayerIcon, LAYER_ONE } from "../components/diagram/LayerIcon";
import { TechIcon } from "../components/diagram/TechIcon";
import { DocumentLinks } from "./DocumentLinks";
import { InCode } from "./documents/InCode";
import { Badge, Button, IconButton, MethodBadge } from "../components/ui";
import { plainMessage } from "../lib/format";

const Link = ({ id }) => <Ref id={id} navigate />;

/** Details of the selected item. Only rendered while something is selected. */
export function Inspector() {
  const { selection, setDetailsOpen, graph, report, go } = useWorkspace();
  const node = selection ? graph.index.get(selection) : null;
  const nb = useMemo(() => (selection && node ? neighbourhood(graph, selection) : null), [graph, selection, node]);
  const findings = useMemo(() => report.findings.filter(f => f.artifactId === selection), [report, selection]);
  if (!node || !nb) return null;
  const standing = itemStanding(report, selection, node.collection);
  const a = node.artifact;
  const uses = [...new Set(nb.outgoing.map(x => x.id))],
    usedBy = [...new Set(nb.incoming.map(x => x.id))];
  const indirect = nb.transitiveDependents.filter(id => !usedBy.includes(id));
  return (
    <div className="inspector">
      <div className="insp-head">
        <div className="grow">
          <div className="insp-kind">
            {node.collection === "components" && <TechIcon technology={a.technology} kind={a.kind} size={15} />}
            {node.collection === "modules" && <LayerIcon layer={a.layer} />}
            {node.collection === "components" ? KIND_LABEL[a.kind] : node.collection === "modules" ? `Module, ${LAYER_ONE[a.layer]}` : ITEM_LABEL[node.collection].one}
          </div>
          <h3 className={["endpoints", "modules"].includes(node.collection) ? "mono" : undefined}>
            {node.collection === "endpoints" && <MethodBadge method={a.method} />}
            <span>{node.collection === "endpoints" ? a.path : node.name}</span>
          </h3>
        </div>
        <IconButton label="Close details" onClick={() => setDetailsOpen(false)}>
          <X />
        </IconButton>
      </div>
      <div className="inspector-body">
        <p className={`standing ${standing}`}>{STANDING[standing]}</p>
        {findings.map(f => (
          <button key={f.id} className={`insp-finding sev-${f.severity}`} onClick={() => go("validate")}>
            {f.severity === "error" ? <XCircle /> : f.severity === "warning" ? <AlertTriangle /> : <Info />}
            <span>
              {plainMessage(f.message)}
              {f.repair && <span className="muted"> A fix is ready.</span>}
            </span>
          </button>
        ))}

        {node.collection === "components" && <ComponentDetails c={a} />}
        {node.collection === "modules" && <ModuleDetails m={a} Link={Link} />}
        {node.collection === "connections" && <ConnectionDetails c={a} Link={Link} />}
        {node.collection === "collections" && <CollectionDetails c={a} Link={Link} />}
        {node.collection === "endpoints" && <EndpointDetails e={a} Link={Link} />}
        {node.collection === "workflows" && <WorkflowDetails w={a} />}
        {node.collection === "requirements" && <RequirementDetails r={a} />}
        {node.collection === "actors" && <ActorDetails a={a} />}
        {node.collection === "tests" && <TestDetails t={a} Link={Link} />}
        {node.collection === "decisions" && <DecisionDetails d={a} />}
        {["assumptions", "risks", "roadmap"].includes(node.collection) && <pre className="insp-pre">{JSON.stringify(a, null, 2)}</pre>}

        {uses.length > 0 && (
          <Section title="It relies on">
            <Links ids={uses} most={8} navigate />
          </Section>
        )}
        <Section title={usedBy.length ? `Relies on it (${usedBy.length})` : "Relies on it"}>
          {usedBy.length === 0 ? <p className="muted">Nothing. You can change it without affecting anything else.</p> : <Links ids={usedBy} most={8} navigate />}
          {indirect.length > 0 && (
            <p className="muted">
              {indirect.length} more {indirect.length === 1 ? "item is" : "items are"} affected indirectly.
            </p>
          )}
        </Section>
        <DocumentLinks id={selection} />
        {!["actors", "assumptions", "risks", "roadmap"].includes(node.collection) && <InCode id={selection} most={5} />}
      </div>
      <div className="insp-foot">
        <Button block icon={<GitCompare />} onClick={() => go("impact")}>
          See what changing this affects
        </Button>
      </div>
    </div>
  );
}

const STANDING = {
  checked: "Checked. The rules found no problem here.",
  review: "Needs a look. The rules found something here.",
  advice: "Advice. No rule can check this, so judge it yourself."
};

function Section({ title, children }) {
  return (
    <section className="insp-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}
function KV({ k, v }) {
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function ComponentDetails({ c }) {
  return (
    <>
      <p className="insp-desc">{c.description}</p>
      {c.technology && <KV k="Built with" v={c.technology} />}
      {c.responsibilities.length > 0 && (
        <Section title="What it does">
          <ul className="insp-list">
            {c.responsibilities.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
function ModuleDetails({ m }) {
  const { go } = useWorkspace();
  return (
    <>
      <p className="insp-desc">{m.responsibility}</p>
      <KV k="File" v={<code>{m.file}</code>} />
      <KV k="Origin" v={<Source of={m.source} />} />
      {m.outdated.length > 0 && <KV k="Written detail" v={<Badge tone="warning">Older than the design</Badge>} />}
      {m.methods.length > 0 && (
        <Section title={`Functions (${m.methods.length})`}>
          <ul className="insp-functions">
            {m.methods.map(x => (
              <li key={x.name}>
                <code>
                  <b>{x.name}</b>({x.params.join(", ")})
                </code>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Button size="sm" onClick={() => go("lld", "modules", { at: m.id })}>
        Open module
      </Button>
    </>
  );
}
function ConnectionDetails({ c, Link }) {
  return (
    <Section title="Connection">
      <KV k="From" v={<Link id={c.from} />} />
      <KV k="To" v={<Link id={c.to} />} />
      <KV k="Kind" v={<Badge>{c.kind}</Badge>} />
      <KV k="Label" v={c.label || "Not set"} />
    </Section>
  );
}
function CollectionDetails({ c, Link }) {
  return (
    <>
      <p className="insp-desc">{c.description}</p>
      <Section title={`${c.fields.length} fields`}>
        <div className="field-list">
          {c.fields.map(f => (
            <div key={f.name} className="field-row">
              <span className="mono">
                {f.name}
                {f.required ? "" : "?"}
              </span>
              <span className="mono faint truncate" title={f.type}>
                {f.type}
              </span>
              <span className="row">
                {f.primary && (
                  <Badge tone="warning" square title="Primary key">
                    <KeyRound />
                    PK
                  </Badge>
                )}
                {f.ref && (
                  <Badge tone="accent" square title={`References ${f.ref}`}>
                    <Link2 />
                    FK
                  </Badge>
                )}
                {f.unique && (
                  <Badge tone="violet" square>
                    UQ
                  </Badge>
                )}
                {f.index && !f.unique && <Badge square>IX</Badge>}
              </span>
            </div>
          ))}
        </div>
      </Section>
      {c.fields.some(f => f.ref) && (
        <Section title="References">
          {c.fields
            .filter(f => f.ref)
            .map(f => (
              <KV key={f.name} k={f.name} v={<Link id={f.ref} />} />
            ))}
        </Section>
      )}
      {c.indexes.length > 0 && (
        <Section title="Compound indexes">
          {c.indexes.map((ix, i) => (
            <div key={i} className="mono index-line">
              {`{ ${ix.fields.map(f => `${f}: 1`).join(", ")} }`}
              {ix.unique && (
                <Badge tone="violet" square>
                  unique
                </Badge>
              )}
            </div>
          ))}
        </Section>
      )}
    </>
  );
}
function EndpointDetails({ e, Link }) {
  return (
    <>
      <p className="insp-desc">
        {e.summary}
        {e.description && e.description !== e.summary ? ` ${e.description}` : ""}
      </p>
      <Section title="Contract">
        <KV
          k="Auth"
          v={
            <Badge tone={e.auth === "public" ? "warning" : e.auth === "admin" ? "violet" : undefined}>
              <Lock />
              {e.auth}
            </Badge>
          }
        />
        <KV k="Served by" v={e.component ? <Link id={e.component} /> : <span className="faint">unassigned</span>} />
        <KV
          k="Idempotent"
          v={
            e.idempotent ? (
              <Badge tone="success">
                <Repeat />
                Idempotency-Key
              </Badge>
            ) : (
              "No"
            )
          }
        />
        <KV
          k="Rate limited"
          v={
            e.rateLimited ? (
              <Badge tone="success">
                <Gauge />
                Yes
              </Badge>
            ) : (
              "No"
            )
          }
        />
        <KV
          k="Responses"
          v={
            <span className="row wrap">
              {e.responses.map(r => (
                <Badge key={r.status} tone={r.status < 300 ? "success" : r.status < 500 ? "warning" : "error"} square>
                  {r.status}
                </Badge>
              ))}
            </span>
          }
        />
      </Section>
      {e.collections.length > 0 && (
        <Section title="Data it touches">
          <div className="refs">
            {e.collections.map(id => (
              <Link key={id} id={id} />
            ))}
          </div>
        </Section>
      )}
      {e.requirements.length > 0 && (
        <Section title="Requirements it meets">
          <div className="refs">
            {e.requirements.map(id => (
              <Link key={id} id={id} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
function WorkflowDetails({ w }) {
  return (
    <>
      <p className="insp-desc">{w.description}</p>
      <Section title="State machine">
        <KV k="Initial" v={<span className="mono">{w.initial}</span>} />
        <KV k="States" v={w.states.length} />
        <KV k="Transitions" v={w.transitions.length} />
        <KV k="Scenarios" v={w.scenarios.length} />
      </Section>
      <Section title="States">
        <div className="chips">
          {w.states.map(s => (
            <Badge key={s.id} tone={s.failure ? "error" : s.terminal ? "success" : undefined}>
              {s.name}
            </Badge>
          ))}
        </div>
      </Section>
    </>
  );
}
function RequirementDetails({ r }) {
  return (
    <>
      <p className="insp-desc">{r.description}</p>
      <Section title="Properties">
        <KV k="Kind" v={r.kind === "functional" ? "Functional" : "Non-functional"} />
        <KV k="Priority" v={<Badge tone={r.priority === "must" ? "accent" : undefined}>{r.priority}</Badge>} />
      </Section>
    </>
  );
}
function ActorDetails({ a }) {
  return (
    <>
      <p className="insp-desc">{a.description}</p>
      <Section title="Properties">
        <KV k="Kind" v={a.kind} />
      </Section>
      {a.permissions.length > 0 && (
        <Section title="Permissions">
          <ul className="insp-list">
            {a.permissions.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
function TestDetails({ t, Link }) {
  return (
    <>
      <Section title="Test">
        <KV k="Kind" v={<Badge>{t.kind}</Badge>} />
      </Section>
      <Section title="Covers">
        <div className="refs">
          {t.covers.map(id => (
            <Link key={id} id={id} />
          ))}
        </div>
      </Section>
      {t.steps.length > 0 && (
        <Section title="Steps">
          <ol className="insp-list">
            {t.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}
function DecisionDetails({ d }) {
  return (
    <>
      <p className="insp-desc">{d.decision}</p>
      {d.reasoning && (
        <Section title="Reasoning">
          <p className="muted">{d.reasoning}</p>
        </Section>
      )}
      {d.alternatives.length > 0 && (
        <Section title="Alternatives">
          <ul className="insp-list">
            {d.alternatives.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </Section>
      )}
      {d.tradeoffs.length > 0 && (
        <Section title="Trade-offs">
          <ul className="insp-list">
            {d.tradeoffs.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
