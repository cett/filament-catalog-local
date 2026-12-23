import { AuditSourceBadge } from "@/components/audit-source-badge";
import { Section } from "@/components/ui";
import type { getT } from "@/i18n/server";
import type { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

type T = Awaited<ReturnType<typeof getT>>["t"];

/**
 * The change log: when the profile was created and last modified, and its audit trail. fm.dateTime has no time zone on
 * purpose (the server runs on the user's own machine), which is why the golden pins fix the zone.
 */
export function FilamentAudit({
  createdAt,
  updatedAt,
  auditTrail,
  t,
  fm,
}: {
  createdAt: ProfileFull["profile"]["createdAt"];
  updatedAt: ProfileFull["profile"]["updatedAt"];
  auditTrail: ProfileFull["auditTrail"];
  t: T;
  fm: ReturnType<typeof makeFormat>;
}) {
  return (
    <Section title={t("filament.audit.title")}>
      <p className="mb-3 text-xs text-faint">
        {t("filament.audit.dates", { created: fm.dateTime(createdAt), updated: fm.dateTime(updatedAt) })}
      </p>
      <ol className="space-y-2 border-l border-line pl-3 text-xs">
        {auditTrail.map((a) => (
          <li key={a.id}>
            <span className="text-faint">{fm.dateTime(a.at)}</span>
            {/* the interface is the usual case and carries no badge; a change an agent made is marked */}
            {a.source === "ui" ? null : (
              <>
                {" "}
                <AuditSourceBadge source={a.source} actor={a.actor} t={t} />
              </>
            )}
            <br />
            <span className="text-muted">{a.summary}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}
