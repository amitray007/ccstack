import { useRef } from "react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";

export function AppearanceReviewModal<Operation>({ preview, busy, error, onBack, onApply }: {
  preview: SettingsMutationPreview<Operation>;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onApply: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus({ open: true, dialogRef, onClose: onBack, canClose: !busy });
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onBack(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true"
      className="flex max-h-[min(800px,calc(100vh-32px))] w-[min(760px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <SettingsReview preview={preview} busy={busy} error={error} onBack={onBack} onApply={onApply} />
    </div>
  </div>;
}
