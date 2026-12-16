"use client";
import { useState } from "react";

type Policy = {version:number; revision:number; purposes:{key:string; label:string; description:string; enabled:boolean}[]};

export default function ConsentChoices() {
  const [policy,setPolicy]=useState<Policy>();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function review(grants?:string[]) {
    setBusy(true);
    setMessage("");
    try {
      if (grants && policy) {
        const saved=await fetch("/api/cms/consent",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({expected_policy:policy.version,expected_revision:policy.revision,grants})});
        if (saved.status === 409) { setPolicy(undefined); setMessage("Your choices or the policy changed. Review the latest options before saving."); return; }
        if (!saved.ok) throw new Error();
      }
      const response=await fetch("/api/cms/consent",{cache:"no-store"});
      if (!response.ok) throw new Error();
      const next=await response.json() as Policy;
      setPolicy(next);
      setMessage(next.purposes.length ? grants ? "Saved. Your current choices are shown below." : "" : "There are no optional purposes.");
    } catch { setPolicy(undefined); setMessage("Could not confirm your choices. Review them again before retrying."); }
    finally { setBusy(false); }
  }
  return <section className="account-panel">
    <h2>Privacy choices</h2>
    <p>These choices apply to your signed-in account. You can withdraw them at any time.</p>
    <button className="button" disabled={busy} type="button" onClick={()=>void review()}>Review choices</button>
    <p role="status">{busy ? "Checking…" : message}</p>
    {policy && policy.purposes.length > 0 && <form key={policy.version+"-"+policy.revision} onSubmit={event=>{
      event.preventDefault();
      void review(new FormData(event.currentTarget).getAll("grant").map(String));
    }}>
      {policy.purposes.map(item=><p key={item.key}><label><input type="checkbox" name="grant" value={item.key} disabled={busy} defaultChecked={item.enabled}/> {item.label} — {item.description}</label></p>)}
      <button className="button" disabled={busy}>Save choices</button>
      <button className="button button-secondary" disabled={busy} type="button" onClick={()=>void review([])}>Withdraw all</button>
    </form>}
  </section>;
}
