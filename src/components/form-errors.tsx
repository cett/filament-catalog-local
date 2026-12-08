// The error block of the form-state forms (profile, purchase, printer, dryer). No hooks and no translator: the caller
// passes the heading already translated, so it works inside the client forms. Without a `title` it is the bare list
// (the purchase form has no heading, and its list has no top margin); with one, the heading and the `mt-1` list.
// `key={e}` is kept on purpose: it is what the three blocks did before they were merged.
//
// Why there is no shared ActionForm (the `useActionState` + `<form action>` + this block) around the equipment, profile
// and purchase forms: it was measured and rejected. The three differ in the action and the initial state, the form
// class, `aria-busy` (equipment only), a remount `key` derived from the state (profile only), what comes before this
// block (an `<h2>`, hidden inputs), its title (none for purchase), what comes after it, and the whole submit area. A
// component that reproduces them needs about six props, two of them (the key derivation, a slot before the errors) not
// real concepts, and a render prop for the body, to save about three lines per form. The three stay as they are.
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
