import { useState } from "react";
import Link from "next/link";
import type { studioAudit } from "../../lib/studio-audit";

type Report = Awaited<ReturnType<typeof studioAudit>>;

export default function SeoAudit() {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(offset: number) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cms?resource=seo-audit&offset=" + offset, {cache:"no-store"});
      const result = await response.json() as {data?: Report};
      if (!response.ok || !result.data) throw new Error();
      setReport(result.data);
    } catch {
      setError("Audit incomplete. Check your connection and permissions, then try again.");
    } finally { setBusy(false); }
  }
  return <details className="model-designer">
    <summary>Audit published copy and internal links</summary>
    <p>Compare up to 100 articles and 100 pages per batch. Drafts and noindex entries are excluded.
      Checks use the first 16,000 characters of source text and 50 links per entry. Menus and live destinations are not checked.</p>
    <button className="button" disabled={busy} onClick={() => void run(0)}>Run from start</button>
    <p role="status">{busy ? "Checking published entries…" : error}</p>
    {report && !error && !busy && <>
      <p>{report.audited} entries checked in batch {report.offset / 100 + 1}. {report.truncated && "Comparisons apply to this batch only."}
        {report.changed && " Inventory changed during the scan. Run again."}
        {report.link_sources_truncated > 0 && " Some source text or link lists were shortened."}</p>
      {report.pages.map(page => <details key={page.path}>
        <summary>{page.title} · {page.recommendations.length} recommendations</summary>
        {page.id && <Link href={"/cms/content/" + page.id} prefetch={false}>Edit this entry</Link>}
        {page.recommendations.map(item => <p key={item.code}>{item.advice}</p>)}
        {page.suggestions.length > 0 && <p>Related content to link to</p>}
        {page.suggestions.map(item => <p key={item.path}><a href={item.path}>{item.title}</a></p>)}
        {page.unchecked_links.length > 0 && <p>Links outside this batch to check manually, up to five</p>}
        {page.unchecked_links.map(path => <p key={path}>{path}</p>)}
      </details>)}
      {report.offset > 0 && <button className="button" onClick={() => void run(report.offset - 100)}>Previous batch</button>}
      {report.next !== null && <button className="button" onClick={() => void run(report.next ?? 0)}>Next batch</button>}
    </>}
  </details>;
}
