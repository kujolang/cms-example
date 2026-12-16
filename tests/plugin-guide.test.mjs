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

test("every shipped theme and plugin has its own operator check",async()=>{
  const {themeChecks,pluginChecks}=await import("../lib/extension-checks.ts");
  const {missions}=JSON.parse(await readFile((process.env.CMS_REPO || "../cms")+"/ecosystem/mission.json"));
  for(const [kind,checks] of [["theme",themeChecks],["plugin",pluginChecks]]){
    assert.deepEqual([...checks.keys()].sort(),missions.filter(item=>item.kind===kind).map(item=>item.release.key).sort());
    assert.equal(new Set(checks.values()).size,checks.size);
    for(const task of checks.values())assert.ok(task.length>40);
  }
});
