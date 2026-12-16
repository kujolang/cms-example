import { useRef, useState } from "react";
import { auditDocument } from "../../lib/document-audit.mjs";
import { composition } from "../../lib/page-composition.mjs";
import { renderDocument } from "../../lib/content-blocks.mjs";
import MarkdownContent from "../MarkdownContent";

export default function ContentPreview({ title, body, metadata }: { title: string; body: string; metadata?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [issues, setIssues] = useState<string[]>([]);
  let html = "", warning = "";
  if (metadata) {
    try {
      const { document } = composition(JSON.parse(metadata));
      if (document.blocks.length) html = renderDocument(document, { preview: true });
    } catch { warning = "This design cannot be rendered. Showing the Markdown fallback."; }
  }
  function audit() {
    const node = root.current;
    if (!node) return;
    const result = auditDocument({ URL: window.location.href, querySelectorAll: (selector: string) => node.querySelectorAll(selector) },
      { styleOf: (element: Element) => window.getComputedStyle(element) });
    const messages = result.groups[0].findings.map((finding: { locator: string; advice: string }) => finding.locator + " · " + finding.advice);
    if (result.coverage.beyond_limit) messages.push("Only the first 1,000 matches per check were reviewed.");
    if (result.unsupportedContrast) messages.push("Some colors require manual contrast review.");
    setIssues(messages.length ? messages : ["No automatic findings. Check keyboard navigation and reading order on the public page."]);
  }
  return <section className="studio-preview">
    <button type="button" className="button" onClick={audit}>Check accessibility</button>
    <div role="status">{issues.map((issue,index) => <p key={index}>{issue}</p>)}</div>
    {warning && <p role="alert">{warning}</p>}
    <div ref={root}><h1>{title}</h1>
      {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <MarkdownContent markdown={body} />}
    </div>
  </section>;
}
