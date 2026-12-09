import { HttpBodyError, mediaType, readForm, readJsonObject } from "../../../../lib/http-body";
import { authenticateStudioRequest, hasCapability } from "../../../../lib/cms-auth";
import { inspectExtensionPackage, MAX_ARCHIVE } from "../../../../lib/extension-package";
import { loadFirstPartyCatalog } from "../../../../lib/first-party-catalog";
import { cmsServerRequest } from "../../../../lib/cms-server-client";
import type { Connector, ExtensionData, ExtensionRuntimeCheck } from "../../../../lib/cms-studio-data";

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

async function cmsRequest<T>(pathname: string, options: RequestInit = {}) {
  return cmsServerRequest<T>(pathname, options);
}

async function authorize(request: Request) {
  if (!sameOrigin(request)) return { response: reply("Cross-origin admin requests are not allowed.", 403) };
  const user = await authenticateStudioRequest(request);
  if (!user) return { response: reply("Sign in to manage themes and plugins.", 401) };
  if (!hasCapability(user, "manage_extensions")) return { response: reply("Your account cannot manage themes and plugins.", 403) };
  return { user };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  if (new URL(request.url).searchParams.get("view") === "available") return reply(await loadFirstPartyCatalog());
  try {
    const [catalog, contracts] = await Promise.all([
      cmsRequest("/v1/extensions/manage"),
      cmsRequest("/v1/extensions/contracts"),
    ]);
    return reply({ catalog, contracts });
  } catch (error) {
    return reply(error instanceof Error ? error.message : "CMS extensions are unavailable.", 502);
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const contentType = mediaType(request.headers);
    if (contentType === "multipart/form-data") {
      const form = await readForm(request, MAX_ARCHIVE + 64 * 1024);
      const file = form.get("package");
      if (!(file instanceof File)) return reply("Choose a theme or plugin ZIP.", 400);
      const inspected = await inspectExtensionPackage(file);
      const requestedKind = String(form.get("kind") ?? "");
      if (requestedKind && requestedKind !== inspected.kind) return reply(`This ZIP contains a ${inspected.kind} manifest, not a ${requestedKind} manifest.`, 400);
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
      const installed = await cmsRequest<{ kind: "theme" | "plugin"; package: unknown }>("/v1/extensions/packages/upload", {
        method: "POST",
        body: JSON.stringify({
          data_base64: bytesToBase64(inspected.bytes),
          activate,
          ...(selectedCatalogRelease && { expected_kind: inspected.kind, expected_sha256: inspected.package.sha256 }),
        }),
      });
      if (installed.kind !== inspected.kind) throw new Error("CMS package verification returned a different extension type.");
      return reply({ installed, kind: installed.kind, package: installed.package }, 201);
    }

    const input = await readJsonObject(request, 4 * 1024);
    const id = Number(input.id);
    if (!Number.isInteger(id) || id <= 0) return reply("Choose a valid extension.", 400);
    if (input.action === "activateTheme") return reply(await cmsRequest(`/v1/themes/${id}/activate`, { method: "POST" }));
    if (input.action === "setPluginStatus") {
      const status = input.status === "active" ? "active" : "inactive";
      return reply(await cmsRequest(`/v1/plugins/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }));
    }
    if (input.action === "checkPluginRuntime") {
      const signal = AbortSignal.timeout(12_000);
      const registry = await cmsRequest<ExtensionData["catalog"]>("/v1/extensions/manage", { signal });
      const plugin = registry.plugins.find(item => item.id === id);
      if (!plugin) return reply("Plugin is unavailable.", 404);
      if (plugin.status !== "active") return reply("Activate the plugin before checking its connectors.", 409);
      const { items } = await cmsRequest<{ items: Connector[] }>("/v1/ai/connectors", { signal });
      const pluginConnectors = items.filter(item => item.source === "plugin" && item.source_key === plugin.manifest.key &&
        /^[a-z0-9_-]{1,130}$/.test(item.key));
      if (pluginConnectors.length > 8) return reply("Use the AI workspace to check these connectors individually.", 409);
      const connectors: ExtensionRuntimeCheck["connectors"] = [];
      for (const { key, label, enabled } of pluginConnectors) {
        let status: ExtensionRuntimeCheck["connectors"][number]["status"] = "disabled";
        if (enabled) {
          try {
            const result = await cmsRequest<{ healthy: boolean }>(`/v1/ai/connectors/${key}/health`, { method: "POST", signal });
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
    return reply(error instanceof Error ? error.message : "The extension could not be installed.", 400);
  }
}
