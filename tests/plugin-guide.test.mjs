import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {setupReport, suites, suiteFor, noticeFor} from "../lib/plugin-guide.ts";

test("the catalog groups every plugin once and identifies sandbox services",async()=>{
  const {missions}=JSON.parse(await readFile((process.env.CMS_REPO || "../cms")+"/ecosystem/mission.json"));
  const keys=missions.filter(item=>item.kind==="plugin").map(item=>item.release.key);
  assert.deepEqual(Object.values(suites).flat().sort(),keys.sort());
  assert.equal(suiteFor("unknown"),"Other");
  for(const key of ["payments","subscriptions","donations"])assert.match(noticeFor(key),/Sandbox only/);
});
test("the setup projection fails closed on identity mismatches and exposes only counts and guidance",()=>{
  const input={schema:"kujo.extensions.plugin-inspection/v1",key:"crm",issues:["runtime_url_missing","inactive"],
    declared_abilities:[{name:"sensitive"}],declared_connectors:[],secret:"private"};
  assert.throws(()=>setupReport("other",input));
  const report=setupReport("crm",input);
  assert.equal(report.actions.length,2);
  assert.equal(report.abilities,1);
  assert.doesNotMatch(JSON.stringify(report),/sensitive|private/);
});
