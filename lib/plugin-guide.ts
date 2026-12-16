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
  ["page_builder","Open any page in Content to design it here. The separate service is for standalone editing."],
  ["seo_toolkit","Edit metadata in SEO. The extra audit checks up to 200 entries and 30 same-origin links."],
  ["social_publisher","Visitor sharing is built in. Configure this service to send approved posts to external accounts."],
  ["search","Basic search is built in. Use this service for indexed ranking and filters."],
  ["analytics","Confirm consent and retention before collection. An empty report can mean collection is disabled."],
  ["forms_builder","Connect the service, publish a test form and verify its submission in the private inbox."],
  ["activity_log","This adapter requires read-only access to the local CMS database."],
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
