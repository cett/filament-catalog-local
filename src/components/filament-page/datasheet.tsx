import Link from "next/link";
import type { ReactNode } from "react";
import { SwatchRow } from "@/components/swatch-row";
import { ExtLink, Section } from "@/components/ui";
import type { Locale } from "@/i18n/core";
import type { getT } from "@/i18n/server";
import { structuredText } from "@/lib/field-display";
import { FIELDS, FIELD_GROUPS, fieldLabelKey, groupLabelKey } from "@/lib/fields";
import type { makeFormat } from "@/lib/format";
import { eanWarnings, splitList } from "@/lib/profile-values";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The full datasheet: every profile field by group, with the origin badge of the value (`O`) and, when the provenance names a
 * source that has a url, a link to it (`sourceById` is the page's map of the profile's sources).
 */
export function FilamentDatasheet({
  p,
  prov,
  sourceById,
  O,
  t,
  fm,
  locale,
}: {
  p: ProfileFull["profile"];
  prov: ProfileFull["provenance"];
  sourceById: Map<number, ProfileFull["sources"][number]>;
  O: (k: string) => ReactNode;
  t: T;
  fm: ReturnType<typeof makeFormat>;
  locale: Locale;
}) {
  const rec = p as unknown as Record<string, string | number | boolean | null>;

  return (
    <Section
      title={t("filament.sheet.title")}
      action={
        <Link href={`/filaments/${p.id}/edit`} className="text-xs text-muted hover:text-fg no-print">
          {t("filament.sheet.edit")}
        </Link>
      }
    >
      <div className="space-y-6">
        {FIELD_GROUPS.map((g) => {
          const fields = FIELDS.filter((f) => f.group === g.key);
          const filled = fields.filter((f) => rec[f.key] !== null && rec[f.key] !== "");
          return (
            <div key={g.key}>
              <h3 className="h-eyebrow mb-2 flex items-center justify-between">
                {t(groupLabelKey(g.key))}
                <span className="font-normal normal-case tracking-normal">
                  {fields.length - filled.length > 0 ? t("filament.sheet.missing", { count: fields.length - filled.length }) : ""}
                </span>
              </h3>
              {filled.length === 0 ? (
                <p className="text-sm text-faint">{t("filament.sheet.noData")}</p>
              ) : (
                <dl className="kv">
                  {filled.map((f) => {
                    const v = rec[f.key];
                    const est = prov[f.key]?.origin === "estimate";
                    const src = prov[f.key]?.sourceId ? sourceById.get(prov[f.key].sourceId as number) : undefined;
                    return (
                      <div key={f.key} className="contents">
                        <dt>{t(fieldLabelKey(f.key))}</dt>
                        <dd className={f.type === "textarea" ? "prose-pre" : ""}>
                          {f.type === "url" ? (
                            <ExtLink href={String(v)} />
                          ) : f.type === "tristate" ? (
                            v ? (
                              t("common.yes")
                            ) : (
                              t("common.no")
                            )
                          ) : (
                            <>
                              {est ? "≈ " : ""}
                              {structuredText(f, v, t, locale) ?? (typeof v === "number" ? fm.num(v, 3) : String(v))}
                              {f.unit ? ` ${f.unit}` : ""}
                              {f.type === "hexlist" && (
                                <>
                                  {" "}
                                  <SwatchRow hexes={String(v)} label={t("ui.swatchRow.aria", { hexes: splitList(String(v)).join(", ") })} />
                                </>
                              )}
                              {f.type === "eans" && eanWarnings(String(v)).length > 0 && (
                                <span className="ml-2 text-warn" title={t("filament.ean.badCheck")}>
                                  {t("filament.ean.badCheckList", { codes: eanWarnings(String(v)).join(", ") })}
                                </span>
                              )}
                            </>
                          )}
                          <span className="ml-2 inline-flex items-center gap-1 align-middle">
                            {O(f.key)}
                            {src?.url && (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="text-[10px] text-faint underline hover:text-fg"
                                title={src.title ?? src.url}
                              >
                                {t("filament.sourceLink")}
                              </a>
                            )}
                          </span>
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}
