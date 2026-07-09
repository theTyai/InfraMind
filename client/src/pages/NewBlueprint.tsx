import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sparkles, CheckCircle2, Circle, Save, Lightbulb, AlertTriangle, LayoutTemplate } from "lucide-react";
import { DEMOS } from "@inframind/engine/demos";
import { Projects, ApiError, type Specification } from "../lib/api";
import { Button, Field, Input, Textarea, Badge } from "../components/ui";
import { useAuth, useToast } from "../context/AppContext";

const STAGES = ["Requirement Analysis", "Domain Identification", "Component Discovery", "Database Modeling", "API Contract Generation", "Architecture Construction", "Consistency Validation", "Blueprint Compilation"];

const EXAMPLES: { title: string; spec: Specification & { name: string } }[] = [
  { title: "Food delivery marketplace", spec: { name: "DashBite", description: "A food delivery marketplace connecting customers, restaurants and couriers. Customers browse menus, order and track deliveries live. Restaurants manage menus and accept orders. Couriers receive dispatch offers and get paid per delivery.", targetUsers: "Customers, restaurant staff, couriers, support agents", coreFeatures: "Menu browsing, cart and checkout, live order tracking, courier dispatch, ratings, refunds", scale: "200k orders/day in 5 cities", stack: "MERN, Redis for dispatch", auth: "Email + phone OTP; role-based access", integrations: "Stripe, Google Maps, Twilio", constraints: "Order placement must stay available during peak dinner hours" } },
  { title: "Clinic patient portal", spec: { name: "CarePoint", description: "A patient portal for a group of clinics: patients book appointments, message their care team, see lab results and pay bills. Clinicians manage schedules and write visit notes.", targetUsers: "Patients, clinicians, front-desk staff, billing", coreFeatures: "Appointment booking, secure messaging, lab results, invoices and payments, visit notes", scale: "30 clinics, 150k patients", stack: "MERN", auth: "MFA for staff, magic links for patients", integrations: "Stripe, HL7/FHIR lab feed, SendGrid", constraints: "Health data must be access-logged and encrypted at rest" } },
  { title: "Internal IT helpdesk", spec: { name: "DeskFlow", description: "An internal helpdesk where employees file IT tickets, agents triage and resolve them with SLAs, and managers see reports.", targetUsers: "Employees, IT agents, team leads", coreFeatures: "Ticket intake, triage queues, SLAs and escalation, knowledge base, reports", scale: "5k employees", stack: "MERN", auth: "Company SSO (OIDC)", integrations: "Slack, Okta", constraints: "" } }
];

const FIELDS: { key: keyof Specification; label: string; placeholder: string; rows?: number }[] = [
  { key: "targetUsers", label: "Target users", placeholder: "Who uses it? e.g. shoppers, sellers, support staff", rows: 2 },
  { key: "coreFeatures", label: "Core features", placeholder: "Comma-separated or one per line", rows: 3 },
  { key: "scale", label: "Expected scale", placeholder: "e.g. 10k daily users, 100 req/s peak" },
  { key: "stack", label: "Preferred technology stack", placeholder: "Defaults to MongoDB, Express, React, Node.js" },
  { key: "auth", label: "Authentication requirements", placeholder: "e.g. email + password, SSO, MFA for admins" },
  { key: "integrations", label: "External integrations", placeholder: "e.g. Stripe, SendGrid, Google Maps" },
  { key: "constraints", label: "Additional constraints", placeholder: "Compliance, budgets, deadlines, data residency…", rows: 2 }
];

export default function NewBlueprint() {
  const nav = useNavigate();
  const toast = useToast();
  const { ai } = useAuth();
  const [name, setName] = useState("");
  const [spec, setSpec] = useState<Specification>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState<"draft" | "generate" | null>(null);
  const set = (k: keyof Specification) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setSpec(s => ({ ...s, [k]: e.target.value }));

  const checks = useMemo(() => [
    { label: "Project name", done: name.trim().length > 0 },
    { label: "Description (30+ characters)", done: (spec.description || "").trim().length >= 30 },
    { label: "Target users", done: !!spec.targetUsers?.trim() },
    { label: "Core features", done: !!spec.coreFeatures?.trim() },
    { label: "Expected scale", done: !!spec.scale?.trim() },
    { label: "Authentication", done: !!spec.auth?.trim() },
    { label: "Integrations or constraints", done: !!(spec.integrations?.trim() || spec.constraints?.trim()) }
  ], [name, spec]);
  const completeness = Math.round((checks.filter(c => c.done).length / checks.length) * 100);
  const canGenerate = checks[0].done && checks[1].done;

  const validate = () => {
    const e = { name: name.trim() ? undefined : "Give your project a name.", description: (spec.description || "").trim().length >= 30 ? undefined : "Describe the application in at least 30 characters." };
    setErrors(e);
    return !e.name && !e.description;
  };

  const create = async (generate: boolean) => {
    if (generate ? !validate() : !name.trim()) { if (!generate) setErrors({ name: "Give your project a name." }); return; }
    setBusy(generate ? "generate" : "draft");
    try {
      const { project } = await Projects.create({ name: name.trim(), description: (spec.description || "").slice(0, 600), specification: spec });
      if (!generate) { toast("success", "Draft saved"); nav(`/app/p/${project.id}`); return; }
      const { run } = await Projects.generate(project.id);
      nav(`/app/p/${project.id}/generate?run=${run.id}`);
    } catch (e) {
      toast("error", "Could not start", e instanceof ApiError ? e.message : undefined);
    } finally { setBusy(null); }
  };

  return (
    <div className="spec-layout">
      <aside aria-label="Project configuration">
        <div className="stack" style={{ gap: 16 }}>
          <div className="section-title">Project</div>
          <Field label="Project name" error={errors.name}>{id => <Input id={id} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. CommerceFlow" invalid={!!errors.name} maxLength={120} autoFocus />}</Field>
          <div className="section-title" style={{ marginTop: 8 }}>Specification completeness</div>
          <div className="row-between"><span className="muted">{completeness}%</span><Badge tone={completeness >= 70 ? "success" : completeness >= 40 ? "warning" : undefined}>{completeness >= 70 ? "Detailed" : completeness >= 40 ? "Good start" : "Minimal"}</Badge></div>
          <div className="meter"><span style={{ width: `${completeness}%`, background: completeness >= 70 ? "var(--success)" : undefined }} /></div>
          <div className="completeness">{checks.map(c => <div key={c.label} className={`check-row ${c.done ? "done" : "todo"}`}>{c.done ? <CheckCircle2 /> : <Circle />}{c.label}</div>)}</div>
          <div className="section-title" style={{ marginTop: 8 }}>Stack</div>
          <div className="muted" style={{ fontSize: 12 }}>{spec.stack?.trim() || "MongoDB · Express · React · Node.js (default)"}</div>
        </div>
      </aside>
      <div className="spec-main">
        <div className="stack">
          <div>
            <h1 className="page-title">New Blueprint</h1>
            <p className="page-subtitle">Describe the application in plain language. The more specific you are, the better the blueprint.</p>
          </div>
          {!ai.configured && <div className="alert alert-warning"><AlertTriangle /><span>AI generation is not configured on this server (no <span className="mono">OPENROUTER_API_KEY</span>). You can save this as a draft, or <a href="/app/templates">start from a template</a> instead.</span></div>}
          <Field label="Application description" error={errors.description} hint={`${(spec.description || "").length.toLocaleString()} / 12,000`}>
            {id => <Textarea id={id} className="spec-editor" value={spec.description || ""} onChange={set("description")} maxLength={12000} invalid={!!errors.description}
              placeholder="What does the product do, for whom, and what are the important flows? e.g. “A marketplace where independent sellers list handmade goods. Shoppers pay once for a cart with items from several sellers…”" />}
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
            {FIELDS.map(f => (
              <Field key={f.key} label={f.label}>{id => f.rows ? <Textarea id={id} rows={f.rows} style={{ minHeight: 0 }} value={spec[f.key] || ""} onChange={set(f.key)} placeholder={f.placeholder} /> : <Input id={id} value={spec[f.key] || ""} onChange={set(f.key)} placeholder={f.placeholder} />}</Field>
            ))}
          </div>
          <div className="card card-pad">
            <div className="row-between" style={{ flexWrap: "wrap" }}>
              <div>
                <div className="card-title"><Sparkles />Ready to generate</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{STAGES.length} stages · about 1–2 minutes · results are compiled and saved as v1</div>
              </div>
              <div className="row">
                <Button icon={<Save />} onClick={() => create(false)} loading={busy === "draft"} disabled={!!busy}>Save draft</Button>
                <Button variant="primary" size="lg" icon={<Sparkles />} onClick={() => create(true)} loading={busy === "generate"} disabled={!!busy || !ai.configured || !canGenerate}>Generate Engineering Blueprint</Button>
              </div>
            </div>
            <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 12 }}>{STAGES.map((s, i) => <Badge key={s} square><span className="mono faint">{i + 1}</span>{s}</Badge>)}</div>
          </div>
        </div>
      </div>
      <aside aria-label="Guidance and templates">
        <div className="stack" style={{ gap: 14 }}>
          <div className="section-title"><Lightbulb width={12} style={{ verticalAlign: -1 }} /> Quick-start examples</div>
          {EXAMPLES.map(ex => (
            <button key={ex.title} className="example" onClick={() => { setName(ex.spec.name); const { name: _n, ...rest } = ex.spec; setSpec(rest); setErrors({}); }}>
              <div className="t">{ex.title}</div><div className="d">{ex.spec.description?.slice(0, 90)}…</div>
            </button>
          ))}
          <div className="section-title" style={{ marginTop: 8 }}><LayoutTemplate width={12} style={{ verticalAlign: -1 }} /> Or start from a template</div>
          {DEMOS.map(d => (
            <button key={d.slug} className="example" onClick={() => nav("/app/templates")}><div className="t">{d.blueprint.project.name}</div><div className="d">{d.tagline} · no AI needed</div></button>
          ))}
          <div className="section-title" style={{ marginTop: 8 }}>Tips</div>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 12, display: "grid", gap: 6 }}>
            <li>Name the roles and what each may and may not do.</li>
            <li>Mention money, scheduling or compliance flows explicitly — they drive security rules.</li>
            <li>State scale honestly; small apps get simpler designs.</li>
            <li>Everything generated is a proposal. You can review and change it afterwards.</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
