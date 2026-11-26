import { fetchCms, readCmsResponse } from "../../../lib/cms-server-client";

function decodeBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function GET(_request: Request, context: { params: Promise<{ key: string }> | { key: string } }) {
  const { key } = await context.params;
  if (!/^[a-z0-9_-]{8,200}\.(?:png|jpe?g|gif|webp|pdf)$/i.test(key)) return new Response("Not found", { status: 404 });
  try {
    const upstream = await fetchCms(`/v1/media/files/${encodeURIComponent(key)}`);
    if (!upstream.ok) {
      void upstream.body?.cancel().catch(() => {});
      return new Response("Not found", { status: upstream.status === 404 ? 404 : 502 });
    }
    const payload = await readCmsResponse<{ ok: boolean; data?: { mime_type: string; size_bytes: number; data_base64: string } }>(upstream);
    if (!payload?.ok || !payload.data) return new Response("Not found", { status: 502 });
    const { mime_type, size_bytes, data_base64 } = payload.data;
    if (!["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"].includes(mime_type) ||
        !Number.isSafeInteger(size_bytes) || size_bytes <= 0 || size_bytes > 16 * 1024 * 1024) {
      return new Response("Invalid media", { status: 502 });
    }
    const body = decodeBase64(data_base64);
    if (body.byteLength !== size_bytes) return new Response("Invalid media", { status: 502 });
    return new Response(body, { headers: { "Content-Type": mime_type, "Content-Length": String(size_bytes), "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'" } });
  } catch {
    return new Response("Media unavailable", { status: 502 });
  }
}
