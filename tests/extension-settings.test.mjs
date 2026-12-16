import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { strToU8, zipSync } from "fflate";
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
    if (url.pathname === "/v1/extensions/packages/upload" && upstreamStatus === 200) {
      const data = JSON.parse(options.body);
      return Response.json({ ok: true, data: {
        kind: "plugin", package: { sha256: data.expected_sha256 }, runtime_verified: true,
        storage: { root: "server-only-value" },
      } });
    }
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

test("replacement binds the installed plugin, pinned ZIP and approved revision to a native session", async () => {
  const bytes = zipSync({
    "kujo-plugin.json": strToU8(JSON.stringify({ schema: "kujo.plugin/v1", key: "fixture", version: "2.0.0" })),
  });
  const digest = createHash("sha256").update(bytes).digest("hex");
  const options = { id: 21, expected_revision: "f".repeat(64), expected_sha256: digest, expected_status: "active",
    expected_current_sha256: "a".repeat(64), settings: { title: "Previous settings" } };

  function upload(overrides = {}, origin = "https://studio.example.test") {
    const form = new FormData();
    form.set("package", new File([bytes], "fixture.zip"));
    form.set("kind", "plugin");
    form.set("replacement", JSON.stringify({ ...options, ...overrides }));
    return new Request("https://studio.example.test/api/cms/extensions", {
      method: "POST", headers: { Origin: origin, Cookie: `kujo_cms_session=${session}` }, body: form,
    });
  }

  try {
    assert.equal((await POST(upload({}, "https://other.example.test"))).status, 403);
    permissions = ["admin.settings", "cms.read"];
    assert.equal((await POST(upload())).status, 403);
    permissions = ["admin.plugins", "cms.read"];
    assert.equal((await POST(upload({ expected_sha256: "b".repeat(64) }))).status, 400);
    assert.deepEqual(calls, []);

    assert.equal((await POST(upload({ id: 0 }))).status, 400);
    upstreamStatus = 404;
    assert.equal((await POST(upload({ id: 22 }))).status, 404);
    upstreamStatus = 409;
    assert.equal((await POST(upload({ expected_status: "inactive" }))).status, 409);
    assert.deepEqual(calls.splice(0).map(({ path }) => path), ["/v1/extensions/packages/upload", "/v1/extensions/packages/upload"]);
    upstreamStatus = 200;

    const accepted = await POST(upload());
    assert.equal(accepted.status, 201);
    const response = await accepted.json();
    assert.equal(response.data.runtimeVerified, true);
    assert.equal(response.data.package.sha256, digest);
    assert.doesNotMatch(JSON.stringify(response), /server-only-value/);
    const [replacement] = calls.splice(0);
    assert.equal(replacement.path, "/v1/extensions/packages/upload");
    assert.equal(replacement.session, session);
    assert.equal(replacement.bearer, null);
    const { data_base64, ...forwarded } = JSON.parse(replacement.body);
    assert.equal(createHash("sha256").update(Buffer.from(data_base64, "base64")).digest("hex"), digest);
    assert.deepEqual(forwarded, {
      activate: false, expected_kind: "plugin", expected_sha256: digest,
      replacement: { expected_id: options.id, expected_current_sha256: options.expected_current_sha256, expected_revision: options.expected_revision, expected_status: "active", settings: options.settings },
    });
    upstreamStatus = 502;
    assert.equal((await POST(upload())).status, 502);
    upstreamStatus = 409;
    const plain = new FormData();
    plain.set("package", new File([bytes], "fixture.zip"));
    plain.set("kind", "plugin");
    assert.equal((await POST(new Request("https://studio.example.test/api/cms/extensions", {
      method: "POST", headers: { Origin: "https://studio.example.test", Cookie: `kujo_cms_session=${session}` }, body: plain,
    }))).status, 409);
    assert.equal(JSON.parse(calls.at(-1).body).install_only, true);
  } finally { upstreamStatus = 200; calls.length = 0; permissions = ["admin.*"]; }
});

test("model creation validates fields and forwards only a scoped native session", async () => {
  const { POST: create } = await import("../app/api/cms/models/route.ts");
  const body = { type_key: "event", label: "Events", singular_label: "Event", fields: { date: { type: "date" } } };
  const submit = (payload = body, origin = "https://studio.example.test") =>
    create(request({ body: payload, signed: false, origin, cookie: "kujo_cms_session=" + session }));
  try {
    assert.equal((await submit()).status, 403);
    permissions = ["admin.settings", "cms.write"];
    assert.equal((await submit(body, "https://other.example.test")).status, 403);
    assert.equal((await submit({ ...body, fields: { date: { type: "bad" } } })).status, 400);
    assert.deepEqual(calls, []);
    assert.equal((await submit()).status, 201);
    const [created] = calls.splice(0);
    assert.equal(created.path, "/v1/content-types");
    assert.equal(created.session, session);
    assert.equal(created.bearer, null);
    assert.deepEqual(JSON.parse(created.body).supports.custom_fields.fields, body.fields);
  } finally { permissions = ["admin.*"]; }
});

test("unknown or missing status never deactivates an installed plugin", async () => {
  calls.length = 0;
  for (const status of [undefined, "disabled", false, null]) {
    assert.equal((await POST(request({ body: { action: "setPluginStatus", id: 1, status } }))).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("Studio menus and both library reads separate plugin and settings operators", async () => {
  const { extensionAccess, canOpenExtension } = await import("../lib/studio-access.ts");
  const { extensionLibrary } = await import("../lib/cms-studio-data.ts");
  const catalog = { themes: [{ manifest: {key:"theme"} }], plugins: [{ manifest: {key:"plugin"} }] };
  for (const [permission, kind, denied] of [["admin.plugins","plugins","themes"],["admin.settings","themes","plugins"]]) {
    const scoped = extensionAccess([permission], true);
    assert.equal(canOpenExtension(scoped, kind), true);
    assert.equal(canOpenExtension(scoped, denied), false);
    const data = extensionLibrary(catalog, {}, scoped);
    assert.equal(data.catalog.counts[kind], 1);
    assert.equal(data.catalog.counts[denied], 0);
    assert.deepEqual(data.catalog[denied], []);
    assert.equal(scoped.blueprints, false);
    assert.equal(scoped.models, false);
  }
  assert.equal(extensionAccess(["admin.*","cms.write"], true).models, true);
  assert.equal(extensionAccess(["*"], false).models, false);
  assert.equal(extensionAccess(["*"], true).blueprints, true);
});
