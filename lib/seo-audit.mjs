/* Adapted from kujolang/cms SEO Toolkit at ca7b956. See seo-audit.LICENSE. */
import { indexPolicy } from "./publication.mjs";

const stopWords = new Set(["the", "this", "that", "and", "for", "with", "from", "your", "you", "about", "into", "are", "was", "will", "can", "our"]);
const slug = /^[a-z0-9][a-z0-9_-]{0,127}$/u;
const searchKey = text => text.normalize("NFC").toLowerCase().normalize("NFC");
const word = text => new Set((searchKey(text).match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [])
  .filter(item => !stopWords.has(item) && /(?:[\p{L}\p{N}]\p{M}*){3}/u.test(item)));
const normalPath = path => path.replace(/\/$/u, "") || "/";

function parseOrigin(value) {
  const url = new URL(value);
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (!(url.protocol === "https:" || (url.protocol === "http:" && loopback)) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new TypeError("Use an HTTPS origin or loopback HTTP origin");
  }
  return url.origin;
}

function auditRow(raw, site, preserveLinkPaths) {
  if (raw?.status !== "published" || !slug.test(raw.slug ?? "") || !slug.test(raw.content_type_key ?? "")) return null;
  const plain = value => typeof value === "string" ? value.trim().slice(0, 16000) : "";
  let metadata;
  try { metadata = typeof raw.meta_json === "string" ? JSON.parse(raw.meta_json) : {}; }
  catch { metadata = {}; }
  if (!indexPolicy(metadata?.seo).index) return null;
  const url = new URL(`/${raw.content_type_key}s/${raw.slug}`, site);
  const title = plain(raw.title);
  const seoTitle = plain(metadata?.seo?.title);
  const seoDescription = plain(metadata?.seo?.description);
  const { links, bounded } = internalLinks(plain(raw.body), site, url, preserveLinkPaths);
  return {
    path: url.pathname, canonicalPath: normalPath(url.pathname), title, seoTitle, seoDescription, body: plain(raw.body),
    excerpt: plain(raw.excerpt), links, linkedPaths: new Set(links.map(normalPath)),
    linkSourceTruncated: bounded || (typeof raw.body === "string" && raw.body.trim().length > 16000),
  };
}

function internalLinks(body, site, pageUrl, preserveLinkPaths) {
  const links = new Set();
  const matched = body.matchAll(/(?<!!)\[[^\]\n]{1,240}\]\(<?([^\s)>]{1,2048})>?(?:\s+"[^"\r\n]*")?\)|<a\s[^>]{0,240}?href=["']([^"'\s]{1,2048})["']/giu);
  for (const match of matched) {
    const source = match[1] ?? match[2];
    if (source.startsWith("#") || source.startsWith("//") || source.includes("\\")) continue;
    let url;
    try { url = new URL(source, pageUrl); } catch { continue; }
    if (url.origin === site && !url.username && !url.password && !url.search) links.add(preserveLinkPaths ? url.pathname : normalPath(url.pathname));
    if (links.size > 50) return { links: [...links].slice(0, 50).sort(), bounded: true };
  }
  return { links: [...links].sort(), bounded: false };
}

const issueText = {
  missing_title: "Write a unique title for search results.",
  long_title: "Shorten the metadata title to its distinguishing words.",
  missing_description: "Summarize what this page offers in the metadata description.",
  long_description: "Move the most useful sentence to the front and shorten the metadata description.",
  duplicate_title: "Distinguish the metadata title from the other pages that use it.",
  duplicate_description: "Give this page its own metadata description.",
  thin_copy: "Add specific information that supports this page's purpose.",
  orphan: "The audited content and enabled navigation checks found no links to this page. Consider adding a relevant link.",
};

export function auditEntries(entries, publicOrigin, { truncated = false, navPaths = [], preserveLinkPaths = false } = {}) {
  if (!Array.isArray(entries) || entries.length > 200) throw new TypeError("Audit accepts up to 200 entries");
  const site = parseOrigin(publicOrigin);
  const records = entries.map(item => auditRow(item, site, preserveLinkPaths)).filter(Boolean);
  const byPath = new Map(records.map(record => [record.canonicalPath, record]));
  if (byPath.size !== records.length) throw new Error("CMS pages changed during collection; run the audit again");
  const inbound = new Set(navPaths.map(normalPath));
  for (const record of records) {
    for (const link of record.linkedPaths) if (link !== record.canonicalPath) inbound.add(link);
  }
  const titles = new Map();
  const descriptions = new Map();
  const linkSourcesTruncated = records.filter(record => record.linkSourceTruncated).length;
  for (const record of records) {
    const label = searchKey(record.seoTitle || record.title);
    titles.set(label, (titles.get(label) ?? 0) + 1);
    const description = searchKey(record.seoDescription).replace(/\s+/gu, " ");
    if (description) descriptions.set(description, (descriptions.get(description) ?? 0) + 1);
  }
  const words = new Map(records.map(item => [item.path, word([item.title, item.excerpt].join(" "))]));
  return {
    audited: records.length,
    truncated,
    link_sources_truncated: linkSourcesTruncated,
    pages: records.map(record => {
      const issues = [];
      if (!record.seoTitle) issues.push("missing_title");
      else if (record.seoTitle.length > 65) issues.push("long_title");
      if (!record.seoDescription) issues.push("missing_description");
      else if (record.seoDescription.length > 170) issues.push("long_description");
      if (titles.get(searchKey(record.seoTitle || record.title)) > 1) issues.push("duplicate_title");
      if (record.body.trim().split(/\s+/u).filter(Boolean).length < 40) issues.push("thin_copy");
      if ((descriptions.get(searchKey(record.seoDescription).replace(/\s+/gu, " ")) ?? 0) > 1) issues.push("duplicate_description");
      if (!inbound.has(record.canonicalPath) && !truncated && !linkSourcesTruncated) issues.push("orphan");
      const ownWords = words.get(record.path);
      const suggested = [];
      for (const item of records) {
        if (item === record || record.linkedPaths.has(item.canonicalPath)) continue;
        const shared = [];
        for (const term of words.get(item.path)) if (ownWords.has(term)) shared.push(term);
        if (shared.length >= 2) suggested.push({ path: item.path, title: item.title, shared_terms: shared.sort() });
      }
      suggested.sort((a, b) => b.shared_terms.length - a.shared_terms.length || a.path.localeCompare(b.path));
      return {
        path: record.path, title: record.title,
        recommendations: issues.map(code => ({ code, advice: issueText[code] })),
        suggestions: suggested.slice(0, 3).map(({path,title}) => ({path,title})),
        unchecked_links: record.links.filter(path => !byPath.has(normalPath(path))).slice(0, 5),
      };
    }),
  };
}
