import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createBlueprintOperator } from "../scripts/blueprint-operator.mjs";

const repository = resolve(process.env.CMS_REPO ?? fileURLToPath(new URL("../../cms", import.meta.url)));
const { fixtureCms, listen, patch } = await import(pathToFileURL(join(repository, "ecosystem/blueprints/fixture.mjs")));
const json = async path => JSON.parse(await readFile(join(repository, path), "utf8"));

test("trusted blueprint operator previews without writes, rejects stale and blocked plans, and idempotently publishes native CMS content", { timeout: 60_000 }, async t => {
  const { base, env, request } = await fixtureCms(t);
  const token = randomBytes(32).toString("hex");
  const operator = await listen(t, await createBlueprintOperator({
    cmsRepo: repository, cmsOrigin: base, cmsToken: env.CMS_API_TOKEN, operatorToken: token, environment: env,
  }));
  async function call(path, { headers, payload, expected = 200, auth = true } = {}) {
    const response = await fetch(operator + "/v1/blueprints" + path, {
      method: payload ? "POST" : "GET",
      headers: { "X-Kujo-CMS-Origin": base, ...(auth && { Authorization: "Bearer " + token }), ...(payload && { "Content-Type": "application/json" }), ...headers },
      ...(payload && { body: JSON.stringify(payload) }),
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return result;
  }

  assert.equal((await call("", { auth: false, expected: 401 })).code, "operator-denied");
  assert.equal((await call("", { headers: { "X-Kujo-CMS-Origin": "https://different.example.test" }, expected: 401 })).code, "operator-denied");
  assert.equal((await call("", { headers: { Origin: "https://other.example.test" }, expected: 401 })).code, "operator-denied");
  assert.equal((await call("/B00/preview", { expected: 404 })).code, "unknown-blueprint");
  const catalog = await call("");
  assert.equal(catalog.items.length, 10);

  const manifest = await json("ecosystem/blueprints/online-magazine/blueprint.json");
  const entry = manifest.entries[0];
  const entryPath = "/v1/entries/by-slug/" + entry.type + "/" + entry.slug;
  const missing = { missing: true };
  const preview = () => call("/B01/preview");
  const apply = (p, expected = 200, approved = true) => call("/B01/apply", {
    payload: { revision: p.revision, publish_demo: approved }, expected,
  });
  const blocked = await preview();
  assert.equal(blocked.blocked, true);
  assert.ok(blocked.dependencies.some(item => item.required && item.status !== "active"));
  assert.equal((await apply(blocked, 409)).code, "preview-blocked");
  assert.equal(await request(entryPath, missing), null);

  const theme = await json("ecosystem/packages/editorial-theme/kujo-theme.json");
  await request("/v1/themes/install", { payload: { manifest: theme, settings: manifest.theme.settings, activate: true } });
  for (const dependency of manifest.plugins.filter(item => item.required)) {
    const file = "ecosystem/packages/" + dependency.key.replaceAll("_", "-") + "/kujo-plugin.json";
    const pluginManifest = await json(file);
    await request("/v1/plugins/install", { payload: { manifest: pluginManifest, settings: dependency.config, activate: true } });
  }
  const ready = await preview();
  assert.equal(ready.blocked, false, JSON.stringify(ready));
  assert.ok(ready.rows.some(row => row.state === "create"));
  assert.equal(await request(entryPath, missing), null);
  assert.equal((await apply(blocked, 409)).code, "preview-changed");
  assert.equal((await apply(ready, 400, false)).code, "invalid-request");
  const result = await apply(ready);
  assert.equal(result.blocked, false);
  assert.ok(result.applied.length >= 8);
  const actual = await request(entryPath);
  assert.equal(actual.title, entry.title);
  assert.equal(JSON.parse(actual.meta_json).blueprint, "B01");
  assert.equal((await apply(ready, 409)).code, "preview-changed");
  const current = await preview();
  assert.ok(current.rows.every(row => row.state === "unchanged"));
  assert.deepEqual((await apply(current)).applied, []);

  await patch(base, env, "/v1/entries/" + actual.id, { title: "Customer update to the imported article" });
  const conflict = await preview();
  assert.equal(conflict.blocked, true);
  assert.ok(conflict.rows.some(row => row.identity === entry.type + "/" + entry.slug && row.state === "conflict"));
  assert.equal((await apply(conflict, 409)).code, "preview-blocked");
  assert.equal((await request(entryPath)).title, "Customer update to the imported article");
});
