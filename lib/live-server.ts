import { command } from "./live-plugins";
import { authenticateStudioIdentity, hasNativePermission } from "./cms-auth";
import { cmsServerRequest, CmsResponseError } from "./cms-server-client";
import {
  mediaType,
  readLimitedBody,
  readJsonObject,
  HttpBodyError,
} from "./http-body";

const privileged = new Set([
  "forms_builder",
  "newsletter",
  "reviews_testimonials",
  "search",
  "redirect_manager",
  "payments",
  "subscriptions",
  "donations",
  "taxes",
]);
const display = new Set(
  "processed first_line last_line source_sha256 quote open_questions review_required kind reference delivery incomplete paid undelivered pending_refunds queued run_at segment provider_outcomes bounced sending audience eligible suppressed recipients applications organizations invocation_id capabilities approvals tier grants registrations grant_id attended affiliate program commission_minor earned_minor refunded_minor subject_id owner_id active_until may_approve inserted replaced unchanged impact before after dry_run snapshots names shipments currencies orders settlements previous totals amounts sales operations receipts draft_digest prompt_sha256 sources source_policy receipt snapshots recorded_at active_until campaigns products saved id key name title label slug status stage action type version revision created_at updated_at delivered_at submitted_at scheduled_at starts_at ends_at expires_at due_at state entry_id author_id reviewer_id assignee_id record_id group_id order_id project_id file_key user_id agent_id job_id form_id run_id rule_key subject description excerpt text summary message notes count total published submitted pending submissions failed completed available quantity reserved amount amount_minor price_minor currency sku code country region basis_points minimum rank enabled active visibility stock severity result pass score limit offset next_offset next_before truncated expected_version expected_revision required reviewed_digest digest reviewed_plan sha256 draft_sha256 plan_sha256 decision report delivered errors warnings source target destination from to path destination_path source_path redirects hits matches changed created updated skipped applied pages records items contacts groups projects tiers coupons posts checks alerts notifications time timestamp tracking method staff_id service_id starts ends campaigns bookings appointments resources subscriptions orders receipts roles forms leads transactions runs queue assignments requests comments benefits conversions rules contributions subscribers deliveries details collections media report_id tax_minor subtotal_minor total_minor amount_due total_tax_minor jurisdiction tax_code provider checking purging cache_configured routes elapsed_ms duration_ms response_ms status_code path_count bytes entries evidence finding findings events settings valid success approved assigned permission reminder_days category channel rating testimonial request_id plan run model mode proposal brief citations data rows issues disposition accepted draft draft_id plan_digest hash expected_draft_sha256 snapshot snapshot_id size size_bytes verified backups filename recovered file campaigns products indexed documents index_count form_key field_count fields required type_key content_type_key original matched indexed_at total_entries campaign_id campaign_key approved_at rule attempts reason revision_id language name display_name alt_text classification approval_required".split(
    " ",
  ),
);
export function projectLive(value: unknown, depth = 0): unknown {
  if (depth > 5) return undefined;
  if (
    (typeof value === "number" && Number.isFinite(value)) ||
    typeof value === "boolean"
  )
    return value;
  if (typeof value === "string")
    return /cms_session_|bearer\s|https?:\/\/|-----BEGIN|\b[A-Za-z0-9._%+-]+@[\w.-]+\.[a-z]+/i.test(
      value,
    )
      ? undefined
      : value.length > 500
        ? value.slice(0, 499) + "…"
        : value;
  if (Array.isArray(value))
    return value
      .slice(0, 50)
      .map((v) => projectLive(v, depth + 1))
      .filter((v) => v !== undefined);
  if (!value || typeof value !== "object") return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!display.has(key)) continue;
    const clean = projectLive(v, depth + 1);
    if (clean !== undefined) output[key] = clean;
  }
  return output;
}
function binding(name: string, key: string) {
  const raw = process.env[name] || "{}";
  const map = typeof raw === "string" ? JSON.parse(raw) : raw;
  return map && Object.hasOwn(map, key) && typeof map[key] === "string"
    ? map[key]
    : "";
}
export function trustedOrigin(input: string) {
  const url = new URL(input);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error();
  return url.origin;
}
function reply(status: number, message: string, result?: unknown) {
  return Response.json(
    { message, result },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
export async function execute(request: Request) {
  if (
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("x-studio-operation") !== "1"
  )
    return reply(403, "Open this action from Studio.");
  try {
    const identity = await authenticateStudioIdentity(request);
    if (
      !identity ||
      identity.user.status !== "active" ||
      !/^cms_session_[a-f0-9]{64}$/.test(identity.session)
    )
      return reply(401, "Sign in with a CMS session.");
    if (!hasNativePermission(identity, "admin.plugins"))
      return reply(403, "Plugin administration permission required.");
    const {
      plugin: key,
      operation: index,
      input,
      confirm,
    } = await readJsonObject(request, 100000);
    if (typeof key !== "string" || typeof index !== "number")
      return reply(400, "Select a valid operation.");
    let task;
    try {
      task = command(key, index, input as Record<string, string>);
    } catch {
      return reply(400, "Check the required fields, format and record ID.");
    }
    const { path, method, body } = task;
    if (method !== "GET" && confirm !== true)
      return reply(400, "Confirm this change first.");
    const session = identity.session;
    const catalog = await cmsServerRequest<{
      plugins: { status: string; manifest: { key: string } }[];
    }>("/v1/extensions/catalog", { session });
    if (
      !catalog.plugins.some(
        (item) => item.status === "active" && item.manifest.key === key,
      )
    )
      return reply(409, "Activate this plugin first.");
    const serialized = body === undefined ? undefined : JSON.stringify(body);
    if (path.startsWith("cms:")) {
      const type = path.slice(4);
      const target =
        type === "models"
          ? "/v1/content-types"
          : type === "new"
            ? "/v1/entries"
            : "/v1/entries?limit=50" +
              (type === "*" ? "" : "&content_type=" + encodeURIComponent(type));
      const data = await cmsServerRequest(target, {
        method,
        session,
        body: serialized,
      });
      return reply(
        200,
        method === "GET" ? "Current CMS records" : "Draft created.",
        projectLive(data),
      );
    }
    if (
      !path.startsWith("/v1/") &&
      !path.startsWith("/popup/") &&
      !path.startsWith("host:")
    )
      return reply(400, "Use the Studio workspace link.");
    const host = path.startsWith("host:");
    const admin = host || privileged.has(key);
    if (admin && identity.user.roleKey !== "super_admin")
      return reply(
        403,
        "An administrator must perform this service operation.",
      );
    const origin = binding(
      host ? "CMS_STUDIO_HOST_ORIGINS" : "CMS_STUDIO_OPERATOR_ORIGINS",
      key,
    );
    const token = admin
      ? binding(
          host ? "CMS_STUDIO_HOST_TOKENS" : "CMS_STUDIO_OPERATOR_TOKENS",
          key,
        )
      : session;
    if (!origin || !token)
      return reply(
        503,
        "Service disconnected. Configure the trusted operator binding on the Studio server.",
      );
    const headers = new Headers({ Accept: "application/json" });
    if (key !== "popup-builder" || host)
      headers.set("Authorization", "Bearer " + token);
    if (serialized) headers.set("Content-Type", "application/json");
    const response = await fetch(
      trustedOrigin(origin) +
        (host ? "/operations/" + key + "/" + path.slice(5) : path),
      {
        headers,
        body: serialized,
        method,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(host ? 125000 : 15000),
      },
    );
    if (!response.ok || mediaType(response.headers) !== "application/json") {
      await response.body?.cancel();
      const status = response.status;
      return reply(
        status >= 400 && status < 500 ? status : 502,
        status === 409
          ? "This record changed. Reload and check its version."
          : status === 403 || status === 401
            ? "The service denied access. Check your role or connection."
            : status === 404
              ? "Record or operation not found."
              : "The service rejected this request. Check the fields and service configuration.",
      );
    }
    const result = JSON.parse(
      new TextDecoder().decode(await readLimitedBody(response, 1024 * 1024)),
    );
    return reply(
      200,
      method === "GET"
        ? "Live service results"
        : response.status === 202
          ? "Accepted for processing. Refresh to check status."
          : "Service confirmed the request.",
      projectLive(result),
    );
  } catch (e) {
    if (e instanceof HttpBodyError)
      return reply(e.status, "Invalid request or report size.");
    if (e instanceof CmsResponseError)
      return reply(
        e.status,
        "CMS rejected the request. Check permissions and the content type.",
      );
    return reply(
      502,
      "No confirmation received. Check the service before retrying.",
    );
  }
}
