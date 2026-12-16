"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconPalette,
  IconPlug,
  IconUpload,
  IconX,
} from "@tabler/icons-react";

import { themeChecks, pluginChecks } from "../../lib/extension-checks";
import { noticeFor, suiteFor, type Setup } from "../../lib/plugin-guide";
import type { ExtensionAccess } from "../../lib/studio-access";
import { PluginTool } from "./PluginTool";
import { tools } from "../../lib/plugin-tools";
import defaults from "../../lib/plugin-defaults.json";
import ExtensionCatalog from "./ExtensionCatalog";
import type { AvailableCatalog, CatalogEntry } from "../../lib/first-party-catalog";
import type { ExtensionData, ExtensionRuntimeCheck, InstalledExtension } from "../../lib/cms-studio-data";

import type { ExtensionSettings, SettingValue, SettingsField, SettingsKind as Kind } from "../../lib/extension-settings";

async function extensionRequest<T>(options?: RequestInit, query?: URLSearchParams) {
  const response = await fetch(query ? `/api/cms/extensions?${query}` : "/api/cms/extensions", options);
  const payload = await response.json() as { ok: boolean; data?: T; error?: string };
  if (response.status === 401) {
    window.location.assign(`/cms/login?returnTo=${encodeURIComponent(window.location.pathname)}`);
    throw new Error("Sign in required.");
  }
  if (!response.ok || !payload.ok || payload.data === undefined) throw new Error(payload.error ?? "The extension request failed.");
  return payload.data;
}

function SetupPanel({ plugin }: { plugin: string }) {
  const [report, setReport] = useState<Setup | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function inspect() {
    setBusy(true);
    setMessage("Checking configuration…");
    setReport(null);
    try {
      setReport(await extensionRequest<Setup>(undefined, new URLSearchParams({ view: "setup", key: plugin })));
      setMessage("");
    } catch { setMessage("Setup unavailable. Check permissions and try again."); }
    finally { setBusy(false); }
  }
  return <div>
    <button className="button button-small button-quiet" type="button" disabled={busy} onClick={inspect}>Review setup</button>
    <div role="status">{message}{report && <>
      {report.actions.length ? <ul>{report.actions.map(action => <li key={action}>{action}</li>)}</ul> : <p>Configuration passed. Check runtime connectivity separately.</p>}
      <p>{report.abilities} declared abilities · {report.connectors} connectors</p>
    </>}</div>
  </div>;
}

function loadAvailable(signal: AbortSignal) {
  return extensionRequest<AvailableCatalog>({ signal }, new URLSearchParams({ view: "available" }));
}

function formatBytes(value = 0) {
  if (!value) return "Manifest install";
  return value < 1024 * 1024 ? `${Math.ceil(value / 1024)} KB package` : `${(value / 1024 / 1024).toFixed(1)} MB package`;
}

function settingsValue(field: SettingsField, value: string): SettingValue | undefined {
  if (field.choices) return field.choices.find((choice) => String(choice) === value);
  if (field.type === "string") return value;
  if (field.type === "boolean") return value === "" ? undefined : value === "true";
  if (!value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function SettingsInput({ field, value, onChange }: { field: SettingsField; value: string | undefined; onChange: (value: string) => void }) {
  if (field.choices || field.type === "boolean") {
    const choices = field.choices ?? [true, false];
    const selected = choices.findIndex((choice) => String(choice) === value);
    return <select value={selected < 0 ? "" : selected} onChange={(event) => onChange(String(choices[Number(event.target.value)]))}>
      <option value="" disabled>Choose a value</option>
      {choices.map((choice, index) => <option key={index} value={index}>{typeof choice === "boolean" ? (choice ? "Yes" : "No") : String(choice) || "Empty string"}</option>)}
    </select>;
  }
  if (field.type === "string") return <input type="text" maxLength={field.maxLength ?? 1024} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />;
  return <input type="number" step={field.type === "integer" ? 1 : "any"} min={field.min} max={field.max} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />;
}

function ExtensionSettingsPanel({ kind, id, name, plugin }: { plugin?: string; kind: Kind; id: number; name: string }) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [snapshot, setSnapshot] = useState<ExtensionSettings | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => {
    if (working || (Object.keys(draft).length && !window.confirm("Discard unsaved settings?"))) return;
    dialog.current?.close();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, [open]);

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setSnapshot(null);
    setDraft({});
    setFeedback("");
    setWorking(true);
    try {
      setSnapshot(await extensionRequest<ExtensionSettings>(undefined, new URLSearchParams({ view: "settings", kind, id: String(id) })));
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load extension settings.");
    } finally {
      setWorking(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!snapshot || working) return;
    const settings: Record<string, SettingValue> = {};
    for (const field of snapshot.fields) {
      if (!Object.hasOwn(draft, field.key)) continue;
      const value = settingsValue(field, draft[field.key]);
      if (value === undefined) {
        setFeedback(`Choose a value for ${field.label}.`);
        return;
      }
      if (snapshot.values[field.key] !== value) settings[field.key] = value;
    }
    if (!Object.keys(settings).length) {
      setFeedback("No settings changed.");
      return;
    }
    setWorking(true);
    setFeedback("");
    try {
      setSnapshot(await extensionRequest<ExtensionSettings>({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "saveSettings", kind, id, expected_revision: snapshot.revision, settings }),
      }));
      setDraft({});
      setFeedback("Settings saved.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to save extension settings.");
    } finally {
      setWorking(false);
    }
  };

  const panelId = `${kind}-settings-${id}`;
  const baseline = plugin && Object.hasOwn(defaults,plugin) ? defaults[plugin as keyof typeof defaults] : undefined;
  const effective: Record<string,SettingValue> = {...baseline,...snapshot?.values};
  let valid = true;
  for (const field of snapshot?.fields ?? []) {
    if (!Object.hasOwn(draft,field.key)) continue;
    const value = settingsValue(field,draft[field.key]);
    if (value === undefined || (typeof value === "number" && (!Number.isFinite(value) ||
      (field.type === "integer" && !Number.isSafeInteger(value)) ||
      value < (field.min ?? -Infinity) || value > (field.max ?? Infinity)))) valid = false;
    else effective[field.key] = value;
  }
  const compatible = baseline && Object.entries(baseline).every(([key,value]) =>
    snapshot?.fields.some(field=>field.key===key) && typeof effective[key]===typeof value);
  const dirty = Object.keys(draft).length > 0;
  return <div className="extension-settings">
    <button type="button" className="button button-small button-secondary" aria-haspopup="dialog" aria-expanded={open}
      aria-label={`Settings for ${name}`} onClick={()=>void toggle()}>Settings{baseline?" & tools":""}</button>
    {open && <dialog ref={dialog} className="plugin-dialog" aria-labelledby={panelId} onCancel={e=>{e.preventDefault(); close();}}>
      <header><div><p className="eyebrow">{plugin?suiteFor(plugin):"Theme"}</p><h2 id={panelId}>{name}</h2></div>
        <button type="button" className="button button-small button-secondary" disabled={working} onClick={close}>Close</button>
      </header>
      {working&&!snapshot&&<p role="status">Loading settings…</p>}
      <div className="plugin-body">
        <section>
          <p className="eyebrow">Configuration</p><h3>{baseline?"Studio defaults":"Settings"}</h3>
          {baseline&&<p>Save these defaults for everyone using this workspace. Service credentials and runtime policies stay on the server.</p>}
          {snapshot && (snapshot.fields.length ? <form onSubmit={save} aria-label={`Settings for ${name}`}>
            <fieldset disabled={working}>
              {snapshot.fields.map(field=><label key={field.key}>{field.label}<SettingsInput field={field}
                value={draft[field.key] ?? (effective[field.key]===undefined?undefined:String(effective[field.key]))}
                onChange={value=>{setFeedback("");setDraft(current=>({...current,[field.key]:value}));}}/>
                {field.min!==undefined&&field.max!==undefined&&<small>{field.min} to {field.max}</small>}
              </label>)}
              <div className="tool-actions">
                <button className="button button-small" disabled={!dirty||!valid} type="submit">{working?"Saving…":"Save settings"}</button>
                <button className="button button-small button-quiet" type="button" disabled={!dirty} onClick={()=>{setDraft({});setFeedback("");}}>Undo edits</button>
                {compatible&&<button type="button" className="button button-small button-quiet" onClick={()=>{
                  setDraft(Object.fromEntries(Object.entries(baseline).map(([key,value])=>[key,String(value)])));
                  setFeedback("Defaults staged. Save to apply.");
                }}>Restore defaults</button>}
              </div>
            </fieldset>
          </form> : <p>{baseline?"Install the updated 1.0.0 ZIP with Replace or roll back to enable workspace settings.":"This package has no editable fields."}</p>)}
          <p role="status">{feedback||(!valid?"Check the field limits.":dirty?"Unsaved changes":"")}</p>
        </section>
        {plugin && compatible && Object.hasOwn(tools,plugin) && <PluginTool plugin={plugin} settings={effective}/>}
      </div>
    </dialog>}
  </div>;
}

export default function ExtensionsWorkspace({ kind, refreshKey = 0, initialData, access }: { kind: Kind; access?: ExtensionAccess; refreshKey?: number; initialData: ExtensionData | null }) {
  const [data, setData] = useState<ExtensionData | null>(initialData);
  const [showCatalog, setShowCatalog] = useState(false);
  const [query, setQuery] = useState("");
  const [suite, setSuite] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [checks, setChecks] = useState<Record<number, ExtensionRuntimeCheck>>({});
  const [release, setRelease] = useState<CatalogEntry | null>(null);
  const [installKind, setInstallKind] = useState<Kind | null>(null);
  const [replacement, setReplacement] = useState<{ item: InstalledExtension; revision: string; installedDigest: string } | null>(null);
  const [releaseDigest, setReleaseDigest] = useState("");
  const [replacementSettings, setReplacementSettings] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [activate, setActivate] = useState(false);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hydrated = useRef(Boolean(initialData));

  const refresh = async () => {
    try { setData(await extensionRequest<ExtensionData>()); }
    catch (error) { setNotice(error instanceof Error ? error.message : `${kind === "theme" ? "Themes" : "Plugins"} are unavailable.`); }
  };

  useEffect(() => {
    if (hydrated.current && refreshKey === 0) {
      hydrated.current = false;
      return;
    }
    let active = true;
    void extensionRequest<ExtensionData>().then((next) => { if (active) { setData(next); setNotice(""); } }).catch((error) => { if (active) setNotice(error instanceof Error ? error.message : `${kind === "theme" ? "Themes" : "Plugins"} are unavailable.`); });
    return () => { active = false; };
  }, [kind, refreshKey]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !installKind) return;
    dialog.showModal();
    return () => dialog.close();
  }, [installKind]);

  const openInstaller = (kind: Kind, selectedRelease: CatalogEntry | null = null) => {
    setRelease(selectedRelease);
    setReplacement(null);
    setReleaseDigest("");
    setReplacementSettings("");
    setInstallKind(kind);
    setFile(null);
    setActivate(false);
    setDragging(false);
    setNotice("");
  };

  const openReplacement = async (item: InstalledExtension) => {
    const installedDigest = item.package?.sha256;
    if (!installedDigest) return;
    setWorking(true);
    setNotice("");
    try {
      const settings = await extensionRequest<ExtensionSettings>(undefined, new URLSearchParams({
        view: "settings", kind: "plugin", id: String(item.id),
      }));
      openInstaller("plugin");
      setReplacement({ item, revision: settings.revision, installedDigest });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The installed plugin revision is unavailable.");
    } finally { setWorking(false); }
  };

  const closeInstaller = () => {
    dialogRef.current?.close();
    setInstallKind(null);
  };

  const install = async () => {
    if (!file || !installKind) { setNotice("Choose a ZIP package first."); return; }
    setWorking(true);
    try {
      const form = new FormData();
      form.set("package", file);
      form.set("kind", installKind);
      form.set("activate", String(activate));
      if (release) {
        form.set("catalogKey", release.key);
        form.set("catalogVersion", release.version);
      }
      if (replacement) {
        const digest = releaseDigest.trim().toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Enter the SHA-256 digest from trusted release metadata.");
        let settings;
        if (replacementSettings.trim()) {
          try { settings = JSON.parse(replacementSettings); } catch { throw new Error("Enter a valid JSON settings object."); }
          if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw new Error("Enter a JSON settings object.");
        }
        form.set("replacement", JSON.stringify({
          id: replacement.item.id, expected_status: replacement.item.status,
          expected_revision: replacement.revision, expected_sha256: digest,
          expected_current_sha256: replacement.installedDigest, settings,
        }));
      }
      const result = await extensionRequest<{ runtimeVerified?: boolean }>({ method: "POST", body: form });
      closeInstaller();
      if (replacement) {
        setChecks(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => Number(id) !== replacement.item.id)));
        setNotice(result.runtimeVerified ? "Plugin archive replaced. Candidate readiness verified." : "Plugin archive replaced.");
      } else setNotice(`${installKind === "theme" ? "Theme" : "Plugin"} package installed${activate ? " and marked active in CMS" : ""}.`);
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The package could not be installed.");
    } finally { setWorking(false); }
  };

  const action = async (actionName: "activateTheme" | "setPluginStatus", item: InstalledExtension, status?: "active" | "inactive") => {
    setWorking(true);
    try {
      await extensionRequest({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: actionName, id: item.id, status }) });
      setChecks(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => Number(id) !== item.id)));
      setNotice(actionName === "activateTheme" ? `${item.manifest.name} is now selected in CMS.` : `${item.manifest.name} is now ${status} in CMS.`);
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "The extension could not be updated."); }
    finally { setWorking(false); }
  };

  const checkRuntime = async (id: number) => {
    setWorking(true);
    setNotice("");
    try {
      const result = await extensionRequest<ExtensionRuntimeCheck>({ method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "checkPluginRuntime", id }) });
      setChecks(previous => ({ ...previous, [id]: result }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The plugin runtime is unavailable.");
    } finally { setWorking(false); }
  };

  const items = kind === "theme" ? data?.catalog.themes ?? [] : data?.catalog.plugins ?? [];
  const terms = query.toLowerCase().trim().split(/\s+/);
  const filtered = items.filter(({ status, manifest }) =>
    (kind !== "plugin" || !suite || suiteFor(manifest.key) === suite) &&
    (!statusFilter || status === statusFilter) &&
    terms.every((term) => [manifest.name, manifest.key, manifest.description ?? "", manifest.version]
      .some((value) => value.toLowerCase().includes(term))),
  );
  return <div className="extensions-workspace">
    <div className="extension-view-switcher" role="group" aria-label="Extension library view">
      <button type="button" className="button button-small" aria-pressed={!showCatalog} onClick={() => setShowCatalog(false)}>Installed</button>
      <button type="button" className="button button-small" aria-pressed={showCatalog} onClick={() => setShowCatalog(true)}>Browse catalog</button>
    </div>
    {notice && !installKind && <div className="extensions-notice" role="status">{notice}</div>}

    {showCatalog ? <ExtensionCatalog kind={kind} access={access} library={data?.catalog} refreshKey={refreshKey} load={loadAvailable} install={openInstaller} /> : <section className="extension-library">
      <div className="extension-library-head">
        <span className="extension-count">{kind === "theme" ? data?.catalog.counts.themes ?? 0 : data?.catalog.counts.plugins ?? 0} installed</span>
        <button type="button" className="button" onClick={() => openInstaller(kind)}><IconUpload size={18} /><span>Upload {kind} ZIP</span></button>
      </div>

      <div className="extension-filters">
        <label>Search installed {kind}s<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {kind === "plugin" && <label>Product group<select value={suite} onChange={event => setSuite(event.target.value)}>
          <option value="">All groups</option>{[...new Set(items.map(item => suiteFor(item.manifest.key)))].sort().map(group => <option key={group}>{group}</option>)}
        </select></label>}
        <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="">All statuses</option><option value="active">Active in CMS</option><option value="inactive">Inactive</option>{kind === "plugin" && <option value="blocked">Blocked</option>}
        </select></label>
      </div>
      <div className="extension-grid">
        {filtered.map((item) => {
          const active = item.status === "active";
          const repository = item.manifest.distribution?.repository || item.manifest.distribution?.homepage;
          const tags = kind === "theme" ? item.manifest.supports ?? [] : item.manifest.capabilities ?? [];
          const canCheck = access?.ai && kind === "plugin" && active && ["connector", "hybrid"].includes(item.manifest.runtime ?? "");
          const check = checks[item.id];
          const task = (kind === "theme" ? themeChecks : pluginChecks).get(item.manifest.key);
          const artwork = item.manifest.admin?.icon || (item.manifest.key === "field_notes" ? "/images/field-notes-hero.webp" : "");
          return <article className={`extension-card ${active ? "active" : ""}`} key={`${kind}-${item.id}`}
            id={kind === "plugin" ? "plugin-settings-" + item.manifest.key : undefined}>
            <div className={`extension-card-icon ${artwork ? "has-image" : ""}`}>{artwork ? <img src={artwork} alt={`${item.manifest.name} artwork`} /> : kind === "theme" ? <IconPalette size={25} /> : <IconPlug size={25} />}</div>
            <div className="extension-card-body">
              <div className="extension-title"><div><h3>{item.manifest.name}</h3><span>v{item.manifest.version}</span></div>{active ? <em><IconCheck size={14} /> Active in CMS</em> : <span className="extension-inactive">{item.status === "blocked" ? "Blocked" : "Inactive"}</span>}</div>
              <p>{item.manifest.description || `A portable ${kind} package.`}</p>
              <div className="extension-tags">{tags.slice(0, 4).map((tag) => <span key={tag}>{tag.replace(/_/g, " ")}</span>)}</div>
              <small>By {item.manifest.author?.url ? <a href={item.manifest.author.url} target="_blank" rel="noreferrer">{item.manifest.author.name || "Independent creator"}</a> : item.manifest.author?.name || "Independent creator"} · {formatBytes(item.package?.size_bytes)}</small>
              {item.package?.sha256 && <details className="extension-receipt"><summary>Package receipt</summary><p>SHA-256 <code>{item.package.sha256}</code></p></details>}
              <div className="extension-card-actions">
                {kind === "theme" && !active && <button type="button" className="button button-small" disabled={working} onClick={() => void action("activateTheme", item)}><IconCheck size={16} /><span>Activate</span></button>}
                {kind === "plugin" && <button type="button" className={`button button-small ${active ? "button-secondary" : ""}`} disabled={working} onClick={() => void action("setPluginStatus", item, active ? "inactive" : "active")}><IconPlug size={16} /><span>{active ? "Deactivate" : "Activate"}</span></button>}
                {kind === "plugin" && item.package?.sha256 && <button type="button" className="button button-small button-quiet" disabled={working} onClick={() => void openReplacement(item)}>Replace or roll back</button>}
                {canCheck && <button type="button" className="button button-small button-quiet" disabled={working} onClick={() => void checkRuntime(item.id)}>Check runtime</button>}
                {repository && <a className="button button-small button-quiet" href={repository} target="_blank" rel="noreferrer"><IconExternalLink size={16} /><span>Source</span></a>}
              </div>
              {kind === "plugin" && <>
                <strong>{suiteFor(item.manifest.key)}</strong>
                {noticeFor(item.manifest.key) && <p>{noticeFor(item.manifest.key)}</p>}
                <SetupPanel key={item.manifest.key + item.status + refreshKey} plugin={item.manifest.key} />
              </>}
              {task && <details className="extension-receipt"><summary>What to check on a test site</summary><p>{task}</p></details>}
              <ExtensionSettingsPanel plugin={kind==="plugin"?item.manifest.key:undefined} kind={kind} id={item.id} name={item.manifest.name} />
              {canCheck && check && <div role="status">
                {check.connectors.length ? <ul>{check.connectors.map(connector => <li key={connector.key}>{connector.label} · {connector.status}</li>)}</ul> : "No runtime connectors are registered."}
              </div>}
            </div>
          </article>;
        })}
        {items.length > 0 && filtered.length === 0 && <p className="extension-library-status" role="status">No installed {kind}s match these filters.</p>}
        {items.length === 0 && <div className="extensions-empty"><div>{kind === "theme" ? <IconPalette size={28} /> : <IconPlug size={28} />}</div><h3>No {kind}s installed yet</h3><p>Upload a portable ZIP to add one without touching the command line.</p><button type="button" className="button" onClick={() => openInstaller(kind)}><IconUpload size={17} /><span>Choose ZIP</span></button></div>}
      </div>
    </section>}

    <section className="extension-maker-panel"><div><h2>Create your own {kind}</h2><p>Every package has a small, documented manifest and stays in its own repository. Fork the bundled Field Notes theme or the contact form plugin, remix it, and distribute the ZIP yourself.</p></div><div><a className="button extension-starter-button" href={kind === "theme" ? "https://github.com/kujolang/cms-field-notes-theme" : "https://github.com/kujolang/cms-contact-form"} target="_blank" rel="noreferrer"><IconDownload size={17} /><span>Open starter repository</span></a></div></section>

    {installKind && <dialog ref={dialogRef} className="extension-modal" aria-labelledby="extension-install-title" onCancel={(event) => {
      event.preventDefault();
      if (!working) closeInstaller();
    }}>
        <header><div><h2 id="extension-install-title">{replacement ? `Replace ${replacement.item.manifest.name}` : `Install ${installKind}`}</h2></div><button type="button" className="icon-button" aria-label="Close installer" disabled={working} onClick={closeInstaller}><IconX size={19} /></button></header>
        <p>{replacement ? "Prepare the candidate runtime first. Use the previously verified ZIP and settings to roll back." : release ? `Upload ${release.name} v${release.version}. Studio will match its SHA-256 digest to the catalog.` : "Choose a ZIP package to register it with CMS."}</p>
        {replacement && <p>Installed v{replacement.item.manifest.version} · {replacement.item.status}
          <br /><code>{replacement.installedDigest}</code></p>}
        {notice && <div className="extensions-notice" role="alert">{notice}</div>}
        <button type="button" className={`extension-dropzone ${dragging ? "dragging" : ""}`} disabled={working} onClick={() => inputRef.current?.click()} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (!working) setFile(event.dataTransfer.files[0] ?? null); }}>
          <IconUpload size={29} /><strong>{file ? file.name : "Drop a ZIP here"}</strong><span>{file ? formatBytes(file.size) : "or click to choose a package up to 16 MB"}</span>
        </button>
        <input ref={inputRef} className="visually-hidden" type="file" tabIndex={-1} disabled={working} accept=".zip,application/zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        {replacement ? <div className="extension-filters">
          <label>Trusted release SHA-256<input value={releaseDigest} onChange={(event) => setReleaseDigest(event.target.value)} maxLength={64} disabled={working} spellCheck={false} /></label>
          <label>Replacement settings JSON (optional)<textarea value={replacementSettings} onChange={(event) => setReplacementSettings(event.target.value)} maxLength={64 * 1024} disabled={working} spellCheck={false} /></label>
        </div> : <div className="extension-activate-option"><input id="activate-extension-after-install" type="checkbox" checked={activate} disabled={working} onChange={(event) => setActivate(event.target.checked)} /><label htmlFor="activate-extension-after-install"><b>Activate after installing</b><small>{installKind === "theme" ? "CMS records the selected theme. Frontend deployment is separate." : "CMS enables the plugin’s declared integrations. Runtime configuration is separate."}</small></label></div>}
        <footer><button type="button" className="button button-secondary" disabled={working} onClick={closeInstaller}>Cancel</button><button type="button" className="button" disabled={!file || working} onClick={() => void install()}><IconUpload size={17} /><span>{working ? "Checking package…" : replacement ? "Verify and replace" : "Install now"}</span></button></footer>
    </dialog>}
  </div>;
}
