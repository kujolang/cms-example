import { analyticsGroups, analyticsWorkspace, type AnalyticsGroup, type AnalyticsReport } from "../../../lib/operator-workspaces";
import { OperatorWorkspace } from "../OperatorWorkspace";

const labels: Record<AnalyticsGroup, string> = { day: "Day", event: "Event", path: "Page path", campaign: "Campaign", referrer: "Referrer" };
const number = new Intl.NumberFormat("en");

export default function AnalyticsView({ status, report, query }: {
  status: number; report?: AnalyticsReport; query: URLSearchParams;
}) {
  const offset = Number(query.get("offset") || 0);
  const limit = Number(query.get("limit") || 25);
  const view = analyticsWorkspace.path;
  function pageLink(position: number) {
    const next = new URLSearchParams(query);
    if (report) {
      next.set("from", report.from);
      next.set("to", report.to);
    }
    next.set("offset", String(position));
    return `${view}?${next}`;
  }
  return <OperatorWorkspace status={status} title={analyticsWorkspace.title} plugin={analyticsWorkspace.plugin}>
    {(status === 200 || status === 400) && <form action={view} className="extension-filters">
      <label>From (UTC)<input type="date" name="from" defaultValue={query.get("from") || report?.from || ""} /></label>
      <label>Through (UTC)<input type="date" name="to" defaultValue={query.get("to") || report?.to || ""} /></label>
      <label>Group by<select name="group" defaultValue={query.get("group") || "day"}>
        {analyticsGroups.map(group => <option key={group} value={group}>{labels[group]}</option>)}
      </select></label>
      <label>Event filter<input name="event" defaultValue={query.get("event")?.slice(0, 40) || ""} maxLength={40} /></label>
      <label>Campaign filter<input name="campaign" defaultValue={query.get("campaign")?.slice(0, 40) || ""} maxLength={40} /></label>
      <label>Page path<input name="path" placeholder="/contact" maxLength={200} defaultValue={query.get("path") || ""} /></label>
      <label>Referring domain<input name="referrer" placeholder="example.org" maxLength={100} defaultValue={query.get("referrer") || ""} /></label>
      <label><input type="checkbox" name="fill_days" value="true" defaultChecked={query.get("fill_days") === "true"} /> Include empty dates (Day grouping only)</label>
      <button className="button" type="submit">Run report</button>
      <a href={view}>Clear filters</a>
    </form>}
    {report && <>
      <p><strong>{number.format(report.total)}</strong> recorded events from {report.from} through {report.to} (UTC)</p>
      {report.available_from && report.from < report.available_from &&
        <p role="status">Retained data starts on {report.available_from} (UTC).</p>}
      {report.available_from && <p>Earliest retained date · {report.available_from} UTC</p>}
      {report.total === 0 && <p>Check collection settings, consent and filters before interpreting zero events as zero traffic.</p>}
      <div className="activity-records" role="region" aria-label="Analytics breakdown">
        <table><caption>Recorded events by {labels[report.group].toLowerCase()}</caption>
          <thead><tr><th scope="col">{labels[report.group]}</th><th scope="col">Events</th></tr></thead>
          <tbody>{report.rows.length === 0 ? <tr><td colSpan={2}>No matching events on this page.</td></tr> :
            report.rows.map(row => <tr key={row.value}><th scope="row">{row.value || "Unattributed"}</th>
              <td>{number.format(row.count)}</td></tr>)}</tbody>
        </table>
      </div>
      {(offset > 0 || report.next_offset !== undefined) && <nav aria-label="Analytics pages" className="operator-pagination">
        {offset > 0 && <a href={pageLink(Math.max(0, offset - limit))}>Previous page</a>}
        {report.next_offset !== undefined && <a href={pageLink(report.next_offset)}>Next page</a>}
      </nav>}
    </>}
  </OperatorWorkspace>;
}
