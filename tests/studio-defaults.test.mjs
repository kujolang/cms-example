import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { POST, GET as studioGet } from "../app/api/cms/route.ts";
import { readActivity } from "../lib/activity-workspace.ts";
import { publishedComposition } from "../lib/page-composition.mjs";

test("a fresh Studio saves, publishes and renames a designed page without extensions", async t => {
  const {fixtureCms} = await import(pathToFileURL(join(process.env.CMS_REPO, "ecosystem/blueprints/fixture.mjs")));
  const {base,env,request}=await fixtureCms(t);
  Object.assign(process.env,env);
  delete process.env.CMS_ACTIVITY_OPERATOR_URL;
  const actor=await request("/v1/users",{payload:{username:"studio_admin",email:"studio@example.test",display_name:"Studio admin",
    role_key:"super_admin",status:"active",password_hash:randomBytes(32).toString("hex"),password_salt:randomBytes(32).toString("hex")}});
  const session=(await request("/v1/auth/sessions",{payload:{user_id:actor.id}})).session.token;
  const headers={Origin:"https://studio.example.test",Cookie:"kujo_cms_session="+session,"Content-Type":"application/json"};
  const studio=(body)=>new Request("https://studio.example.test/api/cms",{method:"POST",headers,body:JSON.stringify(body)});
  const entry={title:"Local publication",content_type_key:"page",status:"draft",slug:"first-page",body:"Fallback content",
    excerpt:"",author_id:String(actor.id),published_at:null,unpublish_at:null,seo:{title:"Page title"},
    meta:{blocks:{schema:"kujo.cms.blocks/v1",blocks:[{type:"text",text:"Design first"}]},seo:{title:"Page title"}}};
  async function save(id){
    const result=await POST(studio({action:"saveEntry",entry,id,term_ids:[]}));
    const payload=await result.json();
    assert.ok(result.ok,payload.error);
    return payload.data.entry.id;
  }
  const id=await save();
  const url=base+"/v1/entries/by-slug/page/first-page?resolve_previous=1";
  assert.equal((await fetch(url)).status,404);
  entry.status="published";
  await save(id);
  const published=(await (await fetch(url)).json()).data;
  assert.equal(published.slug,"first-page");
  assert.match(publishedComposition(JSON.parse(published.meta_json)).html,/Design first/);
  entry.slug="new-page";
  entry.meta.redirect_previous_slugs=true;
  await save(id);
  assert.equal((await (await fetch(url)).json()).data.slug,"new-page");
  const {GET:revisions}=await import("../app/api/cms/revisions/route.ts");
  const historyUrl="https://studio.example.test/api/cms/revisions?id="+id;
  assert.equal((await revisions(new Request(historyUrl))).status,401);
  const summary=await (await revisions(new Request(historyUrl,{headers}))).json();
  assert.equal(summary.length,2);
  assert.ok(!Object.hasOwn(summary[0],"meta_json"));
  const snapshot=await (await revisions(new Request(historyUrl+"&revision="+summary[0].id,{headers}))).json();
  assert.match(publishedComposition(JSON.parse(snapshot.meta_json)).html,/Design first/);
  assert.equal(snapshot.status,undefined);
  assert.equal(snapshot.slug,undefined);
  assert.equal((await (await fetch(url)).json()).data.slug,"new-page");
  const auditUrl="https://studio.example.test/api/cms?resource=seo-audit";
  assert.equal((await studioGet(new Request(auditUrl))).status,401);
  assert.equal((await studioGet(new Request(auditUrl+"&offset=1",{headers}))).status,400);
  const report=await studioGet(new Request(auditUrl,{headers}));
  assert.equal(report.status,200);
  const row=(await report.json()).data.pages.find(item=>item.id===id);
  assert.equal(row.path,"/pages/new-page");
  assert.ok(row.recommendations.some(item=>item.code==="missing_description"));
  const history=await readActivity(studio({}),new URLSearchParams({action:"entry.compose"}));
  assert.equal(history.status,200);
  assert.ok(history.records.some(row=>row.target_id===String(id)));
  assert.deepEqual((await request("/v1/plugins")).items.map(item=>[item.plugin_key,item.status]),[["analytics","inactive"]]);
});

test("public search reaches older entries and excludes drafts and metadata", async t => {
  const {GET}=await import("../app/api/search/route.ts");
  const {fixtureCms}=await import(pathToFileURL(join(process.env.CMS_REPO,"ecosystem/blueprints/fixture.mjs")));
  const {request,env}=await fixtureCms(t);
  Object.assign(process.env,env);
  for(let i=0;i<52;i++) await request("/v1/entries",{payload:{content_type_key:"page",title:"Page "+i,slug:"sample-"+i,
    status:i===1?"draft":"published",body:i<2?"archival term":"other body",meta:{private:"never-return"}}});
  const result=await GET(new Request("https://studio.example.test/api/search?q=archival%20term"));
  assert.equal(result.status,200);
  const {results}=await result.json();
  assert.deepEqual(results.map(row=>row.href),["/pages/sample-0"]);
  assert.doesNotMatch(JSON.stringify(results),/never-return|archival term/);
});
