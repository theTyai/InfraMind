import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plug, Unplug } from "lucide-react";
import { blastRadius } from "@inframind/engine";
import { SystemDrawing } from "../../components/Bench";
import { Button } from "../../components/ui";
import { plural } from "../../lib/format";
import { shop } from "./examples";

/** Pick a part, see what relies on it, then pull it out. */
export function Change() {
  const [picked, setPicked] = useState("CMP-orders");
  const [out, setOut] = useState(false);
  const radius = useMemo(() => blastRadius(shop, [picked]), [picked]);
  const reached = [...radius.direct, ...radius.transitive];
  const count = key => reached.filter(x => x.collection === key).length;
  const part = shop.components.find(c => c.id === picked);
  const lines = [
    [count("components"), "other part"],
    [count("endpoints"), "API request"],
    [count("collections"), "data collection"],
    [count("workflows"), "flow"]
  ].filter(([n]) => n > 0);
  const pick = id => {
    setPicked(id);
    setOut(false);
  };
  return (
    <section className="change" id="change">
      <div className="container">
        <div className="section-head">
          <h2 className="display">Pull one part. See what comes loose.</h2>
          <p>This is a real online shop. Click any part and the ones that rely on it light up. Unplug it to see which connections are left hanging.</p>
        </div>
        <div className="change-stage bench-surface">
          <SystemDrawing
            bp={shop}
            mode="LR"
            marked={[picked]}
            affected={reached.filter(x => x.collection === "components").map(x => x.id)}
            removed={out ? [picked] : undefined}
            onPick={pick}
          />
        </div>
        <div className="change-result" aria-live="polite">
          <h3>
            {out ? "Without" : "Change"} {part.name}
            {lines.length ? " and you need to look again at" : " and nothing else is affected"}
          </h3>
          <ul key={picked} className="in-turn">
            {lines.map(([n, word]) => (
              <li key={word}>
                <b>{n}</b> {plural(n, word).replace(/^\d+ /, "")}
              </li>
            ))}
          </ul>
          <div className="row wrap">
            <Button variant="primary" size="lg" icon={out ? <Plug /> : <Unplug />} onClick={() => setOut(o => !o)}>
              {out ? "Plug it back in" : "Unplug it"}
            </Button>
            <Link className="btn btn-lg" to="/demo/commerceflow/impact">
              Try a change in the demo
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
