import test from "node:test";
import assert from "node:assert/strict";
import defaults from "../lib/plugin-defaults.json" with { type: "json" };
import { tools, preview } from "../lib/plugin-tools.ts";
assert.equal(Object.keys(tools).length, 50);
assert.deepEqual(Object.keys(tools).sort(), Object.keys(defaults).sort());
for (const [key, tool] of Object.entries(tools))
  test(key + " has working defaults and a readable result", () => {
    assert.ok(Object.keys(defaults[key]).length >= 2);
    const input = Object.fromEntries(
      Object.entries(tool.fields).map(([name, [, sample]]) => [name, sample]),
    );
    const { rows, href } = preview(key, defaults[key], input);
    assert.ok(Object.keys(rows).length);
    for (const value of Object.values(rows))
      assert.ok(
        value != null && !/NaN|Invalid Date|undefined/.test(String(value)),
      );
    if (href) assert.match(href, /^\/(?!\/)/);
    assert.throws(() =>
      preview(
        key,
        defaults[key],
        Object.fromEntries(
          Object.keys(input).map((k) => [k, "a".repeat(16001)]),
        ),
      ),
    );
  });
test("CSV batches keep quoted text and reject duplicates", () => {
  const read = (source) =>
    preview(
      "content_importer",
      { separator: "comma", batch_size: 1 },
      { source: "title,slug,body\n" + source },
    ).data;
  const batch = read('First,first,"Hi, world"\nSecond,second,Body');
  assert.equal(batch.length, 2);
  assert.equal(batch[0].schema, "kujo.cms.draft-import/v1");
  assert.equal(batch[0].entries[0].body, "Hi, world");
  assert.throws(() => read("First,first,Body\nSecond,first,Body"));
  assert.throws(() => read("First,first,"));
});
test("renewals clamp to the last day of February", () => {
  assert.equal(
    preview(
      "subscriptions",
      { billing_cycle: "monthly", reminder_days: 3 },
      { date: "2028-01-31" },
    ).rows.Renewal,
    "2028-02-29",
  );
});
import { queueOrigin, projectQueue, queues } from "../lib/plugin-queues.ts";
test("record readers use pinned origins and bounded projections", () => {
  for (const [key, [path, collection, columns]] of Object.entries(queues)) {
    assert.ok(Object.hasOwn(tools, key));
    assert.match(path, /^\/v1\//);
    for (const origin of [
      "http://example.org",
      "https://me@example.org",
      "https://example.org/path",
      "file:///tmp",
      "https://host?next=evil",
    ])
      assert.equal(queueOrigin(JSON.stringify({ [key]: origin }), key), null);
    assert.equal(
      queueOrigin(JSON.stringify({ [key]: "https://example.org" }), key),
      "https://example.org",
    );
    const page = projectQueue(key, {
      [collection]: Array(40).fill({
        [columns[0]]: "sample",
        token: "private",
        memo: "private",
      }),
    });
    assert.equal(page.length, 25);
    assert.deepEqual(page[0], { [columns[0]]: "sample" });
    assert.throws(() =>
      projectQueue(key, { [collection]: [{ token: "private" }] }),
    );
  }
  assert.equal(queueOrigin("{}", "constructor"), null);
});
