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

import {indexPolicy,newsletterLink,structuredEntry} from "../lib/publication.mjs";

test("public metadata respects robots, safely serializes text and excludes private signup parameters",()=>{
  const entry={status:"published",content_type_key:"article",title:"Notes <today>"};
  const seo={robots:indexPolicy({}),schemaType:"BlogPosting"};
  const text=structuredEntry(entry,seo);
  assert.equal(JSON.parse(text).headline,entry.title);
  assert.ok(!text.includes("<"));
  assert.equal(structuredEntry(entry,{...seo,robots:indexPolicy({robots:"NOINDEX,follow"})}),null);
  assert.equal(structuredEntry({...entry,status:"draft"},seo),null);
  assert.equal(newsletterLink("https://newsletter.example/subscribe"),"https://newsletter.example/subscribe");
  assert.equal(newsletterLink("https://newsletter.example/subscribe?private=1"),"");
});

import {auditEntries} from "../lib/seo-audit.mjs";

test("the embedded audit understands public Studio paths and excludes hidden entries",()=>{
  const entry={status:"published",content_type_key:"article",slug:"a",title:"River valley guide",body:"[Visit](/pages/b)"};
  const rows=[entry,{...entry,content_type_key:"page",slug:"b",body:"Read this"},
    {...entry,slug:"private",status:"draft"},{...entry,slug:"excluded",meta_json:'{"seo":{"robots":"noindex,follow"}}'}];
  const report=auditEntries(rows,"https://site.example");
  assert.equal(report.audited,2);
  assert.deepEqual(report.pages[0].unchecked_links,[]);
  assert.ok(report.pages[0].recommendations.some(item=>item.code==="duplicate_title"));
  assert.ok(!report.pages[1].recommendations.some(item=>item.code==="orphan"));
  assert.deepEqual(report.pages[1].suggestions.map(item=>item.path),["/articles/a"]);
  assert.ok(!auditEntries(rows,"https://site.example",{truncated:true}).pages[0].recommendations.some(item=>item.code==="orphan"));
});

import {designFallback} from "../lib/page-composition.mjs";
test("block-only pages get readable fallback text without overwriting custom prose or embedding destinations",()=>{
  const meta=JSON.stringify({blocks:{schema:"kujo.cms.blocks/v1",blocks:[
    {type:"text",text:"Our work"},{type:"button",label:"See more",href:"https://example.test/private"}]}});
  assert.equal(designFallback("Demo","",meta),"Our work\n\nSee more");
  assert.equal(designFallback("Demo","Handwritten",meta),"Handwritten");
});

test("preview maps mixed heading findings to exact nodes without serializing DOM references", async () => {
  const {auditDocument} = await import("../lib/document-audit.mjs");
  const headings = ["H1", "H3", "H2", "H4"].map(tagName => ({tagName, getAttribute: () => null}));
  const targets = [];
  const report = auditDocument({
    URL: "https://studio.example/preview",
    querySelectorAll: selector => selector.startsWith("h1,") ? headings : [],
  }, {onFinding: target => targets.push(target)});
  assert.deepEqual(report.groups[0].findings.map(item => item.code), ["heading-level", "heading-level"]);
  assert.equal(targets[0], headings[1]);
  assert.equal(targets[1], headings[3]);
  assert.ok(!JSON.stringify(report).includes("tagName"));
});
