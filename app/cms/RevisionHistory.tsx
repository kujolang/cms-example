import { studioDate } from "../../lib/studio-date";
import { useState } from "react";
import type { Entry } from "../../lib/cms-studio-data";
import ContentPreview from "./ContentPreview";

type Snapshot = Pick<Entry,"title"|"body"|"excerpt"|"meta_json">;
type Summary = { id: number; title: string; created_at: string | number };

export default function RevisionHistory({id, page, apply}: {id:number; page:boolean; apply:(snapshot:Snapshot)=>void}) {
  const [items,setItems] = useState<Summary[]>();
  const [selected,setSelected] = useState<Snapshot>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function load(revision?:number) {
    setBusy(true);
    setSelected(undefined);
    setError("");
    try {
      const response = await fetch("/api/cms/revisions?id=" + id + (revision ? "&revision=" + revision : ""), {cache:"no-store"});
      if (!response.ok) throw new Error(response.status === 403 ? "Revision history requires CMS write access." : "Could not open this history. Refresh and try again.");
      if (revision) setSelected(await response.json() as Snapshot);
      else setItems(await response.json() as Summary[]);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "History unavailable."); }
    finally { setBusy(false); }
  }
  return <details className="model-designer">
    <summary>Revision history</summary>
    <p>Preview the last ten saves. Loading a revision replaces unsaved text, design and metadata in this editor. The current address, author, categories and publication settings stay in place.</p>
    <button type="button" className="button" disabled={busy} onClick={() => void load()}>Load recent revisions</button>
    <p role="status">{busy ? "Loading…" : error}</p>
    {items?.length === 0 && <p>This entry has no previous saves.</p>}
    {items?.map(item => <p key={item.id}><button type="button" disabled={busy} onClick={() => void load(item.id)}>Preview #{item.id} · {item.title} · {studioDate(item.created_at, true)}</button></p>)}
    {selected && <>
      <ContentPreview title={selected.title} body={selected.body} metadata={page ? selected.meta_json : undefined} />
      <button type="button" className="button" onClick={() => {
        if (window.confirm("Replace the unsaved content in this editor? You will still need to save.")) {
          apply(selected);
          setSelected(undefined);
        }
      }}>Load into editor</button>
    </>}
  </details>;
}
