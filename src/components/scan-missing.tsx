import Link from "next/link";
import { getT } from "@/i18n/server";

/** The 404 of a scanned code that names nothing: a deleted place or spool, or a mistyped code. */
export async function ScanMissing({ kind }: { kind: "place" | "spool" }) {
  const { t } = await getT();
  return (
    <div className="mx-auto max-w-md py-24 text-center">
      <p className="h-eyebrow">404</p>
      <h1 className="mt-2 text-2xl font-semibold">{t(`scan.missing.${kind}`)}</h1>
      <p className="mt-2 text-sm text-muted">{t(`scan.missing.${kind}Body`)}</p>
      <Link href="/catalog" className="btn btn-primary mt-6">
        {t("notFound.back")}
      </Link>
    </div>
  );
}
