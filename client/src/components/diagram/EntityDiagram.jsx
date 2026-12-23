import { useMemo } from "react";
import { ClassDiagram } from "./ClassDiagram";

/** Collections with their fields, and the links between them. */
export function EntityDiagram({ bp, onPick, picked }) {
  const view = useMemo(
    () => ({
      style: "collection",
      title: bp.project.name,
      groups: [],
      nodes: bp.collections.map(c => ({ id: c.id, name: c.name, kind: "model", methods: [], fields: c.fields.map(f => ({ name: f.name, type: f.type, key: f.primary ? "key" : f.ref ? "link" : "" })) })),
      edges: bp.collections.flatMap(c => c.fields.filter(f => f.ref && f.ref !== c.id && bp.collections.some(x => x.id === f.ref)).map(f => ({ id: `${c.id}.${f.name}`, from: c.id, to: f.ref, label: f.name, kind: "database", refs: [] })))
    }),
    [bp]
  );
  return <ClassDiagram view={view} onPick={onPick} picked={picked} />;
}
