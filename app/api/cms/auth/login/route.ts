import { HttpBodyError, readForm } from "../../../../../lib/http-body";
import { createSessionToken, sessionCookie } from "../../../../../lib/cms-auth";
import { loginStudioCredentials } from "../route";

function safeReturnTo(value: FormDataEntryValue | null) {
  const requested = String(value ?? "/cms");
  if (!requested.startsWith("/") || requested.startsWith("//") || requested.includes("\\")) return "/cms";
  const target = new URL(requested, "https://studio.invalid");
  const allowed = ["/cms", "/account"].some((prefix) => target.pathname === prefix || target.pathname.startsWith(`${prefix}/`));
  return allowed ? `${target.pathname}${target.search}${target.hash}` : "/cms";
}

function failureReason(message: string, status: number) {
  if (status === 429) return "rate_limited";
  if (message.includes("waiting for approval")) return "pending";
  if (message.includes("not approved")) return "rejected";
  if (message.includes("suspended")) return "suspended";
  if (message.includes("not enabled")) return "disabled";
  return "credentials";
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response("Cross-origin authentication requests are not allowed.", { status: 403 });
  let form: FormData;
  try { form = await readForm(request, 32 * 1024); }
  catch (error) {
    if (error instanceof HttpBodyError) return new Response(error.message, { status: error.status, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
  const returnTo = safeReturnTo(form.get("returnTo"));
  const result = await loginStudioCredentials(request, String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!result.user) {
    const login = new URL("/cms/login", request.url);
    login.searchParams.set("returnTo", returnTo);
    login.searchParams.set("reason", failureReason(result.error, result.status));
    return Response.redirect(login, 303);
  }

  const session = await createSessionToken(request, result.user);
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(returnTo, request.url).toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": sessionCookie(request, session.token),
    },
  });
}
