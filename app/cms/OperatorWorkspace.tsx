import type { ReactNode } from "react";

export function OperatorWorkspace({ title, plugin, status, children }: {
  title: string; plugin: string; status: number; children: ReactNode;
}) {
  const message = status === 403 ? "Your account cannot view this report."
    : status === 404 ? `Install and activate a version of ${title} that provides this report.`
    : status === 400 ? "Check the selected filters. Choose up to 90 UTC days."
    : "The report is unavailable. Check the plugin’s service configuration and try again.";
  return <main className="extensions-workspace activity-workspace operator-workspace">
    <header>
      <p><a href="/cms">Back to Studio</a></p>
      <h1>{title}</h1>
      {status !== 403 && <p><a href={`/cms/plugins#plugin-settings-${plugin}`}>Plugin settings</a></p>}
    </header>
    {status !== 200 && <p role="status">{message}</p>}
    {children}
  </main>;
}
