import { readPluginMetrics, readPluginQueue } from "../../../../lib/operator-workspaces";
import { setupReport } from "../../../../lib/plugin-guide";
import { HttpBodyError, mediaType, readForm, readJsonObject } from "../../../../lib/http-body";
import { authenticateStudioIdentity, hasCapability, hasNativePermission } from "../../../../lib/cms-auth";
import { inspectExtensionPackage, MAX_ARCHIVE } from "../../../../lib/extension-package";
import { loadFirstPartyCatalog } from "../../../../lib/first-party-catalog";
import { cmsServerRequest, CmsResponseError, type CmsRequestOptions } from "../../../../lib/cms-server-client";
import { extensionSettingsPath, readExtensionSettings, settingsUpdate } from "../../../../lib/extension-settings";
import { extensionLibrary, extensionPackageReceipt, type Connector, type ExtensionData, type ExtensionRuntimeCheck, type InstalledExtension } from "../../../../lib/cms-studio-data";

function reply(data: unknown, status = 200) {
  return Response.json({ ok: status < 400, data: status < 400 ? data : undefined, error: status >= 400 ? String(data) : undefined }, { status, headers: { "Cache-Control": "no-store" } });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, Math.min(index + 0x8000, bytes.length)));
  return btoa(binary);
}

async function cmsRequest<T>(pathname: string, options: CmsRequestOptions = {}) {
  return cmsServerRequest<T>(pathname, options);
}

async function authorize(request: Request) {
  if (!sameOrigin(request)) return { response: reply("Cross-origin admin requests are not allowed.", 403) };
  const identity = await authenticateStudioIdentity(request);
  if (!identity) return { response: reply("Sign in to manage themes and plugins.", 401) };
  if (!hasCapability(identity.user, "manage_extensions")) return { response: reply("Your account cannot manage themes and plugins.", 403) };
  return { identity };
}

type ReleaseReplacement = {
  id: number;
  expected_sha256: string;
  expected_revision: string;
  expected_status: "active" | "inactive" | "blocked";
  expected_current_sha256: string;
  settings?: Record<string, unknown>;
};

function readReplacement(value: FormDataEntryValue): ReleaseReplacement | null {
  if (typeof value !== "string" || new TextEncoder().encode(value).byteLength > 66 * 1024) return null;
  let parsed;
  try { parsed = JSON.parse(value); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || Object.keys(parsed).some((key) =>
    !["id", "expected_sha256", "expected_revision", "expected_status", "expected_current_sha256", "settings"].includes(key))
    || !Number.isSafeInteger(parsed.id) || parsed.id <= 0
    || typeof parsed.expected_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(parsed.expected_sha256)
    || typeof parsed.expected_revision !== "string" || !/^[a-f0-9]{64}$/.test(parsed.expected_revision)
    || typeof parsed.expected_current_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(parsed.expected_current_sha256)
    || !["active", "inactive", "blocked"].includes(parsed.expected_status)
    || (Object.hasOwn(parsed, "settings") && (!parsed.settings || typeof parsed.settings !== "object" || Array.isArray(parsed.settings)))) return null;
  return parsed;
}

async function requestSettings(path: string, session: string, update?: NonNullable<ReturnType<typeof settingsUpdate>>) {
  try {
    const result = await cmsRequest<unknown>(path, { session, ...(update && { method: "PATCH", body: JSON.stringify(update) }) });
    const settings = readExtensionSettings(result);
    if (settings) return reply(settings);
  } catch (error) {
    if (error instanceof CmsResponseError) {
      if (error.status === 401 || error.status === 403) return reply("Your account cannot manage these settings.", error.status);
      if (error.status === 409) return reply("Settings changed in CMS. Reopen settings to load the latest values.", 409);
      if (error.status === 400 || error.status === 422) return reply("CMS rejected those settings values.", 400);
      if (error.status === 404 || error.status === 405) return reply("Settings are unavailable for this extension.", 404);
    }
  }
  return reply("CMS settings are unavailable.", 502);
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  const parameters = new URL(request.url).searchParams;
  if (parameters.get("view") === "records") {
    const page=await readPluginQueue(request,parameters.get("key")??"");
    if(page.status===200 && "data" in page)return reply(page.data);
    return reply(page.status===403?"Your account cannot read these records.":"Connect the trusted operator service and activate this plugin to read records.",page.status);
  }
  if (parameters.get("view") === "metrics") {
    const report = await readPluginMetrics(request, parameters.get("key") ?? "");
    if (report.status === 200 && "data" in report) return reply(report.data);
    return reply(report.status === 403 ? "Your account cannot read this report." :
      "The report needs an active plugin and a connected service. Check runtime in Plugins.", report.status);
  }
  if (parameters.get("view") === "setup") {
    if (!hasNativePermission(auth.identity, "admin.plugins") || !auth.identity.session) return reply("Plugin administration required.", 403);
    const key = parameters.get("key") ?? "";
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(key) || parameters.getAll("key").length !== 1) return reply("Invalid plugin.", 400);
    try {
      const state = await cmsRequest("/v1/extensions/plugins/" + key, { session: auth.identity.session });
      return reply(setupReport(key, state));
    } catch { return reply("Plugin setup could not be verified.", 502); }
  }
  if (parameters.get("view") === "available") return reply(await loadFirstPartyCatalog());
  if (parameters.get("view") === "settings") {
    const kind = parameters.get("kind");
    const path = extensionSettingsPath(kind, parameters.get("id"));
    if (!path) return reply("Choose a valid extension.", 400);
    if (!hasNativePermission(auth.identity, kind === "theme" ? "admin.settings" : "admin.plugins")) {
      return reply("Your account cannot manage these settings.", 403);
    }
    return requestSettings(path, auth.identity.session);
  }
  try {
    const [catalog, contracts] = await Promise.all([
      cmsRequest<ExtensionData["catalog"]>("/v1/extensions/manage"),
      cmsRequest<ExtensionData["contracts"]>("/v1/extensions/contracts"),
    ]);
    return reply(extensionLibrary(catalog, contracts, auth.identity.user.extensionAccess));
  } catch {
    return reply("CMS extensions are unavailable.", 502);
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const contentType = mediaType(request.headers);
    if (contentType === "multipart/form-data") {
      const form = await readForm(request, MAX_ARCHIVE + 80 * 1024);
      const file = form.get("package");
      if (!(file instanceof File)) return reply("Choose a theme or plugin ZIP.", 400);
      const inspected = await inspectExtensionPackage(file);
      const requestedKind = String(form.get("kind") ?? "");
      if (requestedKind && requestedKind !== inspected.kind) return reply(`This ZIP contains a ${inspected.kind} manifest, not a ${requestedKind} manifest.`, 400);
      if (!hasNativePermission(auth.identity, "cms.read") ||
          !hasNativePermission(auth.identity, inspected.kind === "theme" ? "admin.settings" : "admin.plugins")) {
        return reply("Your account cannot install this kind of extension.", 403);
      }
      const catalogKey = form.get("catalogKey");
      const catalogVersion = form.get("catalogVersion");
      const selectedCatalogRelease = catalogKey !== null || catalogVersion !== null;
      if (selectedCatalogRelease) {
        if (catalogKey !== inspected.manifest.key || catalogVersion !== inspected.manifest.version) {
          return reply("The ZIP manifest does not match the selected catalog release.", 400);
        }
        const catalog = await loadFirstPartyCatalog();
        if (catalog.status !== "ready") return reply("The catalog could not be reached to verify this ZIP.", 503);
        const release = catalog.packages.find((entry) =>
          entry.kind === inspected.kind && entry.key === catalogKey && entry.version === catalogVersion,
        );
        if (release?.verification !== "verified" || release.sha256 !== inspected.package.sha256 || !release.artifact_url) {
          return reply("The ZIP digest does not match a verified catalog release.", 400);
        }
      }
      const activate = String(form.get("activate") ?? "false") === "true";
      const replacementField = form.get("replacement");
      let replacement: Omit<ReleaseReplacement, "id" | "expected_sha256"> & { expected_id: number } | undefined;
      if (replacementField !== null) {
        if (request.headers.get("origin") !== new URL(request.url).origin) return reply("Open Studio to replace this plugin.", 403);
        const requested = readReplacement(replacementField);
        if (!requested || inspected.kind !== "plugin" || activate ||
            requested.expected_sha256 !== inspected.package.sha256) {
          return reply("Choose the exact plugin ZIP and its trusted release digest.", 400);
        }
        replacement = {
          expected_id: requested.id, expected_current_sha256: requested.expected_current_sha256,
          expected_revision: requested.expected_revision, expected_status: requested.expected_status,
          ...(requested.settings !== undefined ? { settings: requested.settings } : {}),
        };
      }
      const installed = await cmsRequest<{ kind: "theme" | "plugin"; package?: InstalledExtension["package"]; runtime_verified?: boolean }>("/v1/extensions/packages/upload", {
        method: "POST",
        session: auth.identity.session,
        body: JSON.stringify({
          data_base64: bytesToBase64(inspected.bytes),
          activate,
          expected_kind: inspected.kind,
          ...((selectedCatalogRelease || replacement) && { expected_sha256: inspected.package.sha256 }),
          ...(replacement ? { replacement } : inspected.kind === "plugin" ? { install_only: true } : {}),
        }),
      });
      if (installed.kind !== inspected.kind) throw new Error("CMS package verification returned a different extension type.");
      return reply({ kind: installed.kind, package: extensionPackageReceipt(installed.package),
        ...(replacement && { runtimeVerified: installed.runtime_verified === true }),
      }, 201);
    }

    const input = await readJsonObject(request, 4 * 1024);
    if (input.action === "saveSettings") {
      const path = typeof input.id === "number" ? extensionSettingsPath(input.kind, input.id) : null;
      const update = settingsUpdate(input);
      if (!path || !update || Object.keys(input).some((key) =>
        !["action", "kind", "id", "expected_revision", "settings"].includes(key))) {
        return reply("Choose a valid extension and supported settings values.", 400);
      }
      if (!hasNativePermission(auth.identity, input.kind === "theme" ? "admin.settings" : "admin.plugins")) {
        return reply("Your account cannot manage these settings.", 403);
      }
      return requestSettings(path, auth.identity.session, update);
    }
    const id = Number(input.id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply("Choose a valid extension.", 400);
    if (input.action === "activateTheme") {
      if (!hasNativePermission(auth.identity, "admin.settings")) return reply("Your account cannot activate themes.", 403);
      await cmsRequest(`/v1/themes/${id}/activate`, { method: "POST", session: auth.identity.session });
      return reply({ id, status: "active" });
    }
    if (input.action === "setPluginStatus") {
      if (!hasNativePermission(auth.identity, "admin.plugins")) return reply("Your account cannot change plugin status.", 403);
      if (input.status !== "active" && input.status !== "inactive") return reply("Select active or inactive.", 400);
      const status = input.status;
      await cmsRequest(`/v1/plugins/${id}`, { method: "PATCH", session: auth.identity.session, body: JSON.stringify({ status }) });
      return reply({ id, status });
    }
    if (input.action === "checkPluginRuntime") {
      if (!auth.identity.user.extensionAccess?.ai || !auth.identity.user.extensionAccess.plugins) {
        return reply("Plugin runtime checks require both plugin and connector administration.", 403);
      }
      const session = auth.identity.session;
      const signal = AbortSignal.timeout(12_000);
      const registry = await cmsRequest<ExtensionData["catalog"]>("/v1/extensions/manage", { signal, session });
      const plugin = registry.plugins.find(item => item.id === id);
      if (!plugin) return reply("Plugin is unavailable.", 404);
      if (plugin.status !== "active") return reply("Activate the plugin before checking its connectors.", 409);
      const { items } = await cmsRequest<{ items: Connector[] }>("/v1/ai/connectors", { signal, session });
      const pluginConnectors = items.filter(item => item.source === "plugin" && item.source_key === plugin.manifest.key &&
        /^[a-z0-9_-]{1,130}$/.test(item.key));
      if (pluginConnectors.length > 8) return reply("Use the AI workspace to check these connectors individually.", 409);
      const connectors: ExtensionRuntimeCheck["connectors"] = [];
      for (const { key, label, enabled } of pluginConnectors) {
        let status: ExtensionRuntimeCheck["connectors"][number]["status"] = "disabled";
        if (enabled) {
          try {
            const result = await cmsRequest<{ healthy: boolean }>(`/v1/ai/connectors/${key}/health`, { method: "POST", signal, session });
            status = result.healthy === true ? "healthy" : "unavailable";
          } catch { status = "unavailable"; }
        }
        connectors.push({ key, label, status });
      }
      return reply({ connectors });
    }
    return reply("Unsupported extension action.", 400);
  } catch (error) {
    if (error instanceof HttpBodyError) return reply(error.message, error.status);
    if (error instanceof CmsResponseError && (error.status === 401 || error.status === 403)) {
      return reply("CMS denied this extension action.", error.status);
    }
    if (error instanceof CmsResponseError && [404, 409, 422, 502].includes(error.status)) return reply(error.message, error.status);
    return reply(error instanceof Error ? error.message : "The extension could not be installed.", 400);
  }
}
