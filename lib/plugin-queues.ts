// Only these read operations can be requested from Studio. Never accept a URL,
// headers or a response projection supplied by the browser or the package.
export const queues: Record<string, [string, string, string[]]> = {
  editorial_workflow: [
    "/v1/workflows",
    "assignments",
    ["id", "entry_id", "stage", "reviewer_id", "due_at"],
  ],
  crm: [
    "/v1/contacts?limit=25",
    "contacts",
    ["id", "name", "stage", "assigned_to", "updated_at"],
  ],
  privacy_manager: [
    "/v1/requests",
    "requests",
    ["id", "kind", "type", "status", "state", "due_at"],
  ],
  comments: [
    "/v1/moderation",
    "comments",
    ["id", "entry_id", "state", "version", "created_at"],
  ],
  automation: [
    "/v1/admin/runs",
    "items",
    ["id", "rule", "rule_key", "state", "attempts", "created_at"],
  ],
  commerce: [
    "/v1/products",
    "products",
    ["id", "sku", "title", "name", "price_cents", "currency", "available"],
  ],
  community: [
    "/v1/admin/groups",
    "groups",
    ["id", "key", "name", "title", "visibility", "status"],
  ],
  memberships: [
    "/v1/admin/tiers",
    "tiers",
    ["id", "key", "name", "label", "active", "status"],
  ],
  discounts_coupons: [
    "/v1/admin/coupons",
    "coupons",
    ["id", "code", "active", "kind", "value", "expires_at"],
  ],
  social_publisher: [
    "/v1/admin/posts",
    "items",
    ["id", "network", "channel", "state", "status", "scheduled_at"],
  ],
  shipping: [
    "/v1/shipments?state=pending&offset=0",
    "shipments",
    ["id", "order_id", "status", "state", "created_at"],
  ],
  security_center: [
    "/v1/review",
    "alerts",
    ["id", "key", "code", "summary", "severity", "count"],
  ],
  digital_downloads: [
    "/v1/history",
    "items",
    [
      "id",
      "order_id",
      "file_key",
      "delivered_at",
      "state",
      "created_at",
      "expires_at",
    ],
  ],
};
export function queueOrigin(value: string | undefined, key: string) {
  if (!value || !Object.hasOwn(queues, key)) return null;
  try {
    const hosts = JSON.parse(value);
    if (!Object.hasOwn(hosts, key) || typeof hosts[key] !== "string")
      return null;
    const url = new URL(hosts[key]);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
      )
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
export function projectQueue(key: string, payload: unknown) {
  if (!Object.hasOwn(queues, key) || !payload || typeof payload !== "object")
    throw new Error("Invalid report");
  const [, collection, columns] = queues[key];
  const list = (payload as Record<string, unknown>)[collection];
  if (!Array.isArray(list)) throw new Error("Unexpected report format");
  return list.slice(0, 25).map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw new Error("Invalid record");
    const result: Record<string, string> = {};
    for (const name of columns) {
      const value = row[name];
      if (
        typeof value === "boolean" ||
        typeof value === "string" ||
        Number.isSafeInteger(value)
      )
        result[name] = String(value).slice(0, 160);
    }
    if (!Object.keys(result).length) throw new Error("No displayable fields");
    return result;
  });
}
