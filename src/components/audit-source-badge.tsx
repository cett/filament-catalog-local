import type { TFn } from "@/i18n/core";
import type { AuditSource } from "@/server/request-context";

/**
 * Where an audit row came from. The interface is the plain badge; an MCP or REST row is a warning-colour badge so an agent's write
 * stands out in the log. The actor (the name of the agent's token, never the token) is in the title, for whoever hovers.
 */
export function AuditSourceBadge({ source, actor, t }: { source: AuditSource | "import"; actor: string | null; t: TFn }) {
  const label = t(`audit.source.${source}`);
  return (
    <span className={source === "ui" ? "badge" : "badge badge-warn"} title={actor ?? undefined}>
      {label}
    </span>
  );
}
