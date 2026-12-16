import { mediaType, readLimitedBody } from "./http-body";
import { queues, queueOrigin, projectQueue } from "./plugin-queues";
import reports from "./plugin-reports.json";
import { authenticateStudioIdentity, hasNativePermission } from "./cms-auth";
import { CmsResponseError, cmsServerRequest } from "./cms-server-client";

const workspacePermission = "admin.plugins";
const workspaces = {
  analytics: {
    title: "Analytics", path: "/cms/analytics", plugin: "analytics", order: 460,
    ability: "plugin-analytics/analytics-breakdown", endpoint: "/v1/report/breakdown",
  },
  forms: {
    title: "Forms Builder", path: "/cms/forms", plugin: "forms_builder", order: 470,
    ability: "plugin-forms_builder/forms-overview", endpoint: "/v1/admin/overview",
  },
} as const;
export const analyticsWorkspace = workspaces.analytics;
export const formsWorkspace = workspaces.forms;
export const operatorWorkspacePaths = new Set<string>(Object.values(workspaces).map(item => item.path));

type Workspace = typeof workspaces[keyof typeof workspaces];
type Denied = { status: 400 | 401 | 403 | 404 | 503 };
type Report<T> = { status: 200; data: T } | Denied;
type Session = { status: 200; token: string };

function dataRecord(input: unknown) {
  return input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
}
const count = (input: unknown): input is number => typeof input === "number" && Number.isSafeInteger(input) && input >= 0;

async function workspaceSession(request: Request): Promise<Session | Denied> {
  const identity = await authenticateStudioIdentity(request);
  if (!identity || identity.user.status !== "active" || !/^cms_session_[a-f0-9]{64}$/.test(identity.session)) return { status: 401 };
  if (!hasNativePermission(identity, workspacePermission)) return { status: 403 };
  return { status: 200, token: identity.session };
}

function recordedFailure(error: unknown): Denied {
  if (error instanceof CmsResponseError) {
    if (error.status === 409) return { status: 404 };
    if ([400, 401, 403, 404].includes(error.status)) return { status: error.status as Denied["status"] };
  }
  return { status: 503 };
}

async function authorizeAbility(workspace: Pick<Workspace,"ability"|"plugin"|"endpoint"> | { ability: string; plugin: string; endpoint: string }, session: string, permission: string = workspacePermission): Promise<{ status: 200 } | Denied> {
  try {
    const value = await cmsServerRequest<unknown>(`/v1/abilities/${workspace.ability}`, {
      session, signal: AbortSignal.timeout(5000),
    });
    const descriptor = dataRecord(value);
    const annotations = dataRecord(descriptor?.annotations);
    const execution = dataRecord(descriptor?.external_execution);
    if (descriptor?.name !== workspace.ability || descriptor.source !== "plugin" ||
        descriptor.source_key !== workspace.plugin || descriptor.permission !== permission || descriptor.enabled !== true ||
        annotations?.readonly !== true || annotations.requires_confirmation !== false ||
        execution?.runtime !== "plugin" || execution.method !== "GET" || execution.path !== workspace.endpoint) return { status: 404 };
    return { status: 200 };
  } catch (error) {
    return recordedFailure(error);
  }
}

export async function operatorWorkspaceNavigation(request: Request) {
  const session = await workspaceSession(request);
  if (session.status !== 200) return [];
  const entries = await Promise.all(Object.values(workspaces).map(async workspace => {
    if ((await authorizeAbility(workspace, session.token)).status !== 200) return null;
    return { key: workspace.plugin + "-workspace", label: workspace.title, href: workspace.path,
      order: workspace.order, capability: "manage_extensions", source: "plugin" as const, source_key: workspace.plugin };
  }));
  return entries.filter(item => item !== null);
}

async function invokeReport<T>(
  request: Request, workspace: Workspace, input: Record<string, string | number> | null, project: (input: unknown) => T | null,
): Promise<Report<T>> {
  const session = await workspaceSession(request);
  if (session.status !== 200) return session;
  if (!input) return { status: 400 };
  const allowed = await authorizeAbility(workspace, session.token);
  if (allowed.status !== 200) return allowed;
  try {
    const envelope = await cmsServerRequest<unknown>(`/v1/abilities/${workspace.ability}/run`, {
      method: "POST", session: session.token, signal: AbortSignal.timeout(12_000), body: JSON.stringify({ input }),
    });
    const result = dataRecord(envelope);
    if (result?.ability !== workspace.ability) return { status: 503 };
    const data = project(result.result);
    return data === null ? { status: 503 } : { status: 200, data };
  } catch (error) {
    return recordedFailure(error);
  }
}

export const analyticsGroups = ["day", "event", "path", "campaign", "referrer"] as const;
export type AnalyticsGroup = typeof analyticsGroups[number];
const reportGroup = (value: unknown): value is AnalyticsGroup => analyticsGroups.some(group => group === value);
const reportDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

export type AnalyticsReport = {
  from: string; to: string; available_from?: string; group: AnalyticsGroup; total: number;
  rows: { value: string; count: number }[]; next_offset?: number;
};

function analyticsInput(query: URLSearchParams) {
  const fields = ["from", "to", "group", "event", "campaign", "path", "referrer", "fill_days", "limit", "offset"];
  if (query.size > fields.length || Array.from(query.keys()).some(key => !fields.includes(key) || query.getAll(key).length !== 1)) return null;
  const filters: Record<string, string | number> = {};
  for (const name of ["from", "to"] as const) {
    const date = query.get(name);
    if (!date) continue;
    if (!reportDay(date)) return null;
    filters[name] = date;
  }
  if (typeof filters.from === "string" && typeof filters.to === "string") {
    const distance = Date.parse(filters.to) - Date.parse(filters.from);
    if (distance < 0 || distance >= 90 * 86_400_000) return null;
  }
  const group = query.get("group") ?? "day";
  if (!reportGroup(group)) return null;
  filters.group = group;
  const page = query.get("path");
  const referrer = query.get("referrer");
  if (page) {
    if (page.length > 200 || !/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/.test(page)) return null;
    filters.path = page;
  }
  if (referrer) {
    if (referrer.length > 100 || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(referrer)) return null;
    filters.referrer = referrer;
  }
  if (query.has("fill_days")) {
    if (query.get("fill_days") !== "true" || group !== "day") return null;
    filters.fill_days = "true";
  }
  for (const name of ["event", "campaign"] as const) {
    const value = query.get(name);
    if (!value) continue;
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(value)) return null;
    filters[name] = value;
  }
  for (const [name, min, max] of [["limit", 1, 100], ["offset", 0, 100_000]] as const) {
    const raw = query.get(name);
    if (raw === null) continue;
    if (!/^(0|[1-9]\d{0,5})$/.test(raw) || Number(raw) < min || Number(raw) > max) return null;
    filters[name] = Number(raw);
  }
  return filters;
}

function analyticsReport(value: unknown, expectedGroup: unknown, offset: number, limit: number, fillDays: boolean): AnalyticsReport | null {
  const report = dataRecord(value);
  if (!report || !reportDay(report.from) || !reportDay(report.to) || report.from > report.to || !reportGroup(report.group) ||
      report.group !== expectedGroup || !count(report.total) || !Array.isArray(report.rows) || report.rows.length > limit ||
      (report.available_from !== undefined && !reportDay(report.available_from))) return null;
  if (report.next_offset !== undefined &&
      (!count(report.next_offset) || report.next_offset !== offset + limit || report.next_offset > 100_000 || report.rows.length !== limit)) return null;
  const rows: AnalyticsReport["rows"] = [];
  const keys = new Set<string>();
  let total = 0;
  for (const item of report.rows) {
    const row = dataRecord(item);
    if (!row || typeof row.value !== "string" || row.value.length > 200 || keys.has(row.value) ||
        !count(row.count) || (!fillDays && row.count < 1) ||
        (fillDays && (!reportDay(row.value) || row.value < report.from || row.value > report.to))) return null;
    keys.add(row.value);
    rows.push({ value: row.value, count: row.count });
    total += row.count;
  }
  if (total > report.total) return null;
  return { from: report.from, to: report.to, group: report.group, total: report.total, rows,
    ...(report.available_from !== undefined && { available_from: report.available_from }),
    ...(report.next_offset !== undefined && { next_offset: report.next_offset }) };
}

export function readAnalytics(request: Request, query: URLSearchParams) {
  const input = analyticsInput(query);
  return invokeReport(request, analyticsWorkspace, input, value =>
    analyticsReport(value, input?.group, Number(input?.offset ?? 0), Number(input?.limit ?? 25), input?.fill_days === "true"));
}

export type FormsReport = { items: { key: string; revision: number; published: boolean;
  submissions: number; pending: number; notification_failures: number }[] };

function formsReport(value: unknown): FormsReport | null {
  const report = dataRecord(value);
  if (!report || !Array.isArray(report.items) || report.items.length > 100) return null;
  const items: FormsReport["items"] = [];
  const keys = new Set<string>();
  for (const candidate of report.items) {
    const item = dataRecord(candidate);
    if (!item || typeof item.key !== "string" || !/^[a-z][a-z0-9_-]{1,47}$/.test(item.key) || keys.has(item.key) ||
        !count(item.revision) || item.revision < 1 || typeof item.published !== "boolean" ||
        !count(item.submissions) || !count(item.pending) || item.pending > item.submissions || !count(item.notification_failures)) return null;
    keys.add(item.key);
    items.push({ key: item.key, revision: item.revision, published: item.published, submissions: item.submissions,
      pending: item.pending, notification_failures: item.notification_failures });
  }
  return { items };
}

export function readForms(request: Request) {
  return invokeReport(request, formsWorkspace, {}, formsReport);
}

export async function readPluginMetrics(request: Request, key: string) {
  if (!Object.hasOwn(reports, key)) return { status: 404 };
  const [ability, endpoint, permission, fields] = reports[key as keyof typeof reports] as [string,string,string,string[]];
  const session = await workspaceSession(request);
  if (session.status !== 200) return session;
  const checked = await authorizeAbility({ability, endpoint, plugin:key}, session.token, permission);
  if (checked.status !== 200) return checked;
  try {
    const result = dataRecord(await cmsServerRequest<unknown>(`/v1/abilities/${ability}/run`, {
      method: "POST", session: session.token, body: JSON.stringify({input:{}}), signal: AbortSignal.timeout(12000)
    }));
    const values = dataRecord(result?.result);
    if (result?.ability !== ability || !values || fields.some(field => !count(values[field]))) return { status: 503 };
    return { status: 200, data: Object.fromEntries(fields.map(field=>[field,values[field]])) };
  } catch (error) { return recordedFailure(error); }
}

// Targets are configured by the server operator, never read from plugin settings.
export async function readPluginQueue(request:Request,key:string) {
  const origin=queueOrigin(process.env.CMS_STUDIO_OPERATOR_ORIGINS,key);
  if(!origin)return {status:503};
  const session=await workspaceSession(request);
  if(session.status!==200)return session;
  try {
    const catalog=await cmsServerRequest<{plugins?:{status?:string,manifest?:{key?:string}}[]}>("/v1/extensions/catalog",{
      session:session.token,signal:AbortSignal.timeout(5000)
    });
    if(!catalog.plugins?.some(item=>item.status==="active"&&item.manifest?.key===key))return {status:404};
    const response=await fetch(new URL(queues[key][0],origin),{
      headers:key==="commerce"?{}:{Authorization:"Bearer "+session.token},
      cache:"no-store",redirect:"manual",signal:AbortSignal.timeout(8000)
    });
    if(!response.ok||mediaType(response.headers)!=="application/json"){
      await response.body?.cancel();
      return {status:[401,403].includes(response.status)?403:503};
    }
    const payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await readLimitedBody(response,512*1024)));
    return {status:200,data:projectQueue(key,payload)};
  } catch {return {status:503};}
}
