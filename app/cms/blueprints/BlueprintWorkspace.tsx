"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { BlueprintApply, BlueprintCatalog, BlueprintPreview } from "../../../lib/blueprint-operator";

async function blueprintRequest<T>(query = "", options?: RequestInit) {
  const response = await fetch("/api/cms/blueprints" + query, options);
  const result = await response.json() as { ok: boolean; data?: T; error?: string };
  if (!response.ok || !result.ok || result.data === undefined) throw new Error(result.error ?? "The blueprint operation failed.");
  return result.data;
}

export default function BlueprintWorkspace() {
  const [items, setItems] = useState<BlueprintCatalog["items"]>([]);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<BlueprintPreview | null>(null);
  const [receipt, setReceipt] = useState<BlueprintApply | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void blueprintRequest<BlueprintCatalog>("", { signal: controller.signal }).then(result => {
      setItems(result.items);
      setSelected(result.items[0]?.id ?? "");
    }).catch(error => {
      if (!controller.signal.aborted) setNotice(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, []);

  const choose = (value: string) => {
    setSelected(value);
    setPreview(null);
    setReceipt(null);
    setConfirmed(false);
    setNotice("");
  };

  const loadPreview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setPreview(null);
    setConfirmed(false);
    setNotice("");
    try {
      setPreview(await blueprintRequest<BlueprintPreview>("?" + new URLSearchParams({ id: selected })));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to preview this blueprint.");
    } finally { setBusy(false); }
  };

  const apply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preview || preview.blocked || !confirmed || busy) return;
    setBusy(true);
    setNotice("");
    setReceipt(null);
    setConfirmed(false);
    try {
      const result = await blueprintRequest<BlueprintApply>("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: preview.id, revision: preview.revision, publish_demo: true }),
      });
      setReceipt(result);
      setNotice(result.blocked ? "The import stopped. Review the completed changes and run a new preview." :
        result.applied.length ? "Blueprint applied." : "The blueprint is already applied.");
      setPreview(null);
    } catch (error) {
      setPreview(null);
      setNotice(error instanceof Error ? error.message : "The import could not finish. Run a new preview.");
    } finally { setBusy(false); }
  };

  const conflicts = preview?.rows.filter(row => row.state === "conflict") ?? [];
  const creates = preview?.rows.filter(row => row.state === "create").length ?? 0;
  return <section className="blueprint-workspace" aria-label="Blueprint installer">
    {items.length > 0 && <form className="extension-filters" onSubmit={loadPreview}>
      <label>Blueprint<select value={selected} disabled={busy} onChange={(event) => choose(event.target.value)}>
        {items.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
      </select></label>
      <button type="submit" className="button" disabled={busy || !selected}>Preview blueprint</button>
    </form>}
    {busy && <p role="status">{preview ? "Applying blueprint…" : items.length ? "Checking CMS…" : "Loading blueprints…"}</p>}
    {notice && <p className="extensions-notice" role="status">{notice}</p>}
    {preview && <article className="blueprint-preview">
      <h2>{preview.name}</h2>
      <p>{preview.blocked ? "Resolve the requirements below before applying." : `${creates} new resources to publish or configure.`}</p>
      <h3>Dependencies</h3>
      <ul>{preview.dependencies.map(item => <li key={item.kind + "/" + item.key}>
        {item.key} v{item.version} · {item.status.replaceAll("-", " ")}{item.required ? "" : " · optional"}
      </li>)}</ul>
      {preview.missingEnvironment.length > 0 && <><h3>Missing operator configuration</h3><ul>
        {preview.missingEnvironment.map(name => <li key={name}><code>{name}</code></li>)}
      </ul></>}
      {conflicts.length > 0 && <><h3>Conflicts</h3><ul>{conflicts.map(row =>
        <li key={row.kind + "/" + row.identity}>{row.kind.replaceAll("_", " ")} · {row.identity}</li>,
      )}</ul></>}
      <details><summary>Expected theme and plugin settings</summary>
        {preview.configuration.filter(item => Object.keys(item.settings).length).map(item => <div key={item.key}>
          <h4>{item.key}</h4><pre>{JSON.stringify(item.settings, null, 2)}</pre>
        </div>)}
      </details>
      <details><summary>Planned resources</summary><ul>{preview.rows.map(row =>
        <li key={row.kind + "/" + row.identity}>{row.kind.replaceAll("_", " ")} · {row.identity} · {row.state}</li>,
      )}</ul></details>
      {([["Setup", preview.setup], ["Validation", preview.validation], ["Recovery", preview.recovery]] as const).map(([title, notes]) =>
        notes.length > 0 && <details key={title}><summary>{title}</summary><ol>{notes.map(note => <li key={note}>{note}</li>)}</ol></details>,
      )}
      {!preview.blocked && <form onSubmit={apply}>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} /> Publish the demo content and create the listed resources.</label>
        <button type="submit" className="button" disabled={!confirmed || busy}>Apply blueprint</button>
      </form>}
    </article>}
    {receipt && receipt.applied.length > 0 && <article className="blueprint-preview">
      <h2>Created resources</h2>
      <ul>{receipt.applied.map(item => <li key={item.ref}>{item.ref} · CMS ID {item.id}</li>)}</ul>
    </article>}
  </section>;
}
