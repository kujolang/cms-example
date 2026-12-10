import { formsWorkspace, type FormsReport } from "../../../lib/operator-workspaces";
import { OperatorWorkspace } from "../OperatorWorkspace";

const number = new Intl.NumberFormat("en");
const columns = ["Form", "Revision", "Status", "Submissions", "Pending review", "Failed notifications"];

export default function FormsView({ status, overview }: { status: number; overview?: FormsReport }) {
  return <OperatorWorkspace status={status} title={formsWorkspace.title} plugin={formsWorkspace.plugin}>
    {overview?.items.length === 100 && <p role="status">This report shows up to 100 forms.</p>}
    {overview && (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The named scrolling region needs keyboard access.
      <div className="activity-records" role="region" aria-label="Forms overview" tabIndex={0}>
        <table><caption>Form status and moderation workload</caption>
          <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{overview.items.length === 0 ? <tr><td colSpan={columns.length}>No forms configured.</td></tr> :
            overview.items.map(form => <tr key={form.key}>
              <th scope="row">{form.key}</th><td>{form.revision}</td><td>{form.published ? "Published" : "Draft"}</td>
              <td>{number.format(form.submissions)}</td><td>{number.format(form.pending)}</td>
              <td>{number.format(form.notification_failures)}</td>
            </tr>)}</tbody>
        </table>
      </div>
    )}
  </OperatorWorkspace>;
}
