import { Braces, WrapText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { HighlightMode } from "../../lib/highlight";
import { CodeEditor } from "../skills/CodeEditor";

export function RawConfigModal({ open, title, description, initialValue, mode = "javascript", saveLabel = "Review changes", onClose, onReview }: {
  open: boolean;
  title: string;
  description: string;
  initialValue: string;
  mode?: HighlightMode;
  saveLabel?: string;
  onClose: () => void;
  onReview: (content: string) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(initialValue);
  const [wrap, setWrap] = useState(true);
  useEffect(() => { if (open) setDraft(initialValue); }, [initialValue, open]);
  useModalFocus({ open, dialogRef, onClose });
  if (!open) return null;
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="raw-config-title"
      className="flex h-[min(720px,calc(100vh-32px))] w-[min(820px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex min-h-14 items-center gap-3 border-b border-border-subtle px-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Braces size={15} /></span>
        <div className="min-w-0 flex-1"><h2 id="raw-config-title" className="truncate text-title font-semibold text-text">{title}</h2>
          <p className="mt-0.5 truncate text-[11px] text-text-faint">{description}</p></div>
        <button type="button" onClick={() => setWrap((value) => !value)} title={wrap ? "Disable text wrapping" : "Enable text wrapping"}
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><WrapText size={14} /></button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden bg-bg-app">
        <CodeEditor value={draft} onChange={setDraft} mode={mode} wrapLines={wrap} autoFocus aria-label={`${title} editor`} />
      </div>
      <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-4 py-3">
        <button type="button" onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97]">Cancel</button>
        <button type="button" disabled={draft === initialValue} onClick={() => onReview(draft)}
          className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50">{saveLabel}</button>
      </div>
    </div>
  </div>;
}
