import { OriginBadge, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** The technical specs table; a spec with a source that has a url links to it (`sourceById` is the page's map of the sources). */
export function FilamentSpecs({
  specs,
  sourceById,
  t,
  fm,
}: {
  specs: ProfileFull["specs"];
  sourceById: Map<number, ProfileFull["sources"][number]>;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <Section title={t("specs.title")}>
      {specs.length === 0 ? (
        <p className="text-sm text-faint">{t("specs.empty")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t("specs.col.property")}</th>
                <th>{t("specs.col.value")}</th>
                <th>{t("specs.col.method")}</th>
                <th>{t("specs.col.origin")}</th>
              </tr>
            </thead>
            <tbody>
              {specs.map((s) => (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td className="font-medium tabular-nums">
                    {s.origin === "estimate" ? "≈ " : ""}
                    {s.valueNum != null ? fm.num(s.valueNum, 3) : s.valueText} {s.unit}
                  </td>
                  <td className="text-muted">{s.testMethod ?? "—"}</td>
                  <td>
                    <OriginBadge origin={s.origin} compact={false} />
                    {s.sourceId && sourceById.get(s.sourceId)?.url ? (
                      <a
                        className="ml-2 text-xs text-faint underline"
                        href={sourceById.get(s.sourceId)!.url!}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                      >
                        {t("filament.sourceLink")}
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
