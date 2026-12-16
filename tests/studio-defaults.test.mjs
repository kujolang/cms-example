import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { POST } from "../app/api/cms/route.ts";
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
  const history=await readActivity(studio({}),new URLSearchParams({action:"entry.compose"}));
  assert.equal(history.status,200);
  assert.ok(history.records.some(row=>row.target_id===String(id)));
  assert.deepEqual((await request("/v1/plugins")).items.map(item=>[item.plugin_key,item.status]),[["analytics","inactive"]]);
});
