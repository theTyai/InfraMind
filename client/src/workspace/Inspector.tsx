import { useMemo, type ReactNode } from "react";
import { X, ArrowDownLeft, ArrowUpRight, AlertTriangle, XCircle, Info, GitCompare, KeyRound, Link2, Lock, Repeat, Gauge, Crosshair } from "lucide-react";
import { neighbourhood, EDGE_KINDS, type Component, type Collection, type Endpoint, type Workflow, type Requirement, type Actor, type TestCase, type Connection, type Decision } from "@inframind/engine";
import { useWorkspace } from "./WorkspaceContext";
import { KindIcon, KIND_LABEL } from "../components/common";
import { Badge, IdChip, IconButton, MethodBadge, EmptyState, CopyButton } from "../components/ui";

export function Inspector() {
  const { selection, select, graph, report, go } = useWorkspace();
  const node = selection ? graph.index.get(selection) : null;
  const nb = useMemo(() => (selection && node ? neighbourhood(graph, selection) : null), [graph, selection, node]);
  const findings = useMemo(() => report.findings.filter(f => f.artifactId === selection), [report, selection]);
  if (!node || !nb) {
    return (
      <div className="inspector">
        <div className="panel-head"><span className="section-title">Inspector</span></div>
        <EmptyState icon={<Crosshair />} title="Nothing selected" body="Select a component, collection, endpoint or any artifact to see its details and dependencies." />
      </div>
    );
  }
  const a: any = node.artifact;
  const Link = ({ id }: { id: string }) => <IdChip id={id} onClick={() => select(id, { navigate: true })} />;
  const nameOf = (id: string) => graph.index.get(id)?.name || id;
  return (
    <div className="inspector">
      <div className="panel-head">
        <span className="section-title">{node.type}</span>
        <div className="row" style={{ gap: 2 }}>
          <IconButton label="Analyse change impact" size="sm" onClick={() => go("impact")}><GitCompare /></IconButton>
          <IconButton label="Close inspector selection" size="sm" onClick={() => select(null)}><X /></IconButton>
        </div>
      </div>
      <div className="inspector-body">
        <div className="insp-title">
          {node.collection === "components" && <KindIcon kind={a.kind} size={18} />}
          {node.collection === "endpoints" && <MethodBadge method={a.method} />}
          <h3 className={node.collection === "endpoints" ? "mono" : undefined}>{node.collection === "endpoints" ? a.path : node.name}</h3>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="id-chip">{node.id}</span><CopyButton text={node.id} label="Copy ID" /></div>

        {findings.length > 0 && (
          <Section title={`Findings · ${findings.length}`}>
            {findings.map(f => (
              <div key={f.id} className={`insp-finding sev-${f.severity}`}>
                {f.severity === "error" ? <XCircle /> : f.severity === "warning" ? <AlertTriangle /> : <Info />}
                <div><div>{f.message}</div><div className="faint mono" style={{ fontSize: 11 }}>{f.ruleId}{f.repair ? " · repair available" : ""}</div></div>
              </div>
            ))}
            <button className="link-btn" onClick={() => go("validate")}>Open in Validate →</button>
          </Section>
        )}

        {node.collection === "components" && <ComponentDetails c={a as Component} />}
        {node.collection === "connections" && <ConnectionDetails c={a as Connection} Link={Link} nameOf={nameOf} />}
        {node.collection === "collections" && <CollectionDetails c={a as Collection} Link={Link} />}
        {node.collection === "endpoints" && <EndpointDetails e={a as Endpoint} Link={Link} />}
        {node.collection === "workflows" && <WorkflowDetails w={a as Workflow} />}
        {node.collection === "requirements" && <RequirementDetails r={a as Requirement} />}
        {node.collection === "actors" && <ActorDetails a={a as Actor} />}
        {node.collection === "tests" && <TestDetails t={a as TestCase} Link={Link} />}
        {node.collection === "decisions" && <DecisionDetails d={a as Decision} />}
        {["assumptions", "risks", "roadmap"].includes(node.collection) && <pre className="insp-pre">{JSON.stringify(a, null, 2)}</pre>}

        <Section title="Dependencies">
          <DepList icon={<ArrowUpRight />} label="Depends on" items={nb.outgoing} Link={Link} nameOf={nameOf} />
          <DepList icon={<ArrowDownLeft />} label="Used by" items={nb.incoming} Link={Link} nameOf={nameOf} />
        </Section>
        <Section title="Blast radius">
          <div className="blast">
            <div><span className="blast-n">{nb.directDependents.length}</span><span className="faint">direct dependents</span></div>
            <div><span className="blast-n">{nb.transitiveDependents.length}</span><span className="faint">transitive dependents</span></div>
          </div>
          {nb.transitiveDependents.length > 0 && <div className="chips">{nb.transitiveDependents.slice(0, 24).map(id => <Link key={id} id={id} />)}{nb.transitiveDependents.length > 24 && <span className="faint">+{nb.transitiveDependents.length - 24}</span>}</div>}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="insp-section"><div className="section-title">{title}</div>{children}</section>;
}
function KV({ k, v }: { k: string; v: ReactNode }) {
  return <div className="kv"><span className="k">{k}</span><span className="v">{v}</span></div>;
}
function DepList({ icon, label, items, Link, nameOf }: { icon: ReactNode; label: string; items: { id: string; kind: string }[]; Link: (p: { id: string }) => JSX.Element; nameOf: (id: string) => string }) {
  return (
    <div className="dep-list">
      <div className="dep-head">{icon}{label}<span className="count">{items.length}</span></div>
      {items.length === 0 ? <div className="faint" style={{ fontSize: 12, padding: "2px 0 4px 20px" }}>None</div> : items.map((d, i) => (
        <div key={`${d.id}-${i}`} className="dep-row"><span className="faint dep-kind">{EDGE_KINDS[d.kind]?.label || d.kind}</span><Link id={d.id} /><span className="truncate muted">{nameOf(d.id)}</span></div>
      ))}
    </div>
  );
}

function ComponentDetails({ c }: { c: Component }) {
  return <>
    <p className="insp-desc">{c.description}</p>
    <Section title="Properties">
      <KV k="Kind" v={<span className="row" style={{ gap: 6 }}><KindIcon kind={c.kind} />{KIND_LABEL[c.kind]}</span>} />
      <KV k="Technology" v={c.technology || "—"} />
    </Section>
    {c.responsibilities.length > 0 && <Section title="Responsibilities"><ul className="insp-list">{c.responsibilities.map((r, i) => <li key={i}>{r}</li>)}</ul></Section>}
  </>;
}
function ConnectionDetails({ c, Link, nameOf }: { c: Connection; Link: (p: { id: string }) => JSX.Element; nameOf: (id: string) => string }) {
  return <Section title="Connection">
    <KV k="From" v={<span className="row" style={{ gap: 6 }}><Link id={c.from} />{nameOf(c.from)}</span>} />
    <KV k="To" v={<span className="row" style={{ gap: 6 }}><Link id={c.to} />{nameOf(c.to)}</span>} />
    <KV k="Kind" v={<Badge>{c.kind}</Badge>} />
    <KV k="Label" v={c.label || "—"} />
  </Section>;
}
function CollectionDetails({ c, Link }: { c: Collection; Link: (p: { id: string }) => JSX.Element }) {
  return <>
    <p className="insp-desc">{c.description}</p>
    <Section title={`Fields · ${c.fields.length}`}>
      <div className="field-list">
        {c.fields.map(f => (
          <div key={f.name} className="field-row">
            <span className="mono">{f.name}{f.required ? "" : "?"}</span>
            <span className="mono faint truncate" title={f.type}>{f.type}</span>
            <span className="row" style={{ gap: 3, justifyContent: "flex-end" }}>
              {f.primary && <Badge tone="warning" square title="Primary key"><KeyRound />PK</Badge>}
              {f.ref && <Badge tone="accent" square title={`References ${f.ref}`}><Link2 />FK</Badge>}
              {f.unique && <Badge tone="violet" square>UQ</Badge>}
              {f.index && !f.unique && <Badge square>IX</Badge>}
            </span>
          </div>
        ))}
      </div>
    </Section>
    {c.fields.some(f => f.ref) && <Section title="References">{c.fields.filter(f => f.ref).map(f => <KV key={f.name} k={f.name} v={<Link id={f.ref!} />} />)}</Section>}
    {c.indexes.length > 0 && <Section title="Compound indexes">{c.indexes.map((ix, i) => <div key={i} className="mono" style={{ fontSize: 12 }}>{`{ ${ix.fields.map(f => `${f}: 1`).join(", ")} }`}{ix.unique && <Badge tone="violet" square>unique</Badge>}</div>)}</Section>}
  </>;
}
function EndpointDetails({ e, Link }: { e: Endpoint; Link: (p: { id: string }) => JSX.Element }) {
  return <>
    <p className="insp-desc">{e.summary}{e.description && e.description !== e.summary ? ` — ${e.description}` : ""}</p>
    <Section title="Contract">
      <KV k="Auth" v={<Badge tone={e.auth === "public" ? "warning" : e.auth === "admin" ? "violet" : undefined}><Lock />{e.auth}</Badge>} />
      <KV k="Served by" v={e.component ? <Link id={e.component} /> : <span className="faint">unassigned</span>} />
      <KV k="Idempotent" v={e.idempotent ? <Badge tone="success"><Repeat />Idempotency-Key</Badge> : "No"} />
      <KV k="Rate limited" v={e.rateLimited ? <Badge tone="success"><Gauge />Yes</Badge> : "No"} />
      <KV k="Responses" v={<span className="row" style={{ gap: 4, flexWrap: "wrap" }}>{e.responses.map(r => <Badge key={r.status} tone={r.status < 300 ? "success" : r.status < 500 ? "warning" : "error"} square>{r.status}</Badge>)}</span>} />
    </Section>
    {e.collections.length > 0 && <Section title="Data"><div className="chips">{e.collections.map(id => <Link key={id} id={id} />)}</div></Section>}
    {e.requirements.length > 0 && <Section title="Requirements"><div className="chips">{e.requirements.map(id => <Link key={id} id={id} />)}</div></Section>}
  </>;
}
function WorkflowDetails({ w }: { w: Workflow }) {
  return <>
    <p className="insp-desc">{w.description}</p>
    <Section title="State machine">
      <KV k="Initial" v={<span className="mono">{w.initial}</span>} />
      <KV k="States" v={w.states.length} />
      <KV k="Transitions" v={w.transitions.length} />
      <KV k="Scenarios" v={w.scenarios.length} />
    </Section>
    <Section title="States"><div className="chips">{w.states.map(s => <Badge key={s.id} tone={s.failure ? "error" : s.terminal ? "success" : undefined}>{s.name}</Badge>)}</div></Section>
  </>;
}
function RequirementDetails({ r }: { r: Requirement }) {
  return <>
    <p className="insp-desc">{r.description}</p>
    <Section title="Properties">
      <KV k="Kind" v={r.kind === "functional" ? "Functional" : "Non-functional"} />
      <KV k="Priority" v={<Badge tone={r.priority === "must" ? "accent" : undefined}>{r.priority}</Badge>} />
    </Section>
  </>;
}
function ActorDetails({ a }: { a: Actor }) {
  return <>
    <p className="insp-desc">{a.description}</p>
    <Section title="Properties"><KV k="Kind" v={a.kind} /></Section>
    {a.permissions.length > 0 && <Section title="Permissions"><ul className="insp-list">{a.permissions.map((p, i) => <li key={i}>{p}</li>)}</ul></Section>}
  </>;
}
function TestDetails({ t, Link }: { t: TestCase; Link: (p: { id: string }) => JSX.Element }) {
  return <>
    <Section title="Test"><KV k="Kind" v={<Badge>{t.kind}</Badge>} /></Section>
    <Section title="Covers"><div className="chips">{t.covers.map(id => <Link key={id} id={id} />)}</div></Section>
    {t.steps.length > 0 && <Section title="Steps"><ol className="insp-list">{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></Section>}
  </>;
}
function DecisionDetails({ d }: { d: Decision }) {
  return <>
    <p className="insp-desc">{d.decision}</p>
    {d.reasoning && <Section title="Reasoning"><p className="muted">{d.reasoning}</p></Section>}
    {d.alternatives.length > 0 && <Section title="Alternatives"><ul className="insp-list">{d.alternatives.map((x, i) => <li key={i}>{x}</li>)}</ul></Section>}
    {d.tradeoffs.length > 0 && <Section title="Trade-offs"><ul className="insp-list">{d.tradeoffs.map((x, i) => <li key={i}>{x}</li>)}</ul></Section>}
  </>;
}
