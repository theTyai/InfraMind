import { useMemo } from "react";
import { journeyParts, requestJourney } from "../../lib/journey";
import { useInView, usePlayer } from "../../lib/motion";
import { Sheet, SystemDrawing } from "../Sheet";
import { JourneyBar } from "./JourneyBar";

/** The route one request takes, drawn with only the parts it touches. Mount with a key per endpoint. */
export function RequestJourney({ bp, ep, onPick, auto = true }) {
  const steps = useMemo(() => requestJourney(bp, ep), [bp, ep]);
  const parts = useMemo(() => journeyParts(bp, steps), [bp, steps]);
  const [ref, inView] = useInView();
  const player = usePlayer(steps.length, { auto, active: inView });
  if (!steps.length) return null;
  return (
    <div ref={ref} className="request-journey">
      <Sheet>
        <SystemDrawing bp={parts} mode="LR" journey={{ steps, player }} onPick={onPick} />
        <JourneyBar player={player} steps={steps} />
      </Sheet>
    </div>
  );
}
