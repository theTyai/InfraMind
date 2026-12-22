import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Sparkles, AlertTriangle, ChevronDown } from "lucide-react";
import { Projects, Workspace, ApiError } from "../lib/api";
import { Button, Field, Input, Textarea } from "../components/ui";
import { useAuth, useToast } from "../context/AppContext";
import { cx, money } from "../lib/format";

const MIN_DESCRIPTION = 30;

const EXAMPLES = [
  {
    title: "Food delivery app",
    name: "DashBite",
    spec: {
      description:
        "A food delivery marketplace connecting customers, restaurants and couriers. Customers browse menus, order and track deliveries live. Restaurants manage menus and accept orders. Couriers receive dispatch offers and get paid per delivery.",
      targetUsers: "Customers, restaurant staff, couriers, support agents",
      coreFeatures: "Menu browsing, cart and checkout, live order tracking, courier dispatch, ratings, refunds",
      scale: "200k orders/day in 5 cities",
      stack: "MERN, Redis for dispatch",
      auth: "Email + phone OTP; role-based access",
      integrations: "Stripe, Google Maps, Twilio",
      constraints: "Order placement must stay available during peak dinner hours"
    }
  },
  {
    title: "Clinic patient portal",
    name: "CarePoint",
    spec: {
      description:
        "A patient portal for a group of clinics: patients book appointments, message their care team, see lab results and pay bills. Clinicians manage schedules and write visit notes.",
      targetUsers: "Patients, clinicians, front-desk staff, billing",
      coreFeatures: "Appointment booking, secure messaging, lab results, invoices and payments, visit notes",
      scale: "30 clinics, 150k patients",
      stack: "MERN",
      auth: "MFA for staff, magic links for patients",
      integrations: "Stripe, HL7/FHIR lab feed, SendGrid",
      constraints: "Health data must be access-logged and encrypted at rest"
    }
  },
  {
    title: "IT helpdesk",
    name: "DeskFlow",
    spec: {
      description:
        "An internal helpdesk where employees file IT tickets, agents triage and resolve them with SLAs, and managers see reports.",
      targetUsers: "Employees, IT agents, team leads",
      coreFeatures: "Ticket intake, triage queues, SLAs and escalation, knowledge base, reports",
      scale: "5k employees",
      stack: "MERN",
      auth: "Company SSO (OIDC)",
      integrations: "Slack, Okta",
      constraints: ""
    }
  }
];

const DETAILS = [
  { key: "targetUsers", label: "Who uses it?", placeholder: "Shoppers, sellers, support staff" },
  { key: "coreFeatures", label: "Main features", placeholder: "Search, cart, checkout, order tracking" },
  { key: "scale", label: "How busy will it get?", placeholder: "10,000 people a day" },
  { key: "auth", label: "How do people sign in?", placeholder: "Email and password, Google, company SSO" },
  { key: "integrations", label: "Services it connects to", placeholder: "Stripe, SendGrid, Google Maps" },
  { key: "stack", label: "Technology", placeholder: "MongoDB, Express, React and Node.js if left empty" },
  { key: "constraints", label: "Anything it must respect", placeholder: "Privacy rules, budget, deadlines" }
];

function costNote(cost, basis) {
  if (cost == null) return "";
  if (cost === 0) return ". This model is free";
  return `, and costs ${cost < 0.01 ? "" : "about "}${money(cost)} (${basis === "history" ? "based on your last blueprints" : "a rough guess"})`;
}

export default function NewBlueprint() {
  const nav = useNavigate();
  const toast = useToast();
  const { ai } = useAuth();
  const [params] = useSearchParams();
  const [name, setName] = useState("");
  const [spec, setSpec] = useState(() => ({ description: params.get("idea") || "" }));
  const [showDetails, setShowDetails] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(null);
  const [estimate, setEstimate] = useState(null);
  const [model, setModel] = useState(null);
  const set = key => e => setSpec(s => ({ ...s, [key]: e.target.value }));
  const filled = DETAILS.filter(d => spec[d.key]?.trim()).length;

  // Rounded, so typing does not ask for a new estimate with every letter.
  const characters = Math.ceil(Object.values(spec).join(" ").length / 500) * 500;
  useEffect(() => {
    if (!ai.configured) return;
    let current = true;
    Workspace.estimate(characters)
      .then(r => current && setEstimate(r))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [ai.configured, characters]);
  const offered = estimate?.models || [];
  const chosen = offered.find(m => m.id === (model || ai.model)) || offered[0];

  const fillExample = example => {
    setName(example.name);
    setSpec(example.spec);
    setShowDetails(true);
    setErrors({});
  };

  const create = async generate => {
    const found = { name: name.trim() ? undefined : "Give your project a name." };
    if (generate && (spec.description || "").trim().length < MIN_DESCRIPTION)
      found.description = `Write at least ${MIN_DESCRIPTION} characters so there is enough to work from.`;
    setErrors(found);
    if (found.name || found.description) return;
    setBusy(generate ? "generate" : "draft");
    try {
      const { project } = await Projects.create({
        name: name.trim(),
        description: (spec.description || "").slice(0, 600),
        specification: spec
      });
      if (!generate) {
        toast("success", "Draft saved");
        nav(`/app/p/${project.id}`);
        return;
      }
      const { run } = await Projects.generate(project.id, chosen?.id);
      nav(`/app/p/${project.id}/generate?run=${run.id}`);
    } catch (e) {
      toast("error", "Could not start", e instanceof ApiError ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page new-page">
      <h1 className="page-title display">What are you building?</h1>
      <p className="page-subtitle">Describe it the way you would to a colleague. You can change everything afterwards.</p>

      {!ai.configured && (
        <div className="alert alert-warning">
          <AlertTriangle />
          <span>
            This server has no AI key yet (<span className="mono">OPENROUTER_API_KEY</span>), so it can't generate. You can save a draft, or{" "}
            <Link to="/app/templates">start from a template</Link>.
          </span>
        </div>
      )}

      <div className="examples">
        <span>Start from an example:</span>
        {EXAMPLES.map(x => (
          <button key={x.title} className="chip" onClick={() => fillExample(x)}>
            {x.title}
          </button>
        ))}
      </div>

      <div className="new-form">
        <Field label="Project name" error={errors.name}>
          {id => (
            <Input id={id} value={name} onChange={e => setName(e.target.value)} placeholder="CommerceFlow" invalid={!!errors.name} maxLength={120} />
          )}
        </Field>
        <Field
          label="Description"
          error={errors.description}
          hint="Say who does what. Mention payments, bookings or private data if there are any, because they change the design."
        >
          {id => (
            <Textarea
              id={id}
              className="spec-editor"
              value={spec.description || ""}
              onChange={set("description")}
              maxLength={12000}
              invalid={!!errors.description}
              placeholder="A marketplace where independent sellers list handmade goods. Shoppers pay once for a cart with items from several sellers…"
            />
          )}
        </Field>

        <button className="disclosure" aria-expanded={showDetails} onClick={() => setShowDetails(s => !s)}>
          <ChevronDown className={cx(showDetails && "open")} />
          Add more detail
          <span className="muted">{filled ? `${filled} of ${DETAILS.length} filled in` : "Optional, but it gives a better result"}</span>
        </button>
        {showDetails && (
          <div className="details-grid">
            {DETAILS.map(d => (
              <Field key={d.key} label={d.label}>
                {id => <Input id={id} value={spec[d.key] || ""} onChange={set(d.key)} placeholder={d.placeholder} />}
              </Field>
            ))}
          </div>
        )}

        {offered.length > 1 && (
          <Field label="AI model" hint="Larger models cost more and usually think of more details.">
            {id => (
              <select id={id} className="select model-pick" value={chosen.id} onChange={e => setModel(e.target.value)}>
                {offered.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.cost != null ? `, ${m.cost >= 0.01 ? "about " : ""}${money(m.cost)}` : ""}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </div>

      <div className="new-actions">
        <span className="muted">
          Usually takes one to two minutes
          {costNote(chosen?.cost, estimate?.basis)}.
        </span>
        <Button onClick={() => create(false)} loading={busy === "draft"} disabled={!!busy}>
          Save draft
        </Button>
        <Button variant="primary" icon={<Sparkles />} onClick={() => create(true)} loading={busy === "generate"} disabled={!!busy || !ai.configured}>
          Generate blueprint
        </Button>
      </div>
    </div>
  );
}
