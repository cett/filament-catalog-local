// The result of a print as an icon: a tick for a successful print, a cross for a failed one. The shape and the label carry the
// meaning, not the colour alone. The caller passes the translated label, so the component works in server and client code.
export function StatusIcon({ ok, label }: { ok: boolean; label: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 16 16"
      className={`inline-block h-4 w-4 align-middle ${ok ? "text-ok" : "text-danger"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{label}</title>
      {ok ? <path d="M3 8.5l3 3 7-7" /> : <path d="M4 4l8 8M12 4l-8 8" />}
    </svg>
  );
}
