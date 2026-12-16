import { studioDate } from "../../../lib/studio-date";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { activityFilters, activityQuery, readActivity } from "../../../lib/activity-workspace";

export const metadata: Metadata = { title: "Activity Log — CMS Studio" };
export const dynamic = "force-dynamic";

export default async function ActivityPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const input = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") input.set(key, value);
  }
  const request = new Request("https://studio.internal/cms/activity", { headers: await headers() });
  const result = await readActivity(request, input);
  if (result.status === 401) redirect("/cms/login?returnTo=%2Fcms%2Factivity");
  const filters = activityQuery(input);
  filters.delete("before");
  const loaded = result.status === 200 ? result : null;
  const next = new URLSearchParams(filters);
  if (loaded?.next_before) next.set("before", String(loaded.next_before));
  return <main className="extensions-workspace activity-workspace">
    <p><a href="/cms">Back to Studio</a></p>
    <h1>Activity Log</h1>
    {!loaded ? <p role="status">{result.status === 403 ? "Your account cannot read CMS activity." :
      result.status === 404 ? "Activate Activity Log to review its records." :
      result.status === 400 ? "Check the activity filters." : "The activity service is unavailable."}</p> : <>
      <form className="extension-filters" action="/cms/activity">{activityFilters.map(([key, label]) =>
        <label key={key}>{label}<input name={key} defaultValue={filters.get(key) ?? ""} maxLength={96} /></label>)}
        <button className="button" type="submit">Filter</button>
      </form>
      {loaded.canExport && <p><a className="button button-secondary" href={`/api/cms/activity/export?${filters}`}>Export activity JSON</a></p>}
      <div className="activity-records" role="region" aria-label="Activity records"><table>
        <caption>CMS audit events</caption>
        <thead><tr>{["Time", "Action", "Actor", "Type", "Target", "Status"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{loaded.records.length === 0 ? <tr><td colSpan={6}>No matching activity.</td></tr> :
          loaded.records.map(record => <tr key={record.id}>
            <td>{studioDate(record.time, true)}</td><td>{record.action}</td><td>{record.actor}</td>
            <td>{record.target_type}</td><td>{record.target_id}</td><td>{record.status}</td>
          </tr>)}</tbody>
      </table></div>
      {loaded.next_before && <p><a href={`/cms/activity?${next}`}>Older activity</a></p>}
    </>}
  </main>;
}
