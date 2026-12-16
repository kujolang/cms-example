// The UI and the server share this closed operation catalog. No client-supplied
// endpoint, method, authorization scope or arbitrary request body is forwarded.
type Values = Record<string, string>;
type Operation = {
  title: string;
  path: string;
  fields?: string;
  method?: "POST" | "PATCH";
  build?: (v: Values) => unknown;
};
const read = (title: string, path: string, fields = ""): Operation => ({
  title,
  path,
  fields,
});
const write = (
  title: string,
  path: string,
  fields: string,
  build?: (v: Values) => unknown,
  method: "POST" | "PATCH" = "POST",
): Operation => ({ title, path, fields, build, method });
const draft = (type: string) =>
  read("Manage " + type.replaceAll("_", " ") + " entries", "cms:" + type);
const entries = read("Open content editor", "cms:*");
const num = (v: Values) =>
  Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => k !== "record")
      .map(([k, x]) => [
        k,
        /^(version|expected_version|expected_revision|rank|available|entry_id|assignee_id|reviewer_id|revision)$/.test(
          k,
        )
          ? Number(x)
          : x,
      ]),
  );
export const operations: Record<string, Operation[]> = {
  accessibility: [
    read("Audit published pages", "audit:accessibility"),
    entries,
  ],
  activity_log: [read("Review activity", "link:/cms/activity")],
  affiliate_manager: [
    read("Conversion ledger", "/v1/report"),
    write("Reconcile conversion", "/v1/report/reconcile", "order_id"),
  ],
  agent_control_center: [
    read("Assignments", "/v1/admin/assignments"),
    read("Assignment details", "/v1/admin/assignments/:record", "record"),
    read(
      "Check readiness",
      "/v1/admin/assignments/:record/readiness",
      "record",
    ),
    write(
      "Approve linked invocation",
      "/v1/admin/assignments/:record/approvals",
      "record invocation_id",
      (v) => ({ invocation_id: v.invocation_id, decision: "approve" }),
    ),
    read("Manage agent permissions", "link:/cms/ai"),
  ],
  ai_editorial_assistant: [
    write(
      "Check source and brief",
      "/v1/proposals/preflight",
      "entry_id:number mode:summary,outline,metadata,rewrite brief:textarea",
      (v) => ({
        mode: v.mode,
        sources: [+v.entry_id],
        brief: v.brief,
        allow_provider: false,
      }),
    ),
    write(
      "Send to editorial provider",
      "/v1/proposals",
      "entry_id:number mode:summary,outline,metadata,rewrite brief:textarea expected_prompt_sha256",
      (v) => ({
        mode: v.mode,
        sources: [+v.entry_id],
        brief: v.brief,
        expected_prompt_sha256: v.expected_prompt_sha256,
        allow_provider: true,
      }),
    ),
    entries,
  ],
  analytics: [read("Report filters and results", "link:/cms/analytics")],
  automation: [
    read("Runs", "/v1/admin/runs"),
    read("Active rules", "/v1/admin/rules"),
    write(
      "Decide on a run",
      "/v1/admin/runs/:record/decision",
      "record expected_version decision:reject,approve",
      (v) => ({ expected_version: v.expected_version, decision: v.decision }),
    ),
  ],
  backup_restore: [
    read("List database snapshots", "host:list"),
    write("Create snapshot", "host:backup", ""),
    write("Verify snapshot", "host:verify", "snapshot"),
    write("Stage recovery", "host:recover", "snapshot sha256"),
  ],
  bookings: [
    read("Upcoming appointments", "/v1/admin/bookings"),
    write(
      "Cancel appointment",
      "/v1/admin/bookings/:record/cancel",
      "record",
      () => undefined,
    ),
  ],
  campaign_manager: [
    draft("campaign"),
    write(
      "Create campaign draft",
      "cms:new",
      "key name landing source medium content conversion_event",
      (v) => ({
        title: v.name,
        slug: v.key,
        body: v.name,
        status: "draft",
        content_type_key: "campaign",
        meta: { campaign: v },
      }),
    ),
  ],
  "client-portal": [
    read("Assigned projects", "/v1/projects"),
    read("Project updates", "/v1/projects/:record/updates", "record"),
    write(
      "Post project update",
      "/v1/projects/:record/updates",
      "record title body:textarea request_id:uuid",
      ({ title, body, request_id }) => ({ title, body, request_id }),
    ),
  ],
  comments: [
    read("Pending comments", "/v1/moderation"),
    write(
      "Moderate comment",
      "/v1/moderation/:record",
      "record version:number state:approved,hidden",
    ),
  ],
  commerce: [
    read("Inventory", "/v1/admin/stock"),
    write(
      "Update stock",
      "/v1/admin/stock",
      "sku available:number version:number",
    ),
    draft("product"),
  ],
  community: [
    read("Managed groups", "/v1/admin/groups"),
    write(
      "Save group",
      "/v1/admin/groups",
      "key name description:textarea enabled:yes,no expected_version:number",
      (v) => ({ ...num(v), enabled: v.enabled === "yes", tiers: [] }),
    ),
  ],
  content_blocks: [
    entries,
    read("New block document", "link:/cms/content/new"),
  ],
  content_importer: [
    write("Check import", "/v1/preview", "batch:file", (v) =>
      importBatch(v.batch),
    ),
    write(
      "Apply reviewed import",
      "/v1/apply",
      "batch:file reviewed_plan",
      (v) => ({
        document: importBatch(v.batch),
        reviewed_plan: v.reviewed_plan,
      }),
    ),
  ],
  content_models: [
    read("Edit content models", "link:/cms/content"),
    read("Registered models", "cms:models"),
  ],
  content_templates: [
    entries,
    read("Start from a pattern", "link:/cms/content/new"),
  ],
  crm: [
    read("Contacts", "/v1/contacts?limit=25"),
    write("Create contact", "/v1/contacts", "name email:email"),
    read("Organizations", "/v1/organizations"),
    write("Create organization", "/v1/organizations", "name"),
    write(
      "Edit contact",
      "/v1/contacts/:record",
      "record expected_version:number name",
      num,
      "PATCH",
    ),
    write(
      "Log activity",
      "/v1/contacts/:record/activity",
      "record expected_version:number kind:note,call,email,meeting details:textarea",
    ),
  ],
  custom_fields: [read("Edit field definitions", "link:/cms/content"), entries],
  digital_downloads: [
    read("Delivery history", "/v1/history"),
    write("Issue download claim", "/v1/claims", "order_id file_key"),
  ],
  directories: [
    draft("listing"),
    read("Manage listing fields", "link:/cms/content"),
  ],
  discounts_coupons: [
    read("Coupons", "/v1/admin/coupons"),
    write(
      "Save percentage coupon",
      "/v1/admin/coupons",
      "code currency basis_points:number minimum:number usage_limit:number active:yes,no expected_version:number",
      (v) => ({
        code: v.code,
        mode: "percentage",
        basis_points: +v.basis_points,
        currencies: [v.currency],
        minimum_by_currency: { [v.currency]: +v.minimum },
        eligible_skus: [],
        starts_at: null,
        ends_at: null,
        usage_limit: +v.usage_limit,
        active: v.active === "yes",
        expected_version: +v.expected_version,
      }),
    ),
  ],
  donations: [
    read("Contributions", "/v1/admin/contributions"),
    read("Campaign totals", "/v1/admin/summary"),
  ],
  editorial_workflow: [
    read("Assignments", "/v1/workflows"),
    write(
      "Assign draft",
      "/v1/workflows",
      "entry_id:number assignee_id:number reviewer_id:number",
    ),
    read("My inbox", "/v1/inbox"),
    write(
      "Update review",
      "/v1/workflows/:record/actions",
      "record expected_version:number action:request_review,approve,request_changes,reset,sync note:optional",
    ),
    entries,
  ],
  events: [
    draft("event"),
    read("Published events", "/v1/events"),
    read(
      "Registration roster",
      "/v1/admin/events/:record/registrations",
      "record",
    ),
    write(
      "Mark attendance",
      "/v1/registrations/:record/attendance",
      "record present:yes,no",
      (v) => ({ present: v.present === "yes" }),
    ),
  ],
  forms_builder: [
    read("Form definitions", "/v1/admin/forms"),
    write(
      "Save form",
      "/v1/admin/forms",
      "key label revision:number fields:controls published:no,yes",
      (v) => ({
        key: v.key,
        revision: +v.revision,
        definition: {
          label: v.label,
          published: v.published === "yes",
          fields: JSON.parse(v.fields),
        },
      }),
    ),
    read("Submission inbox", "/v1/admin/inbox"),
    write(
      "Moderate submission",
      "/v1/admin/inbox/:record",
      "record status:reviewed,spam,archived,new",
    ),
    read("Workload report", "link:/cms/forms"),
  ],
  job_board: [
    draft("job_listing"),
    draft("employer_profile"),
    read("Job applications", "/v1/admin/jobs/:record/applications", "record"),
    write(
      "Update application",
      "/v1/admin/jobs/:record/applications/:application",
      "record application expected_version:number status:reviewing,shortlisted,hired,rejected,withdrawn",
      (v) => ({ expected_version: +v.expected_version, status: v.status }),
      "PATCH",
    ),
  ],
  lead_manager: [
    read("Lead queue", "/v1/leads"),
    write(
      "Add follow-up note",
      "/v1/leads/:record",
      "record expected_version:number note:textarea",
      num,
      "PATCH",
    ),
  ],
  learning_management: [draft("course"), draft("lesson")],
  localization: [read("Translation status", "link:/cms/localization"), entries],
  media_manager: [
    read("Media library", "/v1/media"),
    read("Collections", "/v1/collections"),
    write(
      "Save collection",
      "/v1/collections",
      "key name media_ids expected_version:number",
      (v) => ({ ...num(v), media_ids: v.media_ids.split(",").map(Number) }),
    ),
  ],
  memberships: [
    read("Membership tiers", "/v1/admin/tiers"),
    write(
      "Save tier",
      "/v1/admin/tiers",
      "key name description:textarea rank:number active:yes,no expected_version:number",
      (v) => ({ ...num(v), active: v.active === "yes" }),
    ),
    read("Protected resources", "/v1/admin/resources"),
    read("Access grants", "/v1/admin/grants"),
    write(
      "Grant access",
      "/v1/admin/grants",
      "subject:number tier expires_at:datetime request_id:uuid",
      (v) => ({
        ...v,
        subject: +v.subject,
        expires_at: new Date(v.expires_at).toISOString(),
      }),
    ),
    write(
      "Revoke grant",
      "/v1/admin/grants/:record/revoke",
      "record expected_version:number",
    ),
  ],
  newsletter: [
    read("Campaigns", "/v1/campaigns"),
    write(
      "Create newsletter draft",
      "/v1/campaigns",
      "subject body:textarea segment",
    ),
    read("Subscribers", "/v1/subscribers"),
    write(
      "Schedule delivery",
      "/v1/campaigns/:record/schedule",
      "record at:datetime",
      (v) => ({ at: new Date(v.at).toISOString() }),
    ),
    read("Delivery report", "/v1/campaigns/:record", "record"),
    read("Review audience", "/v1/campaigns/:record/preview", "record"),
    write("Process due deliveries", "/v1/work", "", () => undefined),
  ],
  page_builder: [
    draft("page"),
    read("Build a page", "link:/cms/content/new?model=page"),
  ],
  payments: [
    read("Reconciliation queue", "/v1/admin/reconciliation"),
    read("Payment totals", "/v1/admin/summary"),
    write("Reconcile order", "/v1/admin/reconcile", "order_id"),
    write("Reconcile refund", "/v1/admin/reconcile-refund", "request_id"),
  ],
  performance: [
    read("Performance report", "/v1/report"),
    write("Run approved probes", "/v1/probes", "", () => undefined),
    read("Compare reports", "/v1/report/comparison"),
  ],
  "popup-builder": [
    read("Published promotions", "/popup/v1/promotions"),
    write(
      "Install promotion configuration",
      "host:promotions",
      "configuration:file",
      (v) => JSON.parse(v.configuration),
    ),
  ],
  privacy_manager: [
    read("Requests", "/v1/requests"),
    read("Current policy", "/v1/policy"),
    write("Publish policy revision", "/v1/policy", "policy:file", (v) =>
      JSON.parse(v.policy),
    ),
    write(
      "Decide request",
      "/v1/requests/:record/decision",
      "record expected_version:number decision:approve,deny reason:duplicate,outside_scope,identity_mismatch,other",
      (v) => ({
        expected_version: +v.expected_version,
        decision: v.decision,
        ...(v.decision === "deny" ? { reason: v.reason } : {}),
      }),
    ),
  ],
  publishing_house: [
    write("Inspect verified handoff", "/v1/plan", "run sha256"),
    write(
      "Import reviewed draft",
      "/v1/draft",
      "run sha256 expected_draft_sha256",
      (v) => ({ ...v, reviewed_draft: true }),
    ),
    entries,
  ],
  redirect_manager: [
    read("Redirect rules", "/v1/rules"),
    read("Missed paths", "/v1/misses"),
    write("Check CSV", "/v1/rules/review", "csv:textarea", (v) => ({
      csv: v.csv,
      replace: false,
    })),
    write(
      "Import checked rules",
      "/v1/rules/import",
      "csv:textarea reviewed_digest",
      (v) => ({ ...v, dry_run: false, replace: false }),
    ),
  ],
  reviews_testimonials: [
    read("Review inbox", "/v1/admin/inbox"),
    write(
      "Moderate review",
      "/v1/admin/inbox/:record",
      "record status:approved,rejected testimonial:no,yes expected_revision:number",
      (v) => ({ ...num(v), testimonial: v.testimonial === "yes" }),
    ),
  ],
  schema_builder: [read("Manage structured data", "link:/cms/seo"), entries],
  search: [
    read("Search site", "link:/articles"),
    read("Index status", "/v1/index"),
    write("Queue reindex", "/v1/index/refresh/queue", "", () => undefined),
  ],
  security_center: [
    read("Security findings", "/v1/review"),
    read("Activity alerts", "/v1/alerts"),
    read("Manage access", "link:/cms/users"),
  ],
  seo_toolkit: [read("SEO and sharing", "link:/cms/seo"), entries],
  shipping: [
    read("Pending shipments", "/v1/shipments?state=pending&offset=0"),
    write("Create shipment", "/v1/shipments/:record", "record method"),
    write(
      "Update shipment",
      "/v1/shipments/:record",
      "record version:number state:packed,shipped,delivered tracking:optional",
      (v) => ({
        state: v.state,
        version: +v.version,
        ...(v.tracking ? { tracking: v.tracking } : {}),
      }),
    ),
  ],
  social_publisher: [
    read("Social drafts", "/v1/admin/posts"),
    write(
      "Create scheduled draft",
      "/v1/admin/posts",
      "text:textarea warning:optional visibility:public,unlisted,private deliver_at:datetime request_id:uuid",
      (v) => ({ ...v, deliver_at: new Date(v.deliver_at).toISOString() }),
    ),
  ],
  subscriptions: [
    read("Pending entitlements", "/v1/admin/pending-entitlements"),
    read("Subscription totals", "/v1/admin/summary"),
    write(
      "Reconcile subscription",
      "/v1/admin/subscriptions/:record/reconcile",
      "record",
    ),
    write(
      "Change subscription plan",
      "/v1/admin/subscriptions/:record/change-plan",
      "record plan request_id:uuid",
    ),
  ],
  taxes: [
    write(
      "Request tax quote",
      "/v1/quote",
      "country region:optional currency amounts:exclusive,inclusive tax_code amount_minor:number",
      (v) => ({
        country: v.country,
        region: v.region || null,
        currency: v.currency,
        amounts: v.amounts,
        items: [
          { id: "line1", tax_code: v.tax_code, amount_minor: +v.amount_minor },
        ],
      }),
    ),
    read("Tax records", "/v1/records"),
  ],
};
function importBatch(source: string) {
  const value = JSON.parse(source);
  if (Array.isArray(value) && value.length !== 1)
    throw Error("Choose one batch");
  return Array.isArray(value) ? value[0] : value;
}
// datetime-local is a wall time in the operator's browser, never the Worker's zone.
export function localInstant(value: string) {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    local.toISOString().slice(0, 16) !== value
  )
    throw Error("Choose a valid local date and time.");
  return date.toISOString();
}

export function controls(op: Operation) {
  return (op.fields || "")
    .split(" ")
    .filter(Boolean)
    .map((field) => {
      const [key, type = "text"] = field.split(":");
      return { key, type };
    });
}
export function command(key: string, index: number, values: Values) {
  if (
    !Object.hasOwn(operations, key) ||
    !Number.isSafeInteger(index) ||
    !operations[key][index]
  )
    throw Error("Unknown operation");
  const op = operations[key][index];
  const fields = controls(op);
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    Object.keys(values).length !== fields.length
  )
    throw Error("Unexpected input");
  for (const { key: name, type } of fields) {
    const v = values[name];
    if (
      typeof v !== "string" ||
      (!v.trim() && type !== "optional") ||
      v.length > (["file", "textarea", "controls"].includes(type) ? 64000 : 256)
    )
      throw Error("Invalid field");
    if (
      (name === "record" || name === "application") &&
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(v)
    )
      throw Error("Invalid record");
    if (
      type === "datetime" &&
      (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) ||
        new Date(v).toISOString() !== v)
    )
      throw Error("Expected a UTC instant");
    if (type === "number" && (!/^\d+$/.test(v) || !Number.isSafeInteger(+v)))
      throw Error("Invalid number");
    if (type.includes(",") && !type.split(",").includes(v))
      throw Error("Invalid choice");
    if (type === "controls") {
      const list = JSON.parse(v);
      if (
        !Array.isArray(list) ||
        !list.length ||
        list.length > 50 ||
        list.some(
          (x) =>
            !x ||
            !/^([a-z][a-z0-9_-]{0,63})$/.test(x.key) ||
            typeof x.label !== "string" ||
            !x.label.trim() ||
            !["text", "email", "textarea", "select", "checkbox"].includes(
              x.type,
            ) ||
            typeof x.required !== "boolean" ||
            Object.keys(x).length !== (x.type === "select" ? 5 : 4) ||
            (x.type === "select" &&
              (!Array.isArray(x.options) ||
                x.options.length < 2 ||
                x.options.length > 15)),
        ) ||
        new Set(list.map((x) => x.key)).size !== list.length
      )
        throw Error("Check fields");
    }
  }
  const now = Date.now();
  let path = op.path
    .replace(":record", values.record || "")
    .replace(":application", values.application || "");
  if (key === "bookings" && index === 0)
    path +=
      "?from=" +
      new Date(now).toISOString().slice(0, 10) +
      "&until=" +
      new Date(now + 30 * 86400000).toISOString().slice(0, 10);
  return {
    method: op.method || "GET",
    path,
    body: op.method ? (op.build ? op.build(values) : num(values)) : undefined,
  };
}

export function publicAuditPath(path: string) {
  if (path !== "/" && !/^\/(?:articles|pages)(?:\/[a-z0-9_-]+)?$/.test(path))
    throw Error("Choose a public path such as /articles or /pages/about.");
  return path;
}
