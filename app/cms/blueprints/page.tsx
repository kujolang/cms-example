import type { Metadata } from "next";
import CmsStudio from "../CmsStudio";
import { requireCmsStudioPage } from "../../../lib/cms-page-auth";

export const metadata: Metadata = { title: "Blueprints — CMS Studio", description: "Preview and apply a trusted website blueprint." };
export const dynamic = "force-dynamic";

export default async function BlueprintsPage() {
  const studio = await requireCmsStudioPage("/cms/blueprints", "blueprints", "manage_extensions");
  return <CmsStudio view="blueprints" initialStudio={studio} />;
}
