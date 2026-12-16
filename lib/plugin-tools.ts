import type { SettingValue } from "./extension-settings";

export type Options = Record<string, SettingValue>;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export function imported(input: string, sep: string, limit: number) {
  const delimiter = (
    { tab: "\t", comma: ",", semicolon: ";" } as Record<string, string>
  )[sep];
  check(delimiter, "Choose a separator.");
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i <= input.length; i++) {
    const c = input[i] ?? "\n";
    if (quoted) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === delimiter || c === "\n" || c === "\r") {
      row.push(field.trim());
      field = "";
      closed = false;
      if (c !== delimiter) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else {
      check(!closed && c !== '"', "Check quotation marks in the source.");
      field += c;
    }
  }
  check(
    !quoted && rows.length > 1,
    "Provide a header and at least one complete row.",
  );
  const headers = rows.shift()!;
  check(
    headers.includes("body") &&
      headers.includes("title") &&
      headers.includes("slug") &&
      new Set(headers).size === headers.length &&
      headers.every((h) =>
        ["title", "slug", "type", "body", "excerpt"].includes(h),
      ),
    "Include title, slug and body. Optional columns are type and excerpt.",
  );
  const seen = new Set<string>();
  const entries = rows.map((values, i) => {
    const item = Object.fromEntries(headers.map((h, j) => [h, values[j]]));
    const key = (item.type || "article") + "/" + item.slug;
    check(
      values.length === headers.length &&
        item.title?.length >= 2 &&
        item.title.length <= 180 &&
        item.body &&
        (item.excerpt || "").length <= 600 &&
        /^[a-z0-9][a-z0-9_-]{1,63}$/.test(item.type || "article") &&
        /^(?!.*(--|__))[a-z0-9][a-z0-9_-]{1,63}$/.test(item.slug) &&
        !seen.has(key),
      "Check row " + (i + 2) + " for invalid fields or a duplicate slug.",
    );
    seen.add(key);
    return {
      title: item.title,
      slug: item.slug,
      body: item.body || "",
      excerpt: item.excerpt || "",
      type: item.type || "article",
    };
  });
  const n = Math.max(1, Math.min(100, Math.trunc(limit)));
  return {
    rows: {
      Drafts: entries.length,
      Batches: Math.ceil(entries.length / n),
      "Rows per batch (100 maximum)": n,
      "First title": entries[0].title,
    },
    data: Array.from({ length: Math.ceil(entries.length / n) }, (_, i) => ({
      schema: "kujo.cms.draft-import/v1",
      entries: entries.slice(i * n, i * n + n),
    })),
  };
}
