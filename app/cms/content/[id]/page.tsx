import type { Metadata } from "next";
import { cmsStudioRequest, type Entry } from "../../../../lib/cms-studio-data";
import { notFound } from "next/navigation";
import { CmsResponseError } from "../../../../lib/cms-server-client";
import CmsStudio from "../../CmsStudio";
import { requireCmsStudioPage } from "../../../../lib/cms-page-auth";

export const metadata: Metadata = {
  title: "Edit content — CMS Studio",
  description: "Edit content, publishing, taxonomy, SEO, and sharing settings.",
};

export const dynamic = "force-dynamic";

export default async function EditContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const studio = await requireCmsStudioPage(`/cms/content/${id}`, "edit");
  if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) notFound();
  if (!studio.entries.some(item => item.id === Number(id))) {
    try {
      const entry = await cmsStudioRequest<Entry>("/v1/entries/" + id);
      studio.entries = [entry, ...studio.entries];
    } catch (error) {
      if (error instanceof CmsResponseError && error.status === 404) notFound();
      throw error;
    }
  }
  return <CmsStudio view="edit" entryId={Number(id)} initialStudio={studio} />;
}
