import type { ComponentPropsWithoutRef, ReactNode } from "react";

export interface SelectOption {
  value: string;
  label: ReactNode;
}

type SelectProps = Omit<ComponentPropsWithoutRef<"select">, "children"> & {
  options: readonly SelectOption[];
  /** The leading `<option value="">`; no such option when it is missing. */
  placeholder?: ReactNode;
};

/**
 * A `<select>` with its option list. Every other prop is the caller's own and goes through as it is (`value`,
 * `defaultValue`, `onChange`, `id`, `aria-*`, `disabled`, `required`...), in the caller's order: the order of the
 * attributes in the rendered markup is the order the caller wrote them, so a converted site keeps its markup byte for byte.
 * `className` defaults to `input`; a caller that passes one keeps its own position in that order.
 */
export function Select({ options, placeholder, ...rest }: SelectProps) {
  return (
    <select {...rest} className={rest.className ?? "input"}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
