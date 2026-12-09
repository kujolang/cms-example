import { authenticateStudioIdentity, hasCapability, hasNativePermission } from "../../../../lib/cms-auth";
import { HttpBodyError, readJsonObject, readLimitedBody } from "../../../../lib/http-body";
import { isBlueprintId, isBlueprintRevision } from "../../../../lib/blueprint-operator";

function reply(data: unknown, status = 200) {
  return Response.json(status < 400 ? { ok: true, data } : { ok: false, error: data }, {
    status, headers: { "Cache-Control": "no-store" },
  });
}

async function denied(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reply("Cross-origin admin requests are not allowed.", 403);
  const identity = await authenticateStudioIdentity(request);
  if (!identity) return reply("Sign in to manage blueprints.", 401);
  if (!hasCapability(identity.user, "manage_extensions") || !hasNativePermission(identity, "*")) {
    return reply("Blueprints require a CMS administrator with full site permissions.", 403);
  }
  return null;
}

async function operator(path: string, body?: Record<string, unknown>) {
  const address = process.env.CMS_BLUEPRINT_OPERATOR_URL;
  const token = process.env.CMS_BLUEPRINT_OPERATOR_TOKEN;
  if (!address || !token || !/^[A-Za-z0-9._~-]{32,256}$/.test(token) || token === process.env.CMS_API_TOKEN) {
    return reply("The blueprint operator service is not configured.", 503);
  }
  try {
    const base = new URL(address);
    if (!(base.protocol === "https:" || (base.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(base.hostname))) ||
        base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
      return reply("The blueprint operator service is not configured.", 503);
    }
    const target = new URL(process.env.CMS_BASE_URL ?? "http://127.0.0.1:4200").origin;
    const response = await fetch(new URL(path, base), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "X-Kujo-CMS-Origin": target, ...(body && { "Content-Type": "application/json" }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(body ? 90_000 : 35_000),
    });
    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => {});
      return reply("The blueprint operator cannot redirect requests.", 503);
    }
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readLimitedBody(response, 256 * 1024)));
    if (response.ok && value && typeof value === "object" && !Array.isArray(value)) return reply(value);
    if (response.status === 409) {
      if (value.code === "preview-changed") return reply("The blueprint or CMS state changed. Run a new preview before applying.", 409);
      if (value.code === "preview-blocked") return reply("Resolve the preview requirements before applying.", 409);
      return reply("The blueprint operator is busy. Run a new preview before retrying.", 409);
    }
  } catch { /* Operator errors stay server-side. */ }
  return reply("The blueprint operator service is unavailable. Check the current preview before retrying.", 503);
}

export async function GET(request: Request) {
  const rejected = await denied(request);
  if (rejected) return rejected;
  const query = new URL(request.url).searchParams;
  const id = query.get("id");
  if (query.size === 0) return operator("/v1/blueprints");
  if (query.size !== 1 || !isBlueprintId(id)) return reply("Choose a valid blueprint.", 400);
  return operator(`/v1/blueprints/${id}/preview`);
}

export async function POST(request: Request) {
  const rejected = await denied(request);
  if (rejected) return rejected;
  try {
    const body = await readJsonObject(request, 1024);
    if (Object.keys(body).length !== 3 || !isBlueprintId(body.id) || !isBlueprintRevision(body.revision) || body.publish_demo !== true) {
      return reply("Choose a fresh preview and confirm that demo content will be published.", 400);
    }
    return operator(`/v1/blueprints/${body.id}/apply`, { revision: body.revision, publish_demo: true });
  } catch (error) {
    if (error instanceof HttpBodyError) return reply(error.message, error.status);
    return reply("The blueprint operation failed.", 400);
  }
}
