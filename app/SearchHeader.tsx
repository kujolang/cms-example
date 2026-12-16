"use client";
/* eslint-disable @next/next/no-html-link-for-pages */

import { useEffect, useRef, useState } from "react";
import { IconArrowRight, IconSearch, IconX } from "@tabler/icons-react";

export type SearchItem = { id: string; title: string; excerpt: string; href: string; type: string };

export default function SearchHeader() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [matches, setMatches] = useState<{ query: string; items: SearchItem[]; error?: boolean } | null>(null);
  const current = matches?.query === query ? matches : null;
  const results = current?.items ?? [];
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/search?" + new URLSearchParams({ q: query }), { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { results: SearchItem[] };
        if (!controller.signal.aborted) setMatches({ query, items: data.results });
      } catch {
        if (!controller.signal.aborted) setMatches({ query, items: [], error: true });
      }
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, query]);
  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return <>
    <header className="site-header">
      <a className="wordmark" href="/">KUJO / FIELD NOTES</a>
      <nav aria-label="Primary navigation">
        <a href="/articles">Articles</a>
        <a href="/pages/principles">Principles</a>
        <a href="/pages/about">About</a>
        <a className="button button-small" href="/cms">CMS console</a>
        <button className="header-search-button" type="button" aria-label="Search Field Notes" onClick={() => { setMatches(null); setOpen(true); }}><IconSearch size={20} stroke={1.8} /></button>
      </nav>
    </header>
    <div className={`search-drawer ${open ? "open" : ""}`} aria-hidden={!open}>
      <button className="search-scrim" type="button" aria-label="Close search" onClick={() => setOpen(false)} />
      <section className="search-panel" role="dialog" aria-modal="true" aria-label="Search Field Notes">
        <div className="search-panel-head"><span>Search Field Notes</span><button type="button" aria-label="Close search" onClick={() => setOpen(false)}><IconX size={22} /></button></div>
        <label className="site-search-field"><IconSearch size={22} /><input ref={inputRef} maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search articles and pages…" /></label>
        <div className="search-results" aria-live="polite">
          <p>{!current ? "Searching…" : current.error ? "Search is unavailable. Try again." : query ? `${results.length} results` : "Recent content"}</p>
          {results.map((item) => <a href={item.href} key={item.id}><span><small>{item.type}</small><b>{item.title}</b><em>{item.excerpt}</em></span><IconArrowRight size={19} /></a>)}
          {current && !current.error && results.length === 0 && <div className="search-empty">No content matches “{query}”.</div>}
        </div>
      </section>
    </div>
  </>;
}
