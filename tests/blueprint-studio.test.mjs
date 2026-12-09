import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../app/api/cms/blueprints/route.ts";

const previewRevision = "a".repeat(64);
const service = "https://operator.example.test";
const operator = "blueprint-local-test-fixture-token-32";
const site = "https://studio.example.test/api/cms/blueprints";

function request({ query = "", cookie = "manager", origin = "https://studio.example.test", body } = {}) {
  return new Request(site + query, {
    method: body ? "POST" : "GET",
    headers: { Cookie: cookie ? "kujo_cms_session=" + cookie : "", Origin: origin,
      ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
}

test("Studio blueprint requests enforce exact CMS authority and forward only pinned operations", async t => {
  const original = globalThis.fetch;
  const originalAddress = process.env.CMS_BLUEPRINT_OPERATOR_URL;
  const originalToken = process.env.CMS_BLUEPRINT_OPERATOR_TOKEN;
  t.after(() => {
    globalThis.fetch = original;
    if (originalAddress === undefined) delete process.env.CMS_BLUEPRINT_OPERATOR_URL;
    else process.env.CMS_BLUEPRINT_OPERATOR_URL = originalAddress;
    if (originalToken === undefined) delete process.env.CMS_BLUEPRINT_OPERATOR_TOKEN;
    else process.env.CMS_BLUEPRINT_OPERATOR_TOKEN = originalToken;
  });
  delete process.env.CMS_BLUEPRINT_OPERATOR_URL;
  delete process.env.CMS_BLUEPRINT_OPERATOR_TOKEN;
  const calls = [];
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    const headers = new Headers(options.headers);
    if (url.pathname === "/v1/auth/me") {
      const permissions = headers.get("X-CMS-Session") === "manager" ? ["*"] : ["admin.*", "cms.write"];
      return Response.json({ ok: true, data: { authenticated: true, user: { id: 1, role_key: "super_admin",
        status: "active", capabilities: ["manage_extensions"], permissions } } });
    }
    assert.equal(url.origin, service);
    assert.equal(headers.get("Authorization"), "Bearer " + operator);
    assert.equal(headers.has("X-CMS-Session"), false);
    assert.equal(headers.get("X-Kujo-CMS-Origin"), new URL(process.env.CMS_BASE_URL ?? "http://127.0.0.1:4200").origin);
    assert.equal(options.redirect, "manual");
    calls.push({ path: url.pathname, body: options.body ? JSON.parse(options.body) : null });
    if (url.pathname === "/v1/blueprints/B09/preview") return Response.redirect("https://other.example.test/receive");
    if (url.pathname.endsWith("/apply")) return Response.json({ code: "preview-changed", token: "never expose" }, { status: 409 });
    if (url.pathname.endsWith("/preview")) return Response.json({ id: "B01", revision: previewRevision });
    return Response.json({ items: [{ id: "B01", name: "Online Magazine", version: "1.0.0" }] });
  };
  const apply = { id: "B01", revision: previewRevision, publish_demo: true };
  assert.equal((await GET(request({ cookie: "" }))).status, 401);
  assert.equal((await GET(request({ cookie: "extension-scope" }))).status, 403);
  assert.equal((await POST(request({ cookie: "extension-scope", body: apply }))).status, 403);
  assert.equal((await POST(request({ origin: "https://other.example.test", body: apply }))).status, 403);
  assert.equal((await GET(request())).status, 503);
  assert.equal((await GET(request({ query: "?id=B01&id=B02" }))).status, 400);
  assert.equal((await POST(request({ body: { ...apply, path: "/local/blueprint.json" } }))).status, 400);
  assert.equal((await POST(request({ body: { ...apply, publish_demo: false } }))).status, 400);
  assert.deepEqual(calls, []);

  process.env.CMS_BLUEPRINT_OPERATOR_URL = service;
  process.env.CMS_BLUEPRINT_OPERATOR_TOKEN = operator;
  assert.equal((await GET(request())).status, 200);
  const preview = await GET(request({ query: "?id=B01" }));
  assert.equal(preview.headers.get("cache-control"), "no-store");
  assert.equal((await preview.json()).data.revision, previewRevision);
  assert.equal((await GET(request({ query: "?id=B09" }))).status, 503);
  const stale = await POST(request({ body: apply }));
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /Run a new preview/u);
  assert.deepEqual(calls, [
    { path: "/v1/blueprints", body: null },
    { path: "/v1/blueprints/B01/preview", body: null },
    { path: "/v1/blueprints/B09/preview", body: null },
    { path: "/v1/blueprints/B01/apply", body: { revision: previewRevision, publish_demo: true } },
  ]);
});
