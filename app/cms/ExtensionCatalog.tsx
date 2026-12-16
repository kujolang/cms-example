"use client";
/* eslint-disable @next/next/no-img-element */

import type { ExtensionAccess } from "../../lib/studio-access";
import { offeredInStudio, suiteFor, noticeFor } from "../../lib/plugin-guide";
import { useEffect, useState } from "react";
import { IconDownload, IconExternalLink } from "@tabler/icons-react";
import type { InstalledExtension } from "../../lib/cms-studio-data";
import type { AvailableCatalog, CatalogEntry } from "../../lib/first-party-catalog";

const kinds = { theme: "Themes", plugin: "Plugins", blueprint: "Website blueprints" } as const;
const stableVersion = /^\d+\.\d+\.\d+$/;
const versionOrder = new Intl.Collator("en", { numeric: true });

export default function ExtensionCatalog({
  kind,
  access,
  library,
  refreshKey,
  load,
  install,
}: {
  kind: "theme" | "plugin";
  access?: ExtensionAccess;
  library: { themes: InstalledExtension[]; plugins: InstalledExtension[] } | undefined;
  refreshKey: number;
  load: (signal: AbortSignal) => Promise<AvailableCatalog>;
  install: (kind: "theme" | "plugin", entry: CatalogEntry) => void;
}) {
  const [result, setResult] = useState<AvailableCatalog | null>(null);
  const [catalogKind, setCatalogKind] = useState<CatalogEntry["kind"]>(kind);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [verification, setVerification] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then((value) => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ status: "unavailable", packages: [] });
    });
    return () => controller.abort();
  }, [load, refreshKey]);

  const packages = result?.packages.filter((entry) => entry.kind === catalogKind && offeredInStudio(entry)) ?? [];
  const categories = [...new Set(packages.map((entry) => entry.category))].sort();
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = packages.filter((entry) =>
    (!category || entry.category === category) && (!verification || entry.verification === verification) &&
    terms.every((term) => [entry.name, entry.key, entry.kind === "plugin" ? suiteFor(entry.key) : "", entry.description, entry.category, ...entry.dependencies]
      .some((field) => field.toLowerCase().includes(term))),
  );
  const installedByKey = new Map(
    (catalogKind === "theme" ? library?.themes : catalogKind === "plugin" ? library?.plugins : [])
      ?.map((entry) => [entry.manifest.key, entry]),
  );

  return <section className="extension-library" aria-labelledby="available-extensions-title">
    <header className="extension-library-head"><h2 id="available-extensions-title">First-party catalog</h2></header>
    {result === null && <p className="extension-library-status" role="status">Loading the catalog…</p>}
    {result?.status === "unconfigured" && <p className="extension-library-status">Set CMS_EXTENSION_CATALOG_URL on the Studio server to browse a catalog.</p>}
    {result?.status === "unavailable" && <p className="extension-library-status" role="status">The catalog is unavailable. You can still manage installed packages.</p>}
    {result?.status === "ready" && <>
      <div className="extension-filters">
        <label>Search packages<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label>Package type<select value={catalogKind} onChange={(event) => {
          setCatalogKind(event.target.value as CatalogEntry["kind"]);
          setCategory("");
        }}>{Object.entries(kinds).filter(([key]) => key === kind || (key === "theme" ? access?.themes : key === "plugin" ? access?.plugins : access?.blueprints)).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">All categories</option>
          {categories.map((value) => <option key={value}>{value}</option>)}
        </select></label>
        <label>Verification<select value={verification} onChange={(event) => setVerification(event.target.value)}>
          <option value="">Any verification status</option>
          <option value="verified">Catalog verified</option>
          <option value="unverified">Unverified</option>
        </select></label>
      </div>
      <p className="extension-library-status" role="status">{matches.length} {matches.length === 1 ? "result" : "results"}</p>
      <div className="extension-grid">
        {matches.map((entry) => {
          const installed = installedByKey.get(entry.key);
          const verifiedArchive = entry.verification === "verified" && Boolean(entry.artifact_url && entry.sha256);
          const installKind = entry.kind === "blueprint" ? null : entry.kind;
          const update = verifiedArchive && installed && stableVersion.test(entry.version) &&
            stableVersion.test(installed.manifest.version) && versionOrder.compare(entry.version, installed.manifest.version) > 0;
          return <article className="extension-card extension-catalog-card" key={`${entry.kind}/${entry.key}@${entry.version}`}>
            {entry.screenshot_url && <img className="extension-catalog-image" src={entry.screenshot_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
            <div className="extension-card-body">
              <div className="extension-title"><div><h3>{entry.name}</h3><span>v{entry.version}</span></div></div>
              <p>{entry.description}</p>
              {entry.kind === "plugin" && <><strong>{suiteFor(entry.key)}</strong>{noticeFor(entry.key) && <p>{noticeFor(entry.key)}</p>}</>}
              <div className="extension-tags">
                <span>{entry.category}</span>
                <span>{entry.verification === "verified" ? "Catalog verified" : "Unverified"}</span>
                {installed && <span>Installed v{installed.manifest.version}</span>}
                {update && <span>Update available</span>}
              </div>
              <dl className="extension-catalog-meta">
                <div><dt>CMS compatibility</dt><dd>{entry.cms_compatibility}</dd></div>
                {entry.dependencies.length > 0 && <div><dt>Dependencies</dt><dd>{entry.dependencies.join(", ")}</dd></div>}
                <div><dt>Updated</dt><dd><time dateTime={entry.updated_at}>{entry.updated_at}</time></dd></div>
                {entry.sha256 && <div><dt>SHA-256</dt><dd><code>{entry.sha256}</code></dd></div>}
              </dl>
              <div className="extension-card-actions">
                {verifiedArchive && installKind && <button type="button" className="button button-small" onClick={() => install(installKind, entry)}>Upload this release</button>}
                {entry.artifact_url && <a className="button button-small button-quiet" href={entry.artifact_url} target="_blank" rel="noreferrer"><IconDownload size={16} />Download release</a>}
                {entry.documentation_url && <a className="button button-small button-quiet" href={entry.documentation_url} target="_blank" rel="noreferrer"><IconExternalLink size={16} />Docs</a>}
                {entry.source_url && <a className="button button-small button-quiet" href={entry.source_url} target="_blank" rel="noreferrer"><IconExternalLink size={16} />Source</a>}
                {entry.demo_url && <a className="button button-small button-quiet" href={entry.demo_url} target="_blank" rel="noreferrer"><IconExternalLink size={16} />Demo</a>}
              </div>
            </div>
          </article>;
        })}
      </div>
    </>}
  </section>;
}
