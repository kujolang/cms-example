export class HttpBodyError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function mediaType(headers: Headers) {
  return (headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
}

export async function readLimitedBody(message: Request | Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new HttpBodyError(413, "Body exceeds the allowed size.");
  const length = message.headers.get("content-length");
  if (length !== null && /^\d+$/.test(length) && Number(length) > limit) {
    void message.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!message.body) return new Uint8Array();
  const reader = message.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function readJsonObject(request: Request, limit: number): Promise<Record<string, unknown>> {
  const type = mediaType(request.headers);
  if (!(type === "application/json" || /^application\/[^/]+\+json$/.test(type))) {
    throw new HttpBodyError(415, "Send an application/json request body.");
  }
  const bytes = await readLimitedBody(request, limit);
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch { /* use the same response for invalid JSON and UTF-8 */ }
  throw new HttpBodyError(400, "Send a valid JSON object.");
}

export async function readForm(request: Request, limit: number) {
  const type = mediaType(request.headers);
  if (type !== "multipart/form-data" && type !== "application/x-www-form-urlencoded") {
    throw new HttpBodyError(415, "Send form data.");
  }
  const bytes = await readLimitedBody(request, limit);
  try {
    return await new Response(bytes, { headers: { "content-type": request.headers.get("content-type")! } }).formData();
  } catch {
    throw new HttpBodyError(400, "The form data could not be read.");
  }
}
