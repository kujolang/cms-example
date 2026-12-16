import { authenticateStudioIdentity, hasCapability, hasNativePermission } from "../../../../lib/cms-auth";
import { cmsServerRequest } from "../../../../lib/cms-server-client";

type Snapshot = { id: number; entry_id: number; created_at: string | number; title: string; excerpt: string; body: string; meta_json: string };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const respond = (status: number, data: unknown) => Response.json(data, {status, headers: {"Cache-Control":"private, no-store"}});
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return respond(403, {});
  const identity = await authenticateStudioIdentity(request);
  if (!identity?.session) return respond(401, {});
  if (!hasCapability(identity.user, "edit_content") || !hasNativePermission(identity,"cms.write")) return respond(403, {});
  const id = url.searchParams.get("id") ?? "";
  const revision = url.searchParams.get("revision");
  if (![id, ...(revision === null ? [] : [revision])].every(value => /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value)))) return respond(400, {});
  try {
    const {items} = await cmsServerRequest<{items: Snapshot[]}>("/v1/entries/" + id + "/revisions?limit=10", {session:identity.session});
    if (items.some(item => item.entry_id !== Number(id))) return respond(502, {});
    if (revision === null) return respond(200, items.map(({id,title,created_at}) => ({id,title,created_at})));
    const saved = items.find(item => item.id === Number(revision));
    if (!saved) return respond(404, {});
    const meta = JSON.parse(saved.meta_json || "{}");
    if (!meta || Array.isArray(meta) || typeof meta !== "object") return respond(422, {});
    return respond(200, {title:saved.title, excerpt:saved.excerpt, body:saved.body, meta_json:saved.meta_json});
  } catch { return respond(503, {}); }
}
