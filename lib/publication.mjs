export function publicUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Optional public link. */ }
  return "";
}

export function newsletterLink(value) {
  const url = publicUrl(value);
  if (!url) return "";
  const target = new URL(url);
  return target.search || target.hash ? "" : target.href;
}

export function indexPolicy(seo) {
  const directives = typeof seo?.robots === "string" ? seo.robots.toLowerCase().split(/[,\s]+/) : [];
  return {index: seo?.noindex !== true && !directives.includes("noindex") && !directives.includes("none"),
    follow: !directives.includes("nofollow") && !directives.includes("none")};
}

export function structuredEntry(entry, seo) {
  if (entry.status !== "published" || !seo.robots.index) return null;
  const article = entry.content_type_key === "article";
  const types = article ? ["Article","NewsArticle","BlogPosting"] : ["WebPage","AboutPage","ContactPage"];
  const type = types.includes(seo.schemaType) ? seo.schemaType : types[0];
  const url = publicUrl(seo.canonicalUrl);
  const image = publicUrl(seo.image);
  return JSON.stringify({
    "@context":"https://schema.org", "@type":type, [article ? "headline" : "name"]:entry.title,
    ...(seo.description && {description:seo.description}), ...(url && {url}), ...(image && {image}),
  }).replaceAll("<","\\u003c");
}
