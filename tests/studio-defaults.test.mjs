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

test("account choices use a native session and reject stale consent before withdrawal",async t=>{
  const root=process.env.CMS_REPO;
  const {fixtureCms,listen,patch}=await import(pathToFileURL(join(root,"ecosystem/blueprints/fixture.mjs")));
  const {createPrivacyServer}=await import(pathToFileURL(join(root,"ecosystem/packages/privacy-manager/src/server.mjs")));
  const {readFile}=await import("node:fs/promises");
  const {GET,POST:save}=await import("../app/api/cms/consent/route.ts");
  const {request,base,env,scratch}=await fixtureCms(t);
  Object.assign(process.env,env);
  const secret=()=>randomBytes(32).toString("hex");
  const service=await listen(t,createPrivacyServer({cmsOrigin:base,statusBearer:secret(),retentionSecret:secret(),databasePath:join(scratch,"privacy.sqlite")}));
  const manifest=JSON.parse(await readFile(join(root,"ecosystem/packages/privacy-manager/kujo-plugin.json")));
  const installed=await request("/v1/plugins/install",{payload:{manifest}});
  await patch(base,env,"/v1/plugins/"+installed.plugin.id,{status:"active"});
  const user=await request("/v1/users",{payload:{role_key:"super_admin",username:"privacy_admin",display_name:"Admin",email:"privacy@example.test",
    password_hash:secret(),password_salt:secret(),status:"active"}});
  const session=(await request("/v1/auth/sessions",{payload:{user_id:user.id}})).session.token;
  const publish=await fetch(service+"/v1/policy",{method:"POST",headers:{Authorization:"Bearer "+session,"Content-Type":"application/json"},
    body:await readFile(join(root,"ecosystem/packages/privacy-manager/examples/policy.json"),"utf8")});
  assert.equal(publish.status,201,await publish.text());
  const url="https://studio.example.test/api/cms/consent";
  const options={Cookie:"kujo_cms_session="+session,"Content-Type":"application/json",Origin:"https://studio.example.test"};
  const current=()=>GET(new Request(url,{headers:options}));
  const write=(expected_revision,grants,origin=options.Origin)=>save(new Request(url,{headers:{...options,Origin:origin},method:"POST",
    body:JSON.stringify({expected_policy:1,expected_revision,grants})}));
  delete process.env.CMS_PRIVACY_OPERATOR_URL;
  assert.equal((await current()).status,404);
  process.env.CMS_PRIVACY_OPERATOR_URL=service;
  assert.equal((await GET(new Request(url))).status,401);
  assert.equal((await write(0,[],"https://other.example.test")).status,403);
  assert.equal((await write(0,["usage_metrics"])).status,200);
  const first=await (await current()).json();
  assert.deepEqual(first.purposes.filter(p=>p.enabled).map(p=>p.key),["usage_metrics"]);
  assert.equal((await write(0,[])).status,409);
  assert.equal((await write(first.revision,[])).status,200);
  assert.ok((await (await current()).json()).purposes.every(p=>!p.enabled));
});

test("Studio previews model impact, rejects stale approval and reverses a field rename", async t=>{
  const {fixtureCms}=await import(pathToFileURL(join(process.env.CMS_REPO,"ecosystem/blueprints/fixture.mjs")));
  const {request,env}=await fixtureCms(t);
  Object.assign(process.env,env);
  const actor=await request("/v1/users",{payload:{username:"schema_admin",email:"model@example.test",display_name:"Model admin",
    role_key:"super_admin",status:"active",password_hash:randomBytes(32).toString("hex"),password_salt:randomBytes(32).toString("hex")}});
  const session=(await request("/v1/auth/sessions",{payload:{user_id:actor.id}})).session.token;
  const {POST:rename}=await import("../app/api/cms/models/rename/route.ts");
  const model=await request("/v1/content-types",{payload:{type_key:"workshop",label:"Workshops",singular_label:"Workshop",
    supports:{custom_fields:{schema:"kujo.cms.custom-fields/v1",fields:{room:{type:"text"}}}}}});
  const add=slug=>request("/v1/entries",{payload:{content_type_key:"workshop",slug,title:"Open house",body:"Visit",
    status:"draft",meta:{custom_fields:{room:"North"}}}});
  const entry=await add("open-house");
  const run=(expected_plan,reverse=false,origin="https://studio.example.test")=>rename(new Request("https://studio.example.test/api/cms/models/rename",{
    method:"POST",headers:{Cookie:"kujo_cms_session="+session,Origin:origin,"Content-Type":"application/json"},
    body:JSON.stringify({id:model.id,from:reverse?"venue":"room",to:reverse?"room":"venue",expected_plan})}));
  assert.equal((await run(undefined,false,"https://other.example.test")).status,403);
  const first=await (await run()).json();
  assert.equal(first.affected,1);
  await add("second-house");
  assert.equal((await run(first.plan_sha256)).status,409);
  const next=await (await run()).json();
  assert.equal(next.affected,2);
  assert.equal((await (await run(next.plan_sha256)).json()).applied,true);
  const fields=async()=>JSON.parse((await request("/v1/entries/"+entry.id)).meta_json).custom_fields;
  assert.deepEqual(await fields(),{venue:"North"});
  const undo=await (await run(undefined,true)).json();
  assert.equal((await run(undo.plan_sha256,true)).status,200);
  assert.deepEqual(await fields(),{room:"North"});
});

test("Studio respects native plugin and settings roles during discovery, refresh and revocation", async t => {
  const { fixtureCms } = await import(pathToFileURL(join(process.env.CMS_REPO, "ecosystem/blueprints/fixture.mjs")));
  const { GET: library } = await import("../app/api/cms/extensions/route.ts");
  const { base, env, request } = await fixtureCms(t);
  Object.assign(process.env, env);
  for (const permission of ["admin.plugins", "admin.settings"]) {
    const role_key = permission.replace(".", "_");
    await request("/v1/auth/roles", { payload: { role_key, name: role_key, permissions: ["cms.read", permission] } });
    const user = await request("/v1/users", { payload: { role_key, username: role_key, display_name: role_key,
      email: role_key+"@example.test", status:"active", password_hash:randomBytes(32).toString("hex"),
      password_salt:randomBytes(32).toString("hex") } });
    const session = (await request("/v1/auth/sessions", {payload:{ user_id:user.id }})).session.token;
    const headers = { Cookie:"kujo_cms_session="+session, Origin:"https://studio.example.test", "Content-Type":"application/json" };
    const incoming = (suffix, body) => new Request("https://studio.example.test/api/cms"+suffix,
      { headers, ...(body && { method:"POST", body:JSON.stringify(body) }) });
    const plugins = permission === "admin.plugins";
    const roster = await library(incoming("/extensions"));
    assert.equal(roster.status, 200);
    assert.deepEqual((await roster.json()).data.catalog[plugins ? "themes" : "plugins"], []);
    assert.equal((await studioGet(incoming("?view="+(plugins?"themes":"plugins")))).status, 403);
    const ai = await studioGet(incoming("?resource=ai"));
    assert.equal(ai.status, plugins ? 403 : 200);
    if (plugins) {
      for (const action of ["setAbilityState","setConnectorState","checkConnectorHealth"]) {
        assert.equal((await POST(incoming("",{action,key:"fixture",name:"cms/site-info",enabled:false}))).status,403);
      }
    } else {
      const native = await fetch(base+"/v1/ai/mcp/tools",{headers:{"X-CMS-Session":session}});
      assert.deepEqual((await ai.json()).data.mcp.tools, (await native.json()).data.tools);
    }
    await fetch(base+"/v1/auth/session",{method:"DELETE",headers:{"X-CMS-Session":session}});
    assert.equal((await library(incoming("/extensions"))).status,401);
  }
});
