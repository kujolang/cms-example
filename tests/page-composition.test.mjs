import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyComposition, composition, publishedComposition } from "../lib/page-composition.mjs";

test("Studio composition preserves metadata and publishes escaped block markup", async () => {
  assert.deepEqual(await readFile("public/builder/blocks.mjs"), await readFile("lib/content-blocks.mjs"));
  const meta = { custom: 42, page_builder: { owner: "editor" } };
  const { document } = composition(meta);
  document.blocks.push({type:"text",text:"<Demo> & notes"});
  const updated = applyComposition(meta, document, "wide");
  assert.deepEqual(updated.page_builder, { owner:"editor",layout:"wide" });
  assert.equal(updated.custom,42);
  assert.match(publishedComposition(updated).html,/&lt;Demo&gt; &amp; notes/);
  assert.equal(publishedComposition(meta),null);
  assert.equal(publishedComposition({blocks:{schema:"future"}}),null);
  assert.throws(()=>applyComposition(meta,document,"unknown"));
});
