import test from "node:test";
import assert from "node:assert/strict";
import { operations as tools } from "../lib/live-plugins.ts";
import { imported } from "../lib/plugin-tools.ts";
test("CSV batches keep quoted text and reject duplicates", () => {
  const read = (source) =>
    imported("title,slug,body\n" + source, "comma", 1).data;
  const batch = read('First,first,"Hi, world"\nSecond,second,Body');
  assert.equal(batch.length, 2);
  assert.equal(batch[0].schema, "kujo.cms.draft-import/v1");
  assert.equal(batch[0].entries[0].body, "Hi, world");
  assert.throws(() => read("First,first,Body\nSecond,first,Body"));
  assert.throws(() => read("First,first,"));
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
