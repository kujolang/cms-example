import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { GET } from "../app/api/cms/activity/export/route.ts";
import { readActivity } from "../lib/activity-workspace.ts";

test("Studio Activity workspace projects a native CMS event and protects exports", { timeout: 25000 }, async t => {
  const root = process.env.CMS_REPO;
  assert.ok(root, "CMS_REPO is required for the native Activity Log fixture");
  const { fixtureCms, listen, patch } = await import(pathToFileURL(join(root, "ecosystem/blueprints/fixture.mjs")));
  const { base, env, request, scratch } = await fixtureCms(t);
  const packageRoot = join(root, "ecosystem/packages/activity-log");
  execFileSync("python3", ["scripts/package.py"], { cwd: packageRoot });
  const pin = JSON.parse(await readFile(join(root, "ecosystem/evidence/activity-log.json")));
  const archive = await readFile(join(packageRoot, "dist", pin.artifact));
  const installed = await request("/v1/extensions/packages/upload", { payload: {
    expected_sha256: pin.sha256, expected_kind: "plugin", data_base64: archive.toString("base64"),
  } });
  assert.equal(installed.package.sha256, pin.sha256);
  const { createActivityServer } = await import(pathToFileURL(join(installed.storage.install_root, "src/server.mjs")));
  const service = await listen(t, createActivityServer({ cmsOrigin: base, dbFile: join(scratch, "cms.db") }));

  const previous = Object.fromEntries(["CMS_BASE_URL", "CMS_API_TOKEN", "CMS_ACTIVITY_OPERATOR_URL"].map(key => [key, process.env[key]]));
  Object.assign(process.env, env, { CMS_ACTIVITY_OPERATOR_URL: service });
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function signIn(role, permissions) {
    await request("/v1/auth/roles", { payload: { role_key: role, name: role, permissions: ["cms.read", ...permissions] } });
    const user = await request("/v1/users", { payload: {
      username: role, email: role + "@example.test", display_name: role, status: "active", role_key: role,
      password_hash: randomBytes(32).toString("hex"), password_salt: randomBytes(32).toString("hex"),
    } });
    return (await request("/v1/auth/sessions", { payload: { user_id: user.id } })).session.token;
  }
  const reader = await signIn("activity_reader", ["activity.read"]);
  const exporter = await signIn("activity_exporter", ["activity.export"]);
  const viewer = await signIn("activity_viewer", []);
  const event = await request("/v1/entries", { payload: {
    title: "Private title stays out of event output", status: "draft", content_type_key: "page",
    slug: "activity-fixture", body: "Private activity fixture text",
  } });

  const query = new URLSearchParams({ action: "entry.create", cms: "https://unused.example.test" });
  function studio(session, origin) {
    const headers = new Headers();
    if (session) headers.set("Cookie", "kujo_cms_session=" + session);
    if (origin) headers.set("Origin", origin);
    return new Request("https://studio.example.test/api/cms/activity/export?" + query, { headers });
  }
  delete process.env.CMS_ACTIVITY_OPERATOR_URL;
  const native = await readActivity(studio(reader), query);
  assert.equal(native.status, 200);
  assert.ok(native.records.some(row => row.target_id === String(event.id)));
  assert.equal((await readActivity(studio(viewer), query)).status, 403);
  assert.equal((await readActivity(studio(reader), query, true)).status, 403);
  assert.equal((await readActivity(studio(exporter), query, true)).status, 200);
  process.env.CMS_ACTIVITY_OPERATOR_URL = service;
  assert.equal((await readActivity(studio(reader), query)).status, 404);
  await patch(base, env, "/v1/plugins/" + installed.extension.id, { status: "active" });
  assert.ok((await request("/v1/extensions/navigation")).items.some(item => item.source_key === "activity_log" && item.href === "/cms/activity"));
  assert.equal((await readActivity(studio(), query)).status, 401);
  assert.equal((await readActivity(studio(viewer), query)).status, 403);
  const page = await readActivity(studio(reader), query);
  assert.deepEqual([page.status, page.canExport, page.records.length], [200, false, 1]);
  assert.equal(page.records[0].target_id, String(event.id));
  assert.equal((await GET(studio(reader))).status, 403);
  assert.equal((await GET(studio(exporter, "https://elsewhere.example.test"))).status, 403);
  const exported = await GET(studio(exporter));
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /^attachment;/);
  const data = await exported.json();
  assert.deepEqual(data.records, page.records);
  assert.doesNotMatch(JSON.stringify(data), /Private title|Private activity|config_json|cms_session_/);
});
