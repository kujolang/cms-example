import { memo, useRef, useState } from "react";
import { auditDocument } from "../../lib/document-audit.mjs";
import { composition } from "../../lib/page-composition.mjs";
import { renderDocument } from "../../lib/content-blocks.mjs";
import MarkdownContent from "../MarkdownContent";

type Preview = { title: string; body: string; metadata?: string };
type Issue = { message: string; target?: HTMLElement };

export default function ContentPreview(props: Preview) {
  return <CheckedPreview key={JSON.stringify([props.title, props.body, props.metadata])} {...props} />;
}

const DocumentBody = memo(function DocumentBody({ title, body, html }: Preview & { html: string }) {
  return <><h1>{title}</h1>
    {html ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <MarkdownContent markdown={body} />}
  </>;
});

function CheckedPreview({ title, body, metadata }: Preview) {
  const root = useRef<HTMLDivElement>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  function locate(target?: HTMLElement) {
    if (!target || !root.current?.contains(target)) return;
    const temporary = !target.hasAttribute("tabindex") && target.tabIndex < 0;
    if (temporary) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
    if (temporary) {
      const restore = () => target.removeAttribute("tabindex");
      if (document.activeElement === target) target.addEventListener("blur", restore, { once: true });
      else restore();
    }
  }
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
    const targets: HTMLElement[] = [];
    const labels = new Map<string, Element>();
    for (const child of node.querySelectorAll("[id]")) if (!labels.has(child.id)) labels.set(child.id, child);
    const result = auditDocument({
      URL: window.location.href,
      querySelectorAll: (selector: string) => node.querySelectorAll(selector),
      getElementById: (id: string) => labels.get(id),
    }, {
      styleOf: (element: Element) => window.getComputedStyle(element),
      onFinding: (element: HTMLElement) => targets.push(element),
    });
    const messages: Issue[] = result.groups[0].findings.map((finding: { locator: string; advice: string; ratio?: number; threshold?: number }, index: number) => ({
      target: targets[index],
      message: finding.locator + " · " + finding.advice + (finding.ratio !== undefined ? ` Measured ${finding.ratio}:1, target ${finding.threshold}:1.` : ""),
    }));
    if (result.coverage.beyond_limit) messages.push({ message: "Only the first 1,000 matches per check were reviewed." });
    if (result.unsupportedContrast) messages.push({ message: "Some colors require manual contrast review." });
    setIssues(messages.length ? messages : [{ message: "No automatic findings. Check keyboard navigation and reading order on the public page." }]);
  }
  return <section className="studio-preview">
    <button type="button" className="button" onClick={audit}>Check accessibility</button>
    <div role="status">{issues.map(({message, target}, index) => <p key={index}>{message} {target &&
      <button type="button" className="button" aria-label={`Show in preview, finding ${index + 1}`} onClick={() => locate(target)}>Show in preview</button>}</p>)}</div>
    {warning && <p role="alert">{warning}</p>}
    <div ref={root} className="preview-document"><DocumentBody title={title} html={html} body={body} /></div>
  </section>;
}
