import { useEffect, useRef } from "react";
import { FlowChart } from "../../components/flow/FlowChart";
import { useFlowRun } from "../../components/flow/useFlowRun";
import { useInView, useReducedMotion } from "../../lib/motion";
import { shop } from "./examples";

const checkout = shop.workflows[0];
const ENDINGS = [
  { name: "The card works", events: ["checkout", "payment_succeeded", "enqueue_fulfilment"] },
  { name: "The card is declined", events: ["checkout", "payment_failed", "give_up"], bad: true },
  { name: "Something is out of stock", events: ["checkout", "edit_cart"], guards: { "cart|checkout|pending": false }, bad: true }
];

export function Flows() {
  const [ref, inView] = useInView({ threshold: 0.45 });
  const run = useFlowRun(checkout, { active: inView });
  const started = useRef(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (inView && !started.current && !reduced) {
      started.current = true;
      run.play(ENDINGS[0]);
    }
  }, [inView, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="flows" id="flows" ref={ref}>
      <div className="container">
        <div className="section-head">
          <h2 className="display">Rehearse the bad day</h2>
          <p>Anyone can draw the happy path. Choose how this checkout goes and follow it to the end.</p>
        </div>
        <div className="endings" role="group" aria-label="Choose what happens">
          {ENDINGS.map(e => (
            <button key={e.name} aria-pressed={run.script?.name === e.name} onClick={() => run.play(e)}>
              {e.name}
            </button>
          ))}
        </div>
        <div className="flows-chart">
          <FlowChart
            wf={checkout}
            current={run.sim.current}
            visited={run.visited}
            taken={run.taken}
            travel={run.move}
            frozen={!inView}
            onArrive={run.arrive}
            onChoose={run.choose}
          />
        </div>
      </div>
    </section>
  );
}
