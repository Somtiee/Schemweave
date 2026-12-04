/**
 * A control for a capability that is not implemented (cloud sync, sign-in, sharing).
 * It has no click handler and belongs to no form, so activating it sends no request
 * and changes no stored data.
 */
export function NotAvailableControl({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm">{label}</span>
      <button
        type="button"
        aria-disabled="true"
        data-testid="not-available-control"
        className="min-h-10 cursor-not-allowed rounded-md border border-border px-3 text-sm text-muted"
      >
        Not available
      </button>
    </div>
  );
}
