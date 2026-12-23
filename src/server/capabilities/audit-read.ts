import { z } from "zod";
import { countAuditEvents, listAuditEvents } from "../data-overview";
import { defineCapability } from "./types";

// The audit trail as a read: the same rows and the same filters as the Data page's list, one page at a time. The page and this
// read share the list and the count functions, so a page and its total cannot disagree. The columns are the page's, plus the row
// id (the log's sequence number): an offset page can show the same row twice or skip one when a write lands between two calls,
// and the id tells the rows apart. A read never writes an audit row of its own.

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const auditReadCapabilities = [
  defineCapability({
    name: "audit_list",
    description:
      "The audit trail, newest first: the row id (stable, the log sequence number), when, which surface wrote it (ui, mcp or rest), the token name of the actor (null for the " +
      "interface), the entity and its id (null for a spool: a spool is named by its code, which the summary holds), the action and the summary. Filter by source or actor. limit is 1 to 200 (default 50), " +
      "offset is the number of rows to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      source: z.enum(["ui", "mcp", "rest"]).optional().describe("only the rows written from this surface; omitted: all"),
      actor: z.string().trim().min(1).optional().describe("only the rows of this token name; omitted: all"),
      limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`rows to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
      offset: z.number().int().min(0).optional().describe("rows to skip; default 0"),
    }),
    run: (a) => {
      const limit = a.limit ?? DEFAULT_LIMIT;
      const offset = a.offset ?? 0;
      const filter = { source: a.source ?? null, actor: a.actor ?? null };
      const rows = listAuditEvents({ limit, offset, ...filter });
      const total = countAuditEvents(filter);
      return {
        total,
        offset,
        limit,
        has_more: offset + rows.length < total,
        items: rows.map((r) => ({
          id: r.id,
          at: r.at,
          source: r.source,
          actor: r.actor,
          entity: r.entity,
          // A spool is named by its code, never by its database id: the row of a spool carries no id (the code is in the summary).
          entityId: r.entity === "spool" ? null : r.entityId,
          action: r.action,
          summary: r.summary,
        })),
      };
    },
  }),
];
