import { mediaType, readLimitedBody } from "./http-body";

const MAX_CATALOG_BYTES = 1024 * 1024;
const MAX_PACKAGES = 1000;
const packageKey = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const version = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export type CatalogEntry = {
  kind: "theme" | "plugin" | "blueprint";
  key: string;
  name: string;
  version: string;
  description: string;
  category: string;
  documentation_url?: string;
  source_url?: string;
  demo_url?: string;
  screenshot_url?: string;
  artifact_url?: string;
  sha256?: string;
  cms_compatibility?: string;
  dependencies: string[];
  verification: "verified" | "unverified";
  updated_at?: string;
};

export type AvailableCatalog =
  | { status: "ready"; packages: CatalogEntry[] }
  | { status: "unconfigured" | "unavailable"; packages: [] };

function invalid(): never {
  throw new Error("Invalid first-party catalog.");
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function boundedText(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) invalid();
  return value;
}

function optionalText(value: unknown, max: number) {
  return value === undefined ? undefined : boundedText(value, max);
}

function loopbackHttp(url: URL) {
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function safeUrl(value: unknown, base?: URL) {
  const url = new URL(boundedText(value, 2048), base);
  if (url.username || url.password) invalid();
  if (url.protocol === "https:" || (loopbackHttp(url) && (!base || base.origin === url.origin))) return url;
  return invalid();
}

function optionalUrl(value: unknown, base: URL) {
  return value === undefined ? undefined : safeUrl(value, base).href;
}

function parseEntry(input: unknown, source: URL): CatalogEntry {
  const entry = object(input);
  const { kind, verification = "unverified" } = entry;
  if (kind !== "theme" && kind !== "plugin" && kind !== "blueprint") invalid();
  if (verification !== "verified" && verification !== "unverified") invalid();
  const key = boundedText(entry.key, 80);
  const release = boundedText(entry.version, 128);
  if (!packageKey.test(key) || !version.test(release)) invalid();
  const dependencies = entry.dependencies ?? [];
  if (!Array.isArray(dependencies) || dependencies.length > 100 ||
      !dependencies.every((dependency: unknown) => typeof dependency === "string" && packageKey.test(dependency))) invalid();
  const sha256 = optionalText(entry.sha256, 64);
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) invalid();
  const updatedAt = optionalText(entry.updated_at, 10);
  if (updatedAt && !/^\d{4}-\d{2}-\d{2}$/.test(updatedAt)) invalid();
  return {
    kind,
    key,
    version: release,
    name: boundedText(entry.name, 180),
    description: boundedText(entry.description, 2000),
    category: boundedText(entry.category, 120),
    documentation_url: optionalUrl(entry.documentation_url, source),
    source_url: optionalUrl(entry.source_url, source),
    demo_url: optionalUrl(entry.demo_url, source),
    screenshot_url: optionalUrl(entry.screenshot_url, source),
    artifact_url: optionalUrl(entry.artifact_url, source),
    sha256,
    cms_compatibility: optionalText(entry.cms_compatibility, 128),
    dependencies,
    verification,
    updated_at: updatedAt,
  };
}

export async function loadFirstPartyCatalog(): Promise<AvailableCatalog> {
  const configured = process.env.CMS_EXTENSION_CATALOG_URL;
  if (!configured) return { status: "unconfigured", packages: [] };
  try {
    const source = safeUrl(configured);
    if (source.hash || source.search) invalid();
    const response = await fetch(source, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok || mediaType(response.headers) !== "application/json") {
      void response.body?.cancel().catch(() => {});
      invalid();
    }
    const bytes = await readLimitedBody(response, MAX_CATALOG_BYTES);
    const catalog = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (catalog.schema !== "kujo.cms.catalog/v1" || !Array.isArray(catalog.packages) ||
        catalog.packages.length > MAX_PACKAGES) invalid();
    const packages = catalog.packages.map((entry) => parseEntry(entry, source));
    const identities = new Set(packages.map(({ kind, key, version }) => `${kind}/${key}@${version}`));
    if (identities.size !== packages.length) invalid();
    return { status: "ready", packages };
  } catch {
    return { status: "unavailable", packages: [] };
  }
}
