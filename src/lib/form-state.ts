// The one state shape every form-state Server Action returns (used with useActionState).
// No server import on purpose: client forms import this type directly.
export interface FormState {
  errors: string[];
  /** On failure, the submitted raw values, so the form does not empty itself. */
  values?: Record<string, string>;
  /** Only the equipment actions set it (true on a successful save). */
  ok?: boolean;
}

/** What the drying from a place answers with: on success what to say. */
export interface DryFormState extends FormState {
  done?: string;
}
