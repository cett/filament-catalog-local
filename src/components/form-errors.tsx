// The error block of the form-state forms (profile, purchase, printer, dryer). No hooks and no translator: the caller
// passes the heading already translated, so it works inside the client forms. Without a `title` it is the bare list
// (the purchase form has no heading, and its list has no top margin); with one, the heading and the `mt-1` list.
// `key={e}` is kept on purpose: it is what the three blocks did before they were merged.
export function FormErrors({ errors, title }: { errors: readonly string[]; title?: string }) {
  if (errors.length === 0) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
      {title !== undefined && <p className="font-medium">{title}</p>}
      <ul className={title !== undefined ? "mt-1 list-inside list-disc" : "list-inside list-disc"}>
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}
