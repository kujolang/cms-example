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

import {patternFrom,patternDraft} from "../lib/editor-pattern.mjs";
import {validateFields,schemaId} from "../lib/custom-fields.mjs";

test("new drafts reuse design without carrying private fields, identity or publication state",()=>{
  const meta = {custom_fields:{phone:"private"},blocks:{schema:"kujo.cms.blocks/v1",blocks:[{type:"text",text:"Demo"}]}};
  const pattern=patternFrom({contentType:"page",body:"Intro",title:"Page",excerpt:"",id:2,status:"published",customMeta:JSON.stringify(meta)});
  assert.doesNotMatch(JSON.stringify(pattern),/private|published/);
  const draft=patternDraft({...pattern,id:9,status:"published"},"page");
  assert.equal(draft.id,undefined);
  assert.equal(draft.status,undefined);
  assert.deepEqual(JSON.parse(draft.customMeta).blocks,meta.blocks);
  assert.throws(()=>patternDraft(pattern,"article"));
});

test("field editor enforces typed model rules and repeater uniqueness",()=>{
  const definition={schema:schemaId,fields:{seats:{type:"number",integer:true,min:1,required:true},
    people:{type:"repeater",fields:{name:{type:"text",trim:true,required:true}},unique_by:"name"}}};
  assert.throws(()=>validateFields(definition,{}));
  assert.throws(()=>validateFields(definition,{seats:2,people:[{name:"A"},{name:"A"}]}));
  assert.equal(validateFields(definition,{seats:2,people:[{name:" A "}]}).values.people[0].name,"A");
});
