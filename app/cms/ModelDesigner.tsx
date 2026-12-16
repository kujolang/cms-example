import { useState, type FormEvent } from "react";

export default function ModelDesigner() {
  const [rows, setRows] = useState([{ id: 0, type: "text" }]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const fields = Object.create(null);
    for (const { id, type } of rows) {
      const key = value("key" + id);
      if (Object.hasOwn(fields, key)) return setMessage("Each field needs a unique key.");
      fields[key] = { type, label: value("label" + id), required: data.has("required" + id),
        ...(type.endsWith("select") && { choices: value("choices" + id).split("\n").map(item => item.trim()) }),
        ...(type === "relationship" && { content_type: value("target" + id) }) };
    }
    setBusy(true);
    try {
      const response = await fetch("/api/cms/models", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type_key: value("key"), label: value("plural"), singular_label: value("singular"), fields }) });
      if (response.status === 201) { window.location.assign("/cms/content/new?model=" + encodeURIComponent(value("key"))); return; }
      const failure = await response.json() as { message?: unknown };
      setMessage(typeof failure?.message === "string" ? failure.message : "Could not confirm creation.");
    } catch { setMessage("Creation unconfirmed. Check your models before retrying."); }
    setBusy(false);
  }
  return <details className="model-designer"><summary>Create a content model</summary>
    <p>Choose permanent keys for a new kind of entry. Creating a model opens a blank entry editor.</p>
    <form onSubmit={create}><fieldset disabled={busy}>
      <label>Model key<input name="key" required pattern="[a-z][a-z0-9_\-]{1,63}" placeholder="event" /></label>
      <label>Singular name<input name="singular" required minLength={2} maxLength={100} placeholder="Event" /></label>
      <label>Plural name<input name="plural" required minLength={2} maxLength={100} placeholder="Events" /></label>
      {rows.map(({ id, type }, index) => <fieldset key={id}><legend>Field {index + 1}</legend>
        <label>Field key<input required name={"key" + id} pattern="[a-z][a-z0-9_\-]{0,63}" /></label>
        <label>Label<input required name={"label" + id} maxLength={160} /></label>
        <label>Type<select value={type} onChange={e => setRows(rows.map(row => row.id === id ? { id, type: e.target.value } : row))}>
          {["text","number","date","boolean","media","relationship","select","multi_select"].map(option =>
            <option key={option} value={option}>{option.replace("_", " ")}</option>)}</select></label>
        {type.endsWith("select") && <label>Choices, one per line<textarea required name={"choices" + id} /></label>}
        {type === "relationship" && <label>Related model key<input required name={"target" + id} /></label>}
        <label><input type="checkbox" name={"required" + id} /> Required</label>
        <button type="button" disabled={rows.length === 1} onClick={() => setRows(rows.filter(row => row.id !== id))}>Remove field</button>
      </fieldset>)}
      <button type="button" disabled={rows.length >= 32} onClick={() => setRows([...rows, { id: rows[rows.length - 1].id + 1, type: "text" }])}>Add field</button>
      <button className="primary-button" type="submit">Create model</button>
    </fieldset><p role="status">{message}</p></form></details>;
}
