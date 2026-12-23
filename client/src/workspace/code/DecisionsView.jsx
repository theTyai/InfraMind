import { useWorkspace } from "../WorkspaceContext";
import { useCode } from "./CodeContext";
import { FileLink } from "../documents/InCode";
import { Block, Links } from "../design/parts";
import { plural } from "../../lib/format";

/** What the blueprint does not say. The code names it instead of guessing in silence. */
export function DecisionsView() {
  const { graph } = useWorkspace();
  const { impl, byPath } = useCode();
  const known = refs => refs.filter(id => graph.index.has(id));
  return (
    <article className="doc-page">
      <header className="doc-head">
        <div className="grow">
          <h2>For you to decide</h2>
          <p>
            {impl.decisions.length
              ? `The blueprint leaves ${plural(impl.decisions.length, "thing")} open. The code has a careful stand-in for each, and refuses to use the ones that matter in production until you replace them.`
              : "The blueprint answers everything the code needed to know."}
          </p>
        </div>
      </header>
      {impl.decisions.length > 0 && (
        <ol className="decide-list">
          {impl.decisions.map(d => (
            <li key={d.id}>
              <div>
                <h3>{d.title}</h3>
                <p>{d.text}</p>
                <Links ids={known(d.refs)} most={4} />
              </div>
              <div className="decide-where">
                <FileLink path={d.file} kind={byPath.get(d.file)?.kind} />
                {d.fn && <FileLink path={d.file} fn={d.fn}>{/^\w+$/.test(d.fn) ? `${d.fn}()` : d.fn}</FileLink>}
                {byPath.get(d.file)?.edit && <span className="muted">You changed this file.</span>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {impl.adaptations.length > 0 && (
        <Block title="Where the code differs from the drawing" count={impl.adaptations.length}>
          <ul className="adapted">
            {impl.adaptations.map((a, i) => (
              <li key={i}>
                <strong>{a.title}</strong>
                <p>{a.text}</p>
                <Links ids={known(a.refs)} most={4} />
              </li>
            ))}
          </ul>
        </Block>
      )}
    </article>
  );
}
