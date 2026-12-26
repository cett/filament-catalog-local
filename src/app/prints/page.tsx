import Link from "next/link";
import { mergePrintsAction } from "@/app/actions";
import { DataTable } from "@/components/data-table";
import { Field } from "@/components/field";
import { MergeBar, SelectAll, type MergeRow } from "@/components/merge-bar";
import { Select } from "@/components/select";
import { StatusIcon } from "@/components/status-icon";
import { FilterForm } from "@/components/filter-form";
import { Pagination } from "@/components/pagination";
import { Empty, Flash, PageHeader, SpoolCodeLink } from "@/components/ui";
import { getT } from "@/i18n/server";
import { makeFormat } from "@/lib/format";
import { DEFAULT_PAGE_SIZE, parsePaging, setPaging, sliceOf } from "@/lib/paging";
import { listPrintFilterChoices, listPrints, summarizePrints, type PrintSort } from "@/server/prints";
import { failReasonKey } from "@/server/stock/print-waste";
import { getMoneyScope } from "@/server/system-currency";

// The print list: every print with the filament logged for it, searched, filtered and sorted here. Read-only.

const SORTS: readonly PrintSort[] = ["recent", "name", "used"];

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.prints") };
}

export default async function PrintsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    failed?: string;
    sort?: string;
    page?: string;
    size?: string;
    from?: string;
    to?: string;
    material?: string;
    maker?: string;
    spool?: string;
    cost?: string;
    ok?: string;
    err?: string;
  }>;
}) {
  const sp = await searchParams;
  const { t, locale } = await getT();
  const f = makeFormat(locale, getMoneyScope());
  const q = (sp.q ?? "").trim();
  const failedOnly = sp.failed === "1";
  const sort: PrintSort = (SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as PrintSort) : "recent";
  const from = (sp.from ?? "").trim();
  const to = (sp.to ?? "").trim();
  const material = (sp.material ?? "").trim();
  const maker = (sp.maker ?? "").trim();
  const spoolNum = Number.parseInt(sp.spool ?? "", 10);
  const spoolId = Number.isInteger(spoolNum) && spoolNum > 0 ? spoolNum : undefined;
  const costUnknown = sp.cost === "unknown";
  const filtered = Boolean(q || failedOnly || from || to || material || maker || spoolId || costUnknown);
  const choices = listPrintFilterChoices();

  // the totals are over every row the filters leave, the table shows one page of them
  const rows = listPrints(undefined, {
    q,
    failedOnly,
    sort,
    from,
    to,
    material: material || undefined,
    maker: maker || undefined,
    spoolId,
    costUnknown,
  });
  const totals = summarizePrints(rows);
  const paging = parsePaging(sp, rows.length);
  const shown = sliceOf(rows, paging);
  // the merge dialog's preview reads these plain values; the table reads the same rows
  const mergeRows: MergeRow[] = shown.map((r) => ({
    id: r.id,
    label: r.label,
    unnamed: r.unnamed,
    at: r.at,
    usedG: r.usedG,
    cost: r.cost ? { amount: r.cost.amount, currency: r.cost.currency } : null,
    printerProfileId: r.printerProfileId,
    printerName: r.printerName,
    spools: r.spools.map((s) => ({ id: s.id, code: s.code })),
  }));

  const href = (over: { page?: number; size?: number }) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (failedOnly) p.set("failed", "1");
    if (sort !== "recent") p.set("sort", sort);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (material) p.set("material", material);
    if (maker) p.set("maker", maker);
    if (spoolId) p.set("spool", String(spoolId));
    if (costUnknown) p.set("cost", "unknown");
    setPaging(p, { page: over.page ?? 1, size: over.size ?? paging.size });
    const s = p.toString();
    return s ? `/prints?${s}` : "/prints";
  };

  return (
    <>
      <PageHeader eyebrow={t("prints.eyebrow")} title={t("nav.prints")} sub={t("prints.sub")}>
        <Link href="/prints/new" className="btn btn-primary">
          {t("prints.new.button")}
        </Link>
      </PageHeader>
      <Flash ok={sp.ok} err={sp.err} />
      <div role="search" className="card mb-5 !p-4">
        <FilterForm action="/prints" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
          {paging.size !== DEFAULT_PAGE_SIZE ? <input type="hidden" name="size" value={paging.size} /> : null}
          <Field label={t("prints.search")}>
            <input name="q" type="search" defaultValue={q} className="input" maxLength={200} />
          </Field>
          <Field label={t("prints.sort.label")}>
            <Select
              name="sort"
              defaultValue={sort}
              className="input"
              options={[
                { value: "recent", label: t("prints.sort.recent") },
                { value: "name", label: t("prints.sort.name") },
                { value: "used", label: t("prints.sort.used") },
              ]}
            />
          </Field>
          <Field label={t("prints.filter.from")}>
            <input type="date" name="from" defaultValue={from} className="input" />
          </Field>
          <Field label={t("prints.filter.to")}>
            <input type="date" name="to" defaultValue={to} className="input" />
          </Field>
          <Field label={t("prints.filter.material")}>
            <Select
              name="material"
              defaultValue={material}
              placeholder={t("prints.filter.any")}
              options={choices.materials.map((m) => ({ value: m, label: m }))}
            />
          </Field>
          <Field label={t("prints.filter.maker")}>
            <Select
              name="maker"
              defaultValue={maker}
              placeholder={t("prints.filter.any")}
              options={choices.makers.map((m) => ({ value: m, label: m }))}
            />
          </Field>
          <Field label={t("prints.filter.spool")}>
            <Select
              name="spool"
              defaultValue={spoolId ? String(spoolId) : ""}
              placeholder={t("prints.filter.any")}
              options={choices.spools.map((s) => ({ value: String(s.id), label: s.label }))}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="failed" value="1" defaultChecked={failedOnly} />
            {t("prints.failedOnly")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="cost" value="unknown" defaultChecked={costUnknown} />
            {t("prints.costUnknownOnly")}
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" className="btn">
              {t("prints.apply")}
            </button>
            {filtered ? (
              <Link href={paging.size !== DEFAULT_PAGE_SIZE ? `/prints?size=${paging.size}` : "/prints"} className="link text-sm">
                {t("prints.filter.clear")}
              </Link>
            ) : null}
          </div>
        </FilterForm>
      </div>

      {rows.length === 0 && !filtered ? (
        <Empty title={t("prints.empty")} />
      ) : rows.length === 0 ? (
        <Empty title={t("prints.none")} />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted tabular-nums">
            {t("prints.summary", { count: f.num(totals.count), grams: f.num(totals.usedG, 1), failed: f.num(totals.failed) })}
          </p>
          <MergeBar action={mergePrintsAction} rows={mergeRows}>
            <DataTable className="card overflow-x-auto !p-0" tableClassName="min-w-[640px]">
              <thead>
                <tr>
                  <th>
                    <SelectAll label={t("prints.merge.selectAll")} />
                  </th>
                  <th>{t("prints.col.date")}</th>
                  <th>{t("prints.col.name")}</th>
                  <th className="text-right">{t("prints.col.used")}</th>
                  <th className="text-right">{t("prints.col.cost")}</th>
                  <th>{t("prints.col.spools")}</th>
                  <th>{t("prints.col.printer")}</th>
                  <th>{t("prints.col.note")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">
                      <input type="checkbox" name="ids" value={r.id} aria-label={r.label} />
                    </td>
                    <td className="whitespace-nowrap">{f.date(r.at)}</td>
                    <td className="[overflow-wrap:anywhere]">
                      <Link href={`/prints/${r.id}`} className={r.unnamed ? "italic text-faint" : "font-medium"}>
                        {r.label}
                      </Link>{" "}
                      <StatusIcon ok={!r.failed} label={r.failed ? t("prints.status.failed") : t("prints.status.ok")} />{" "}
                      {r.failed && (
                        <span className="badge">
                          {t("prints.failedBadge")}
                          {r.failReason ? `: ${t(failReasonKey(r.failReason))}` : null}
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">{f.num(r.usedG, 1)} g</td>
                    <td className="whitespace-nowrap text-right tabular-nums">
                      {r.cost ? (
                        f.money(r.cost.amount, r.cost.currency)
                      ) : (
                        <span className="italic text-faint">{t("prints.cost.unknown")}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-sm">
                      {r.spools.slice(0, 3).map((s, i) => (
                        <span key={s.id}>
                          {i > 0 ? ", " : ""}
                          <SpoolCodeLink profileId={s.profileId} spoolId={s.id} code={s.code} />
                        </span>
                      ))}
                      {r.spools.length > 3 ? (
                        <>
                          {" "}
                          <Link href={`/prints/${r.id}`} className="text-muted">
                            {t("prints.spools.more", { count: f.num(r.spools.length - 3) })}
                          </Link>
                        </>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap text-sm">
                      {r.printerProfileId == null
                        ? ""
                        : r.printerName?.trim()
                          ? r.printerName
                          : t("prints.printer.unnamed", { id: String(r.printerProfileId) })}
                    </td>
                    <td className="text-sm text-muted">{r.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          </MergeBar>
          <Pagination paging={paging} href={href} t={t} f={f} />
        </>
      )}
    </>
  );
}
