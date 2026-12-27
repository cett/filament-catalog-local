import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { makeFormat } from "@/lib/format";
import type { CostsParams } from "@/server/costs/params";
import type { ProjectSection as View, ProjectTotals } from "@/server/costs/projects";

// The cost by project, or by print name where a print has none. A line opens the print list with the line's key and every
// filter of this page, so the list holds exactly the prints of the line.

type T = Awaited<ReturnType<typeof getT>>["t"];
type F = ReturnType<typeof makeFormat>;

/** The address of the print list for one line: its key, the window as resolved, and the active filters. */
export function projectPrintsHref(p: CostsParams, win: { from?: string; to?: string }, key: string): string {
  const q = new URLSearchParams({ group: key });
  if (win.from) q.set("from", win.from);
  if (win.to) q.set("to", win.to);
  if (p.material) q.set("material", p.material);
  if (p.maker) q.set("maker", p.maker);
  if (p.printerProfileId !== undefined) q.set("printer", String(p.printerProfileId));
  if (p.profileId !== undefined) q.set("profile", String(p.profileId));
  if (p.color) q.set("color", p.color);
  if (p.outcome !== "all") q.set("outcome", p.outcome);
  return `/prints?${q.toString()}`;
}

export function ProjectSection({
  view,
  currency,
  p,
  win,
  f,
  t,
}: {
  view: View;
  currency: string;
  p: CostsParams;
  win: { from?: string; to?: string };
  f: F;
  t: T;
}) {
  const cells = (x: ProjectTotals) => (
    <>
      <td className="text-right tabular-nums">{f.num(x.prints)}</td>
      <td className="text-right tabular-nums">{f.g(x.grams)}</td>
      <td className="text-right tabular-nums">
        {x.cost === null ? <span className="italic text-faint">{t("prints.cost.unknown")}</span> : f.money(x.cost, currency)}
      </td>
      <td className="text-right tabular-nums">{f.num(x.unknownPrints)}</td>
      <td className="text-right tabular-nums">{f.num(x.failedPrints)}</td>
    </>
  );
  return (
    <Section id="costs-project" title={t("costs.section.project.title")} className="mb-6">
      <p className="mb-4 text-sm text-muted">{t("costs.section.project.explain")}</p>
      <DataTable className="overflow-x-auto" tableClassName="min-w-[680px]">
        <thead>
          <tr>
            <th>{t("costs.col.project")}</th>
            <th className="text-right">{t("costs.col.prints")}</th>
            <th className="text-right">{t("costs.col.grams")}</th>
            <th className="text-right">{t("costs.col.cost")}</th>
            <th className="text-right">{t("costs.col.unknown")}</th>
            <th className="text-right">{t("costs.col.failed")}</th>
            <th>{t("costs.col.dates")}</th>
          </tr>
        </thead>
        <tbody>
          {view.lines.map((l) => (
            <tr key={l.key}>
              <td className="min-w-[10rem] [overflow-wrap:anywhere]">
                <Link href={projectPrintsHref(p, win, l.key)} className={l.name === null ? "italic text-faint" : "link"}>
                  {l.name ?? t("prints.unnamed")}
                </Link>{" "}
                <span className="badge">{t(l.kind === "project" ? "costs.project.kind.project" : "costs.project.kind.name")}</span>
              </td>
              {cells(l)}
              <td className="whitespace-nowrap">
                {l.firstAt === l.lastAt ? f.date(l.firstAt) : `${f.date(l.firstAt)} - ${f.date(l.lastAt)}`}
              </td>
            </tr>
          ))}
          {view.other ? (
            <tr>
              <td className="italic text-muted">{t("costs.project.other", { count: view.other.groups, n: f.num(view.other.groups) })}</td>
              {cells(view.other)}
              <td />
            </tr>
          ) : null}
        </tbody>
      </DataTable>
    </Section>
  );
}
