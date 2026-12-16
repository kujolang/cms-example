import { extensionAccess, type ExtensionAccess } from "./studio-access";
import {
  createCmsUser,
  derivePassword,
  ensureLocalDemoUsers,
  findCmsUserByEmail,
  getCmsUserCredential,
  getRegistrationSettings,
  listCmsUsers,
  updateCmsUser,
  verifyPassword,
  type CmsUserRecord,
} from "./cms-user-store";
import { cmsServerRequest } from "./cms-server-client";

export type CmsCapability =
  | "view_content"
  | "edit_content"
  | "publish_content"
  | "manage_taxonomies"
  | "manage_seo"
  | "upload_media"
  | "manage_users"
  | "manage_extensions";

export type StudioRole = "Administrator" | "Editor" | "Author" | "Viewer" | "Subscriber";

export type StudioUser = {
  id: string;
  name: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  bio: string;
  websiteUrl: string;
  avatarUrl: string;
  social: Record<string, string>;
  role: StudioRole;
  roleKey: string;
  status: CmsUserRecord["status"];
  capabilities: CmsCapability[];
  activityAccess?: boolean;
  extensionAccess?: ExtensionAccess;
  source: "cms" | "platform";
  createdAt: string;
  lastLoginAt: string | null;
};

export const CMS_SESSION_COOKIE = "kujo_cms_session";

const ROLE_NAMES: Record<string, StudioRole> = {
  super_admin: "Administrator",
  administrator: "Administrator",
  editor: "Editor",
  author: "Author",
  viewer: "Viewer",
  subscriber: "Subscriber",
};

function isLoopback(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function safeSocial(value: string) {
  try {
    const parsed = JSON.parse(value || "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {};
  } catch {
    return {};
  }
}

export function studioUserFromRecord(record: CmsUserRecord, source: StudioUser["source"] = "cms"): StudioUser {
  const role = ROLE_NAMES[record.role_key] ?? "Subscriber";
  return {
    id: String(record.id),
    name: record.display_name,
    email: record.email,
    username: record.username,
    firstName: record.first_name,
    lastName: record.last_name,
    bio: record.bio,
    websiteUrl: record.website_url,
    avatarUrl: record.avatar_url,
    social: safeSocial(record.social_json),
    role,
    roleKey: record.role_key,
    status: record.status,
    capabilities: [],
    source,
    createdAt: record.created_at,
    lastLoginAt: record.last_login_at,
  };
}

type IdentityUser = CmsUserRecord & { role_name: string; capabilities: CmsCapability[]; permissions?: string[] };
type StudioIdentity = { user: StudioUser; session: string; permissions: string[] };

export function hasNativePermission(identity: StudioIdentity, required: string) {
  return identity.permissions.some((permission) => typeof permission === "string" &&
    (permission === "*" || permission === required || (permission.endsWith(".*") && required.startsWith(permission.slice(0, -1)))));
}

function studioUserFromIdentity(record: IdentityUser, source: StudioUser["source"] = "cms"): StudioUser {
  return { ...studioUserFromRecord(record, source), role: (ROLE_NAMES[record.role_key] ?? record.role_name ?? "Subscriber") as StudioRole,
    extensionAccess: extensionAccess(Array.isArray(record.permissions) ? record.permissions : [], source === "cms"),
    activityAccess: source === "cms" && Array.isArray(record.permissions) &&
      record.permissions.some(value => ["*", "activity.*", "activity.read", "activity.export"].includes(value)),
    capabilities: record.capabilities };
}

async function identityRequest<T>(path: string, options: RequestInit = {}, session = "") {
  return cmsServerRequest<T>(path, { ...options, session });
}

export async function createSessionToken(_request: Request, user: StudioUser) {
  const result = await identityRequest<{ user: IdentityUser; session: { token: string; ttl_seconds: number } }>("/v1/auth/sessions", { method: "POST", body: JSON.stringify({ user_id: Number(user.id), provider: "password", provider_subject: user.id, ttl_seconds: 28_800 }) });
  return { token: result.session.token, user: studioUserFromIdentity(result.user) };
}

function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
}

async function sessionIdentity(request: Request): Promise<StudioIdentity | null> {
  const token = cookieValue(request, CMS_SESSION_COOKIE);
  if (!token) return null;
  try {
    const result = await identityRequest<{ authenticated: true; user: IdentityUser }>("/v1/auth/me", {}, token);
    return { user: studioUserFromIdentity(result.user), session: token, permissions: Array.isArray(result.user.permissions) ? result.user.permissions : [] };
  } catch {
    return null;
  }
}

export async function trustedPlatformIngress(request: Request) {
  // Identity headers are client-controlled unless a trusted ingress authenticates
  // them. A separate, private secret must be injected by that ingress.
  const secret = process.env.CMS_PLATFORM_IDENTITY_SECRET;
  const supplied = request.headers.get("x-cms-platform-identity-secret");
  if (!secret || secret.length < 32 || !supplied) return false;
  const encoder = new TextEncoder();
  const [expected, actual] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(secret)),
    crypto.subtle.digest("SHA-256", encoder.encode(supplied)),
  ]);
  const left = new Uint8Array(expected);
  const right = new Uint8Array(actual);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function platformIdentity(request: Request): Promise<StudioIdentity | null> {
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email")?.toLowerCase();
  if (!id || id.length > 256 || !email || email.length > 254 || !(await trustedPlatformIngress(request))) return null;
  let record = await findCmsUserByEmail(email);
  if (!record) {
    const settings = await getRegistrationSettings();
    const encodedName = request.headers.get("oai-authenticated-user-full-name");
    let displayName = email.split("@")[0];
    if (encodedName && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
      try { displayName = decodeURIComponent(encodedName); } catch { /* use email fallback */ }
    }
    const username = `platform-${id.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)}`;
    const credential = await derivePassword(crypto.randomUUID());
    record = await createCmsUser({ user_key: username, username, email, display_name: displayName, role_key: settings.default_role, status: "active", approved_by: "platform-identity", ...credential, social: {} });
  }
  if (record.status !== "active") return null;
  try {
    const result = await identityRequest<{ authenticated: boolean; user: IdentityUser }>("/v1/auth/providers/resolve", { method: "POST", body: JSON.stringify({ provider: "platform", provider_subject: id, user_id: record.id }) });
    return result.authenticated ? {
      user: studioUserFromIdentity(result.user, "platform"),
      session: "",
      permissions: Array.isArray(result.user.permissions) ? result.user.permissions : [],
    } : null;
  } catch { return null; }
}

export async function authenticateStudioIdentity(request: Request) {
  return await platformIdentity(request) ?? await sessionIdentity(request);
}

export async function authenticateStudioRequest(request: Request) {
  return (await authenticateStudioIdentity(request))?.user ?? null;
}

export async function revokeStudioSession(request: Request) {
  const token = cookieValue(request, CMS_SESSION_COOKIE);
  if (!token) return;
  try { await identityRequest("/v1/auth/session", { method: "DELETE" }, token); } catch { /* cookie is cleared even if the session already expired */ }
}

export async function studioUsersFor(request: Request, currentUser?: StudioUser | null) {
  await ensureLocalDemoUsers(request);
  const users = (await listCmsUsers()).map((user) => studioUserFromRecord(user));
  if (currentUser && !users.some((user) => user.id === currentUser.id)) users.push(currentUser);
  return users;
}

export async function authenticateLocalCredentials(request: Request, email: string, password: string) {
  if (process.env.CMS_STUDIO_ALLOW_PASSWORD_LOGIN !== "true" &&
      (process.env.NODE_ENV !== "development" || !isLoopback(new URL(request.url).hostname))) {
    return { user: null, error: "Password login is not enabled for this site." };
  }
  // A database copied from local development can still contain these known
  // accounts; never accept their published demo passwords on a hosted site.
  if (process.env.NODE_ENV !== "development" && process.env.CMS_STUDIO_ALLOW_DEMO_USERS !== "true" &&
      ["admin@fieldnotes.local", "editor@fieldnotes.local"].includes(email.trim().toLowerCase())) {
    return { user: null, error: "Demo accounts cannot sign in on this site." };
  }
  await ensureLocalDemoUsers(request);
  const record = await findCmsUserByEmail(email);
  if (!record) return { user: null, error: "The email or password is incorrect." };
  if (record.status === "pending") return { user: null, error: "Your account is waiting for approval." };
  if (record.status === "rejected") return { user: null, error: "This account registration was not approved." };
  if (record.status === "suspended") return { user: null, error: "This account is suspended." };
  const credential = await getCmsUserCredential(record.id);
  if (!(await verifyPassword(password, credential))) return { user: null, error: "The email or password is incorrect." };
  const updated = await updateCmsUser(record.id, { last_login_at: new Date().toISOString() });
  return { user: studioUserFromRecord(updated), error: "" };
}

export function hasCapability(user: StudioUser, capability: CmsCapability) {
  return user.capabilities.includes(capability);
}

export function sessionCookie(request: Request, token: string, maxAge = 8 * 60 * 60) {
  const production = process.env.NODE_ENV === "production" && process.env.CMS_STUDIO_ALLOW_DEMO_USERS !== "true";
  const secure = production || new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${CMS_SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
