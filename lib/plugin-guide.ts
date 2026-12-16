export const suites = {
  "Content design": ["content_blocks","page_builder","custom_fields","content_models","content_templates","media_manager"],
  "Publishing": ["editorial_workflow","redirect_manager","localization","content_importer","seo_toolkit","schema_builder","search"],
  "Marketing": ["analytics","newsletter","forms_builder","popup-builder","social_publisher","campaign_manager","reviews_testimonials"],
  "Commerce": ["commerce","payments","memberships","subscriptions","digital_downloads","discounts_coupons","shipping","taxes","donations","affiliate_manager"],
  "Scheduling and listings": ["bookings","events","directories","job_board"],
  "Customer relationships": ["crm","lead_manager","client-portal"],
  "Community and learning": ["community","comments","learning_management"],
  "Site health": ["backup_restore","security_center","performance","accessibility","privacy_manager","activity_log"],
  "Agent operations": ["automation","ai_editorial_assistant","publishing_house","agent_control_center"],
};
export function suiteFor(key: string) {
  return Object.entries(suites).find(([, keys]) => keys.includes(key))?.[0] ?? "Other";
}
const notices = new Map([
  ["payments","Sandbox only. Live payments are unavailable."],
  ["subscriptions","Sandbox only. Recurring charges use test prices."],
  ["donations","Sandbox only. Use fictional donor records and test amounts."],
  ["commerce","Connect a fulfillment address workflow for physical orders. Expired holds retain coupon use. The bundled payment service is test-only."],
  ["backup_restore","Snapshots cover the CMS database. Back up uploads and connector stores separately."],
  ["privacy_manager","Erasure covers local consent history. Track requests for other stores and backups separately."],
  ["content_blocks","Public block rendering is built in. Use the package for other frontends."],
  ["content_models","Create models in Content. Use the separate tooling to plan schema migrations."],
  ["custom_fields","Typed fields are built into the editor. Use this service for separate validation workflows."],
  ["content_templates","Draft pattern files are built in. This package provides shared template workflows."],
  ["schema_builder","Basic article and page structured data is included. Check for duplicate entities before adding other types."],
  ["media_manager","Studio includes uploads, alt text and image selection. Use the service for collection and reference tools."],
  ["redirect_manager","Individual published slug redirects are built in. Use the service for bulk rules and reports."],
  ["accessibility","Use Preview for built-in document checks. Review keyboard and screen reader behavior on the public site."],
  ["page_builder","Open any page in Content to design it here. The separate service is for standalone editing."],
  ["seo_toolkit","Studio includes copy and internal link checks. The standalone audit can also probe up to 30 same-origin links."],
  ["social_publisher","Visitor sharing is built in. Configure this service to send approved posts to external accounts."],
  ["search","Basic search is built in. Use this service for indexed ranking and filters."],
  ["analytics","Confirm consent and retention before collection. An empty report can mean collection is disabled."],
  ["forms_builder","Connect the service, publish a test form and verify its submission in the private inbox."],
  ["activity_log","Basic activity history is included. This optional service needs read-only access to the CMS database."],
]);
export const noticeFor = (key: string) => notices.get(key);

export type Setup = { actions: string[]; abilities: number; connectors: number };
export function setupReport(key: string, value: unknown): Setup {
  const state = value as Record<string, unknown>;
  if (!state || state.schema !== "kujo.extensions.plugin-inspection/v1" || state.key !== key ||
      !Array.isArray(state.issues) || !Array.isArray(state.declared_abilities) || !Array.isArray(state.declared_connectors)) {
    throw new Error("Incomplete inspection");
  }
  const actions = new Set<string>();
  for (const issue of state.issues) {
    if (issue === "runtime_url_missing") actions.add("Configure the service address on the CMS server.");
    else if (issue === "invalid_settings") actions.add("Correct the saved configuration before activation.");
    else if (issue === "inactive") actions.add("Activate the plugin once setup is complete.");
    else actions.add("Review the installation with your administrator.");
  }
  return {actions:[...actions],abilities:state.declared_abilities.length,connectors:state.declared_connectors.length};
}

// This describes features shipped in Studio independently of the catalog and installed packages.
export const studioDefaults = [
  {title:"Visual page design",href:"/cms/content/new?model=page",description:"Arrange blocks, style a page, check accessibility and reuse a draft pattern."},
  {title:"Models and fields",href:"/cms/content",description:"Create a content model and edit typed fields. Creating models requires a native administrator session."},
  {title:"Publishing",href:"/cms/content",description:"Edit a draft, choose media, add alt text, schedule publication and preview revisions. Previous published URLs can follow a renamed entry."},
  {title:"SEO and sharing",href:"/cms/seo",description:"Edit metadata, check copy and internal links, or choose visitor sharing options. Public articles and pages include structured data."},
  {title:"Site search",href:"/",description:"Find published articles and pages from the site header."},
  {title:"Activity",href:"/cms/activity",description:"Review CMS events with a native activity permission. Export requires separate access."},
];
