/** Field edits people can pick from a list, turned into the engine's patch operations. */
export const FIELD_EDITS = [
  { id: "remove", label: "Remove it" },
  { id: "type", label: "Change its type", needsType: true },
  { id: "required", label: "Make it required", fits: f => !f.required },
  { id: "unique", label: "Make it unique", fits: f => !f.unique }
];
export const FIELD_TYPES = ["String", "Number", "Boolean", "Date", "ObjectId", "Array", "Object"];

export function fieldEdit(collection, { field, edit, type, name }) {
  const fields = collection.fields || [];
  const patch = (next, title) => ({ title, ops: [{ op: "update", collection: "collections", id: collection.id, changes: { fields: next } }] });
  const change = values => fields.map(f => (f.name === field ? { ...f, ...values } : f));
  const label = `${collection.name}.${field}`;
  switch (edit) {
    case "add": {
      const clean = (name || "").trim();
      if (!/^[A-Za-z_]\w*$/.test(clean)) throw new Error("Use letters, digits and underscores for the field name, starting with a letter.");
      if (fields.some(f => f.name === clean)) throw new Error(`${collection.name} already has a field called ${clean}.`);
      return patch([...fields, { name: clean, type, required: true }], `Add ${collection.name}.${clean}`);
    }
    case "remove":
      return patch(fields.filter(f => f.name !== field), `Remove ${label}`);
    case "type":
      return patch(change({ type }), `Change ${label} to ${type}`);
    case "required":
      return patch(change({ required: true }), `Make ${label} required`);
    case "unique":
      return patch(change({ unique: true }), `Make ${label} unique`);
    default:
      throw new Error("Choose what to do with the field.");
  }
}
