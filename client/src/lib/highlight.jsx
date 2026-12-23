/** Tiny, dependency-free highlighter for JSON, JS/TS, shell and YAML-ish text. */
const JS_KW =
  /\b(import|from|export|default|const|let|var|function|return|async|await|new|if|else|for|of|in|try|catch|throw|class|extends|true|false|null|undefined|typeof)\b/;

export function languageFor(path) {
  if (/\.json$/.test(path)) return "json";
  if (/\.(m?js|jsx|ts|tsx)$/.test(path)) return "js";
  if (/\.(sh|env|example)$/.test(path) || /^curl/.test(path)) return "sh";
  if (/\.mmd$/.test(path)) return "mermaid";
  return "text";
}

function tokenizeLine(line, lang) {
  if (lang === "text") return [line];
  if (lang === "js" && /^\s*(\/\*|\*\/|\* |\*$)/.test(line)) return [<span key="0" className="tok-com">{line}</span>];
  const out = [];
  const re =
    lang === "json"
      ? /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|\b(true|false|null)\b/gi
      : /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|(\b[A-Za-z_$][\w$]*\b)(?=\s*\()|(\b[A-Za-z_$][\w$]*\b)/g;
  let last = 0;
  let m;
  let i = 0;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const [full] = m;
    if (lang === "json") {
      if (m[1] && m[2]) {
        out.push(
          <span key={i++} className="tok-key">
            {m[1]}
          </span>,
          m[2]
        );
      } else if (m[1])
        out.push(
          <span key={i++} className="tok-str">
            {full}
          </span>
        );
      else if (m[3])
        out.push(
          <span key={i++} className="tok-num">
            {full}
          </span>
        );
      else
        out.push(
          <span key={i++} className="tok-kw">
            {full}
          </span>
        );
    } else {
      if (m[1] && (lang === "js" ? m[1].startsWith("//") : true))
        out.push(
          <span key={i++} className="tok-com">
            {full}
          </span>
        );
      else if (m[1]) out.push(full);
      else if (m[2])
        out.push(
          <span key={i++} className="tok-str">
            {full}
          </span>
        );
      else if (m[3])
        out.push(
          <span key={i++} className="tok-num">
            {full}
          </span>
        );
      else if (m[4])
        out.push(
          <span key={i++} className="tok-fn">
            {full}
          </span>
        );
      else if (m[5] && JS_KW.test(m[5]) && JS_KW.exec(m[5])[0] === m[5])
        out.push(
          <span key={i++} className="tok-kw">
            {full}
          </span>
        );
      else out.push(full);
    }
    last = m.index + full.length;
    if (full.length === 0) re.lastIndex++;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

export function highlight(code, lang, lineNumbers = false) {
  const lines = code.split("\n");
  return lines.map((line, idx) => (
    <span key={idx}>
      {lineNumbers && <span className="ln">{idx + 1}</span>}
      {tokenizeLine(line, lang)}
      {idx < lines.length - 1 ? "\n" : null}
    </span>
  ));
}

/** One entry for each line, for views that place the lines themselves. */
export const highlightLines = (code, lang) => code.replace(/\n$/, "").split("\n").map(line => tokenizeLine(line, lang));
