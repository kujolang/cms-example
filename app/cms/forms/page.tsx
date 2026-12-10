import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { formsWorkspace, readForms } from "../../../lib/operator-workspaces";
import FormsView from "./FormsView";

export const metadata: Metadata = { title: "Forms Builder — CMS Studio" };
export const dynamic = "force-dynamic";

export default async function FormsPage() {
  const request = new Request("https://studio.internal" + formsWorkspace.path, { headers: await headers() });
  const result = await readForms(request);
  if (result.status === 401) redirect("/cms/login?returnTo=%2Fcms%2Fforms");
  return <FormsView status={result.status} overview={result.status === 200 ? result.data : undefined} />;
}
