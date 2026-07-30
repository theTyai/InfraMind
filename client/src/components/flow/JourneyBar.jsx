import { Pause, Play, RotateCcw } from "lucide-react";
import { cx } from "../../lib/format";

/** Caption and controls for a journey: what is happening now, and every step to jump to. */
export function JourneyBar({ player, steps, className, children }) {
  const { index, playing, frozen, toggle, go, count, reduced } = player;
  const finished = !playing && index === count - 1 && !frozen;
  const Icon = playing ? Pause : finished ? RotateCcw : Play;
  const label = playing ? "Pause" : finished ? "Play again" : reduced ? "Next step" : "Play";
  return (
    <div className={cx("journey-bar", className)}>
      <button className="journey-play" onClick={reduced ? () => go((index + 1) % count) : toggle} aria-label={label} title={label}>
        <Icon aria-hidden />
      </button>
      <div className="journey-words">
        <p key={index} className="journey-text">
          {steps[index]?.text}
        </p>
        <div className="journey-steps" role="group" aria-label="Steps">
          {steps.map((s, i) => (
            <button
              key={i}
              className={cx(i < index && "done", i === index && "now")}
              aria-label={`Step ${i + 1}: ${s.text}`}
              aria-current={i === index ? "step" : undefined}
              title={s.text}
              onClick={() => go(i)}
            />
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}
