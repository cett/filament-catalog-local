import Link from "next/link";
import type { TutEntry } from "@/data/tuttirial";
import type { LocalizedTuttirial } from "@/data/tuttirial-i18n";
import { FitBadge, FitWhy } from "@/components/tuttirial/fit";
import { range } from "@/components/tuttirial/filtering";
import { useT } from "@/i18n/client";
import type { FitResult } from "@/lib/fit";

function Dots({ n, label }: { n: number; label: string }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-2 text-[11px]" title={t("tut.dots.title", { label, n })}>
      <span className="text-faint">{label}</span>
      <span className="flex gap-0.5" role="img" aria-label={t("tut.dots.aria", { label, n })}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`h-1.5 w-3.5 rounded-full ${i <= n ? "bg-accent" : "bg-line"}`} />
        ))}
      </span>
    </div>
  );
}

export function EntryCard({
  e,
  open,
  onToggle,
  stock,
  color,
  fit,
  L,
}: {
  e: TutEntry;
  open: boolean;
  onToggle: () => void;
  stock: number;
  color: string;
  fit: FitResult;
  L: LocalizedTuttirial;
}) {
  const t = useT();
  const chamberOff = t("tut.chamber.off");
  const chamberTxt =
    e.chamber && e.chamber[1] > 0 && e.chamberMode !== "open" && e.chamberMode !== "off"
      ? e.chamber[0]
        ? `${e.chamber[0]}–${e.chamber[1]} °C`
        : t("tut.chamber.max", { value: e.chamber[1] })
      : chamberOff;
  return (
    <article
      id={e.id}
      className={`card relative flex flex-col overflow-hidden !p-0 animate-rise ${fit.fit === "no" ? "opacity-75" : ""} ${open ? "md:col-span-2 2xl:col-span-3 border-accent/40" : ""}`}
    >
      <span
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
      />
      <button type="button" onClick={onToggle} aria-expanded={open} className="block w-full p-4 pb-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-base font-semibold tracking-tight">{e.name}</h4>
            {e.aliases.length > 0 && <p className="truncate text-[11px] text-faint">{e.aliases.join(" · ")}</p>}
          </div>
          <FitBadge fit={fit.fit} />
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted">{e.summary}</p>
      </button>

      <dl className="grid grid-cols-4 gap-px border-y border-line bg-line text-center text-xs">
        {[
          [t("tut.col.nozzle"), range(e.nozzle, "°C")],
          [t("tut.col.bed"), range(e.bed, "°C")],
          [t("tut.col.chamber"), chamberTxt],
          [t("tut.col.drying"), e.dry[2] ? `${e.dry[0]} °C · ${e.dry[1]}–${e.dry[2]} h` : "—"],
        ].map(([k, v]) => (
          <div key={k} className="bg-surface px-1.5 py-2">
            <dt className="text-[10px] uppercase tracking-wider text-faint">{k}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
        {e.hardened && <span className="badge badge-danger">{t("tut.card.hardened")}</span>}
        <span className={`badge ${e.chamberMode === "required" || e.chamberMode === "recommended" ? "badge-accent" : ""}`}>
          {L.chamberLabel[e.chamberMode]}
        </span>
        {stock > 0 && (
          <Link href={`/catalog?family=${encodeURIComponent(e.family)}&status=instock`} className="badge badge-ok hover:underline">
            {t("tut.card.inStock", { count: stock, family: e.family })}
          </Link>
        )}
        <button type="button" onClick={onToggle} className="ml-auto text-xs font-medium text-accent-soft hover:underline">
          {open ? t("tut.card.close") : t("tut.card.details")}
        </button>
      </div>

      {open && (
        <div className="grid gap-5 border-t border-line p-4 animate-fade lg:grid-cols-3">
          <div>
            <h5 className="h-eyebrow mb-2">{t("field.useCases")}</h5>
            <ul className="list-inside list-disc space-y-1 text-sm text-muted marker:text-accent">
              {e.uses.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
            <h5 className="h-eyebrow mb-2 mt-4">{t("fieldgroup.properties")}</h5>
            <ul className="list-inside list-disc space-y-1 text-sm text-muted marker:text-ok">
              {e.props.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
            <h5 className="h-eyebrow mb-2 mt-4">{t("tut.card.cons")}</h5>
            <ul className="list-inside list-disc space-y-1 text-sm text-muted marker:text-danger">
              {e.cons.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </div>
          <div>
            <h5 className="h-eyebrow mb-2">{t("tut.card.params")}</h5>
            <dl className="kv !grid-cols-[8.5rem_minmax(0,1fr)] text-[13px]">
              <dt>{t("tut.param.nozzleTemp")}</dt>
              <dd className="tabular-nums">{range(e.nozzle, "°C")}</dd>
              <dt>{t("tut.param.bedTemp")}</dt>
              <dd className="tabular-nums">{range(e.bed, "°C")}</dd>
              <dt>{t("tut.col.chamber")}</dt>
              <dd>
                {L.chamberLabel[e.chamberMode]}
                {chamberTxt !== chamberOff ? ` (${chamberTxt})` : ""}
              </dd>
              <dt>{t("tut.param.fan")}</dt>
              <dd className="tabular-nums">{range(e.fan, "%")}</dd>
              <dt>{t("tut.param.speed")}</dt>
              <dd>{e.speed}</dd>
              <dt>{t("tut.col.nozzle")}</dt>
              <dd>{e.nozzleDia}</dd>
              <dt>{t("tut.param.plate")}</dt>
              <dd>{e.plate}</dd>
              <dt>{t("tut.param.hdt")}</dt>
              <dd>{e.hdt}</dd>
              <dt>{t("tut.col.drying")}</dt>
              <dd className="tabular-nums">
                {e.dry[2] ? t("tut.param.dryValue", { temp: e.dry[0], min: e.dry[1], max: e.dry[2] }) : t("tut.param.dryNone")}
              </dd>
            </dl>
            <div className="mt-4 space-y-1.5">
              {L.ratingLabels.map((l, i) => (
                <Dots key={l} label={l} n={e.r[i]} />
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <FitWhy fit={fit} />
            <div className="rounded-xl border border-accent/30 bg-accent/5 p-3.5">
              <h5 className="mb-1 text-xs font-semibold uppercase tracking-wider text-accent-soft">{t("tut.printTips")}</h5>
              <p className="text-sm leading-relaxed text-muted">{e.printTips}</p>
            </div>
            <div className="rounded-xl border border-teal/30 bg-teal/5 p-3.5">
              <h5 className="mb-1 text-xs font-semibold uppercase tracking-wider text-teal">{t("tut.dryTips")}</h5>
              <p className="text-sm leading-relaxed text-muted">{e.dryTips}</p>
              {fit.dryerWarnings.map((w) => (
                <p key={w.key} className="mt-2 text-sm leading-relaxed text-warn">
                  ⚠ {t(w.key, w.params)}
                </p>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {e.tags.map((tag) => (
                <span key={tag} className="badge">
                  {L.tag(tag)}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1 no-print">
              <Link href={`/catalog?family=${encodeURIComponent(e.family)}`} className="btn btn-sm">
                {t("tut.card.ownFamily", { family: e.family })}
              </Link>
              <Link href={`/catalog?q=${encodeURIComponent(e.name.split(/[ /(]/)[0])}`} className="btn btn-ghost btn-sm">
                {t("tut.card.searchStock")}
              </Link>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
