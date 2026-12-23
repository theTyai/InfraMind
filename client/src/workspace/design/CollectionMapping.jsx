import { useMemo } from "react";
import { collectionMap } from "@systemwright/engine";
import { useWorkspace } from "../WorkspaceContext";
import { Block, Links, Says } from "./parts";

/** Who creates, reads, changes and deletes a collection, and the code that does it. */
export function CollectionMapping({ collection }) {
  const { blueprint: bp, modules } = useWorkspace();
  const map = useMemo(() => collectionMap(bp, collection, modules), [bp, collection, modules]);
  const rows = [
    ["Created by", map.create],
    ["Read by", map.read],
    ["Updated by", map.update],
    ["Deleted by", map.remove]
  ];
  return (
    <>
      <Block title="In the code">
        <div className="mapping">
          <h4>Written by</h4>
          <div>
            <Links ids={map.owners} />
            {map.sharedWrites && <p className="says-old">More than one part writes here, so they must agree on the rules</p>}
            {!map.owners.length && <p className="muted">No part writes to it yet.</p>}
          </div>
          <h4>Modules</h4>
          <Links ids={map.modules} most={6} navigate />
          {rows.map(([title, ids]) => [
            <h4 key={title}>{title}</h4>,
            ids.length ? <Links key={`${title}-ids`} ids={ids} most={6} navigate /> : <p key={`${title}-none`} className="muted">No request</p>
          ])}
        </div>
      </Block>
      {map.validation.length > 0 && (
        <Block title="Rules before saving">
          <Says items={map.validation} hide={[collection.id]} />
        </Block>
      )}
    </>
  );
}
