import { composition } from "./page-composition.mjs";

// Export only the reusable design and prose. Never carry an entry, author,
// publication state, custom fields, permissions or SEO identity to a new draft.
export function patternFrom(form) {
  const pattern = {schema:"kujo.studio.pattern/v1", type:form.contentType, title:form.title, excerpt:form.excerpt, body:form.body};
  if (form.contentType === "page") {
    const {document,layout}=composition(JSON.parse(form.customMeta || "{}"));
    if (document.blocks.length) Object.assign(pattern,{blocks:document, page_builder:{layout}});
  }
  return pattern;
}

export function patternDraft(raw, contentType) {
  if (raw?.schema !== "kujo.studio.pattern/v1" || raw.type !== contentType ||
    typeof raw.title !== "string" || raw.title.length > 220 || typeof raw.excerpt !== "string" ||
    raw.excerpt.length > 500 || typeof raw.body !== "string" || raw.body.length > 256000) {
    throw new TypeError("Choose a saved Studio pattern for this content model.");
  }
  const meta = {};
  if (contentType === "page" && Object.hasOwn(raw,"blocks")) {
    const {document,layout} = composition(raw);
    Object.assign(meta,{blocks:document,page_builder:{layout}});
  }
  return {title:raw.title,excerpt:raw.excerpt,body:raw.body,customMeta:JSON.stringify(meta,null,2)};
}
