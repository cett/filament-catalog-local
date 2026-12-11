import type { ReactNode } from "react";
import { deleteDocumentAction, uploadAction } from "@/app/actions";
import { ExtLink, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The documents section (`#dokumentumok`): the uploaded files with their delete form, the upload form, and the three links of
 * the profile (product page, TDS, SDS). `hidden` is the profileId input the page builds once for all its forms.
 */
export function FilamentDocuments({
  documents,
  datasheetUrl,
  tdsUrl,
  sdsUrl,
  hidden,
  maxMb,
  t,
}: {
  documents: ProfileFull["documents"];
  datasheetUrl: ProfileFull["profile"]["datasheetUrl"];
  tdsUrl: ProfileFull["profile"]["tdsUrl"];
  sdsUrl: ProfileFull["profile"]["sdsUrl"];
  hidden: ReactNode;
  /** The upload limit in effect, in MB (the advanced settings; the server reads it). */
  maxMb: number;
  t: T;
}) {
  return (
    <Section id="dokumentumok" title={t("filament.docs.title")}>
      {documents.length > 0 && (
        <ul className="mb-4 grid grid-cols-2 gap-2">
          {documents.map((d) => (
            <li key={d.id} className="group relative overflow-hidden rounded-xl border border-line bg-bg/40">
              <a href={`/api/files/${d.id}`} target="_blank" rel="noopener noreferrer" className="block">
                {d.mime.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/files/${d.id}`} alt={d.originalName} loading="lazy" className="h-28 w-full object-cover" />
                ) : (
                  <span className="grid h-28 place-items-center text-2xl text-faint">PDF</span>
                )}
                <span className="block truncate px-2 py-1.5 text-[11px] text-muted">
                  <span className="badge mr-1 !px-1.5 !text-[10px] !leading-4">{d.kind.toUpperCase()}</span>
                  {d.originalName}
                </span>
              </a>
              <form action={deleteDocumentAction} className="absolute right-1 top-1 no-print">
                {hidden}
                <input type="hidden" name="documentId" value={d.id} />
                <button
                  className="rounded bg-bg/80 px-1.5 text-xs text-muted hover:text-danger"
                  aria-label={t("filament.docs.deleteAria", { name: d.originalName })}
                >
                  ✕
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={uploadAction} className="space-y-2 no-print">
        {hidden}
        <input
          type="file"
          name="file"
          required
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="input file:mr-3 file:rounded file:border-0 file:bg-raised file:px-2 file:py-1 file:text-xs file:text-fg"
          aria-label={t("filament.docs.fileAria")}
        />
        <div className="flex gap-2">
          <select name="kind" className="input" aria-label={t("filament.docs.kindAria")}>
            <option value="photo">{t("filament.docs.photo")}</option>
            <option value="tds">TDS</option>
            <option value="sds">SDS</option>
            <option value="other">{t("filament.docs.other")}</option>
          </select>
          <button className="btn shrink-0">{t("filament.docs.upload")}</button>
        </div>
        <p className="text-[11px] text-faint">{t("filament.docs.hint", { max: maxMb })}</p>
      </form>
      <dl className="kv mt-4 border-t border-line pt-3 !grid-cols-[5rem_minmax(0,1fr)]">
        <dt>{t("filament.docs.productPage")}</dt>
        <dd>
          <ExtLink href={datasheetUrl} />
        </dd>
        <dt>TDS</dt>
        <dd>
          <ExtLink href={tdsUrl} />
        </dd>
        <dt>SDS</dt>
        <dd>
          <ExtLink href={sdsUrl} />
        </dd>
      </dl>
    </Section>
  );
}
