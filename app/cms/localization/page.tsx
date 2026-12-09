import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { localizationWorkspacePath, readLocalization } from "../../../lib/localization-workspace";
import TranslationView from "./TranslationView";

export const metadata: Metadata = { title: "Translation Status — CMS Studio" };
export const dynamic = "force-dynamic";

export default async function LocalizationPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const input = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") input.append(key, value);
    else if (value) for (const item of value) input.append(key, item);
  }
  const request = new Request("https://studio.internal" + localizationWorkspacePath, { headers: await headers() });
  const result = await readLocalization(request, input);
  if (result.status === 401) redirect("/cms/login?returnTo=%2Fcms%2Flocalization");
  return <TranslationView result={result} type={input.get("type")} group={input.get("group")} />;
}
