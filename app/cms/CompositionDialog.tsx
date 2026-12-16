"use client";

import { useRef, useState } from "react";
import { applyComposition, composition } from "../../lib/page-composition.mjs";

type Editor = Window & {
  openComposition?: (value: { title: string; document: unknown; layout: string; apply: (value: unknown, layout: string) => void }) => void;
  hasUnappliedChanges?: () => boolean;
};

export default function CompositionDialog({ title, metadata, onApply }: {
  title: string; metadata: string; onApply: (metadata: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const close = () => {
    const editor = frame.current?.contentWindow as Editor | null;
    if (editor?.hasUnappliedChanges?.() && !window.confirm("Discard unapplied block edits?")) return;
    dialog.current?.close();
    setOpen(false);
  };
  return <div className="composition-launch">
    <button type="button" className="button" onClick={() => {
      try {
        composition(JSON.parse(metadata || "{}"));
        setNotice("");
        setOpen(true);
        dialog.current?.showModal();
      } catch { setNotice("Cannot open this design. Check the stored metadata or restore a revision. No changes were made."); }
    }}>Open Page Builder</button>
    <span role="status">{notice || "Use Markdown as the fallback for themes without blocks."}</span>
    <dialog ref={dialog} aria-label="Page Builder" onCancel={event => { event.preventDefault(); close(); }}>
      <button className="button" type="button" onClick={close}>Return to Studio</button>
      {open && <iframe ref={frame} title="Visual page editor" src="/builder/index.html" onLoad={() => {
        const editor = frame.current?.contentWindow as Editor | null;
        if (!editor?.openComposition) { close(); setNotice("Editor unavailable. Your page is unchanged."); return; }
        const meta = JSON.parse(metadata || "{}");
        editor.openComposition({ ...composition(meta), title: title || "Untitled page", apply(document, layout) {
          onApply(JSON.stringify(applyComposition(meta, structuredClone(document), layout), null, 2));
          setNotice("Design applied. Save this page to keep your changes.");
        } });
      }} />}
    </dialog>
  </div>;
}
