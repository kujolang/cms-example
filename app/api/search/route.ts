import { publicInventory } from "../../../lib/public-inventory";

export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  const headers = { "Cache-Control": "no-store" };
  if (q.length > 100) return Response.json({ error: "Shorten your search." }, { status: 400, headers });
  try {
    const groups = await Promise.all((["article", "page"] as const).map(kind => publicInventory(kind, 8, 0, q)));
    const results = groups.flatMap(group => group.items).sort((a, b) => b.id - a.id).slice(0, q ? 8 : 5).map(row => ({
      id: String(row.id), title: row.title, excerpt: row.excerpt.slice(0, 240),
      href: "/" + row.content_type_key + "s/" + row.slug, type: row.content_type_key === "page" ? "Page" : "Article",
    }));
    return Response.json({ results }, { headers });
  } catch {
    return Response.json({ error: "Search is unavailable." }, { status: 503, headers });
  }
}
