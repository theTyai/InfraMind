import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";

const SECTIONS: { id: string; title: string; body: JSX.Element }[] = [
  { id: "getting-started", title: "Getting started", body: <>
    <p>Create an account, press <strong>New Blueprint</strong> and describe the application you want to build: who uses it, the core features, expected scale and any constraints. InfraMind runs an eight-stage pipeline (requirement analysis, domain identification, component discovery, database modeling, API contract generation, architecture construction, consistency validation and blueprint compilation) and streams each stage to your screen as it happens.</p>
    <p>If a stage fails you see exactly which one and why. InfraMind never substitutes a made-up blueprint when generation fails. You can retry from the generation screen.</p>
    <p>Not ready to describe your own system? Open one of the <Link to="/demo/commerceflow">live demos</Link>. They run entirely in your browser and make zero AI calls.</p>
  </> },
  { id: "workspace", title: "The workspace", body: <>
    <p>Every blueprint opens in an IDE-style workspace with an explorer on the left, an inspector on the right, a problems panel at the bottom and five workspaces:</p>
    <ul>
      <li><strong>Overview</strong>: the brief, stats, requirements, decisions, risks and roadmap.</li>
      <li><strong>Architecture</strong>: an interactive topology canvas, the MongoDB schema, an API explorer with a contract-driven mock, and a workflow simulator.</li>
      <li><strong>Change Impact</strong>: describe a change, pick artifacts or write a patch. You see the exact diff, its direct, transitive and potential impact and the compiler result before anything is saved. Accepting creates a new revision.</li>
      <li><strong>Validate</strong>: six deterministic suites (graph integrity, traceability, API contracts, data model, workflows, security). Each suite reports Verified, Unverified or Not evaluated. Repairs are always previewed and never applied silently.</li>
      <li><strong>Build &amp; History</strong>: OpenAPI 3.1, Mongoose schemas, Mermaid diagrams, workflow definitions and a MERN scaffold, plus the full revision timeline with compare and restore.</li>
    </ul>
    <p>Press <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd> (or <kbd className="kbd">⌘</kbd> <kbd className="kbd">K</kbd>) anywhere to search artifacts and run commands. <kbd className="kbd">Alt</kbd> + <kbd className="kbd">1</kbd>–<kbd className="kbd">5</kbd> switches workspaces, <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">B</kbd> toggles the explorer and <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">J</kbd> the problems panel.</p>
  </> },
  { id: "revisions", title: "Revisions", body: <p>Every accepted change, repair, restore or regeneration creates an immutable revision. Older versions can be viewed read-only, compared with any other version, or restored, which creates a new version with the old content so nothing is ever lost.</p> },
  { id: "privacy", title: "Privacy", body: <p>Your specifications and blueprints are stored in the InfraMind database and are visible only to your account. Authentication uses HttpOnly cookies; tokens are never stored in browser storage. When AI generation is enabled, your specification text is sent to the configured model provider (OpenRouter) to generate the blueprint. Deleting your account removes your projects, revisions and activity.</p> },
  { id: "terms", title: "Terms", body: <p>InfraMind is provided as-is to help you design software systems. Generated blueprints are a starting point. Review them before relying on them in production.</p> },
  { id: "support", title: "Help & support", body: <p>Check the problems panel and the Validate workspace first: most issues come with a suggestion or a repair. If generation fails repeatedly, check that the server has a valid <code>OPENROUTER_API_KEY</code> and that the model supports JSON output.</p> },
  { id: "contact", title: "Contact", body: <p>Open an issue in the project repository on GitHub with steps to reproduce, the blueprint version and the compiler output.</p> }
];

export default function Docs() {
  const { hash } = useLocation();
  useEffect(() => {
    document.title = "Documentation · InfraMind";
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [hash]);
  return (
    <div className="container" style={{ display: "grid", gridTemplateColumns: "minmax(0, 200px) minmax(0, 1fr)", gap: 48, padding: "48px 24px 96px", maxWidth: 1040 }}>
      <nav aria-label="Documentation" style={{ position: "sticky", top: 80, alignSelf: "start", display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="section-title" style={{ marginBottom: 6 }}>Documentation</div>
        {SECTIONS.map(s => <a key={s.id} href={`#${s.id}`} className="muted" style={{ fontSize: 13 }}>{s.title}</a>)}
      </nav>
      <article className="stack" style={{ gap: 40, lineHeight: 1.7 }}>
        <h1 style={{ fontSize: 32 }}>InfraMind documentation</h1>
        {SECTIONS.map(s => (
          <section key={s.id} id={s.id} className="stack" style={{ gap: 12, scrollMarginTop: 80 }}>
            <h2 style={{ fontSize: 20 }}>{s.title}</h2>
            <div className="muted stack" style={{ gap: 10 }}>{s.body}</div>
          </section>
        ))}
      </article>
    </div>
  );
}
