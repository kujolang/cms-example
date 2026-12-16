import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TranslationView from "../app/cms/localization/TranslationView.tsx";
import { pathToFileURL } from "node:url";
import { authenticateStudioRequest } from "../lib/cms-auth.ts";
import { loadStudioData } from "../lib/cms-studio-data.ts";
import { localizationWorkspacePath, readLocalization } from "../lib/localization-workspace.ts";

test("the host Translation Status workspace exposes only native authorized locale states", { timeout: 30_000 }, async t => {
  const root = process.env.CMS_REPO;
  assert.ok(root, "CMS_REPO is required for the native Localization fixture");
  const { fixtureCms, listen, patch } = await import(pathToFileURL(join(root, "ecosystem/blueprints/fixture.mjs")));
  const { base, env, request } = await fixtureCms(t);
  const pin = JSON.parse(await readFile(join(root, "ecosystem/evidence/localization.json")));
  execFileSync(process.execPath, ["scripts/package.mjs"], { cwd: join(root, "ecosystem/packages/localization") });
  const archive = await readFile(join(root, "ecosystem/packages/localization/dist", pin.artifact));
  const installed = await request("/v1/extensions/packages/upload", { payload: {
    expected_sha256: pin.sha256, expected_kind: "plugin", data_base64: archive.toString("base64"),
  } });
  assert.equal(installed.package.sha256, pin.sha256);
  const { createLocalizationServer } = await import(pathToFileURL(join(installed.storage.install_root, "src/server.mjs")));
  const native = createLocalizationServer({
    cmsOrigin: base, siteOrigin: "https://example.test",
    statusBearer: randomBytes(32).toString("hex"),
    configuration: { default: "en", locales: [{ prefix: "en", tag: "en", label: "English" },
      { prefix: "fr", tag: "fr", label: "French" }, { prefix: "de", tag: "de", label: "German" }] },
  });
  const calls = [];
  native.on("request", req => calls.push(req.url));
  const service = await listen(t, native);

  const keys = ["CMS_BASE_URL", "CMS_API_TOKEN", "CMS_LOCALIZATION_OPERATOR_URL"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, env, { CMS_LOCALIZATION_OPERATOR_URL: service });
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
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
  const editor = await signIn("translation_editor", ["entries.edit", "entries.publish"]);
  const writer = await signIn("translation_writer", ["cms.write"]);
  const author = await signIn("translation_author", ["entries.edit", "entries.publish_own"]);
  const viewer = await signIn("translation_viewer", []);

  function studio(session) {
    return new Request("https://studio.example.test/cms/localization", {
      headers: session ? { Cookie: "kujo_cms_session=" + session } : {},
    });
  }
  const lookup = new URLSearchParams({ type: "article", group: "coast" });
  const exact = "/v1/editorial/groups/article/coast";
  assert.equal((await readLocalization(studio(), lookup)).status, 401);
  assert.equal((await readLocalization(studio(viewer), lookup)).status, 403);
  assert.equal((await readLocalization(studio(author), lookup)).status, 403);
  assert.equal((await readLocalization(studio(editor), lookup)).status, 404);
  assert.deepEqual(calls, []);

  await patch(base, env, "/v1/plugins/" + installed.extension.id, {
    status: "active", config: { package_manifest: installed.manifest, package: installed.package, storage: installed.storage,
      settings: { service_url: "http://127.0.0.1:1" } },
  });
  // Serialize writes to the same localization group to avoid a fixture conflict.
  const seeded = [];
  for (const [locale, status] of [["en", "published"], ["fr", "draft"]]) {
    seeded.push(await request("/v1/entries", { payload: {
      title: "Private native title " + locale, status, slug: "fixture-translation-" + locale, content_type_key: "article",
      body: "Private body must stay out of Studio status output.",
      meta: { localization: { schema: "kujo.cms.localization/v1", group: "coast", locale } },
    } }));
  }
  assert.equal(seeded.length, 2);

  const forbidden = new URLSearchParams({ type: "article", group: "../admin", service: "https://untrusted.example.test" });
  assert.equal((await readLocalization(studio(editor), forbidden)).status, 400);
  assert.deepEqual(calls, []);
  const report = await readLocalization(studio(editor), lookup);
  assert.deepEqual(report, { status: 200, rows: [
    { locale: "en", state: "published" }, { locale: "fr", state: "draft" }, { locale: "de", state: "unavailable" },
  ] });
  const markup = renderToStaticMarkup(createElement(TranslationView, { result: report, type: "article", group: "coast" }));
  assert.match(markup, /<h1>Translation Status<\/h1>/u);
  assert.match(markup, /<th scope="row">en<\/th><td>Published<\/td>/u);
  assert.match(markup, /<th scope="row">fr<\/th><td>Draft<\/td>/u);
  assert.doesNotMatch(markup, /Private native|Private body|cms_session_|fixture-translation/u);
  assert.deepEqual(await readLocalization(studio(writer), lookup), report);
  assert.doesNotMatch(JSON.stringify(report), /Private native|Private body|cms_session_|fixture-translation/u);
  assert.deepEqual(calls, [exact, exact]);
  assert.equal((await readLocalization(studio(editor), new URLSearchParams({ type: "article", group: "missing" }))).status, 404);

  for (const [session, allowed] of [[editor, true], [author, false], [viewer, false]]) {
    const incoming = studio(session);
    const user = await authenticateStudioRequest(incoming);
    const data = await loadStudioData(incoming, user, "dashboard");
    assert.equal(data.navigation.some(item => item.href === localizationWorkspacePath), allowed);
  }
});
