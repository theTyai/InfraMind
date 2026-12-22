import { m, SPRING } from "./Motion";
import { Button } from "./ui";

const LOOSE = "M4 20 C30 20 40 34 44 62";
const PLUGGED = "M4 20 C34 48 62 48 92 20";

/** One sentence in, one blueprint out. The cable plugs in as soon as there is something to send. */
export function IdeaBar({ id, value, onChange, placeholder, action, onSubmit, label }) {
  const ready = value.trim().length > 0;
  const send = e => {
    e.preventDefault();
    onSubmit(value.trim());
  };
  return (
    <form className={`idea-bar${ready ? " ready" : ""}`} onSubmit={send}>
      <textarea
        id={id}
        aria-label={label}
        rows={2}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => e.key === "Enter" && !e.shiftKey && send(e)}
        placeholder={placeholder}
      />
      <svg className="idea-wire" viewBox="0 0 96 70" aria-hidden>
        <m.path className="cable-shade" initial={false} animate={{ d: ready ? PLUGGED : LOOSE }} transition={SPRING.loose} />
        <m.path className="cable-core" initial={false} animate={{ d: ready ? PLUGGED : LOOSE }} transition={SPRING.loose} />
        <circle className="plug-ring" cx="4" cy="20" r="6.5" />
        <circle className="idea-socket" cx="92" cy="20" r="6.5" />
      </svg>
      <Button type="submit" variant="primary" size="lg">
        {action}
      </Button>
    </form>
  );
}
