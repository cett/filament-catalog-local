import { deleteProfileAction } from "@/app/actions";
import type { getT } from "@/i18n/server";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** The danger zone at the bottom of the page: the delete form. It carries its own `id` input, not the page's `hidden` one. */
export function FilamentDangerZone({ profileId, t }: { profileId: number; t: T }) {
  return (
    <section className="card border-danger/25 no-print">
      <h2 className="mb-2 text-sm font-semibold text-danger">{t("filament.danger.title")}</h2>
      <p className="mb-3 text-xs text-muted">{t("filament.danger.text")}</p>
      <form action={deleteProfileAction}>
        <input type="hidden" name="id" value={profileId} />
        <button className="btn btn-danger btn-sm">{t("filament.danger.delete")}</button>
      </form>
    </section>
  );
}
