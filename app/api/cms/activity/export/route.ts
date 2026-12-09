import { readActivity } from "../../../../../lib/activity-workspace";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (origin && origin !== url.origin) return Response.json({ error: "Cross-origin requests are unavailable." }, { status: 403, headers });
  const result = await readActivity(request, url.searchParams, true);
  if (result.status !== 200) {
    return Response.json({ error: "Activity export is unavailable." }, { status: result.status, headers });
  }
  return Response.json({ schema: "kujo.cms.activity-export/v1", records: result.records, next_before: result.next_before }, {
    headers: { ...headers, "Content-Disposition": 'attachment; filename="cms-activity.json"' },
  });
}
