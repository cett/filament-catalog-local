import Link from "next/link";
import type { TFn } from "@/i18n/core";
import { hrefOf, type CostsParams } from "@/server/costs/params";

// The month or year switch of the Costs page and the mark of a year that is not whole, shared by the print cost and the spend.

/**
 * Both sections show the switch and follow the one choice in the address, so each group has a name of its own. The link keeps
 * the scroll position: the spend section is far down the page.
 */
export function ScaleChips({ p, label, t }: { p: CostsParams; label: string; t: TFn }) {
  return (
    <span role="group" aria-label={label} className="flex gap-2">
      {(["month", "year"] as const).map((scale) => (
        <Link
          key={scale}
          href={hrefOf(p, { scale })}
          scroll={false}
          className={p.scale === scale ? "chip chip-on" : "chip"}
          aria-current={p.scale === scale ? "true" : undefined}
        >
          {t(scale === "month" ? "costs.scale.month" : "costs.scale.year")}
        </Link>
      ))}
    </span>
  );
}

/** A year that the window cuts, or that is not over: its figures are not the whole year's. */
export function PartialMark({ t }: { t: TFn }) {
  return <span className="badge ml-2">{t("costs.year.partial")}</span>;
}
