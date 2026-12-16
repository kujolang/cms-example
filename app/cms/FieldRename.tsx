import { useState } from "react";
import type { ContentType } from "../../lib/cms-studio-data";
import { compileDefinition } from "../../lib/custom-fields.mjs";

type Plan = {checked:number; affected:number; plan_sha256:string; applied:boolean};

export default function FieldRename({models}:{models:ContentType[]}) {
  const [selection,setSelection]=useState("");
  const [to,setTo]=useState("");
  const [plan,setPlan]=useState<Plan>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const choices=models.flatMap(model=>{
    if(model.is_system || !model.supports_json) return [];
    try {
      const definition=JSON.parse(model.supports_json).custom_fields;
      if(!definition) return [];
      compileDefinition(definition);
      return Object.keys(definition.fields).map(from=>({model,from,value:model.id+"/"+from}));
    } catch { return []; }
  });
  if(!choices.length) return null;
  const chosen=choices.find(item=>item.value===selection);
  function clear(){ setPlan(undefined); setError(""); }
  async function submit(apply:boolean){
    if(!chosen || busy || (apply && !plan)) return;
    setBusy(true);
    setError("");
    try {
      const result=await fetch("/api/cms/models/rename",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:chosen.model.id,from:chosen.from,to,expected_plan:apply ? plan?.plan_sha256 : undefined})});
      const data=await result.json() as Plan & {message?:string};
      if(!result.ok) throw new Error(data.message || "Could not check the model.");
      setPlan(data);
    } catch(e){ setPlan(undefined); setError(e instanceof Error ? e.message : "Check the model before retrying."); }
    finally { setBusy(false); }
  }
  return <details className="model-designer">
    <summary>Rename a model field</summary>
    <p>Preview a top-level key change across drafts and published entries. Update any templates or integrations that use the old key separately.</p>
    <fieldset disabled={busy || plan?.applied}>
      <label>Model and field<select value={selection} onChange={e=>{clear(); setSelection(e.target.value);}}>
        <option value="">Select a field</option>
        {choices.map(item=><option key={item.value} value={item.value}>{item.model.label} / {item.from}</option>)}
      </select></label>
      <label>New field key<input maxLength={64} value={to} onChange={e=>{clear();setTo(e.target.value);}} /></label>
      <button type="button" disabled={!chosen || !to || to===chosen.from} onClick={()=>void submit(false)}>Preview impact</button>
    </fieldset>
    <p role="status">{busy ? "Checking the model…" : error}</p>
    {plan && chosen && (plan.applied ? <p>Renamed {chosen.from} to {to} in {plan.affected} entries. <button type="button" onClick={()=>window.location.reload()}>Reload models</button> To reverse this change, preview a rename from {to} to {chosen.from} after reloading.</p> :
      <div><p>{chosen.model.label} · {plan.checked} entries checked. Rename {chosen.from} to {to} in the model and {plan.affected} entries. CMS saves a revision of each affected entry.</p>
      <button type="button" className="button" disabled={busy} onClick={()=>void submit(true)}>Apply reviewed rename</button></div>)}
  </details>;
}
