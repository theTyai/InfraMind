import { useEffect, useMemo, useState } from "react";
import { Play, RotateCcw } from "lucide-react";
import { compile } from "@inframind/engine";
import { SystemDrawing } from "../../components/Bench";
import { StageRack, STAGE_WORDS } from "../../components/StageRack";
import { Button } from "../../components/ui";
import { useInView, useReducedMotion } from "../../lib/motion";
import { plural } from "../../lib/format";
import { booking } from "./examples";

const IDS = Object.keys(STAGE_WORDS);
const TICK = 1500;

/** The eight real stages, replayed from a finished example. */
export function Replay() {
  const reduced = useReducedMotion();
  const [ref, inView] = useInView({ threshold: 0.35 });
  const [stage, setStage] = useState(-1); // the stage at work; IDS.length when all are done
  const done = stage >= IDS.length;
  useEffect(() => {
    if (inView && stage === -1) setStage(reduced ? IDS.length : 0);
  }, [inView, stage, reduced]);
  useEffect(() => {
    if (!inView || stage < 0 || done) return;
    const t = setTimeout(() => setStage(s => s + 1), TICK);
    return () => clearTimeout(t);
  }, [inView, stage, done]);

  const report = useMemo(() => compile(booking), []);
  const after = id => stage > IDS.indexOf(id);
  const stages = IDS.map((id, i) => ({ id, status: i < stage ? "completed" : i === stage ? "active" : "pending" }));
  const facts = [
    ["requirements", plural(booking.requirements.length, "requirement"), booking.requirements[0].title],
    ["components", plural(booking.components.length, "part"), booking.components.slice(0, 2).map(c => c.name).join(", ")],
    ["database", plural(booking.collections.length, "collection"), booking.collections.slice(0, 3).map(c => c.name).join(", ")],
    ["api", plural(booking.endpoints.length, "API request"), booking.endpoints[2].summary],
    ["architecture", plural(booking.workflows.length, "flow"), booking.workflows[0].name],
    ["validation", `${report.counts.passed} checks passed`, `${plural(report.counts.warnings, "thing")} to review`]
  ];
  return (
    <section className="replay" data-theme="dark" ref={ref}>
      <div className="container">
        <div className="section-head">
          <h2 className="display">Eight stages, all in the open</h2>
          <p>You watch the blueprint being made, stage by stage. If one fails you see which and why, and carry on from there.</p>
        </div>
        <StageRack stages={stages} />
        <div className="replay-body">
          <div className="replay-stage">
            <SystemDrawing bp={booking} mode="LR" shown={after("components") ? undefined : 0} traffic={done} />
          </div>
          <ul className="replay-facts" aria-live="polite">
            {facts.map(([id, count, detail]) => (
              <li key={id} className={after(id) ? "on" : undefined}>
                <strong>{count}</strong>
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="replay-foot">
          <Button variant="primary" size="lg" icon={done ? <RotateCcw /> : <Play />} onClick={() => setStage(0)}>
            {done ? "Play it again" : "Start over"}
          </Button>
          <p>A replay of the finished {booking.project.name} example, sped up. A real one takes one to two minutes.</p>
        </div>
      </div>
    </section>
  );
}
