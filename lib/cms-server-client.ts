import { HttpBodyError, readLimitedBody } from "./http-body";

const DEFAULT_CMS_BASE_URL = "http://127.0.0.1:4200";
const DEVELOPMENT_TOKEN = "change-me-in-production";

const MAX_CMS_RESPONSE_BYTES = 32 * 1024 * 1024;

type CmsEnvelope<T> = { ok: boolean; data?: T; error?: { message?: string } };

export class CmsResponseError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type CmsRequestOptions = RequestInit & { session?: string };

function cmsBaseUrl() {
  return process.env.CMS_BASE_URL ?? DEFAULT_CMS_BASE_URL;
}

function cmsApiToken() {
  const token = process.env.CMS_API_TOKEN ?? DEVELOPMENT_TOKEN;
  if (process.env.NODE_ENV === "production" && token === DEVELOPMENT_TOKEN) {
    throw new Error("CMS_API_TOKEN must be configured with a non-default secret in production.");
  }
  return token;
}

export async function fetchCms(pathname: string, options: RequestInit = {}) {
  const base = new URL(cmsBaseUrl());
  const url = new URL(pathname, base);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      !pathname.startsWith("/") || pathname.startsWith("//") || url.origin !== base.origin) {
    throw new Error("CMS requests require an HTTP(S) origin and a same-origin path.");
  }
  const deadline = AbortSignal.timeout(30_000);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const read = () => fetch(url, { ...options, signal, cache: "no-store", redirect: "manual" });
  let response = await read();
  // Concurrent Studio pages can exhaust the CMS request pool. One safe read
  // retry shares the original deadline. Never replay a write or a request body.
  const retryAfter = response.headers.get("retry-after");
  if (response.status === 503 && (options.method ?? "GET") === "GET" &&
      options.body == null && !signal.aborted && (retryAfter === null || retryAfter === "0" || retryAfter === "1")) {
    await response.body?.cancel();
    // Kujo returns Retry-After: 1 when its routed request pool is full.
    const delay = (retryAfter === "1" ? 1000 : 100) + Math.floor(Math.random() * 100);
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, delay);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    signal.throwIfAborted();
    response = await read();
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    void response.body?.cancel().catch(() => {});
    throw new Error("CMS redirects are not allowed.");
  }
  return response;
}

export async function readCmsResponse<T>(response: Response) {
  const bytes = await readLimitedBody(response, MAX_CMS_RESPONSE_BYTES).catch((error: unknown) => {
    if (error instanceof HttpBodyError) throw new Error("CMS response exceeds 32 MiB.");
    throw error;
  });
  if (bytes.length === 0) return null;
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as T; }
  catch { throw new Error(`CMS returned an invalid JSON response (${response.status}).`); }
}

export async function cmsServerRequest<T>(pathname: string, options: CmsRequestOptions = {}): Promise<T> {
  const { session = "", ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers);
  headers.set("Accept", "application/json");
  if (requestOptions.body && !headers.has("content-type")) headers.set("Content-Type", "application/json");
  headers.delete("Authorization");
  headers.delete("X-CMS-Session");
  if (session) headers.set("X-CMS-Session", session);
  else headers.set("Authorization", `Bearer ${cmsApiToken()}`);
  const response = await fetchCms(pathname, { ...requestOptions, headers });
  const payload = await readCmsResponse<CmsEnvelope<T>>(response);
  if (!response.ok || !payload?.ok || payload.data === undefined) {
    throw new CmsResponseError(payload?.error?.message ?? `CMS request failed with ${response.status}.`, response.status);
  }
  return payload.data;
}
