import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Braces, Send, Lock, Repeat, Gauge } from "lucide-react";
import { HTTP_METHODS, curlFor, examplePayload, mockRequest, pathParams, requestLogic, toOpenApi } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Implementation } from "../design/SequencesPage";
import { Jump, Links, Says } from "../design/parts";
import { Badge, Button, CodeBlock, EmptyState, MethodBadge, SearchInput, Tabs, Input, Textarea } from "../../components/ui";
import { RequestJourney } from "../../components/flow/RequestJourney";
import { cx, prettyJson } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";
import { usePaper } from "../documents/paper";

const AUTH_LABEL = { public: "Open to anyone", user: "Signed-in users", admin: "Admins only", service: "Other services only" };

const samplePath = ep =>
  ep.path
    .replace(/:([A-Za-z_]\w*)/g, (_, n) => (n.toLowerCase().includes("id") ? "65f1c0de9a1b2c3d4e5f6789" : `sample-${n}`))
    .replace(/\{([^}]+)\}/g, "65f1c0de9a1b2c3d4e5f6789");

export default function ApiExplorer() {
  const { blueprint: bp, selection, select, graph } = useWorkspace();
  const [q, setQ] = useState("");
  const [methods, setMethods] = useState(new Set());
  const [group, setGroup] = useState("component");
  const selectedEp = bp.endpoints.find(e => e.id === selection);
  const [currentId, setCurrentId] = useState(selectedEp?.id || bp.endpoints[0]?.id || null);
  useEffect(() => {
    if (selectedEp) setCurrentId(selectedEp.id);
  }, [selectedEp]);
  const current = bp.endpoints.find(e => e.id === currentId) || null;

  const filtered = useMemo(
    () =>
      bp.endpoints.filter(
        e => (methods.size === 0 || methods.has(e.method)) && (!q.trim() || fuzzyScore(q, `${e.method} ${e.path} ${e.summary} ${e.id}`) > 0)
      ),
    [bp, methods, q]
  );
  const groups = useMemo(() => {
    const m = new Map();
    for (const e of filtered) {
      const key =
        group === "component"
          ? e.component
            ? graph.index.get(e.component)?.name || e.component
            : "Unassigned"
          : `/${e.path.split("/").filter(s => s && s !== "api" && !/^v\d+$/.test(s))[0] || ""}`;
      m.set(key, [...(m.get(key) || []), e]);
    }
    return [...m.entries()];
  }, [filtered, group, graph]);

  if (!bp.endpoints.length) return <EmptyState icon={<Braces />} title="No endpoints" body="This blueprint does not define an API yet." />;

  return (
    <div className="split">
      <div className="split-list">
        <div className="split-list-head">
          <SearchInput
            placeholder="Search endpoints"
            value={q}
            onChange={e => setQ(e.target.value)}
            onClear={() => setQ("")}
            aria-label="Search endpoints"
          />
          <div className="stack">
            <div className="method-filter" role="group" aria-label="Filter by method">
              {HTTP_METHODS.map(m => (
                <button
                  key={m}
                  aria-pressed={methods.has(m)}
                  className={`method method-${m}`}
                  onClick={() =>
                    setMethods(s => {
                      const n = new Set(s);
                      n.has(m) ? n.delete(m) : n.add(m);
                      return n;
                    })
                  }
                >
                  {m}
                </button>
              ))}
            </div>
            <select
              className="select"
              value={group}
              onChange={e => setGroup(e.target.value)}
              aria-label="Group by"
            >
              <option value="component">By service</option>
              <option value="resource">By resource</option>
            </select>
          </div>
        </div>
        {groups.length === 0 && (
          <div className="muted card-pad">
            No endpoints match.
          </div>
        )}
        {groups.map(([name, eps]) => (
          <div key={name}>
            <div className="list-group-label">
              {name} <span className="mono">{eps.length}</span>
            </div>
            {eps.map(e => (
              <button
                key={e.id}
                className={cx("list-row", e.id === current?.id && "active")}
                onClick={() => {
                  setCurrentId(e.id);
                  select(e.id, { focus: false, quiet: true });
                }}
                title={e.summary}
              >
                <MethodBadge method={e.method} />
                <span className="mono truncate grow">{e.path}</span>
                {e.auth === "public" && <span className="muted">open</span>}
              </button>
            ))}
          </div>
        ))}
      </div>
      {current ? <EndpointDetail key={current.id} ep={current} /> : <EmptyState title="Select an endpoint" />}
    </div>
  );
}

function EndpointDetail({ ep }) {
  const { blueprint: bp, select, modules } = useWorkspace();
  const [tool, setTool] = useState("try");
  const spec = useMemo(() => toOpenApi(bp), [bp]);
  const logic = useMemo(() => requestLogic(bp, ep, modules), [bp, ep, modules]);
  const flows = bp.workflows.filter(w => w.transitions.some(t => t.endpoint === ep.id));
  usePaper(
    [
      { name: `${ep.id.toLowerCase()}.openapi.json`, label: "This request (OpenAPI)", text: () => JSON.stringify(partOf(spec, ep), null, 2) },
      { name: "openapi.json", label: "Whole API (OpenAPI 3.1)", text: () => JSON.stringify(spec, null, 2) }
    ],
    [spec, ep]
  );
  const params = [
    ...pathParams(ep.path).map(name => ({ name, where: "path", type: "string", required: true })),
    ...ep.query.map(p => ({ ...p, where: "query" }))
  ];
  const reqExample = examplePayload(ep.requestBody);
  return (
    <div className="ep-page arrive">
      <header className="ep-top">
        <div className="ep-head">
          <MethodBadge method={ep.method} />
          <h2>{ep.path}</h2>
        </div>
        <p>
          {ep.summary}
          {ep.description && ep.description !== ep.summary ? `. ${ep.description}` : ""}
        </p>
        <div className="row wrap">
          <Badge tone={ep.auth === "public" ? "warning" : undefined}>
            <Lock />
            {AUTH_LABEL[ep.auth] || ep.auth}
          </Badge>
          {ep.idempotent && (
            <Badge>
              <Repeat />
              Safe to retry
            </Badge>
          )}
          {ep.rateLimited && (
            <Badge>
              <Gauge />
              Rate limited
            </Badge>
          )}
          <button className="link-btn" onClick={() => select(ep.id, { focus: false })}>
            What depends on this
          </button>
          <Jump icon={ArrowRightLeft} to={["lld", "sequences", { at: ep.id }]}>
            Sequence diagram
          </Jump>
        </div>
      </header>
      <section className="ep-route" aria-label="Where this request goes">
        <RequestJourney bp={bp} ep={ep} onPick={id => select(id, { focus: false })} />
      </section>
      <div className="ep-columns">
        <section className="ep-contract">
          <h3>What you send</h3>
          {params.length > 0 && (
            <ul className="param-list">
              {params.map(p => (
                <li key={`${p.where}-${p.name}`}>
                  <code>{p.name}</code>
                  <span className="muted">
                    {p.type} in the {p.where}
                    {p.required ? "" : ", optional"}
                  </span>
                  {p.description && <p>{p.description}</p>}
                </li>
              ))}
            </ul>
          )}
          {reqExample != null && reqExample !== "" && <CodeBlock title="Body" lang="json" code={prettyJson(reqExample)} maxHeight={300} />}
          {!params.length && (reqExample == null || reqExample === "") && <p className="muted">Nothing but the address.</p>}
          {logic.validation.length > 0 && (
            <>
              <h3>What is checked first</h3>
              <Says items={logic.validation} hide={[ep.id]} />
            </>
          )}
          {ep.collections.length > 0 && (
            <>
              <h3>Data it touches</h3>
              <div className="refs inline">
                {ep.collections.map(c => (
                  <Ref key={c} id={c} />
                ))}
              </div>
            </>
          )}
          {flows.length > 0 && (
            <>
              <h3>Flows it moves on</h3>
              <Links ids={flows.map(f => f.id)} />
            </>
          )}
          <h3>What comes back</h3>
          <Responses responses={ep.responses} />
        </section>
        <section className="console" aria-label="Console">
          <Tabs
            value={tool}
            onChange={setTool}
            tabs={[
              { id: "try", label: "Try it" },
              { id: "curl", label: "cURL" }
            ]}
          />
          {tool === "try" ? <TryIt ep={ep} bp={bp} /> : <CodeBlock title="Run this in a terminal" lang="sh" code={curlFor(ep)} />}
        </section>
      </div>
      <section className="ep-code" aria-label="In the code">
        <Implementation ep={ep} />
      </section>
    </div>
  );
}

/** The OpenAPI document cut down to one request, still valid on its own. */
function partOf(spec, ep) {
  const path = Object.keys(spec.paths).find(p => spec.paths[p][ep.method.toLowerCase()]?.["x-systemwright-id"] === ep.id);
  return path ? { ...spec, paths: { [path]: { [ep.method.toLowerCase()]: spec.paths[path][ep.method.toLowerCase()] } } } : spec;
}

const tone = status => (status < 300 ? "ok" : status < 500 ? "bad" : "err");

/** One response at a time, chosen by its status. */
function Responses({ responses }) {
  const [at, setAt] = useState(0);
  const r = responses[at];
  if (!r) return <p className="muted">No responses are described.</p>;
  return (
    <div className="responses">
      <div role="group" aria-label="Responses">
        {responses.map((x, i) => (
          <button key={x.status} className={cx("resp-status", tone(x.status))} aria-pressed={i === at} onClick={() => setAt(i)}>
            {x.status}
          </button>
        ))}
      </div>
      <div key={r.status} className="arrive">
        <CodeBlock lang="json" maxHeight={300} title={r.description || `Status ${r.status}`} code={r.body == null ? "// no body" : prettyJson(examplePayload(r.body))} />
      </div>
    </div>
  );
}

function TryIt({ ep, bp }) {
  const [path, setPath] = useState(samplePath(ep));
  const [authed, setAuthed] = useState(ep.auth !== "public");
  const [role, setRole] = useState(ep.auth === "admin" ? "admin" : "user");
  const [idem, setIdem] = useState(ep.idempotent);
  const hasBody = ["POST", "PUT", "PATCH"].includes(ep.method);
  const [body, setBody] = useState(hasBody ? prettyJson(examplePayload(ep.requestBody)) || "{}" : "");
  const [res, setRes] = useState(null);
  const send = () => {
    const headers = {};
    if (idem) headers["idempotency-key"] = crypto.randomUUID?.() || String(Date.now());
    setRes({ ...mockRequest(bp, { method: ep.method, path, headers, body: hasBody ? body : undefined, authenticated: authed, role }), at: Date.now() });
  };
  return (
    <div className="try-panel">
      <p className="muted">
        A mock server in your browser answers from the blueprint. Untick Signed in to see it refuse.
      </p>
      <div className="try-row">
        <MethodBadge method={ep.method} />
        <Input
          className="mono grow"
          value={path}
          onChange={e => setPath(e.target.value)}
          aria-label="Request path"
          onKeyDown={e => e.key === "Enter" && send()}
        />
        <Button variant="primary" icon={<Send />} onClick={send}>
          Send
        </Button>
      </div>
      <div className="try-row">
        <label className="checkbox">
          <input type="checkbox" checked={authed} onChange={e => setAuthed(e.target.checked)} />
          Signed in
        </label>
        <label className="checkbox">
          Role{" "}
          <select className="select" value={role} onChange={e => setRole(e.target.value)}>
            <option value="user">user</option>
            <option value="admin">admin</option>
            <option value="service">service</option>
          </select>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={idem} onChange={e => setIdem(e.target.checked)} />
          Send Idempotency-Key
        </label>
      </div>
      {hasBody && (
        <Textarea
          className="mono"
          rows={8}
          value={body}
          onChange={e => setBody(e.target.value)}
          aria-label="Request body"
        />
      )}
      {res && (
        <div key={res.at} className={cx("answer", tone(res.status))} aria-live="polite">
        <CodeBlock
          lang="json"
          maxHeight={360}
          title={
            <span className="row">
              <span className={cx("resp-status", tone(res.status))}>{res.status}</span>
              <span>{res.status < 300 ? "It worked" : res.status < 500 ? "Refused" : "The server failed"}</span>
              <span className="muted">{res.latencyMs} ms</span>
            </span>
          }
          code={res.body == null ? "// 204 No Content" : JSON.stringify(res.body, null, 2)}
        />
        </div>
      )}
    </div>
  );
}
