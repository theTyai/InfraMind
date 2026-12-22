import { useState } from "react";
import { FIELD_EDITS, FIELD_TYPES, fieldEdit } from "../../lib/fieldEdit";
import { Button, Field, Input } from "../../components/ui";

/** Try an edit to one field of the picked collection. */
export function FieldChange({ collection, onPreview }) {
  const editable = collection.fields.filter(f => f.name !== "_id");
  const [field, setField] = useState(editable[0]?.name || "");
  const [edit, setEdit] = useState("remove");
  const [type, setType] = useState("String");
  const [name, setName] = useState("");
  const [error, setError] = useState(null);
  const current = editable.find(f => f.name === field);
  const adding = field === "";
  const edits = FIELD_EDITS.filter(e => !e.fits || !current || e.fits(current));
  const chosen = edits.some(e => e.id === edit) ? edit : edits[0].id;
  const needsType = adding || edits.find(e => e.id === chosen)?.needsType;
  const preview = e => {
    e.preventDefault();
    try {
      const { ops, title } = fieldEdit(collection, { field, edit: adding ? "add" : chosen, type, name });
      setError(null);
      onPreview(ops, title);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <form className="field-change" onSubmit={preview} aria-label={`Change a field of ${collection.name}`}>
      <Field label={`Or change one field of ${collection.name}`}>
        {id => (
          <select id={id} className="select" value={field} onChange={e => setField(e.target.value)}>
            {editable.map(f => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
            <option value="">Add a new required field</option>
          </select>
        )}
      </Field>
      {adding ? (
        <Field label="Name of the new field" error={error}>
          {id => <Input id={id} value={name} onChange={e => setName(e.target.value)} placeholder="phoneNumber" invalid={!!error} />}
        </Field>
      ) : (
        <Field label="What to do" error={error}>
          {id => (
            <select id={id} className="select" value={chosen} onChange={e => setEdit(e.target.value)}>
              {edits.map(e => (
                <option key={e.id} value={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {needsType && (
        <Field label={adding ? "Its type" : `New type (now ${current?.type})`}>
          {id => (
            <select id={id} className="select" value={type} onChange={e => setType(e.target.value)}>
              {FIELD_TYPES.map(t => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
        </Field>
      )}
      <Button type="submit">Preview this change</Button>
    </form>
  );
}
