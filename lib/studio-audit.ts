import { publicInventory } from "./public-inventory";
import { auditEntries } from "./seo-audit.mjs";
import type { Entry } from "./cms-studio-data";

export async function studioAudit(origin: string, offset: number) {
  const rows: Entry[] = [];
  let more = false;
  let changed = false;
  for (const kind of ["article", "page"] as const) {
    let total: number | undefined;
    for (let i = 0; i < 100; i += 25) {
      const page = await publicInventory(kind, 25, offset + i);
      if (total !== undefined && total !== page.total) changed = true;
      total = page.total;
      rows.push(...page.items);
      if (total <= offset + i + 25) break;
    }
    if ((total ?? 0) > offset + 100) more = true;
  }
  const ids = new Map(rows.map(row => ["/" + row.content_type_key + "s/" + row.slug, row.id]));
  const report = auditEntries(rows, origin, { truncated: more || offset > 0 || changed });
  return { ...report, pages: report.pages.map(page => ({ ...page, id: ids.get(page.path) })),
    next: more ? offset + 100 : null, offset, changed };
}
