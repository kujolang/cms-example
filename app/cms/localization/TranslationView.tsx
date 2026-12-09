import { localizationWorkspacePath, type readLocalization } from "../../../lib/localization-workspace";

const labels = {
  approved: "Approved", draft: "Draft", in_review: "In review", published: "Published", unavailable: "Unavailable",
};

export default function TranslationView({ result, type, group }: {
  result: Awaited<ReturnType<typeof readLocalization>>;
  type: string | null;
  group: string | null;
}) {
  const rows = result.status === 200 ? result.rows : null;
  return <main className="extensions-workspace activity-workspace">
    <p><a href="/cms">Back to Studio</a></p>
    <h1>Translation Status</h1>
    <p>Look up the editorial status of each locale in a translation group.</p>
    {result.status === 403 ? <p role="status">Your account needs CMS editing and publishing permission.</p> :
      result.status === 503 ? <p role="status">The configured Localization service is unavailable.</p> : <>
        <form className="extension-filters" action={localizationWorkspacePath}>
          <label>Content type key<input name="type" required defaultValue={type?.slice(0, 80) ?? "article"} maxLength={80} /></label>
          <label>Translation group<input name="group" required defaultValue={group?.slice(0, 80) ?? ""} maxLength={80} /></label>
          <button className="button" type="submit">Check translations</button>
        </form>
        {result.status === 400 && <p role="status">Use content type and group keys with lowercase letters, numbers, underscores or hyphens.</p>}
        {result.status === 404 && <p role="status">Activate Localization with editorial status support and select an existing translation group.</p>}
        {rows && <div className="activity-records" role="region" aria-label="Translation statuses">
          <table>
            <caption>{type} · {group}</caption>
            <thead><tr><th scope="col">Locale</th><th scope="col">Editorial status</th></tr></thead>
            <tbody>{rows.map(({ locale, state }) => <tr key={locale}><th scope="row">{locale}</th><td>{labels[state]}</td></tr>)}</tbody>
          </table>
        </div>}
      </>}
  </main>;
}
