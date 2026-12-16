import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { GET, POST } from "../app/api/cms/extensions/route.ts";
import { loadFirstPartyCatalog } from "../lib/first-party-catalog.ts";

const catalogUrl = "https://catalog.example.test/releases/catalog.json";
const studioUrl = "https://studio.example.test/api/cms/extensions";
const entry = {
  kind: "plugin",
  key: "release_fixture",
  name: "Release fixture",
  description: "A catalog transport fixture.",
  version: "1.2.3",
  category: "Operations",
  cms_compatibility: ">=1.2.1",
  dependencies: [],
  verification: "verified",
  updated_at: "2026-12-09",
  artifact_url: "release-fixture-1.2.3.zip",
};
const manifest = { schema: "kujo.plugin/v1", key: "release_fixture", version: "1.2.3" };
const archive = zipSync({ "kujo-plugin.json": strToU8(JSON.stringify(manifest)) });
const sha256 = createHash("sha256").update(archive).digest("hex");
const catalog = (packages = [{ ...entry, sha256 }]) => ({ schema: "kujo.cms.catalog/v1", packages });

function configure(t, address = catalogUrl) {
  const priorUrl = process.env.CMS_EXTENSION_CATALOG_URL;
  const priorFetch = globalThis.fetch;
  process.env.CMS_EXTENSION_CATALOG_URL = address;
  t.after(() => {
    globalThis.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.CMS_EXTENSION_CATALOG_URL;
    else process.env.CMS_EXTENSION_CATALOG_URL = priorUrl;
  });
}

function studioRequest(path, { session = "extension-manager", origin = "https://studio.example.test", ...options } = {}) {
  return new Request(studioUrl + path, {
    ...options,
    headers: { Origin: origin, Cookie: `kujo_cms_session=${session}` },
  });
}

function sessionEnvelope(canManage, permissions = canManage ? ["cms.read", "admin.*"] : ["cms.read"]) {
  return Response.json({ ok: true, data: { authenticated: true, user: {
    id: 1, email: "fixture@example.test", role_key: "administrator", status: "active",
    name: "Fixture", social_json: "{}", capabilities: canManage ? ["manage_extensions"] : ["view_content"],
    permissions,
  } } });
}

test("projects public catalog metadata and reads only the configured endpoint", async (t) => {
  configure(t);
  globalThis.fetch = async (url, options) => {
    assert.equal(url.href, catalogUrl);
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(options.headers, { Accept: "application/json" });
    return Response.json(catalog([{ ...entry, secret_field: "omitted", sha256 }]));
  };
  const result = await loadFirstPartyCatalog();
  assert.equal(result.status, "ready");
  assert.equal(result.packages[0].artifact_url, "https://catalog.example.test/releases/release-fixture-1.2.3.zip");
  assert.equal(result.packages[0].sha256, sha256);
  assert.ok(!Object.hasOwn(result.packages[0], "secret_field"));
});

test("rejects invalid URLs, releases, and oversized catalog data", async (t) => {
  configure(t);
  const responses = [
    () => Response.redirect("https://other.example.test/catalog.json"),
    () => Response.json(catalog([{ ...entry, sha256, demo_url: "javascript:1" }])),
    () => Response.json(catalog([{ ...entry, sha256 }, { ...entry, sha256 }])),
    () => Response.json(catalog([{ ...entry, sha256, artifact_url: "/releases/latest/fixture.zip" }])),
    () => Response.json(catalog([entry])),
    () => new Response(" ".repeat(1024 * 1024 + 1), { headers: { "content-type": "application/json" } }),
  ];
  for (const response of responses) {
    let calls = 0;
    globalThis.fetch = async () => { calls += 1; return response(); };
    assert.deepEqual(await loadFirstPartyCatalog(), { status: "unavailable", packages: [] });
    assert.equal(calls, 1);
  }
});

test("catalog browsing requires a same-origin extension manager session", async (t) => {
  configure(t);
  let catalogReads = 0;
  globalThis.fetch = async (url, options) => {
    if (url.pathname === "/v1/auth/me") return sessionEnvelope(options.headers.get("X-CMS-Session") === "extension-manager");
    assert.equal(url.href, catalogUrl);
    catalogReads += 1;
    return Response.json(catalog());
  };
  assert.equal((await GET(studioRequest("?view=available", { session: "" }))).status, 401);
  assert.equal((await GET(studioRequest("?view=available", { session: "viewer" }))).status, 403);
  assert.equal((await GET(studioRequest("?view=available", { origin: "https://foreign.example.test" }))).status, 403);
  assert.equal(catalogReads, 0);
  const response = await GET(studioRequest("?view=available"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).data.status, "ready");
  assert.equal(catalogReads, 1);
});

test("catalog ZIP install admits only matching release identity and bytes", async (t) => {
  configure(t);
  let catalogReads = 0;
  let uploads = 0;
  let digest = "0".repeat(64);
  globalThis.fetch = async (url, options) => {
    if (url.pathname === "/v1/auth/me") return sessionEnvelope(true);
    if (url.href === catalogUrl) {
      catalogReads += 1;
      return Response.json(catalog([{ ...entry, sha256: digest }]));
    }
    assert.equal(url.pathname, "/v1/extensions/packages/upload");
    assert.equal(options.headers.get("X-CMS-Session"), "extension-manager");
    assert.equal(options.headers.get("Authorization"), null);
    uploads += 1;
    const body = JSON.parse(options.body);
    assert.deepEqual(Buffer.from(body.data_base64, "base64"), Buffer.from(archive));
    assert.equal(body.activate, false);
    assert.equal(body.expected_kind, "plugin");
    assert.equal(body.expected_sha256, sha256);
    return Response.json({ ok: true, data: { kind: "plugin", package: { sha256, storage_path: "server-only" }, extension: { config_json: "server-only" } } });
  };
  function upload(version) {
    const body = new FormData();
    body.set("kind", "plugin");
    body.set("catalogKey", entry.key);
    body.set("catalogVersion", version);
    body.set("package", new File([archive], "release-fixture.zip"));
    return POST(studioRequest("", { method: "POST", body }));
  }
  assert.equal((await upload("9.9.9")).status, 400);
  assert.equal(catalogReads, 0);
  assert.equal((await upload(entry.version)).status, 400);
  assert.equal(uploads, 0);
  digest = sha256;
  const response = await upload(entry.version);
  assert.equal(response.status, 201);
  assert.deepEqual((await response.json()).data, { kind: "plugin", package: { sha256 } });
  assert.equal(uploads, 1);
});

test("runtime check admits only an active installed plugin's connector keys", async t => {
  configure(t);
  const probes = [];
  globalThis.fetch = async (url, options) => {
    if (url.pathname === "/v1/auth/me") return sessionEnvelope(options.headers.get("X-CMS-Session") === "extension-manager");
    if (url.pathname === "/v1/extensions/manage") return Response.json({ ok: true, data: { plugins: [
      { id: 7, status: "active", manifest: { key: "release_fixture" } },
      { id: 8, status: "inactive", manifest: { key: "inactive_fixture" } },
    ] } });
    if (url.pathname === "/v1/ai/connectors") {
      return Response.json({ ok: true, data: { items: [
        { key: "release_fixture-ready", label: "Ready", source: "plugin", source_key: "release_fixture", enabled: true },
        { key: "release_fixture-off", label: "Disabled", source: "plugin", source_key: "release_fixture", enabled: false },
        { key: "release_fixture-busy", label: "Unavailable", source: "plugin", source_key: "release_fixture", enabled: true },
        { key: "external", label: "Other", source: "plugin", source_key: "other", enabled: true },
        { key: "../../elsewhere", label: "Invalid", source: "plugin", source_key: "release_fixture", enabled: true },
      ] } });
    }
    probes.push(url.pathname);
    assert.equal(options.method, "POST");
    return url.pathname.includes("busy") ? Response.json({ ok: false }, { status: 502 }) :
      Response.json({ ok: true, data: { healthy: true, endpoint: "hidden" } });
  };
  function check(id, session = "extension-manager") {
    return POST(new Request(studioUrl, {
      method: "POST",
      headers: { Cookie: "kujo_cms_session=" + session, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "checkPluginRuntime", id, url: "https://never.example.test/" }),
    }));
  }
  assert.equal((await check(7, "viewer")).status, 403);
  assert.equal((await check(8)).status, 409);
  assert.equal((await check(9)).status, 404);
  assert.deepEqual(probes, []);
  const response = await check(7);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.connectors, [
    { key: "release_fixture-ready", label: "Ready", status: "healthy" },
    { key: "release_fixture-off", label: "Disabled", status: "disabled" },
    { key: "release_fixture-busy", label: "Unavailable", status: "unavailable" },
  ]);
  assert.deepEqual(probes, ["/v1/ai/connectors/release_fixture-ready/health", "/v1/ai/connectors/release_fixture-busy/health"]);
});

test("extension writes require kind-specific native permission and forward the validated session", async (t) => {
  configure(t);
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const session = options.headers.get("X-CMS-Session");
    if (url.pathname === "/v1/auth/me") {
      const permissions = {
        "theme-manager": ["cms.read", "admin.settings"],
        "plugin-manager": ["cms.read", "admin.plugins"],
        "no-read-manager": ["admin.plugins"],
      };
      return sessionEnvelope(true, permissions[session]);
    }
    assert.equal(options.headers.get("Authorization"), null);
    calls.push([url.pathname, options.method, session]);
    if (url.pathname === "/v1/extensions/packages/upload") {
      const upload = JSON.parse(options.body);
      assert.equal(upload.expected_kind, "plugin");
      assert.equal(upload.expected_sha256, undefined);
      return Response.json({ ok: true, data: { kind: "plugin" } });
    }
    return Response.json({ ok: true, data: { config_json: "server-only" } });
  };
  function upload(session, kind) {
    const body = new FormData();
    if (kind) body.set("kind", kind);
    body.set("package", new File([archive], "release-fixture.zip"));
    return POST(studioRequest("", { method: "POST", body, session }));
  }
  function action(action, session) {
    return POST(new Request(studioUrl, {
      method: "POST",
      headers: { Cookie: `kujo_cms_session=${session}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action, id: 4, status: "active" }),
    }));
  }
  assert.equal((await upload("theme-manager")).status, 403);
  assert.equal((await upload("theme-manager", "theme")).status, 400);
  assert.equal((await upload("no-read-manager")).status, 403);
  assert.equal((await action("checkPluginRuntime", "theme-manager")).status, 403);
  assert.equal((await action("activateTheme", "plugin-manager")).status, 403);
  assert.equal((await action("setPluginStatus", "theme-manager")).status, 403);
  assert.deepEqual(calls, []);
  assert.equal((await upload("plugin-manager")).status, 201);
  const activated = await action("activateTheme", "theme-manager");
  const enabled = await action("setPluginStatus", "plugin-manager");
  for (const response of [activated, enabled]) {
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { id: 4, status: "active" });
  }
  assert.deepEqual(calls, [
    ["/v1/extensions/packages/upload", "POST", "plugin-manager"],
    ["/v1/themes/4/activate", "POST", "theme-manager"],
    ["/v1/plugins/4", "PATCH", "plugin-manager"],
  ]);
});

test("installed library emits only roster metadata and checksums", async (t) => {
  configure(t);
  globalThis.fetch = async (url) => {
    if (url.pathname === "/v1/auth/me") return sessionEnvelope(true);
    if (url.pathname === "/v1/extensions/contracts") {
      return Response.json({ ok: true, data: { package: { max_files: 2000, storage: "server-only" } } });
    }
    assert.equal(url.pathname, "/v1/extensions/manage");
    return Response.json({ ok: true, data: {
      themes: [{ id: 8, status: "inactive", config_json: "server-only", manifest: {
        key: "fixture", name: "Fixture", version: "1.0.0", defaults: { label: "server-only" },
        settings_schema: { properties: { label: { type: "string", default: "server-only" } } },
        author: { name: "Test author", credential: "server-only" },
      }, package: { sha256, storage_path: "server-only" } }],
      plugins: [], counts: { themes: 1, plugins: 0 }, storage: "server-only",
    } });
  };
  const response = await GET(studioRequest(""));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    catalog: {
      themes: [{ id: 8, status: "inactive", manifest: {
        key: "fixture", name: "Fixture", version: "1.0.0", author: { name: "Test author" },
      }, package: { sha256 } }],
      plugins: [], counts: { themes: 1, plugins: 0 },
    },
    contracts: { package: { max_files: 2000 } },
  });
});

test("library refresh excludes the other operator's roster and counts", async t => {
  configure(t);
  let permission = "admin.plugins";
  globalThis.fetch = async url => {
    if (url.pathname === "/v1/auth/me") return sessionEnvelope(true, ["cms.read", permission]);
    if (url.pathname === "/v1/extensions/contracts") return Response.json({ok:true, data:{package:{}}});
    assert.equal(url.pathname, "/v1/extensions/manage");
    return Response.json({ok:true, data:{
      themes:[{id:1,manifest:{key:"theme-only"}}],
      plugins:[{id:2,manifest:{key:"plugin-only"}}],
      counts:{themes:1,plugins:1},
    }});
  };
  const read = async () => (await (await GET(studioRequest(""))).json()).data.catalog;
  const plugins = await read();
  assert.deepEqual(plugins.counts, {plugins:1,themes:0});
  assert.deepEqual(plugins.themes, []);
  permission = "admin.settings";
  const themes = await read();
  assert.deepEqual(themes.counts, {themes:1,plugins:0});
  assert.deepEqual(themes.plugins, []);
});
