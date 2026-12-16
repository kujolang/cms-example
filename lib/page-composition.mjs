import { renderDocument, validateDocument, schema } from "./content-blocks.mjs";

export function composition(meta) {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new TypeError("Expected page metadata");
  const document = Object.hasOwn(meta, "blocks") ? meta.blocks : {schema, blocks: []};
  validateDocument(document);
  const layout = meta.page_builder?.layout;
  return {document, layout: ["wide","standard","narrow"].includes(layout) ? layout : "standard"};
}

export function applyComposition(meta, document, layout) {
  validateDocument(document);
  if (!["standard","wide","narrow"].includes(layout)) throw new TypeError("Invalid page layout");
  return {...meta, blocks: document, page_builder: {...meta.page_builder, layout}};
}

export function publishedComposition(meta) {
  try {
    const {document, layout} = composition(meta);
    if (!document.blocks.length) return null;
    return {html: renderDocument(document), layout};
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return null;
  }
}

// Keep custom fallback copy intact. Never publish the starter paragraph as a page summary.
export function designFallback(title, body, metadata) {
  if (body.trim() && body !== "# Start with a clear idea\n\nWrite the opening paragraph here.") return body;
  const {document} = composition(JSON.parse(metadata || "{}"));
  if (!document.blocks.length) return body;
  const parts = [];
  function collect(value) {
    if (typeof value === "string") parts.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      for (const key of ["title","text","label","caption","alt","columns","blocks","items","question","answer","headers","rows","images"]) {
        if (Object.hasOwn(value,key)) collect(value[key]);
      }
    }
  }
  collect(document.blocks);
  return (parts.join("\n\n").trim() || title.trim()).slice(0, 16000).replace(/[\\`*_{}[\]()<>#!|]/g, "\\$&");
}
