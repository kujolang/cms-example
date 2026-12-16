import { compileDefinition, validateFields } from "../../lib/custom-fields.mjs";
import type { ContentType, Media } from "../../lib/cms-studio-data";

type Rule = { type: string; label?: string; required?: boolean; fields?: Rules; choices?: string[];
  min?: number | string; max?: number | string; integer?: boolean; content_type?: string };
type Rules = Record<string, Rule>;
type Values = Record<string, unknown>;

function modelDefinition(model?: ContentType) {
  const definition = JSON.parse(model?.supports_json || "{}")?.custom_fields;
  if (definition !== undefined) compileDefinition(definition);
  return definition as { fields: Rules } | undefined;
}

export function normalizeFields(model: ContentType | undefined, meta: Values) {
  const definition = modelDefinition(model);
  if (definition) meta.custom_fields = validateFields(definition, meta.custom_fields ?? {}).values;
}

function Fields({ rules, values, change, media }: { rules: Rules; values: Values; change: (next: Values) => void; media: Media[] }) {
  return <>{Object.entries(rules).map(([key, rule]) => {
    const value = values[key];
    const set = (next: unknown) => {
      const updated = { ...values };
      if (next === undefined) delete updated[key];
      else updated[key] = next;
      change(updated);
    };
    const label = (rule.label || key.replaceAll("_", " ")) + (rule.required ? " *" : "");
    const raw = typeof value === "string" || typeof value === "number" ? String(value) : "";
    const rows = Array.isArray(value) ? value.slice(0, 50) : [];
    if (Array.isArray(value) && value.length > 50) return <p key={key} role="alert">{label} exceeds the item limit. Review advanced metadata.</p>;
    if (rule.type === "group" && rule.fields) return <fieldset key={key}><legend>{label}</legend>
      <Fields rules={rule.fields} values={(value ?? {}) as Values} media={media} change={next => set(Object.keys(next).length ? next : undefined)} />
    </fieldset>;
    if (rule.type === "repeater" && rule.fields) return <fieldset key={key}><legend>{label}</legend>
      {rows.map((row, index) => <fieldset key={index}><legend>Item {index + 1}</legend>
        <Fields rules={rule.fields!} values={row ?? {}} media={media} change={next => set(rows.map((old,i) => i === index ? next : old))} />
        <button type="button" onClick={() => set(rows.filter((_,i) => i !== index))}>Remove item {index + 1}</button>
      </fieldset>)}
      <button type="button" disabled={rows.length >= Number(rule.max ?? 50)} onClick={() => set([...rows,{}])}>Add item</button>
    </fieldset>;
    if (rule.type === "boolean") return <label key={key}>{label}<select value={typeof value === "boolean" ? String(value) : ""} onChange={e => set(e.target.value ? e.target.value === "true" : undefined)}>
      <option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select></label>;
    if (rule.type === "multi_select") return <fieldset key={key}><legend>{label}</legend>
      {rule.choices?.map(choice => <label key={choice}><input type="checkbox" checked={rows.includes(choice)}
        onChange={e => set(e.target.checked ? [...rows,choice] : rows.filter(item => item !== choice))} />{choice}</label>)}
    </fieldset>;
    if (rule.type === "select" || rule.type === "media") return <label key={key}>{label}
      <select value={raw} onChange={e => set(!e.target.value ? undefined : rule.type === "media" ? Number(e.target.value) : e.target.value)}>
        <option value="">Choose</option>
        {rule.type === "media" ? <>
          {raw && !media.some(item => String(item.id) === raw) && <option value={raw}>Media #{raw}</option>}
          {media.map(item => <option key={item.id} value={item.id}>{item.filename}</option>)}
        </> : rule.choices?.map(choice => <option key={choice}>{choice}</option>)}
      </select></label>;
    const numeric = rule.type === "number" || rule.type === "relationship";
    return <label key={key}>{label}{rule.type === "relationship" && " · " + rule.content_type + " ID"}
      <input type={numeric ? "number" : rule.type === "date" ? "date" : "text"} value={raw}
        min={rule.type === "relationship" ? 1 : rule.min} max={rule.max} maxLength={rule.type === "text" ? Number(rule.max ?? 8192) : undefined}
        step={numeric ? rule.integer || rule.type === "relationship" ? 1 : "any" : undefined}
        onChange={e => set(!e.target.value ? undefined : numeric ? Number(e.target.value) : e.target.value)} />
    </label>;
  })}</>;
}

export default function ModelFields({ model, metadata, onChange, media }: {
  model?: ContentType; metadata: string; onChange: (value: string) => void; media: Media[];
}) {
  let definition, meta;
  try {
    definition = modelDefinition(model);
    meta = JSON.parse(metadata || "{}");
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error();
  } catch { return <p role="alert">Check the model definition and advanced metadata before editing fields.</p>; }
  if (!definition) return null;
  const values = meta.custom_fields ?? {};
  if (JSON.stringify(values).length > 65536 || !values || typeof values !== "object" || Array.isArray(values)) {
    return <p role="alert">Review the stored custom fields in advanced metadata before editing.</p>;
  }
  let issue = "";
  try { validateFields(definition, values); } catch (error) { issue = error instanceof Error ? error.message : "Review field values."; }
  return <fieldset className="model-fields wide"><legend>Custom fields</legend>
    <Fields rules={definition.fields} values={values} media={media} change={next => onChange(JSON.stringify({...meta,custom_fields:next},null,2))} />
    {issue && <p role="status">{issue}</p>}
  </fieldset>;
}
