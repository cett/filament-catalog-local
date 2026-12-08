import type { ReactNode } from "react";

// A form field: a label and a control slot. No hooks and no useId: the caller passes every id, so the element ids that the
// tests, the e2e suite and `aria-describedby` rely on stay exactly what the caller writes.
//
// Two layouts, chosen by `htmlFor`:
//   - without it, the WRAPPING layout: `<label [className]><span class="label" [title]>label</span>{children}</label>`;
//     `children` is the control (and, where a site has one, the hint element that follows it inside the label)
//   - with it, the LINKED layout: `<div [className]><label for class="label">label (unit)</label>{children}<p id>hint</p></div>`
//     for a control that carries its own `id` and an `aria-describedby` that points at `hintId`
//
// Documented exceptions (they stay hand-built, a prop for each would exist for that one site only):
//   - profile-form FieldInput: the label sits inside a `div.label` next to the origin picker, the unit span has another
//     class and the hint another size
//   - a search box labelled by a `sr-only` span, and the checkbox labels (a flex row, not a label above a control)

interface FieldBase {
  label: ReactNode;
  /** Goes on the outermost element: the `<label>` (wrapping layout) or the `<div>` (linked layout). */
  className?: string;
  children: ReactNode;
}

interface WrappingField extends FieldBase {
  htmlFor?: undefined;
  /** The `title` of the label text (a tooltip). */
  labelTitle?: string;
  unit?: undefined;
  hint?: undefined;
  hintId?: undefined;
}

interface LinkedField extends FieldBase {
  /** The `id` of the control inside `children`. */
  htmlFor: string;
  /** Rendered after the label text as ` (unit)`; nothing for an empty or missing unit. */
  unit?: string;
  /** The help text under the control; nothing for an empty or missing one. */
  hint?: ReactNode;
  /** The `id` of the hint element: the control's `aria-describedby` points at it. */
  hintId?: string;
  labelTitle?: undefined;
}

export type FieldProps = WrappingField | LinkedField;

export function Field(props: FieldProps) {
  if (props.htmlFor === undefined) {
    const { label, className, labelTitle, children } = props;
    return (
      <label className={className}>
        <span className="label" title={labelTitle}>
          {label}
        </span>
        {children}
      </label>
    );
  }
  const { label, className, htmlFor, unit, hint, hintId, children } = props;
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
        {unit ? <span className="text-faint"> ({unit})</span> : null}
      </label>
      {children}
      {hint ? (
        <p id={hintId} className="mt-1 text-xs leading-relaxed text-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
