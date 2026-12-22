import { describeChange } from "../lib/describeChange";

const WORD = { removed: "Removed", added: "Added", edited: "Edited" };
const clip = s => (s.length > 240 ? `${s.slice(0, 240)}…` : s);

/** One changed property, line by line. */
export function Delta({ field, before, after }) {
  return (
    <div className="diff-field">
      <span>{field}</span>
      <ul>
        {describeChange(before, after).map((l, i) => (
          <li key={i} className={`diff-${l.kind}`}>
            <span className="sr-only">{WORD[l.kind]}: </span>
            {clip(l.text)}
          </li>
        ))}
      </ul>
    </div>
  );
}
