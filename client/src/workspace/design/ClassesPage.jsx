import { useMemo, useState } from "react";
import { ArrowRight, Shapes } from "lucide-react";
import { classView, patternsOf, stackOf, toMermaidClass } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Block, Links, Says } from "./parts";
import { Button, EmptyState } from "../../components/ui";
import { DiagramFrame } from "../../components/diagram/DiagramFrame";
import { ClassDiagram } from "../../components/diagram/ClassDiagram";
import { LAYER_ONE, LayerIcon } from "../../components/diagram/LayerIcon";
import { plural } from "../../lib/format";
import { usePaper } from "../documents/paper";
import { InCode } from "../documents/InCode";
import { useCode } from "../code/CodeContext";

const LAYERS = ["client", "middleware", "controller", "service", "job", "repository", "integration", "model"];

/** What the modules of one part offer, and which ones they use. */
export function ClassesPage() {
  const { blueprint: bp, modules, at, go } = useWorkspace();
  const parts = useMemo(() => bp.components.filter(c => modules.some(m => m.component === c.id)), [bp, modules]);
  const part = parts.find(c => c.id === at) || parts.find(c => c.kind === "backend") || parts[0];
  const [picked, setPicked] = useState(null);
  const [open, setOpen] = useState(() => new Set());
  const [layers, setLayers] = useState(() => new Set(LAYERS.filter(l => l !== "middleware")));
  const stack = part && stackOf(bp, part);
  const full = useMemo(() => part && classView(bp, modules, part.id, stackOf(bp, part).style), [bp, modules, part]);
  const view = useMemo(() => {
    if (!full) return null;
    const nodes = full.nodes.filter(n => layers.has(n.kind));
    const ids = new Set(nodes.map(n => n.id));
    return { ...full, nodes, edges: full.edges.filter(e => ids.has(e.from) && ids.has(e.to)) };
  }, [full, layers]);
  const mod = modules.find(m => m.id === picked);
  // The code of the picked module, or of the whole part.
  const { files } = useCode();
  usePaper(
    part && [
      ...(mod ? files.filter(f => f.module === mod.id || f.path === mod.file).map(f => ({ name: f.path, keep: true, label: `Code: ${f.path.split("/").pop()}`, text: () => f.content })) : []),
      { name: `${part.name.toLowerCase().replace(/\W+/g, "-")}.classes.mmd`, label: "Diagram (Mermaid)", text: () => toMermaidClass(view) }
    ],
    [files, mod, view, part]
  );
  if (!part) return <EmptyState icon={<Shapes />} title="Nothing to draw yet" body="Modules are worked out from the API and the data. Add an endpoint to a part and it appears here." />;
  const has = LAYERS.filter(l => full.nodes.some(n => n.kind === l));
  return (
    <article className="doc-page wide">
      <header className="doc-head">
        <div className="grow">
          <h2>{part.name}</h2>
          <p>
            {stack.style === "class" ? `${stack.label} is written with classes, so this is a class diagram.` : `${stack.label} code is usually written as modules with functions, so this shows modules and not classes.`} Click a box to see only what it is connected to.
          </p>
        </div>
        <select className="select" value={part.id} onChange={e => go("lld", "classes", { at: e.target.value })} aria-label="Part">
          {parts.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </header>
      <DiagramFrame
        title={`${plural(view.nodes.length, "module")}, ${plural(view.edges.length, "connection")}`}
        name={`${bp.project.name} ${part.name} modules`}
        source={toMermaidClass(view)}
        height={640}
        tools={
          <span className="layer-filter" role="group" aria-label="Layers to show">
            {has.map(l => (
              <button
                key={l}
                aria-pressed={layers.has(l)}
                title={`${layers.has(l) ? "Hide" : "Show"} ${LAYER_ONE[l]}`}
                aria-label={LAYER_ONE[l]}
                onClick={() =>
                  setLayers(s => {
                    const next = new Set(s);
                    next.has(l) ? next.size > 1 && next.delete(l) : next.add(l);
                    return next;
                  })
                }
              >
                <LayerIcon layer={l} />
              </button>
            ))}
          </span>
        }
        footer={
          mod && (
            <div className="picked-bar">
              <LayerIcon layer={mod.layer} size={17} />
              <div className="grow">
                <strong className="mono">{mod.name}</strong>
                <p>{mod.responsibility}</p>
              </div>
              <Button size="sm" onClick={() => go("lld", "modules", { at: mod.id })}>
                Open module <ArrowRight />
              </Button>
            </div>
          )
        }
      >
        <ClassDiagram
          view={view}
          picked={view.nodes.some(n => n.id === picked) ? picked : null}
          onPick={id => setPicked(p => (p === id ? null : id))}
          open={open}
          onOpen={id =>
            setOpen(s => {
              const next = new Set(s);
              next.has(id) ? next.delete(id) : next.add(id);
              return next;
            })
          }
        />
      </DiagramFrame>
      {mod && <InCode key={mod.id} id={mod.id} title={`${mod.name} in the code`} />}
      <Patterns part={part} />
    </article>
  );
}

function Patterns({ part }) {
  const { blueprint: bp, modules } = useWorkspace();
  const list = useMemo(() => patternsOf(bp, part, modules), [bp, part, modules]);
  if (!list.length) return null;
  return (
    <Block title="Patterns at work here" count={list.length}>
      <div className="patterns">
        {list.map(p => (
          <div key={p.name}>
            <h4>{p.name}</h4>
            <Says items={[{ source: p.source, text: p.why, refs: [] }]} />
            <Links ids={p.refs} most={2} />
          </div>
        ))}
      </div>
    </Block>
  );
}
