import type { ReactNode } from "react";
import { addNoteAction, deleteNoteAction } from "@/app/actions";
import { OriginBadge, Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import { todayIso, type makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/** The notes section (`#jegyzetek`): the add form (dated today by default) and the notes, newest first. */
export function FilamentNotes({
  notes,
  hidden,
  t,
  fm,
}: {
  notes: ProfileFull["notes"];
  hidden: ReactNode;
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <Section id="jegyzetek" title={t("filament.notes.title")}>
      <form action={addNoteAction} className="mb-4 space-y-2 no-print">
        {hidden}
        <textarea
          name="body"
          required
          className="input"
          rows={3}
          placeholder={t("filament.notes.placeholder")}
          aria-label={t("filament.notes.newAria")}
        />
        <div className="flex gap-2">
          <input type="date" name="notedAt" defaultValue={todayIso()} className="input" aria-label={t("filament.notes.dateAria")} />
          <button className="btn btn-primary shrink-0">{t("filament.notes.add")}</button>
        </div>
      </form>
      {notes.length === 0 ? (
        <p className="text-sm text-faint">{t("filament.notes.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-xl border border-line bg-bg/40 p-3">
              <div className="mb-1 flex items-center justify-between text-xs text-faint">
                <span>
                  {fm.date(n.notedAt)} <OriginBadge origin="own" />
                </span>
                <form action={deleteNoteAction} className="no-print">
                  {hidden}
                  <input type="hidden" name="noteId" value={n.id} />
                  <button className="hover:text-danger" aria-label={t("filament.notes.deleteAria")}>
                    ✕
                  </button>
                </form>
              </div>
              <p className="prose-pre text-sm">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
