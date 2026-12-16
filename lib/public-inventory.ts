import { fetchCms, readCmsResponse } from "./cms-server-client";
import type { Entry } from "./cms-studio-data";

export async function publicInventory(kind: "page" | "article", limit: number, offset: number, search?: string) {
  const fields = "id,title,slug,status,content_type_key,excerpt" + (search === undefined ? ",body,meta_json" : "");
  const params = new URLSearchParams({ content_type: kind, status: "published", fields, limit: String(limit),
    offset: String(offset), sort_by: "id", sort_dir: search === undefined ? "asc" : "desc" });
  if (search) params.set("q", search);
  const response = await fetchCms("/v1/entries?" + params, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("The public inventory is unavailable.");
  }
  const result = await readCmsResponse<{ok: boolean; data: {items: Entry[]; total: number}}>(response);
  if (!result?.ok || !Array.isArray(result.data?.items) || result.data.items.length > limit ||
      !Number.isSafeInteger(result.data.total) || result.data.total < 0) throw new Error("Invalid inventory.");
  const items = result.data.items.filter(row => row.status === "published" && row.content_type_key === kind &&
    Number.isSafeInteger(row.id) && row.id > 0 && /^[a-z0-9][a-z0-9_-]{0,127}$/.test(row.slug));
  return { items, total: result.data.total };
}
