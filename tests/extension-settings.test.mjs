import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { GET, POST } from "../app/api/cms/extensions/route.ts";

const originalFetch = globalThis.fetch;
const originalSecret = process.env.CMS_PLATFORM_IDENTITY_SECRET;
const secret = "test-only-private-identity-secret-for-settings";
const revision = "revision-01234567";
const user = {
  id: 42, email: "operator@example.test", username: "operator", display_name: "Operator",
  role_key: "extension_operator", role_name: "Extension operator", status: "active",
};
const schema = [
  { key: "label", type: "string", label: "Label", maxLength: 32 },
  { key: "rows", type: "integer", label: "Rows", min: 1, max: 10 },
  { key: "density", type: "number", label: "Density", choices: [0.5, 1] },
  { key: "show_title", type: "boolean", label: "Show title" },
];
const exposed = { revision, fields: schema, values: { label: "Welcome", rows: 3, density: 0.5, show_title: false } };
const calls = [];
let role = ["manage_extensions"];
let permissions = ["admin.*"];
const session = "fixture-session";
let upstreamStatus = 200;

before(() => {
  process.env.CMS_PLATFORM_IDENTITY_SECRET = secret;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/v1/users") {
      return Response.json({ ok: true, data: { items: [user] } });
    }
    if (url.pathname === "/v1/auth/me") {
      assert.equal(options.headers.get("X-CMS-Session"), session);
      return Response.json({ ok: true, data: { authenticated: true, user: { ...user, capabilities: role, permissions } } });
    }
    if (url.pathname === "/v1/auth/providers/resolve") {
      return Response.json({ ok: true, data: { authenticated: true, user: { ...user, capabilities: role, permissions } } });
    }
    calls.push({
      path: url.pathname, method: options.method ?? "GET", body: options.body,
      ...(options.headers.has("X-CMS-Session") && { session: options.headers.get("X-CMS-Session"), bearer: options.headers.get("Authorization") }),
    });
    if (upstreamStatus !== 200) {
      return Response.json({ ok: false, error: { message: "server-only-value" } }, { status: upstreamStatus });
    }
    return Response.json({ ok: true, data: {
      ...exposed,
      fields: [...schema,
        { key: "apiKey", type: "string", label: "API key" },
        { key: "webhookUrl", type: "string", label: "Webhook URL" },
        { key: "legacy", type: "string", label: "Legacy", default: "private default" },
        { key: "details", type: "object", label: "Details" },
      ],
      values: { ...exposed.values, apiKey: "server-only-value", webhookUrl: "http://private", legacy: "server-only-value", unknown: "server-only-value" },
      config: { storage_path: "server-only-value" },
    } });
  };
});

after(() => {
  globalThis.fetch = originalFetch;
  if (originalSecret === undefined) delete process.env.CMS_PLATFORM_IDENTITY_SECRET;
  else process.env.CMS_PLATFORM_IDENTITY_SECRET = originalSecret;
});

function request({ query = "?view=settings&kind=theme&id=1", signed = true, origin, body, cookie } = {}) {
  const headers = new Headers({
    "oai-authenticated-user-id": "fixture-operator",
    "oai-authenticated-user-email": user.email,
  });
  if (signed) headers.set("x-cms-platform-identity-secret", secret);
  if (origin) headers.set("Origin", origin);
  if (cookie) headers.set("Cookie", cookie);
  if (body) headers.set("Content-Type", "application/json");
  return new Request(`https://studio.example.test/api/cms/extensions${query}`, body
    ? { method: "POST", headers, body: JSON.stringify(body) }
    : { headers });
}

test("settings routes require a trusted extension manager and same origin", async () => {
  assert.equal((await GET(request({ signed: false }))).status, 401);
  assert.equal((await POST(request({ origin: "https://other.example.test", body: {} }))).status, 403);
  role = ["view_content"];
  try {
    assert.equal((await GET(request())).status, 403);
    assert.equal((await POST(request({ body: {} }))).status, 403);
  } finally { role = ["manage_extensions"]; }
  assert.deepEqual(calls, []);
});

test("reads project only supported scalar descriptors and stored values", async () => {
  const response = await GET(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ok: true, data: exposed });
  assert.deepEqual(calls.splice(0), [{ path: "/v1/extensions/settings/theme/1", method: "GET", body: undefined }]);
  for (const query of ["?view=settings&kind=blueprint&id=1", "?view=settings&kind=theme&id=1e3", "?view=settings&kind=plugin&id=9007199254740992"]) {
    assert.equal((await GET(request({ query }))).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("saves only a scalar patch with the exact expected revision and never falls back", async () => {
  const body = { action: "saveSettings", kind: "plugin", id: 1, expected_revision: revision, settings: { rows: 6 } };
  for (const altered of [
    { id: "1" }, { expected_revision: "" }, { config: { unrelated: true } },
    { settings: { apiKey: "server-only-value" } }, { settings: { label: ["not scalar"] } },
    { settings: JSON.parse('{"__proto__": true}') },
  ]) assert.equal((await POST(request({ body: { ...body, ...altered } }))).status, 400);
  assert.deepEqual(calls, []);
  const response = await POST(request({ body }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, data: exposed });
  assert.deepEqual(calls.splice(0), [{
    path: "/v1/extensions/settings/plugin/1",
    method: "PATCH",
    body: JSON.stringify({ expected_revision: revision, settings: { rows: 6 } }),
  }]);
  try {
    upstreamStatus = 409;
    const conflict = await POST(request({ body }));
    assert.equal(conflict.status, 409);
    assert.match((await conflict.json()).error, /Reopen settings/);
    upstreamStatus = 404;
    const unavailable = await POST(request({ body }));
    assert.equal(unavailable.status, 404);
    assert.equal((await unavailable.json()).error, "Settings are unavailable for this extension.");
    assert.equal(calls.length, 2);
    assert.ok(calls.every(({ path, method }) => path === "/v1/extensions/settings/plugin/1" && method === "PATCH"));
  } finally { upstreamStatus = 200; calls.length = 0; }
});

test("native theme and plugin permissions are enforced and a validated CMS session is forwarded", async () => {
  permissions = ["admin.plugins"];
  try {
    assert.equal((await GET(request())).status, 403);
    const body = { action: "saveSettings", kind: "theme", id: 1, expected_revision: revision, settings: { rows: 6 } };
    assert.equal((await POST(request({ body }))).status, 403);
    assert.equal((await POST(request({ body: { action: "checkPluginRuntime", id: 1 } }))).status, 403);
    assert.deepEqual(calls, []);
    const scoped = await GET(request({
      query: "?view=settings&kind=plugin&id=1", signed: false, cookie: `kujo_cms_session=${session}`,
    }));
    assert.equal(scoped.status, 200);
    assert.deepEqual(calls.splice(0), [{
      path: "/v1/extensions/settings/plugin/1", method: "GET", body: undefined, session, bearer: null,
    }]);
    permissions = ["admin.settings"];
    assert.equal((await GET(request({ query: "?view=settings&kind=plugin&id=1" }))).status, 403);
    assert.deepEqual(calls, []);
  } finally { permissions = ["admin.*"]; }
});
