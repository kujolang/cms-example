/* eslint-disable @next/next/no-html-link-for-pages, @next/next/no-img-element */
import { newsletterLink, structuredEntry } from "../../../lib/publication.mjs";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { formatCmsDate, getArticle, getEntryMeta, getEntrySeo } from "../../../lib/cms";
import { getSocialSharingSettings } from "../../../lib/cms-user-store";
import { NewsletterBox, ShareLinks } from "../../ArticleExtras";
import MarkdownContent from "../../MarkdownContent";
import SiteFooter from "../../SiteFooter";
import SiteHeader from "../../SiteHeader";

type ArticlePageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) return { title: "Article not found" };

  const seo = getEntrySeo(article);
  return {
    robots: seo.robots,
    title: seo.title,
    description: seo.description,
    alternates: seo.canonicalUrl ? { canonical: seo.canonicalUrl } : undefined,
    openGraph: { title: seo.socialTitle, description: seo.socialDescription, type: "article", images: seo.image ? [seo.image] : [] },
    twitter: { card: "summary_large_image", title: seo.socialTitle, description: seo.socialDescription, images: seo.image ? [seo.image] : [] },
  };
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (article && article.slug !== (await params).slug && /^[a-z0-9][a-z0-9_-]*$/.test(article.slug)) {
    redirect("/articles/" + article.slug);
  }

  if (!article) {
    return (
      <main className="narrow-page">
        <a className="back-link" href="/">← Field Notes</a>
        <h1>Article not found.</h1>
      </main>
    );
  }

  const meta = getEntryMeta(article);
  const structured = structuredEntry(article, getEntrySeo(article));
  const coverImage = typeof meta.cover_image === "string" && meta.cover_image ? meta.cover_image : "/images/clarity-context-control.webp";
  const sharing = await getSocialSharingSettings().catch(() => ({ networks: ["x", "linkedin", "facebook", "bluesky", "reddit", "whatsapp", "email", "pinterest"], content_types: ["article"], accounts: {} }));

  return (
    <main>
      <SiteHeader />
      {structured && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structured }} />}
      <article className="article-detail">
        <a className="back-link" href="/articles">← All articles</a>
        {article.terms?.[0]?.name && <p className="eyebrow">{article.terms[0].name}</p>}
        <h1>{article.title}</h1>
        <div className="article-byline">
          <span>By {article.author_id}</span>
          <time>{formatCmsDate(article.published_at)}</time>
        </div>
        <img className="detail-image" src={coverImage} width="1672" height="941" fetchPriority="high" decoding="async" alt={typeof meta.cover_alt === "string" ? meta.cover_alt : ""} />
        <p className="article-deck">{article.excerpt}</p>
        <MarkdownContent markdown={article.body} />
        {sharing.content_types.includes("article") && <ShareLinks title={article.title} networks={sharing.networks} accounts={sharing.accounts} />}
        <NewsletterBox href={newsletterLink(process.env.CMS_NEWSLETTER_SIGNUP_URL)} />
      </article>
      <SiteFooter />
    </main>
  );
}
