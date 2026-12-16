import { authenticateStudioIdentity, hasCapability, hasNativePermission } from "../../../../../lib/cms-auth";
import { cmsServerRequest, CmsResponseError } from "../../../../../lib/cms-server-client";
import { HttpBodyError, mediaType, readJsonObject } from "../../../../../lib/http-body";

const field = (key:unknown) => typeof key === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(key) &&
  !["constructor","prototype"].includes(key);
const reply = (status:number, message:string) => Response.json({message},{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply(403,"Use this site's Studio.");
  if (mediaType(request.headers) !== "application/json") return reply(415,"Expected JSON.");
  const identity = await authenticateStudioIdentity(request);
  if (!identity?.session || !hasCapability(identity.user,"manage_extensions") ||
      !hasNativePermission(identity,"admin.settings") || !hasNativePermission(identity,"cms.write")) {
    return reply(403,"Sign in with a CMS administrator session and write access.");
  }
  try {
    const {id,from,to,expected_plan} = await readJsonObject(request,2048);
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || !field(from) || !field(to) || from === to ||
        (expected_plan !== undefined && (typeof expected_plan !== "string" || !/^[a-f0-9]{64}$/.test(expected_plan)))) {
      return reply(400,"Choose different valid field keys and preview again.");
    }
    const result = await cmsServerRequest<Record<string,unknown>>("/v1/content-types/"+id+"/field-migration",{
      session:identity.session, method:"POST", body:JSON.stringify({from,to,expected_plan}),
    });
    const {checked,affected,plan_sha256,applied}=result;
    if (result.from !== from || result.to !== to || applied !== (expected_plan !== undefined) ||
        !Number.isSafeInteger(checked) || !Number.isSafeInteger(affected) ||
        typeof plan_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(plan_sha256) ||
        (applied && plan_sha256 !== expected_plan)) return reply(502,"Check the model before retrying.");
    return Response.json({checked,affected,plan_sha256,applied},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    if(error instanceof HttpBodyError) return reply(error.status,"Invalid rename request.");
    if(error instanceof CmsResponseError){
      if(error.status===409) return reply(409,"Check for changed entries, locked records or a key already in use. Preview again.");
      if(error.status===413) return reply(413,"This model exceeds the migration limit of 500 entries or 4 MiB of metadata.");
    }
    return reply(502,"Could not confirm the change. Reload the model before retrying.");
  }
}
