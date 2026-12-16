"use client";

import { useSyncExternalStore } from "react";
import { IconBrandBluesky, IconBrandFacebook, IconBrandLinkedin, IconBrandPinterest, IconBrandReddit, IconBrandWhatsapp, IconBrandX, IconMail, IconSend } from "@tabler/icons-react";

const icons = { x: IconBrandX, linkedin: IconBrandLinkedin, facebook: IconBrandFacebook, bluesky: IconBrandBluesky, reddit: IconBrandReddit, whatsapp: IconBrandWhatsapp, email: IconMail, pinterest: IconBrandPinterest };
const subscribeToLocation = () => () => {};

export function ShareLinks({ title, networks, accounts = {} }: { title: string; networks: string[]; accounts?: Record<string, string> }) {
  const url = useSyncExternalStore(subscribeToLocation, () => window.location.origin + window.location.pathname, () => "");
  const xAccount = (accounts.x ?? "").replace(/^@+/, "");
  const blueskyAccount = (accounts.bluesky ?? "").replace(/^@+/, "");
  const pinterestAccount = (accounts.pinterest ?? "").replace(/^@+/, "");
  const links: Record<string, string> = {
    x: `https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}${xAccount ? `&via=${encodeURIComponent(xAccount)}` : ""}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    bluesky: `https://bsky.app/intent/compose?text=${encodeURIComponent(`${title} ${url}${blueskyAccount ? ` via @${blueskyAccount}` : ""}`)}`,
    reddit: `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`,
    email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`,
    pinterest: `https://www.pinterest.com/pin/create/button/?url=${encodeURIComponent(url)}&description=${encodeURIComponent(`${title}${pinterestAccount ? ` via @${pinterestAccount}` : ""}`)}`,
  };
  return <aside className="share-links" aria-label="Share this article"><p>Share this article</p><div>{networks.map((network) => { const Icon = icons[network as keyof typeof icons]; return Icon ? <a href={links[network]} target={network === "email" ? undefined : "_blank"} rel="noreferrer" aria-label={`Share via ${network}`} key={network}><Icon size={20} stroke={1.7} /></a> : null; })}</div></aside>;
}

export function NewsletterBox({ href }: { href: string }) {
  return <aside className="newsletter-box">
    <div><p className="eyebrow">Field Notes, occasionally</p><h2>Useful ideas, delivered without the noise.</h2>
      <p>{href ? "Subscribe and confirm your address by email." : "Email signup is currently unavailable."}</p></div>
    {href && <a className="button" href={href} rel="noreferrer"><IconSend size={18} /> Subscribe</a>}
  </aside>;
}
