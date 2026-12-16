// Optional loopback operator for OS-owned backups and the file-backed popup runtime.
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { dirname, join, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
const hash = (s) => createHash("sha256").update(s).digest();
export async function pluginHost({
  root,
  database,
  backups,
  token,
  config,
  cmsOrigin,
}) {
  if (!isAbsolute(root) || !token || token.length < 32)
    throw Error("Configure CMS_REPO and a strong host credential");
  const packages = join(root, "ecosystem/packages");
  let active, createPopupServer, publicServer;
  if (config) {
    ({ createPopupServer } = await import(
      pathToFileURL(join(packages, "popup-builder/src/server.mjs"))
    ));
    active = await createPopupServer({
      cmsOrigin,
      config: JSON.parse(await readFile(config, "utf8")),
    });
    publicServer = createServer((req, res) => active.emit("request", req, res));
  }
  let busy = false;
  const server = createServer(async (req, res) => {
    const send = (code, value) => {
      res.writeHead(code, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    if (
      req.headers.origin ||
      !timingSafeEqual(
        hash(req.headers.authorization || ""),
        hash("Bearer " + token),
      )
    )
      return send(403, {});
    const route =
      /^\/operations\/(backup_restore|popup-builder)\/(backup|list|recover|verify|promotions)$/.exec(
        req.url,
      );
    if (
      !route ||
      req.method !== (route[2] === "list" ? "GET" : "POST") ||
      (route[1] === "popup-builder") !== (route[2] === "promotions")
    )
      return send(404, {});
    if (busy) return send(409, {});
    busy = true;
    try {
      let bytes = 0;
      const chunks = [];
      for await (const part of req) {
        bytes += part.length;
        if (bytes > 65536) return send(413, {});
        chunks.push(part);
      }
      const body = bytes ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      const action = route[2];
      if (action === "promotions") {
        if (!config) return send(503, {});
        const next = await createPopupServer({ cmsOrigin, config: body });
        const staging = config + "." + randomUUID();
        await writeFile(staging, JSON.stringify(body), {
          flag: "wx",
          mode: 0o600,
        });
        await rename(staging, config);
        active = next;
        return send(200, { updated: true, count: body.length });
      }
      if (
        !database ||
        !backups ||
        !isAbsolute(database) ||
        !isAbsolute(backups)
      )
        return send(503, {});
      const args = [action, backups];
      if (action === "backup") args.push(database);
      if (["verify", "recover"].includes(action)) {
        if (
          typeof body.snapshot !== "string" ||
          !/^[\w.-]+\.bak$/.test(body.snapshot)
        )
          return send(400, {});
        args.push(body.snapshot);
        if (action === "recover") {
          if (
            typeof body.sha256 !== "string" ||
            !/^([a-f0-9]{64})$/.test(body.sha256)
          )
            return send(400, {});
          args.push(
            join(dirname(database), "recovered-" + randomUUID() + ".sqlite"),
            body.sha256,
          );
        }
      }
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [join(packages, "backup-restore/src/cli.mjs"), ...args],
        {
          timeout: 120000,
          env: {
            PATH: process.env.CMS_HOST_PATH || process.env.PATH,
            CMS_REPO: root,
            HOME: process.env.HOME,
          },
        },
      );
      const result = JSON.parse(stdout);
      if (result.recovered)
        result.recovered = result.recovered.split("/").pop();
      return send(200, result);
    } catch {
      return send(422, {});
    } finally {
      busy = false;
    }
  });
  return { server, publicServer };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const e = process.env;
  const host = await pluginHost({
    root: e.CMS_REPO,
    database: e.CMS_DB_PATH,
    backups: e.CMS_BACKUP_DIR,
    token: e.CMS_HOST_TOKEN,
    config: e.POPUP_CONFIG,
    cmsOrigin: e.CMS_ORIGIN,
  });
  host.server.listen(Number(e.CMS_HOST_PORT || 4397), "127.0.0.1");
  host.publicServer?.listen(Number(e.POPUP_PORT || 4316), "127.0.0.1");
}
