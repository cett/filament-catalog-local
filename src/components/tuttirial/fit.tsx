import { useT } from "@/i18n/client";
import type { Fit, FitResult } from "@/lib/fit";

const FIT_CLS: Record<Fit, string> = { ideal: "badge-ok", ok: "badge-teal", limit: "badge-warn", no: "badge-danger" };
const FIT_DOT: Record<Fit, string> = { ideal: "bg-ok", ok: "bg-teal", limit: "bg-warn", no: "bg-danger" };

export function FitBadge({ fit }: { fit: Fit | null }) {
  const t = useT();
  return fit ? <span className={`badge shrink-0 ${FIT_CLS[fit]}`}>{t(`fit.label.${fit}`)}</span> : null;
}

/** „Miért?” – a számított illeszkedés indokai (src/lib/fit.ts). Felszerelés nélkül felszólítás a megadására. */
export function FitWhy({ fit }: { fit: FitResult }) {
  const t = useT();
  if (fit.reasons.length === 0 && fit.fit === null)
    return (
      <p className="rounded-xl border border-dashed border-line-strong p-3.5 text-sm leading-relaxed text-muted">
        {t("tut.fit.noPrinter")}
      </p>
    );
  if (fit.reasons.length === 0) return null;
  return (
    <div className="rounded-xl border border-line bg-bg/40 p-3.5">
      <h5 className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
        {t("fit.why")} <FitBadge fit={fit.fit} />
      </h5>
      <ul className="space-y-1.5 text-sm leading-relaxed text-muted">
        {fit.reasons.map((r) => (
          <li key={r.key} className="flex gap-2">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.unknown ? "bg-line-strong" : FIT_DOT[r.fit]}`} aria-hidden="true" />
            <span>
              {t(r.key, r.params)}
              {r.unknown && <span className="badge ml-1.5 !px-1.5 !text-[10px] !leading-4">{t("fit.unknownMark")}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
