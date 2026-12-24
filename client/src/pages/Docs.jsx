import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";

const SECTIONS = [
  {
    id: "getting-started",
    title: "Getting started",
    body: (
      <>
        <p>
          Create an account, press <strong>New blueprint</strong> and describe the application you want to build: who uses it, the core
          features, expected scale and any constraints. SystemWright runs a nine-stage pipeline (requirement analysis, domain identification,
          component discovery, database modeling, API contract generation, architecture construction, implementation design, consistency validation and blueprint
          compilation) and streams each stage to your screen as it happens.
        </p>
        <p>
          If a stage fails you see exactly which one and why. SystemWright never substitutes a made-up blueprint when generation fails. You can
          retry from the generation screen.
        </p>
        <p>
          Not ready to describe your own system? Open one of the <Link to="/demo/commerceflow">examples</Link>. They run entirely in your
          browser and make zero AI calls.
        </p>
      </>
    )
  },
  {
    id: "workspace",
    title: "Finding your way around",
    body: (
      <>
        <p>Every blueprint opens with its pages on the left. What you open becomes a tab in the middle, and details of the item you pick are on the right. A tab in italics is replaced by the next page. Double-click it to keep it.</p>
        <ul>
          <li>
            <strong>Overview</strong>: the whole system on one page, what to do next, and the requirements, decisions, risks and roadmap.
          </li>
          <li>
            <strong>System map</strong>: the system at five levels, from its surroundings down to the modules inside one part. Double-click a
            part to look inside it, drag to rearrange, or follow one request.
          </li>
          <li>
            <strong>High-level design</strong>: thirteen sections, from a one-page summary to the risks, with links into the code.
          </li>
          <li>
            <strong>Modules, class, sequence and state diagrams</strong>: the low-level design, down to the steps, errors and rollback of a
            single function. Every statement says whether it is specified, inferred, recommended or not yet defined.
          </li>
          <li>
            <strong>Data, API contracts and Workflows</strong>: you can try any endpoint against a mock and step through any workflow.
          </li>
          <li>
            <strong>Testing</strong>: what is covered, what is not, and the workflow runs.
          </li>
          <li>
            <strong>Compiler</strong>: problems found by fixed rules. Suggested fixes are always shown to you first and never applied on their
            own.
          </li>
          <li>
            <strong>Change impact</strong>: describe a change or pick items, and see what it affects before anything is saved. Accepting it
            saves a new version.
          </li>
          <li>
            <strong>Files</strong>: OpenAPI 3.1, Mongoose models, design documents, Mermaid diagrams, flow definitions and a MERN starter project.
          </li>
          <li>
            <strong>Versions</strong>: every saved version, with compare and bring back.
          </li>
        </ul>
        <p>
          Press <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd> (or <kbd className="kbd">⌘</kbd> <kbd className="kbd">K</kbd>)
          to search. <kbd className="kbd">Alt</kbd> with a number from 1 to 9 opens a page, and <kbd className="kbd">Ctrl</kbd>{" "}
          <kbd className="kbd">B</kbd> hides the side panel. <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">J</kbd> shows problems and
          compiler output, and <kbd className="kbd">Alt</kbd> <kbd className="kbd">W</kbd> closes a tab.
        </p>
      </>
    )
  },
  {
    id: "revisions",
    title: "Versions",
    body: (
      <p>
        Every change you accept is saved as a new version. You can look at an old one, compare any two, or bring one back. Bringing one back
        saves it as a new version, so nothing is ever lost.
      </p>
    )
  },
  {
    id: "privacy",
    title: "Privacy",
    body: (
      <p>
        Your specifications and blueprints are stored in the SystemWright database and are visible only to your account. Authentication uses
        HttpOnly cookies; tokens are never stored in browser storage. When AI generation is enabled, your specification text is sent to the
        configured model provider (OpenRouter) to generate the blueprint. Deleting your account removes your projects, revisions and
        activity.
      </p>
    )
  },
  {
    id: "terms",
    title: "Terms",
    body: (
      <p>
        SystemWright is provided as-is to help you design software systems. Generated blueprints are a starting point. Review them before
        relying on them in production.
      </p>
    )
  },
  {
    id: "support",
    title: "Help & support",
    body: (
      <p>
        Open Checks first: most problems come with a suggestion or a fix. If generation fails
        repeatedly, check that the server has a valid <code>OPENROUTER_API_KEY</code> and that the model supports JSON output.
      </p>
    )
  },
  {
    id: "contact",
    title: "Contact",
    body: <p>Open an issue in the project repository on GitHub with steps to reproduce, the blueprint version and what Checks shows.</p>
  }
];

export default function Docs() {
  const { hash } = useLocation();
  useEffect(() => {
    document.title = "SystemWright documentation";
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
  }, [hash]);
  return (
    <div className="container docs">
      <nav aria-label="Documentation">
        {SECTIONS.map(s => (
          <a key={s.id} href={`#${s.id}`}>
            {s.title}
          </a>
        ))}
      </nav>
      <article>
        <h1 className="display">How to use SystemWright</h1>
        {SECTIONS.map(s => (
          <section key={s.id} id={s.id}>
            <h2>{s.title}</h2>
            {s.body}
          </section>
        ))}
      </article>
    </div>
  );
}
