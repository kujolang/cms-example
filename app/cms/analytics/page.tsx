import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { analyticsWorkspace, readAnalytics } from "../../../lib/operator-workspaces";
import AnalyticsView from "./AnalyticsView";

export const metadata: Metadata = { title: "Analytics — CMS Studio" };
export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.append(name, value);
    else if (value) for (const item of value) query.append(name, item);
  }
  const request = new Request("https://studio.internal" + analyticsWorkspace.path, { headers: await headers() });
  const result = await readAnalytics(request, query);
  if (result.status === 401) redirect("/cms/login?returnTo=%2Fcms%2Fanalytics");
  return <AnalyticsView status={result.status} report={result.status === 200 ? result.data : undefined} query={query} />;
}
