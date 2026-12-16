import { authenticateStudioIdentity } from "../../../../lib/cms-auth";
import { HttpBodyError, mediaType, readJsonObject, readLimitedBody } from "../../../../lib/http-body";

function reply(status: number, data: unknown = {}) {
  return Response.json(data, {status,headers:{"Cache-Control":"private, no-store"}});
}

async function consent(request: Request) {
  const writing = request.method === "POST";
  const origin = request.headers.get("origin");
  if ((writing || origin) && origin !== new URL(request.url).origin) return reply(403);
  if (writing && mediaType(request.headers) !== "application/json") return reply(415);
  const identity = await authenticateStudioIdentity(request);
  if (!identity?.session || !/^cms_session_[a-f0-9]{64}$/.test(identity.session)) return reply(401);
  const configured = process.env.CMS_PRIVACY_OPERATOR_URL;
  if (!configured) return reply(404);
  try {
    const service = new URL(configured);
    if (service.username || service.password || service.pathname !== "/" || service.hash || service.search ||
        (service.protocol !== "https:" && !(service.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(service.hostname)))) return reply(503);
    const signal = AbortSignal.timeout(8000);
    async function call(path: "policy" | "consent", body?: string) {
      const response = await fetch(service.origin + "/v1/" + path, {
        method:body ? "POST" : "GET", body, signal, redirect:"error", cache:"no-store",
        headers:{"Content-Type":"application/json", ...(path === "consent" && {Authorization:"Bearer " + identity!.session})},
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new HttpBodyError([400,401,403,404,409].includes(response.status) ? response.status : 503, "Consent unavailable");
      }
      return JSON.parse(new TextDecoder().decode(await readLimitedBody(response, 64 * 1024)));
    }
    if (writing) {
      const {expected_policy, expected_revision, grants} = await readJsonObject(request,4096);
      if (!Number.isSafeInteger(expected_policy) || !Number.isSafeInteger(expected_revision) ||
          !Array.isArray(grants) || grants.length > 20 || grants.some(key=>typeof key !== "string" || key.length > 96)) return reply(400);
      await call("consent", JSON.stringify({expected_policy,expected_revision,grants}));
      return reply(200,{saved:true});
    }
    const [policy, state] = await Promise.all([call("policy"),call("consent")]);
    if (policy.version !== state.policy) return reply(409);
    if (!Number.isSafeInteger(state.policy) || !Number.isSafeInteger(state.revision) ||
        !Array.isArray(policy.purposes) || policy.purposes.length > 20 || !Array.isArray(state.effective)) return reply(503);
    const purposes = policy.purposes.map(({key,label,description}:Record<string,unknown>) => {
      if (typeof key !== "string" || typeof label !== "string" || typeof description !== "string") throw new Error();
      return {key,label,description,enabled:state.effective.includes(key)};
    });
    return reply(200,{version:state.policy,revision:state.revision,purposes});
  } catch (error) { return reply(error instanceof HttpBodyError ? error.status : 503); }
}
export const GET = consent;
export const POST = consent;
