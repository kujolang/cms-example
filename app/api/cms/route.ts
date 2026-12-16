import { canOpenExtension } from "../../../lib/studio-access";
import { cmsServerRequest } from "../../../lib/cms-server-client";
import { studioAudit } from "../../../lib/studio-audit";
import { HttpBodyError, mediaType, readForm, readJsonObject } from "../../../lib/http-body";
import { authenticateStudioIdentity, hasCapability, type CmsCapability } from "../../../lib/cms-auth";
import { createCmsUser, derivePassword, updateCmsUser, updateRegistrationSettings, updateSocialSharingSettings } from "../../../lib/cms-user-store";
import { readStudioAi, cmsStudioRequest, isStudioView, loadStudioData, viewForMutation } from "../../../lib/cms-studio-data";

const MAX_IMAGE_BYTES = 650 * 1024;

function response(data: unknown, status = 200) {
  return Response.json({ ok: status < 400, data: status < 400 ? data : undefined, error: status >= 400 ? data : undefined }, { status, headers: { "Cache-Control": "no-store" } });
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

const cmsRequest = cmsStudioRequest;

function denied(capability: CmsCapability) {
  return response(`Your account does not have the ${capability.replace(/_/g, " ")} capability.`, 403);
}

function randomId() {
  return crypto.randomUUID();
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, Math.min(index + 0x8000, bytes.length)));
  return btoa(binary);
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  if (!sameOrigin(request)) return response("Cross-origin admin requests are not allowed.", 403);
  const identity = await authenticateStudioIdentity(request);
  const user = identity?.user;
  if (!user) return response("Sign in to access CMS Studio.", 401);
  if (!hasCapability(user, "view_content")) return denied("view_content");
  try {
    if (requestUrl.searchParams.get("resource") === "seo-audit") {
      if (!hasCapability(user, "manage_seo")) return denied("manage_seo");
      const offset = Number(requestUrl.searchParams.get("offset") ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000000 || offset % 100 !== 0) return response("Invalid audit position.", 400);
      try { return response(await studioAudit(requestUrl.origin, offset)); }
      catch { return response("Audit incomplete. Check the public CMS connection and retry.", 503); }
    }
    if (requestUrl.searchParams.get("resource") === "seo") {
      if (!hasCapability(user, "manage_seo")) return denied("manage_seo");
      const upstreamQuery = new URLSearchParams();
      for (const key of ["limit", "offset", "q", "content_type", "status", "readiness", "issue", "focus_keyword", "sort_by", "sort_dir"]) {
        const value = requestUrl.searchParams.get(key);
        if (value) upstreamQuery.set(key, value);
      }
      return response(await cmsRequest(`/v1/seo/entries?${upstreamQuery.toString()}`));
    }
    if (requestUrl.searchParams.get("resource") === "ai") {
      if (!user.extensionAccess?.ai || !hasCapability(user, "manage_extensions")) return denied("manage_extensions");
      return response(await readStudioAi(identity.session));
    }
    const requestedView = requestUrl.searchParams.get("view");
    if (requestedView && !canOpenExtension(user.extensionAccess, requestedView)) return denied("manage_extensions");
    return response(await loadStudioData(request, user, isStudioView(requestedView) ? requestedView : "dashboard"));
  } catch (error) {
    return response(error instanceof Error ? error.message : "CMS unavailable", 502);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return response("Cross-origin admin requests are not allowed.", 403);
  const identity = await authenticateStudioIdentity(request);
  const user = identity?.user;
  if (!user) return response("Sign in to access CMS Studio.", 401);
  try {
    const contentType = mediaType(request.headers);
    if (contentType === "multipart/form-data") {
      if (!hasCapability(user, "upload_media")) return denied("upload_media");
      const formData = await readForm(request, MAX_IMAGE_BYTES + 32 * 1024);
      const file = formData.get("file");
      const altText = String(formData.get("alt_text") ?? "").trim();
      if (!(file instanceof File)) return response("Choose an image to upload.", 400);
      if (file.type !== "image/webp") return response("The editor accepts WebP uploads only.", 415);
      if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) return response("Optimized WebP images must be 650 KB or smaller.", 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const signature = new TextDecoder("ascii").decode(bytes.slice(0, 12));
      if (!signature.startsWith("RIFF") || !signature.endsWith("WEBP")) return response("The uploaded file is not a valid WebP image.", 415);
      const stem = file.name.replace(/\.webp$/i, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "image";
      const filename = `${stem}-${randomId().slice(0, 8)}.webp`;
      const media = await cmsRequest<{ id: number; storage_path: string; mime_type: string; size_bytes: number; alt_text: string; filename: string }>("/v1/media/upload", { method: "POST", body: JSON.stringify({ filename, alt_text: altText, data_base64: bytesToBase64(bytes) }) });
      return response({ path: media.storage_path, media });
    }

    const input = await readJsonObject(request, 1024 * 1024);
    if (input.action === "setAbilityState") {
      if (!user.extensionAccess?.ai || !hasCapability(user, "manage_extensions")) return denied("manage_extensions");
      const name = String(input.name ?? "").trim();
      if (!/^[a-z0-9_-]+\/[a-z0-9_-]+$/.test(name) || typeof input.enabled !== "boolean") return response("A valid ability name and enabled state are required.", 400);
      return response(await cmsServerRequest(`/v1/abilities/${name}`, { session: identity.session, method: "PATCH", body: JSON.stringify({ enabled: input.enabled }) }));
    }
    if (input.action === "setConnectorState") {
      if (!user.extensionAccess?.ai || !hasCapability(user, "manage_extensions")) return denied("manage_extensions");
      const key = String(input.key ?? "").trim();
      if (!/^[a-z0-9_-]+$/.test(key) || typeof input.enabled !== "boolean") return response("A valid connector key and enabled state are required.", 400);
      return response(await cmsServerRequest(`/v1/ai/connectors/${key}`, { session: identity.session, method: "PATCH", body: JSON.stringify({ enabled: input.enabled }) }));
    }
    if (input.action === "checkConnectorHealth") {
      if (!user.extensionAccess?.ai || !hasCapability(user, "manage_extensions")) return denied("manage_extensions");
      const key = String(input.key ?? "").trim();
      if (!/^[a-z0-9_-]+$/.test(key)) return response("A valid connector key is required.", 400);
      return response(await cmsServerRequest(`/v1/ai/connectors/${key}/health`, { session: identity.session, method: "POST", body: "{}" }));
    }
    if (input.action === "createTaxonomy") {
      if (!hasCapability(user, "manage_taxonomies")) return denied("manage_taxonomies");
      const taxonomyKey = String(input.taxonomy_key ?? "").trim();
      const label = String(input.label ?? "").trim();
      if (taxonomyKey.length < 2 || label.length < 2) return response("A taxonomy key and label are required.", 400);
      const taxonomy = await cmsRequest("/v1/taxonomies", {
        method: "POST",
        headers: { "Idempotency-Key": `studio-taxonomy-${taxonomyKey}` },
        body: JSON.stringify({ taxonomy_key: taxonomyKey, label, description: String(input.description ?? ""), hierarchical: Boolean(input.hierarchical) }),
      });
      return response({ taxonomy, studio: await loadStudioData(request, user, viewForMutation(input.action)) }, 201);
    }
    if (input.action === "createTerm") {
      if (!hasCapability(user, "manage_taxonomies")) return denied("manage_taxonomies");
      const taxonomyId = Number(input.taxonomy_id);
      const name = String(input.name ?? "").trim();
      const slug = String(input.slug ?? "").trim();
      if (!Number.isInteger(taxonomyId) || taxonomyId <= 0 || name.length < 2 || slug.length < 2) return response("A taxonomy, name, and slug are required.", 400);
      const term = await cmsRequest(`/v1/taxonomies/${taxonomyId}/terms`, {
        method: "POST",
        headers: { "Idempotency-Key": `studio-term-${taxonomyId}-${slug}` },
        body: JSON.stringify({ name, slug, description: String(input.description ?? "") }),
      });
      return response({ term, studio: await loadStudioData(request, user, viewForMutation(input.action)) }, 201);
    }
    if (input.action === "createTerms") {
      if (!hasCapability(user, "manage_taxonomies")) return denied("manage_taxonomies");
      const taxonomyId = Number(input.taxonomy_id);
      const names = Array.isArray(input.names) ? input.names.map((value) => String(value).trim()).filter((value) => value.length >= 2).slice(0, 30) : [];
      if (!Number.isInteger(taxonomyId) || taxonomyId <= 0 || names.length === 0) return response("Add at least one term name.", 400);
      const terms = [];
      for (const name of names) {
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
        if (slug.length < 2) continue;
        terms.push(await cmsRequest(`/v1/taxonomies/${taxonomyId}/terms`, { method: "POST", headers: { "Idempotency-Key": `studio-term-${taxonomyId}-${slug}` }, body: JSON.stringify({ name, slug, description: "" }) }));
      }
      return response({ terms, studio: await loadStudioData(request, user, viewForMutation(input.action)) }, 201);
    }
    if (input.action === "createUser") {
      if (!hasCapability(user, "manage_users")) return denied("manage_users");
      const email = String(input.email ?? "").trim().toLowerCase();
      const username = String(input.username ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
      const password = String(input.password ?? "");
      if (!/^\S+@\S+\.\S+$/.test(email) || username.length < 3 || password.length < 10) return response("A valid email, username, and 10+ character password are required.", 400);
      const credential = await derivePassword(password);
      const createdUser = await createCmsUser({
        user_key: username,
        username,
        email,
        display_name: String(input.display_name ?? "").trim(),
        first_name: String(input.first_name ?? "").trim(),
        last_name: String(input.last_name ?? "").trim(),
        bio: String(input.bio ?? "").trim(),
        website_url: String(input.website_url ?? "").trim(),
        avatar_url: String(input.avatar_url ?? "").trim(),
        social: typeof input.social === "object" && input.social ? input.social as Record<string, string> : {},
        role_key: String(input.role_key ?? "subscriber"),
        status: String(input.status ?? "active") as "pending" | "active" | "suspended" | "rejected",
        approved_by: user.email,
        ...credential,
      });
      return response({ user: createdUser, studio: await loadStudioData(request, user, viewForMutation(input.action)) }, 201);
    }
    if (input.action === "updateUser") {
      if (!hasCapability(user, "manage_users")) return denied("manage_users");
      const id = Number(input.id);
      if (!Number.isInteger(id) || id <= 0) return response("A valid user ID is required.", 400);
      const changes: Record<string, unknown> = {
        email: String(input.email ?? "").trim().toLowerCase(),
        username: String(input.username ?? "").trim().toLowerCase(),
        display_name: String(input.display_name ?? "").trim(),
        first_name: String(input.first_name ?? "").trim(),
        last_name: String(input.last_name ?? "").trim(),
        bio: String(input.bio ?? "").trim(),
        website_url: String(input.website_url ?? "").trim(),
        avatar_url: String(input.avatar_url ?? "").trim(),
        social: typeof input.social === "object" && input.social ? input.social : {},
        role_key: String(input.role_key ?? "subscriber"),
        status: String(input.status ?? "pending"),
        approved_by: user.email,
      };
      const password = String(input.password ?? "");
      if (password) {
        if (password.length < 10) return response("New passwords must be at least 10 characters.", 400);
        Object.assign(changes, await derivePassword(password));
      }
      const updatedUser = await updateCmsUser(id, changes);
      return response({ user: updatedUser, studio: await loadStudioData(request, user, viewForMutation(input.action)) });
    }
    if (input.action === "updateRegistration") {
      if (!hasCapability(user, "manage_users")) return denied("manage_users");
      const registration = await updateRegistrationSettings({ mode: String(input.mode ?? "approval") as "open" | "approval" | "closed", default_role: String(input.default_role ?? "subscriber") });
      return response({ registration, studio: await loadStudioData(request, user, viewForMutation(input.action)) });
    }
    if (input.action === "updateSocialSharing") {
      if (!hasCapability(user, "manage_seo")) return denied("manage_seo");
      const socialSharing = await updateSocialSharingSettings({ networks: Array.isArray(input.networks) ? input.networks.map(String) : [], content_types: Array.isArray(input.content_types) ? input.content_types.map(String) : [], accounts: typeof input.accounts === "object" && input.accounts ? Object.fromEntries(Object.entries(input.accounts as Record<string, unknown>).map(([key, value]) => [key, String(value)])) : {} });
      return response({ socialSharing, studio: await loadStudioData(request, user, viewForMutation(input.action)) });
    }
    if (input.action === "updateSeo") {
      if (!hasCapability(user, "manage_seo")) return denied("manage_seo");
      const id = Number(input.id);
      if (!Number.isInteger(id) || id <= 0 || typeof input.changes !== "object" || !input.changes) return response("A valid entry ID and SEO changes are required.", 400);
      return response(await cmsRequest(`/v1/entries/${id}/seo`, { method: "PATCH", body: JSON.stringify(input.changes) }));
    }
    if (input.action === "bulkUpdateSeo") {
      if (!hasCapability(user, "manage_seo")) return denied("manage_seo");
      const entryIds = Array.isArray(input.entry_ids) ? input.entry_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, 200) : [];
      if (entryIds.length === 0 || typeof input.changes !== "object" || !input.changes) return response("Select at least one entry and provide SEO changes.", 400);
      return response(await cmsRequest("/v1/seo/entries/bulk", { method: "POST", body: JSON.stringify({ entry_ids: entryIds, changes: input.changes }) }));
    }

    if (input.action !== "saveEntry") return response("Unsupported CMS action.", 400);
    if (!hasCapability(user, "edit_content")) return denied("edit_content");
    const id = Number(input.id ?? 0);
    const termIds = Array.isArray(input.term_ids) ? input.term_ids.map(Number).filter((value) => Number.isInteger(value) && value > 0) : [];
    const entry = input.entry as Record<string, unknown> | undefined;
    if (!entry) return response("Entry data is required.", 400);
    if (["published", "scheduled"].includes(String(entry.status ?? "")) && !hasCapability(user, "publish_content")) return denied("publish_content");
    let saved: { id: number };
    if (id > 0) {
      const changes = Object.fromEntries(["title", "body", "excerpt", "status", "slug", "meta", "published_at", "unpublish_at"]
        .filter(key => Object.hasOwn(entry, key)).map(key => [key, entry[key]]));
      const composed = await cmsRequest<{ entry: { id: number } }>(`/v1/entries/${id}/compose`, { method: "PATCH", body: JSON.stringify({ entry: changes, term_ids: termIds, revision_note: "CMS Studio atomic save" }) });
      saved = composed.entry;
    } else {
      saved = await cmsRequest("/v1/entries", {
        method: "POST",
        headers: { "Idempotency-Key": `studio-entry-${randomId()}` },
        body: JSON.stringify({ ...entry, term_ids: termIds }),
      });
    }
    return response({ entry: saved, studio: await loadStudioData(request, user, "edit") }, id > 0 ? 200 : 201);
  } catch (error) {
    if (error instanceof HttpBodyError) return response(error.message, error.status);
    return response(error instanceof Error ? error.message : "CMS write failed", 502);
  }
}
