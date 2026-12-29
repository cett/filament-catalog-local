import type { TFn } from "@/i18n/core";
import type { LabelUrlWarning } from "@/lib/label-base-url";

/** The same lines on the settings card and on the label page. Pure markup with the translator passed in. */
export function LabelUrlWarnings({ t, warnings }: { t: TFn; warnings: readonly LabelUrlWarning[] }) {
  return warnings.map((w) => (
    <p key={w} role="status" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
      {t(`labels.warning.${w}`)}
    </p>
  ));
}
