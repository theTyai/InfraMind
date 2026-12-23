import { memo, useEffect, useMemo, useRef } from "react";
import { highlightLines, languageFor } from "../../lib/highlight";
import { cx } from "../../lib/format";

/** A file, line by line. `spot` marks some lines and scrolls to them. */
export const CodeText = memo(function CodeText({ path, text, spot }) {
  const lines = useMemo(() => highlightLines(text, languageFor(path)), [text, path]);
  const box = useRef(null);
  useEffect(() => {
    if (!spot) return;
    const line = box.current?.querySelector(`[data-n="${spot.from}"]`);
    if (line && box.current) box.current.scrollTop = Math.max(0, line.offsetTop - 90);
  }, [spot]);
  return (
    <pre className="code-text" ref={box} tabIndex={0} aria-label={`Text of ${path}`}>
      <code>
        {lines.map((l, i) => (
          <span key={i} data-n={i + 1} className={cx("cl", spot && i + 1 >= spot.from && i + 1 <= spot.to && "lit")}>
            <i aria-hidden>{i + 1}</i>
            <span>
              {l}
              {"\n"}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
});
