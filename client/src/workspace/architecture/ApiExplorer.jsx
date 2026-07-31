import { useEffect, useMemo, useState } from "react";
import { Braces, Send, Lock, Repeat, Gauge, Clock } from "lucide-react";
import { HTTP_METHODS, curlFor, examplePayload, mockRequest, pathParams } from "@inframind/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Ref } from "../Ref";
import { Badge, Button, CodeBlock, EmptyState, MethodBadge, SearchInput, Tabs, Input, Textarea } from "../../components/ui";
import { RequestJourney } from "../../components/flow/RequestJourney";
import { cx, prettyJson } from "../../lib/format";
import { fuzzyScore } from "../../lib/fuzzy";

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
                  style={methods.has(m) ? { color: `var(--m-${m.toLowerCase()})` } : undefined}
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
          <div className="faint" style={{ padding: 12, fontSize: 12 }}>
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
  const { blueprint: bp, select } = useWorkspace();
  const [tab, setTab] = useState("contract");
  const params = pathParams(ep.path);
  const reqExample = examplePayload(ep.requestBody);
  return (
    <div className="split-detail">
      <div className="ep-head">
        <MethodBadge method={ep.method} />
        <h2>{ep.path}</h2>
      </div>
      <p className="muted">
        {ep.summary}
        {ep.description && ep.description !== ep.summary ? `. ${ep.description}` : ""}
      </p>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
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
        <Button size="sm" onClick={() => select(ep.id, { focus: false })}>
          What depends on this
        </Button>
      </div>
      <div className="refs inline">
        {ep.component && <Ref id={ep.component} />}
        {ep.collections.map(c => (
          <Ref key={c} id={c} />
        ))}
      </div>
      <RequestJourney bp={bp} ep={ep} onPick={id => select(id, { focus: false })} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "contract", label: "Request and responses" },
          { id: "try", label: "Try it" },
          { id: "curl", label: "cURL" }
        ]}
      />
      {tab === "contract" && (
        <>
          {(params.length > 0 || ep.query.length > 0) && (
            <div className="card">
              <table className="param-table">
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>In</th>
                    <th>Type</th>
                    <th>Required</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {params.map(p => (
                    <tr key={`p-${p}`}>
                      <td className="mono">{p}</td>
                      <td>path</td>
                      <td className="mono faint">string</td>
                      <td>yes</td>
                      <td />
                    </tr>
                  ))}
                  {ep.query.map(p => (
                    <tr key={`q-${p.name}`}>
                      <td className="mono">{p.name}</td>
                      <td>query</td>
                      <td className="mono faint">{p.type}</td>
                      <td>{p.required ? "yes" : "no"}</td>
                      <td className="muted">{p.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {reqExample != null && reqExample !== "" && (
            <CodeBlock title="Request body" lang="json" code={prettyJson(reqExample)} maxHeight={300} />
          )}
          <div className="section-title">Responses</div>
          {ep.responses.length === 0 && <p className="faint">No responses declared.</p>}
          {ep.responses.map(r => (
            <CodeBlock
              key={r.status}
              lang="json"
              maxHeight={260}
              title={
                <span className="row">
                  <span className={cx("resp-status", r.status < 300 ? "ok" : r.status < 500 ? "bad" : "err")}>{r.status}</span>
                  <span className="muted">{r.description}</span>
                </span>
              }
              code={r.body == null ? "// no body" : prettyJson(examplePayload(r.body))}
            />
          ))}
        </>
      )}
      {tab === "try" && <TryIt ep={ep} bp={bp} />}
      {tab === "curl" && <CodeBlock title="cURL" lang="sh" code={curlFor(ep)} />}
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
    setRes(mockRequest(bp, { method: ep.method, path, headers, body: hasBody ? body : undefined, authenticated: authed, role }));
  };
  return (
    <div className="try-panel">
      <p className="muted">
        This answers from the blueprint, in your browser. Untick Signed in to see the request refused.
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
      <div className="try-row" style={{ fontSize: 12 }}>
        <label className="checkbox">
          <input type="checkbox" checked={authed} onChange={e => setAuthed(e.target.checked)} />
          Signed in
        </label>
        <label className="checkbox">
          Role{" "}
          <select className="select" style={{ width: "auto" }} value={role} onChange={e => setRole(e.target.value)}>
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
          style={{ fontSize: 12 }}
        />
      )}
      {res && (
        <CodeBlock
          lang="json"
          maxHeight={360}
          title={
            <span className="row">
              <span className={cx("resp-status", res.status < 300 ? "ok" : res.status < 500 ? "bad" : "err")}>{res.status}</span>
              <span className="faint row" style={{ gap: 4 }}>
                <Clock width={11} />
                {res.latencyMs} ms
              </span>
              {res.endpointId && <span className="faint mono">{res.endpointId}</span>}
            </span>
          }
          code={res.body == null ? "// 204 No Content" : JSON.stringify(res.body, null, 2)}
        />
      )}
    </div>
  );
}
