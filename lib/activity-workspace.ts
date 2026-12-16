import { authenticateStudioIdentity, hasNativePermission } from "./cms-auth";
import { fetchCms } from "./cms-server-client";
import { readLimitedBody } from "./http-body";

export const activityFilters = [
  ["action", "Action"], ["actor", "Actor"], ["target_type", "Target type"],
] as const;

type ActivityRecord = {
  id: number;
  time: string;
  action: string;
  actor: string;
  status: number;
  target_type: string | null;
  target_id: string | null;
};

const boundedText = (value: unknown): value is string => typeof value === "string" && value.length <= 128;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function activityRecord(value: unknown): ActivityRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { id, time, action, actor, status, target_type, target_id } = value as Record<string, unknown>;
  if (!positive(id) || !boundedText(time) || !boundedText(action) || !boundedText(actor) || !positive(status) ||
      !(target_type === null || boundedText(target_type)) || !(target_id === null || boundedText(target_id))) return null;
  return { id, time, action, actor, status, target_type, target_id };
}

export function activityQuery(input: URLSearchParams) {
  const query = new URLSearchParams();
  for (const [name] of activityFilters) {
    const value = input.get(name);
    if (value) query.set(name, value.slice(0, 96));
  }
  const before = input.get("before");
  if (before && /^\d{1,16}$/.test(before)) query.set("before", before);
  return query;
}

type ActivityResult = { status: 200; records: ActivityRecord[]; next_before: number | null; canExport: boolean }
  | { status: 400 | 401 | 403 | 404 | 503 };

export async function readActivity(request: Request, input: URLSearchParams, exporting = false): Promise<ActivityResult> {
  const identity = await authenticateStudioIdentity(request);
  if (!identity || !/^cms_session_[a-f0-9]{64}$/.test(identity.session)) return { status: 401 as const };
  const canExport = hasNativePermission(identity, "activity.export");
  const canRead = hasNativePermission(identity, "activity.read");
  if (exporting ? !canExport : !canExport && !canRead) return { status: 403 as const };
  const query = activityQuery(input);
  if (exporting) query.set("limit", "1000");
  const configuration = process.env.CMS_ACTIVITY_OPERATOR_URL;
  try {
    let response: Response;
    if (!configuration) {
      if (exporting || !canRead) query.set("export", "1");
      response = await fetchCms("/v1/activity?" + query, {
        headers: { Accept: "application/json", "X-CMS-Session": identity.session },
        signal: AbortSignal.timeout(8000),
      });
    } else {
      const service = new URL(configuration);
      if (service.username || service.password || service.pathname !== "/" || service.search || service.hash ||
          (service.protocol !== "https:" && !(service.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(service.hostname)))) {
        return { status: 503 as const };
      }
      service.pathname = exporting ? "/v1/activity/export" : "/v1/activity";
      service.search = query.toString();
      response = await fetch(service, {
        headers: { Accept: "application/json", Authorization: `Bearer ${identity.session}` },
        cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8000),
      });
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      if (response.status === 400 || response.status === 403 || response.status === 404) return { status: response.status };
      return { status: 503 as const };
    }
    const bytes = await readLimitedBody(response, 640 * 1024);
    const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const value = configuration ? payload : payload?.ok === true ? payload.data : null;
    if (!Array.isArray(value?.records) || value.records.length > (exporting || !canRead ? 1000 : 100) ||
        (value.next_before !== null && !positive(value.next_before))) return { status: 503 as const };
    const records: ActivityRecord[] = [];
    for (const item of value.records) {
      const record = activityRecord(item);
      if (!record) return { status: 503 as const };
      records.push(record);
    }
    return { status: 200 as const, records, next_before: value.next_before as number | null, canExport };
  } catch {
    return { status: 503 as const };
  }
}
