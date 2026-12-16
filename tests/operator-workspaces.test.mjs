import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AnalyticsView from "../app/cms/analytics/AnalyticsView.tsx";
import FormsView from "../app/cms/forms/FormsView.tsx";
import { authenticateStudioRequest } from "../lib/cms-auth.ts";
import { loadStudioData } from "../lib/cms-studio-data.ts";
import { analyticsWorkspace, formsWorkspace, operatorWorkspaceNavigation, readAnalytics, readForms, readPluginMetrics, readPluginQueue } from "../lib/operator-workspaces.ts";

test("Studio scopes Analytics and Forms workspaces to installed CMS reporting abilities", { timeout: 45_000 }, async t => {
  const root = process.env.CMS_REPO;
  assert.ok(root, "CMS_REPO is required for the native operator fixture");
  const { fixtureCms, listen, patch } = await import(pathToFileURL(join(root, "ecosystem/blueprints/fixture.mjs")));
  const secret = () => randomBytes(32).toString("hex");
  const analyticsReporter = secret();
  const formsReporter = secret();
  const formsAdmin = secret();
  const { base, env, request, scratch } = await fixtureCms(t, {
    CMS_PLUGIN_RUNTIME_ALLOW_PRIVATE: "true", CMS_PLUGIN_HOOK_ALLOW_HTTP: "true",
    CMS_PLUGIN_HOOK_URL_ALLOWLIST: "127.0.0.1",
    CMS_PLUGIN_HOOK_URL_DENYLIST: "localhost,10.*,192.168.*,169.254.*,0.0.0.0,::1,*.local",
    CMS_PLUGIN_ANALYTICS_BEARER: analyticsReporter, CMS_PLUGIN_FORMS_BUILDER_BEARER: formsReporter,
  });
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  async function install(name, command, args) {
    const packageRoot = join(root, "ecosystem/packages", name);
    execFileSync(command, args, { cwd: packageRoot });
    const pin = JSON.parse(await readFile(join(root, "ecosystem/evidence", name + ".json")));
    const archive = await readFile(join(packageRoot, "dist", pin.artifact));
    assert.equal(createHash("sha256").update(archive).digest("hex"), pin.sha256, name + " source must match the tracked archive pin");
    const installed = await request("/v1/extensions/packages/upload", { payload: {
      expected_sha256: pin.sha256, expected_kind: "plugin", data_base64: archive.toString("base64"),
    } });
    assert.equal(installed.package.sha256, pin.sha256);
    return installed;
  }
  const analytics = await install("analytics", "python3", ["scripts/package.py"]);
  const forms = await install("forms-builder", process.execPath, ["scripts/package.mjs"]);
  const { analyticsServer } = await import(pathToFileURL(join(analytics.storage.install_root, "src/server.mjs")));
  const { createFormsServer } = await import(pathToFileURL(join(forms.storage.install_root, "src/server.mjs")));
  const site = "https://workspace.example.test";
  const today = "2026-12-09";
  const clock = () => Date.parse(today + "T12:00:00Z");
  const analyticsCalls = [];
  const analyticsRuntime = analyticsServer({
    siteOrigin: site, databasePath: ":memory:", adminBearer: secret(), reportBearer: analyticsReporter,
    allowedPaths: ["/first", "/second"], allowedEvents: ["page_view", "quote_sent"],
    allowedCampaigns: ["field-trial"], now: clock,
  });
  analyticsRuntime.on("request", req => {
    if (req.url?.startsWith("/v1/report")) analyticsCalls.push(req.url);
  });
  const analyticsOrigin = await listen(t, analyticsRuntime);
  const formRuntime = createFormsServer({
    origin: site, adminBearer: formsAdmin, reportingBearer: formsReporter,
    databasePath: join(scratch, "studio-forms.sqlite"), now: clock,
  });
  const formsOrigin = await listen(t, formRuntime.server);
  t.after(() => formRuntime.close());
  const formCalls = [];
  formRuntime.server.on("request", req => {
    if (req.url === "/v1/admin/overview") formCalls.push(req.url);
  });

  async function setActive(item, service, status) {
    await patch(base, env, "/v1/plugins/" + item.extension.id, {
      status, config: { package_manifest: item.manifest, package: item.package, storage: item.storage,
        settings: { service_url: service } },
    });
  }
  async function signIn(role, permissions) {
    await request("/v1/auth/roles", { payload: { role_key: role, name: role, permissions: ["cms.read", ...permissions] } });
    const user = await request("/v1/users", { payload: { username: role, email: role + "@example.test", display_name: role,
      status: "active", role_key: role, password_hash: secret(), password_salt: secret() } });
    return (await request("/v1/auth/sessions", { payload: { user_id: user.id } })).session.token;
  }
  const operator = await signIn("plugin_report_operator", ["admin.plugins"]);
  const settingsManager = await signIn("report_settings_manager", ["admin.settings"]);
  const viewer = await signIn("report_viewer", []);
  const studio = (session, path = "/cms") => new Request(site + path, {
    headers: session ? { Cookie: "kujo_cms_session=" + session } : {},
  });
  const query = new URLSearchParams({ from: today, to: today, group: "path", event: "page_view", campaign: "field-trial", limit: "1" });
  assert.equal((await readAnalytics(studio(), query)).status, 401);
  assert.equal((await readForms(studio())).status, 401);
  for (const unqualified of [settingsManager, viewer]) {
    assert.equal((await readAnalytics(studio(unqualified), query)).status, 403);
    assert.equal((await readForms(studio(unqualified))).status, 403);
  }
  assert.equal((await readAnalytics(studio(operator), query)).status, 404);
  assert.equal((await readForms(studio(operator))).status, 404);
  assert.deepEqual(await operatorWorkspaceNavigation(studio(operator)), []);
  await setActive(analytics, analyticsOrigin, "active");
  await setActive(forms, formsOrigin, "active");
  for (const input of ["group=unknown", "from=2026-02-30", "limit=9999", "group=day&group=path", "url=https://example.test"]) {
    assert.equal((await readAnalytics(studio(operator), new URLSearchParams(input))).status, 400);
  }
  assert.deepEqual(analyticsCalls, []);
  assert.deepEqual(formCalls, []);

  async function post(origin, path, body, authorization) {
    const response = await fetch(origin + path, {
      method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json",
        ...(authorization ? { Authorization: "Bearer " + authorization } : { Origin: site }) },
    });
    const status = response.status;
    await response.body?.cancel();
    return status;
  }
  for (const [event, path] of [["page_view", "/first"], ["page_view", "/second"], ["quote_sent", "/first"]]) {
    assert.equal(await post(analyticsOrigin, "/v1/events", { event, path, campaign: "field-trial" }), 204);
  }
  const definition = { label: "An internal editor label", published: true,
    fields: [{ key: "email", label: "Email address", type: "email", required: true }] };
  assert.equal(await post(formsOrigin, "/v1/admin/forms", { key: "quote-request", revision: 0, definition }, formsAdmin), 200);
  assert.equal(await post(formsOrigin, "/v1/admin/forms", { key: "contact-draft", revision: 0,
    definition: { ...definition, published: false } }, formsAdmin), 200);
  assert.equal(await post(formsOrigin, "/v1/forms/quote-request/submissions", {
    revision: 1, values: { email: "private-submitter@example.test" }, website: "",
  }), 202);

  const traffic = await readAnalytics(studio(operator, analyticsWorkspace.path), query);
  assert.deepEqual(traffic, { status: 200, data: { from: today, to: today, group: "path", total: 2,
    rows: [{ value: "/first", count: 1 }], next_offset: 1,
    available_from: "2026-11-10" } });
  const daily = await readAnalytics(studio(operator), new URLSearchParams({ group:"day", from:"2026-12-08", to:today, path:"/first", fill_days:"true" }));
  assert.deepEqual(daily.data?.rows, [{value:today,count:2},{value:"2026-12-08",count:0}]);
  const next = new URLSearchParams(query);
  next.set("offset", "1");
  const second = await readAnalytics(studio(operator), next);
  assert.deepEqual(second.data?.rows, [{ value: "/second", count: 1 }]);
  const breakdown = await readAnalytics(studio(operator), new URLSearchParams({ group: "referrer" }));
  assert.deepEqual(breakdown.data?.rows, [{ value: "", count: 3 }]);
  assert.ok(analyticsCalls.every(path => path.startsWith("/v1/report/breakdown?")));
  const overview = await readForms(studio(operator, formsWorkspace.path));
  assert.deepEqual(overview, { status: 200, data: { items: [
    { key: "contact-draft", revision: 1, published: false, submissions: 0, pending: 0, notification_failures: 0 },
    { key: "quote-request", revision: 1, published: true, submissions: 1, pending: 1, notification_failures: 0 },
  ] } });
  assert.deepEqual(formCalls, ["/v1/admin/overview"]);
  const analyticsMarkup = renderToStaticMarkup(createElement(AnalyticsView, { status: traffic.status, report: traffic.data, query }));
  assert.match(analyticsMarkup, /Recorded events by page path/u);
  assert.match(analyticsMarkup, /\/cms\/plugins#plugin-settings-analytics/u);
  assert.match(analyticsMarkup, /Next page/u);
  const formsMarkup = renderToStaticMarkup(createElement(FormsView, { status: overview.status, overview: overview.data }));
  assert.match(formsMarkup, /quote-request<\/th><td>1<\/td><td>Published<\/td><td>1<\/td><td>1<\/td><td>0<\/td>/u);
  assert.match(formsMarkup, /\/cms\/plugins#plugin-settings-forms_builder/u);
  const fullPage = { items: Array.from({ length: 100 }, (_, index) => ({
    ...overview.data.items[0], key: "form-" + index,
  })) };
  const fullMarkup = renderToStaticMarkup(createElement(FormsView, { status: 200, overview: fullPage }));
  assert.match(fullMarkup, /This report shows up to 100 forms/u);
  const rendered = analyticsMarkup + formsMarkup + JSON.stringify([traffic, overview]);
  assert.doesNotMatch(rendered, /private-submitter|internal editor label|cms_session_|127\.0\.0\.1/u);
  for (const sensitive of [analyticsReporter, formsReporter, formsAdmin]) assert.ok(!rendered.includes(sensitive));

  for (const [session, allowed] of [[operator, true], [settingsManager, false], [viewer, false]]) {
    const incoming = studio(session);
    const user = await authenticateStudioRequest(incoming);
    const data = await loadStudioData(incoming, user, "dashboard");
    assert.equal(data.navigation.some(item => item.href === analyticsWorkspace.path), allowed);
    assert.equal(data.navigation.some(item => item.href === formsWorkspace.path), allowed);
  }
  if (process.env.STUDIO_OPERATOR_RENDER_WORKER === "1") {
    await import("./register-cloudflare-loader.mjs");
    const { default: worker } = await import("../dist/server/index.js");
    const renderedPage = (path, session) => worker.fetch(studio(session, path), {
      CMS_BASE_URL: base, CMS_API_TOKEN: env.CMS_API_TOKEN,
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
    }, { waitUntil() {}, passThroughOnException() {} });
    const anonymous = await renderedPage("/cms/forms");
    assert.ok([302, 307, 308].includes(anonymous.status));
    assert.match(anonymous.headers.get("location"), /^\/cms\/login\?returnTo=%2Fcms%2Fforms/u);
    const denied = await renderedPage("/cms/forms", settingsManager);
    assert.match(await denied.text(), /Your account cannot view this report/u);
    const formsPage = await renderedPage("/cms/forms", operator);
    assert.equal(formsPage.status, 200);
    assert.match(formsPage.headers.get("cache-control") ?? "", /no-store/u);
    const formsHtml = await formsPage.text();
    assert.match(formsHtml, /Pending review/u);
    assert.match(formsHtml, /quote-request/u);
    assert.doesNotMatch(formsHtml, /private-submitter|cms_session_/u);
    const analyticsPage = await renderedPage("/cms/analytics?" + query, operator);
    assert.equal(analyticsPage.status, 200);
    assert.match(analyticsPage.headers.get("cache-control") ?? "", /no-store/u);
    const analyticsHtml = await analyticsPage.text();
    assert.match(analyticsHtml, /Recorded events by (?:<!-- -->)?page path/u);
    assert.doesNotMatch(analyticsHtml, /cms_session_|127\.0\.0\.1/u);
  }
  assert.deepEqual(await readPluginMetrics(studio(operator), "forms_builder"), {
    status: 200, data: { forms: 2, pending: 1 },
  });
  assert.equal((await readPluginMetrics(studio(viewer), "forms_builder")).status, 403);
  const crm = await install("crm", process.execPath, ["scripts/package.mjs"]);
  const { createCrmServer } = await import(pathToFileURL(join(crm.storage.install_root, "src/server.mjs")));
  const address = await listen(t, createCrmServer({
    cmsOrigin: base, databasePath: join(scratch, "crm.sqlite"), statusBearer: secret(),
    ingestBearer: secret(), receiptSecret: secret(),
  }));
  const prior = process.env.CMS_STUDIO_OPERATOR_ORIGINS;
  t.after(() => {
    if (prior === undefined) delete process.env.CMS_STUDIO_OPERATOR_ORIGINS;
    else process.env.CMS_STUDIO_OPERATOR_ORIGINS = prior;
  });
  process.env.CMS_STUDIO_OPERATOR_ORIGINS = JSON.stringify({ crm: address });
  assert.equal((await readPluginQueue(studio(operator), "crm")).status, 404);
  await setActive(crm, address, "active");
  const contactEditor = await signIn("crm_operator", ["admin.plugins", "crm.write"]);
  assert.equal(await post(address, "/v1/contacts", { name: "Taylor", email: "private@example.test" }, contactEditor), 201);
  assert.equal((await readPluginQueue(studio(viewer), "crm")).status, 403);
  assert.equal((await readPluginQueue(studio(operator), "crm")).status, 403);
  const result = await readPluginQueue(studio(contactEditor), "crm");
  assert.equal(result.status, 200);
  assert.equal(result.data[0].name, "Taylor");
  assert.doesNotMatch(JSON.stringify(result), /private@example|cms_session_/);
  const totalFormCalls = formCalls.length;
  await setActive(forms, formsOrigin, "inactive");
  assert.equal((await readForms(studio(operator))).status, 404);
  assert.equal(formCalls.length, totalFormCalls);
  assert.deepEqual((await operatorWorkspaceNavigation(studio(operator))).map(item => item.href), [analyticsWorkspace.path]);
});
