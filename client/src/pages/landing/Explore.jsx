import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { designModules } from "@systemwright/engine";
import { DEMOS } from "@systemwright/engine/demos";
import { useEvery, useInView } from "../../lib/motion";
import { MethodBadge } from "../../components/ui";
import { Plan } from "./Plan";

const SHOP = DEMOS.find((d) => d.slug === "commerceflow").blueprint;
const TOUR = ["CMP-orders", "CMP-catalog", "CMP-pay"].filter((id) => SHOP.components.some((c) => c.id === id));

function about(id) {
  const modules = designModules(SHOP);
  const part = SHOP.components.find((c) => c.id === id);
  const name = (x) => SHOP.components.find((c) => c.id === x);
  const own = modules.filter((m) => m.component === id);
  const endpoints = SHOP.endpoints.filter((e) => e.component === id);
  const collections = SHOP.collections.filter((c) => c.component === id || endpoints.some((e) => e.collections.includes(c.id)));
  return {
    part, endpoints, collections, modules: own,
    needs: SHOP.connections.filter((c) => c.from === id).map((c) => ({ ...c, part: name(c.to) })),
    usedBy: SHOP.connections.filter((c) => c.to === id).map((c) => ({ ...c, part: name(c.from) })),
    duties: SHOP.requirements.filter((r) => (part.requirements || []).includes(r.id)),
    workflows: SHOP.workflows.filter((w) => w.transitions.some((t) => endpoints.some((e) => e.id === t.endpoint)))
  };
}

/** Pick any part of a real system and see everything that hangs on it. */
export function Explore() {
  const [ref, inView] = useInView({ threshold: 0.4 });
  const [picked, setPicked] = useState(TOUR[0] || SHOP.components[2].id);
  const [turns, setTurns] = useState(0);
  // Shows two more parts by itself, then waits for someone to pick.
  useEvery(4600, inView && turns < TOUR.length - 1, () => { setTurns((t) => t + 1); setPicked(TOUR[turns + 1]); });
  const facts = useMemo(() => about(picked), [picked]);
  const pick = (id) => { setTurns(99); setPicked(id); };
  return (
    <section className="explore" ref={ref}>
      <div className="container">
        <h2>Ask any part what it does, and who depends on it</h2>
      </div>
      <div className="explore-stage"><Plan bp={SHOP} focus={picked} onPick={pick} label="Parts of an online shop. Pick one to see what it is connected to." /></div>
      <div className="container explore-facts" key={picked}>
        <div className="explore-who">
          <h3>{facts.part.name}</h3>
          <p>{facts.part.description}</p>
          <p className="explore-lines">
            {facts.needs.length > 0 && <span className="out">Needs {facts.needs.map((n) => n.part.name).join(", ")}</span>}
            {facts.usedBy.length > 0 && <span className="in">Used by {facts.usedBy.map((n) => n.part.name).join(", ")}</span>}
          </p>
        </div>
        <Column title="Is responsible for" items={facts.duties} show={(r) => r.title} none="Nothing on its own. Others use it." />
        <Column title="Answers" items={facts.endpoints} show={(e) => <><MethodBadge method={e.method} /> <code>{e.path.replace("/api", "")}</code></>} none="No API of its own." />
        <Column title="Works with" items={facts.collections} show={(c) => <code>{c.name}</code>} none="No stored data." />
        <Column title="Takes part in" items={facts.workflows} show={(w) => w.name} none="No written workflow." />
      </div>
      <div className="container"><Link className="text-link" to="/demo/commerceflow/architecture">Open this map</Link></div>
    </section>
  );
}

const MOST = 5;
function Column({ title, items, show, none }) {
  return (
    <div className="explore-column">
      <h4>{title}</h4>
      {items.length ? (
        <ul>
          {items.slice(0, MOST).map((x, i) => <li key={x.id} style={{ "--i": i }}>{show(x)}</li>)}
          {items.length > MOST && <li className="more">and {items.length - MOST} more</li>}
        </ul>
      ) : <p>{none}</p>}
    </div>
  );
}
