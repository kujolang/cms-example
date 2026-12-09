import { authenticateStudioIdentity, hasNativePermission } from "./cms-auth";
import { cmsServerRequest } from "./cms-server-client";
import { readLimitedBody } from "./http-body";

export const localizationWorkspacePath = "/cms/localization";
const stateKeys = ["draft", "in_review", "approved", "published", "unavailable"] as const;
type TranslationState = typeof stateKeys[number];
export type Translation = { locale: string; state: TranslationState };

const selector = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const localePattern = /^[a-z][a-z0-9-]{0,23}$/;
const isTranslationState = (state: unknown): state is TranslationState =>
  typeof state === "string" && stateKeys.some(key => key === state);

function serviceOrigin() {
  const configured = process.env.CMS_LOCALIZATION_OPERATOR_URL;
  if (!configured) return null;
  try {
    const service = new URL(configured);
    if (service.username || service.password || service.pathname !== "/" || service.search || service.hash ||
        (service.protocol !== "https:" && !(service.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(service.hostname)))) return null;
    return service;
  } catch {
    return null;
  }
}

type Denied = { status: 400 | 401 | 403 | 404 | 503 };
type Authorized = { status: 200; session: string; service: URL };
type SupportedPlugin = { status?: unknown; manifest?: { key?: unknown; capabilities?: unknown } };

async function authorizeLocalization(request: Request): Promise<Authorized | Denied> {
  const identity = await authenticateStudioIdentity(request);
  if (!identity || !/^cms_session_[a-f0-9]{64}$/.test(identity.session)) return { status: 401 };
  if (!hasNativePermission(identity, "cms.write") &&
      !(hasNativePermission(identity, "entries.edit") && hasNativePermission(identity, "entries.publish"))) {
    return { status: 403 };
  }
  const service = serviceOrigin();
  if (!service) return { status: 503 };
  try {
    const catalog = await cmsServerRequest<{ plugins?: SupportedPlugin[] }>("/v1/extensions/catalog", {
      session: identity.session, signal: AbortSignal.timeout(3500),
    });
    if (!Array.isArray(catalog.plugins) || !catalog.plugins.some(item =>
      item?.status === "active" && item.manifest?.key === "localization" &&
      Array.isArray(item.manifest.capabilities) && item.manifest.capabilities.includes("localization.editorial_status"))) return { status: 404 };
    return { status: 200, session: identity.session, service };
  } catch {
    return { status: 503 };
  }
}

export async function localizationWorkspaceAvailable(request: Request) {
  if (!serviceOrigin()) return false;
  return (await authorizeLocalization(request)).status === 200;
}

export async function readLocalization(request: Request, input: URLSearchParams): Promise<{ status: 200; rows: Translation[] | null } | Denied> {
  const authority = await authorizeLocalization(request);
  if (authority.status !== 200) return authority;
  if (!input.size) return { status: 200, rows: null };
  const type = input.get("type");
  const group = input.get("group");
  if (input.size !== 2 || !type || !group || !selector.test(type) || !selector.test(group)) return { status: 400 };
  try {
    const endpoint = new URL(`/v1/editorial/groups/${type}/${group}`, authority.service);
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json", Authorization: `Bearer ${authority.session}` },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8500),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      if (response.status === 401 || response.status === 403 || response.status === 404) return { status: response.status };
      return { status: 503 };
    }

    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(response, 16 * 1024)));
    if (data?.type !== type || data.group !== group || !Array.isArray(data.status) || !data.status.length || data.status.length > 24) {
      return { status: 503 };
    }
    const rows: Translation[] = [];
    const seen = new Set<string>();
    for (const item of data.status) {
      if (typeof item?.locale !== "string" || !localePattern.test(item.locale) || !isTranslationState(item.state) || seen.has(item.locale)) {
        return { status: 503 };
      }
      seen.add(item.locale);
      rows.push({ locale: item.locale, state: item.state });
    }
    return { status: 200, rows };
  } catch {
    return { status: 503 };
  }
}
