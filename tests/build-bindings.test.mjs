import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

test("Worker build outputs exclude local secret values", async () => {
  const secrets = [process.env.CMS_API_TOKEN, process.env.CMS_TEST_BUILD_SECRET, process.env.CMS_TEST_BLUEPRINT_SECRET];
  assert.ok(secrets.every((secret) => typeof secret === "string" && secret.length > 32));
  const dist = resolve(import.meta.dirname, "../dist");
  let workerConfigs = 0;
  async function check(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        await check(path);
      } else if (entry.isFile()) {
        assert.notEqual(entry.name, ".dev.vars");
        const content = await readFile(path);
        for (const secret of secrets) assert.equal(content.includes(secret), false, path);
        if (entry.name === "wrangler.json") {
          workerConfigs += 1;
          const { vars = {} } = JSON.parse(content);
          assert.equal(Object.hasOwn(vars, "CMS_API_TOKEN"), false);
          assert.equal(Object.hasOwn(vars, "CMS_PLATFORM_IDENTITY_SECRET"), false);
          assert.equal(Object.hasOwn(vars, "CMS_BLUEPRINT_OPERATOR_TOKEN"), false);
        }
      }
    }
  }
  await check(dist);
  assert.ok(workerConfigs > 0, "expected a generated Worker configuration");
});
