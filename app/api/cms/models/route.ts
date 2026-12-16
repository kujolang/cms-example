import { authenticateStudioIdentity, hasCapability, hasNativePermission } from "../../../../lib/cms-auth";
import { cmsServerRequest, CmsResponseError } from "../../../../lib/cms-server-client";
import { HttpBodyError, mediaType, readJsonObject } from "../../../../lib/http-body";
import { compileDefinition, schemaId, InvalidFields } from "../../../../lib/custom-fields.mjs";

function result(status: number, message: string) {
  return Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return result(403, "Sign in on this site.");
  if (mediaType(request.headers) !== "application/json") return result(415, "Expected JSON.");
  const identity = await authenticateStudioIdentity(request);
  if (!identity?.session || !hasCapability(identity.user, "manage_extensions") ||
      !hasNativePermission(identity, "admin.settings") || !hasNativePermission(identity, "cms.write")) {
    return result(403, "Creating models requires a CMS administrator session with write access.");
  }
  try {
    const { type_key, label, singular_label, fields } = await readJsonObject(request, 32 * 1024);
    if (typeof type_key !== "string" || !/^[a-z][a-z0-9_-]{1,63}$/.test(type_key) ||
        ![label, singular_label].every(value => typeof value === "string" && value.trim().length >= 2 && value.length <= 100)) {
      return result(400, "Check the model key and both names.");
    }
    const custom_fields = { schema: schemaId, fields };
    compileDefinition(custom_fields);
    await cmsServerRequest("/v1/content-types", {
      method: "POST", session: identity.session,
      body: JSON.stringify({ type_key, label, singular_label, supports: { custom_fields } }),
    });
    return result(201, "Model created.");
  } catch (error) {
    if (error instanceof InvalidFields) return result(400, error.message);
    if (error instanceof HttpBodyError) return result(error.status, "Check the model size and format.");
    if (error instanceof CmsResponseError && error.status === 409) return result(409, "That model key may already exist.");
    return result(502, "Could not confirm creation. Refresh the model list before retrying.");
  }
}
