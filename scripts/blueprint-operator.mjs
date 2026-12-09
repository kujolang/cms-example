#!/usr/bin/env node
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const profiles = new Map([
  ["B01", "online-magazine"], ["B02", "clothing-store"], ["B03", "paid-membership-community"],
  ["B04", "online-course-platform"], ["B05", "independent-musician"], ["B06", "home-services-business"],
  ["B07", "software-company"], ["B08", "real-estate-agency"], ["B09", "nonprofit-organization"],
  ["B10", "agent-operated-publication"],
]);
const digest = value => createHash("sha256").update(value).digest();
const tokenPattern = /^[A-Za-z0-9._~-]{32,256}$/u;

class OperatorError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

async function commandBody(req) {
  if ((req.headers["content-type"] ?? "").split(";", 1)[0] !== "application/json") {
    throw new OperatorError(415, "invalid-request");
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 1024) throw new OperatorError(413, "invalid-request");
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new OperatorError(400, "invalid-request"); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 2 || body.publish_demo !== true ||
      !/^[a-f0-9]{64}$/u.test(typeof body.revision === "string" ? body.revision : "")) {
    throw new OperatorError(400, "invalid-request");
  }
  return body;
}

export async function createBlueprintOperator({ cmsRepo, cmsOrigin, cmsToken, operatorToken, environment = process.env }) {
  if (!cmsRepo || !isAbsolute(cmsRepo) || !cmsToken || !tokenPattern.test(operatorToken ?? "") || cmsToken === operatorToken) {
    throw new Error("Configure an absolute CMS checkout and distinct CMS and blueprint operator credentials.");
  }
  const root = join(await realpath(cmsRepo), "ecosystem", "blueprints");
  const [{ loadBlueprint }, { applyBlueprint, cmsClient, planBlueprint }] = await Promise.all([
    import(pathToFileURL(join(root, "manifest.mjs")).href),
    import(pathToFileURL(join(root, "installer.mjs")).href),
  ]);
  const cms = cmsClient(cmsOrigin, cmsToken);
  const target = new URL(cmsOrigin).origin;
  const operatorEnvironment = { ...environment, CMS_BASE_URL: cmsOrigin, CMS_API_TOKEN: cmsToken };
  const auth = digest("Bearer " + operatorToken);
  const response = (res, status, data) => res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  }).end(JSON.stringify(data));
  let applying = false;
  let planning = 0;

  const load = async id => {
    const path = join(root, profiles.get(id), "blueprint.json");
    if (await realpath(path) !== path) throw new OperatorError(503, "operator-unavailable");
    const input = await loadBlueprint(path);
    if (input.value.id !== id) throw new OperatorError(503, "operator-unavailable");
    return input;
  };

  return createServer({ requestTimeout: 8000, headersTimeout: 4000, maxHeaderSize: 8192 }, async (req, res) => {
    try {
      if (req.headers.origin || req.headers["x-kujo-cms-origin"] !== target || !timingSafeEqual(auth, digest(req.headers.authorization ?? ""))) {
        throw new OperatorError(401, "operator-denied");
      }
      if (req.method === "GET" && req.url === "/v1/blueprints") {
        const items = await Promise.all([...profiles.keys()].map(async id => {
          const { value } = await load(id);
          return { id, name: value.name, version: value.version };
        }));
        return response(res, 200, { items });
      }
      const route = /^\/v1\/blueprints\/(B(?:0[1-9]|10))\/(preview|apply)$/u.exec(req.url ?? "");
      if (!route) throw new OperatorError(404, "unknown-blueprint");
      const [, id, operation] = route;
      if (operation === "preview" && req.method !== "GET" || operation === "apply" && req.method !== "POST") {
        throw new OperatorError(405, "invalid-request");
      }
      const input = await load(id);
      if (operation === "preview") {
        if (planning >= 4) throw new OperatorError(503, "operator-busy");
        planning += 1;
        try {
          const { summary } = await planBlueprint(input, cms, operatorEnvironment);
          const revision = digest(JSON.stringify([target, input.value, summary])).toString("hex");
          return response(res, 200, { ...summary, name: input.value.name, revision, setup: input.value.setup,
            validation: input.value.validation, recovery: input.value.recovery,
            configuration: [{ key: input.value.theme.key, settings: input.value.theme.settings },
              ...input.value.plugins.map(({ key, config }) => ({ key, settings: config }))] });
        } finally { planning -= 1; }
      }
      const body = await commandBody(req);
      if (applying) throw new OperatorError(409, "operator-busy");
      applying = true;
      try {
        const { summary } = await planBlueprint(input, cms, operatorEnvironment);
        const revision = digest(JSON.stringify([target, input.value, summary])).toString("hex");
        if (revision !== body.revision) throw new OperatorError(409, "preview-changed");
        if (summary.blocked) throw new OperatorError(409, "preview-blocked");
        const result = await applyBlueprint(input, cms, operatorEnvironment);
        // Preserve the create receipts if another actor changes CMS during a multi-resource apply.
        return response(res, 200, { id, blocked: result.blocked, applied: result.applied ?? [] });
      } finally { applying = false; }
    } catch (error) {
      if (res.destroyed) return;
      const known = error instanceof OperatorError;
      response(res, known ? error.status : 503, { code: known ? error.message : "operator-unavailable" });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await createBlueprintOperator({
    cmsRepo: process.env.CMS_BLUEPRINT_CMS_REPO,
    cmsOrigin: process.env.CMS_BASE_URL ?? "http://127.0.0.1:4200",
    cmsToken: process.env.CMS_API_TOKEN,
    operatorToken: process.env.CMS_BLUEPRINT_OPERATOR_TOKEN,
  });
  const port = Number(process.env.CMS_BLUEPRINT_OPERATOR_PORT ?? 4343);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("Invalid blueprint operator port.");
  server.listen(port, "127.0.0.1", () => console.log("Blueprint operator listening on 127.0.0.1:" + port));
}
