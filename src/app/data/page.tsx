import Link from "next/link";
import { importFileAction, removeDemoAction } from "@/app/actions";
import { AuditSourceBadge } from "@/components/audit-source-badge";
import { DataTable } from "@/components/data-table";
import { Pagination } from "@/components/pagination";
import { Flash, PageHeader, Section } from "@/components/ui";
import { getT } from "@/i18n/server";
import { AUDIT_SOURCES, countAuditEvents, dataLocations, listAuditEvents, parseAuditSource } from "@/server/data-overview";
import type { AuditSource } from "@/server/request-context";
import { hasDemo } from "@/server/demo";
import { rich } from "@/i18n/rich";
import { getMoneyScope } from "@/server/system-currency";
import { makeFormat } from "@/lib/format";
import { parsePaging, setPaging } from "@/lib/paging";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("nav.data") };
}

export default async function DataPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; page?: string; size?: string; source?: string }>;
}) {
  const sp = await searchParams;
  const { ok, err } = sp;
  const { t, locale } = await getT();
  const f = makeFormat(locale, getMoneyScope());
  const strong = (c: React.ReactNode) => <strong className="text-fg">{c}</strong>;
  const mono = (c: React.ReactNode) => <span className="mono">{c}</span>;
  const { dataDir, uploadDir, uploadsOutside } = dataLocations();
  // the source filter narrows the list AND its total (the page count and the range line), both through the same filter
  const source = parseAuditSource(sp.source);
  const paging = parsePaging(sp, countAuditEvents({ source }));
  const auditTrail = listAuditEvents({ limit: paging.size, offset: (paging.page - 1) * paging.size, source });
  const auditHref = (over: { page?: number; size?: number; source?: AuditSource | null }) => {
    const p = new URLSearchParams();
    const src = over.source === undefined ? source : over.source;
    if (src) p.set("source", src);
    setPaging(p, { page: over.page ?? 1, size: over.size ?? paging.size });
    const s = p.toString();
    return s ? `/data?${s}#data-audit` : "/data#data-audit";
  };
  return (
    <>
      <PageHeader eyebrow={t("data.eyebrow")} title={t("nav.data")} sub={t("data.sub")} />
      <Flash ok={ok} err={err} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Section title={t("data.export.title")}>
          <div className="space-y-2">
            <a href="/api/export?format=json" className="btn w-full justify-start">
              {t("data.export.json")} <span className="ml-auto text-xs text-faint">{t("data.export.jsonHint")}</span>
            </a>
            <a href="/api/export?format=csv-profiles" className="btn w-full justify-start">
              {t("data.export.csvProfiles")} <span className="ml-auto text-xs text-faint">{t("data.export.csvProfilesHint")}</span>
            </a>
            <a href="/api/export?format=csv-spools" className="btn w-full justify-start">
              {t("data.export.csvSpools")} <span className="ml-auto text-xs text-faint">{t("data.export.csvSpoolsHint")}</span>
            </a>
          </div>
          <p className="mt-3 text-xs text-muted">{t("data.export.csvNote")}</p>
        </Section>
        <Section title={t("data.import.title")}>
          <form action={importFileAction} className="space-y-3">
            <input
              type="file"
              name="file"
              required
              accept=".json,.csv,application/json,text/csv"
              aria-label={t("data.import.fileAria")}
              className="input file:mr-3 file:rounded file:border-0 file:bg-raised file:px-2 file:py-1 file:text-xs file:text-fg"
            />
            <button className="btn btn-primary">{t("data.import.submit")}</button>
          </form>
          <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-muted">
            <li>{rich(t("data.import.jsonHelp"), [strong])}</li>
            <li>{rich(t("data.import.csvHelp"), [strong, mono])}</li>
          </ul>
        </Section>
        <Section title={t("data.backup.title")}>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-muted">{t("data.backup.folder")}</dt>
              <dd className="mono mt-1 break-all rounded-lg border border-line bg-bg px-3 py-2 text-xs">{dataDir}</dd>
            </div>
            {uploadsOutside ? (
              <div>
                <dt className="text-muted">{t("data.backup.uploadsFolder")}</dt>
                <dd className="mono mt-1 break-all rounded-lg border border-line bg-bg px-3 py-2 text-xs">{uploadDir}</dd>
              </div>
            ) : null}
          </dl>
          <a href="/api/backup" className="btn btn-primary mt-3 w-full justify-center">
            {t("data.backup.download")}
          </a>
          <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-muted">
            <li>{t("data.backup.downloadHelp")}</li>
            <li>{rich(t("data.backup.fullHelp"), [strong])}</li>
            <li>{rich(t("data.backup.restoreHelp"), [strong, mono])}</li>
          </ul>
        </Section>
        <Section title={t("demo.remove.title")}>
          <p className="text-sm leading-relaxed text-muted">{t("demo.remove.body")}</p>
          {hasDemo() ? (
            <form action={removeDemoAction} className="mt-3">
              <button type="submit" className="btn btn-danger">
                {t("demo.remove.button")}
              </button>
            </form>
          ) : (
            <p className="mt-3 text-xs text-faint">{t("demo.remove.none")}</p>
          )}
        </Section>
        <Section id="data-audit" title={t("data.audit.title")} className="min-w-0 xl:col-span-3">
          <nav className="mb-3 flex flex-wrap items-center gap-1" aria-label={t("data.audit.filter.label")}>
            <span className="mr-1 text-xs text-muted">{t("data.audit.filter.label")}</span>
            {[null, ...AUDIT_SOURCES].map((s) => (
              <Link
                key={s ?? "all"}
                href={auditHref({ page: 1, source: s })}
                aria-current={s === source ? "true" : undefined}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${s === source ? "bg-accent text-[#1a0f05]" : "text-muted hover:text-fg"}`}
              >
                {s === null ? t("data.audit.filter.all") : t(`audit.source.${s}`)}
              </Link>
            ))}
          </nav>
          <DataTable>
            <thead>
              <tr>
                <th>{t("data.audit.at")}</th>
                <th>{t("data.audit.source")}</th>
                <th>{t("data.audit.entity")}</th>
                <th>{t("data.audit.action")}</th>
                <th>{t("data.audit.summary")}</th>
              </tr>
            </thead>
            <tbody>
              {auditTrail.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap text-muted">{f.dateTime(a.at)}</td>
                  <td>
                    <AuditSourceBadge source={a.source} actor={a.actor} t={t} />
                  </td>
                  <td>
                    <span className="badge">
                      {t(`audit.entity.${a.entity}`)}
                      {a.entityId ? ` #${a.entityId}` : ""}
                    </span>
                  </td>
                  <td className="mono text-xs text-muted">{a.action}</td>
                  <td>{a.summary}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {auditTrail.length === 0 && source ? <p className="mt-3 text-xs text-faint">{t("data.audit.filter.none")}</p> : null}
          <Pagination paging={paging} href={auditHref} t={t} f={f} />
        </Section>
      </div>
    </>
  );
}
