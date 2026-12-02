import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { SPOOL_EVENT_TYPES, SPOOL_STATUSES, spoolStatusKey } from "@/lib/fields";
import { emptyToNull } from "@/lib/parse";
import { audit } from "../audit";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { optDate, optNum, optText } from "./input";

export function nextSpoolCode(db: DBX): string {
  const row = db
    .select({ max: sql<number>`coalesce(max(${schema.spools.id}), 0)` })
    .from(schema.spools)
    .get();
  let n = (row?.max ?? 0) + 1;
  for (;;) {
    const code = `FC-${String(n).padStart(4, "0")}`;
    if (!db.select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.code, code)).get()) return code;
    n++;
  }
}

// ---- tekercs ----------------------------------------------------------------------------

export const spoolInput = z.object({
  status: z.enum(SPOOL_STATUSES).default("sealed"),
  initialWeightG: optNum(0, 20000),
  remainingG: optNum(0, 20000, "spool.form.remaining"),
  remainingOrigin: z.preprocess(emptyToNull, z.enum(["measured", "estimate"]).nullable()),
  receivedAt: optDate,
  openedAt: optDate,
  location: optText(200),
  storageMethod: optText(200),
  moistureState: optText(200),
  notes: optText(4000),
});

export function addSpool(
  profileId: number,
  input: z.input<typeof spoolInput>,
  opts: { isDemo?: boolean } = {},
  db: DBX = getDb(),
): { id: number; code: string } {
  const v = spoolInput.parse(input);
  if (v.remainingG !== null && !v.remainingOrigin) v.remainingOrigin = "estimate";
  if (v.remainingG === null) v.remainingOrigin = null;
  const code = nextSpoolCode(db);
  const row = db
    .insert(schema.spools)
    .values({ ...v, code, profileId, isDemo: opts.isDemo ?? false })
    .returning({ id: schema.spools.id })
    .get();
  audit("spool", row.id, "create", storedT(db)("audit.spool.create", { code }), db);
  reindexProfile(profileId, db);
  return { id: row.id, code };
}

export function updateSpool(spoolId: number, input: z.input<typeof spoolInput>, db: DBX = getDb()) {
  const before = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!before) throw new AppError("stock.error.spoolNotFound");
  const v = spoolInput.parse(input);
  if (v.remainingG === null) v.remainingOrigin = null;
  else if (!v.remainingOrigin) v.remainingOrigin = "estimate";
  if (v.status === "open" && !v.openedAt && before.status === "sealed") v.openedAt = new Date().toISOString().slice(0, 10);
  db.update(schema.spools)
    .set({ ...v, updatedAt: new Date().toISOString() })
    .where(eq(schema.spools.id, spoolId))
    .run();
  if (before.status !== v.status) {
    const st = storedT(db);
    audit(
      "spool",
      spoolId,
      "status",
      st("audit.spool.status", { code: before.code, from: st(spoolStatusKey(before.status)), to: st(spoolStatusKey(v.status)) }),
      db,
    );
  }
  reindexProfile(before.profileId, db);
}

export function deleteSpool(spoolId: number, db: DBX = getDb()) {
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) return;
  db.delete(schema.spools).where(eq(schema.spools.id, spoolId)).run();
  audit("spool", spoolId, "delete", storedT(db)("audit.spool.delete", { code: s.code }), db);
  reindexProfile(s.profileId, db);
}

export const spoolEventInput = z
  .object({
    type: z.enum(SPOOL_EVENT_TYPES),
    at: z
      .string()
      .trim()
      .min(8)
      .max(40)
      .refine((v) => !Number.isNaN(Date.parse(v)), appMsg("validation.invalidDate")),
    /** mérésnél: a mért maradék (g) */
    remainingG: optNum(0, 20000, "spool.event.remaining"),
    /** nyomtatásnál: felhasznált mennyiség (g) */
    usedG: optNum(0, 20000, "spool.event.used"),
    isEstimate: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).default(false),
    dryTempC: optNum(20, 200),
    dryHours: optNum(0, 96),
    newStatus: z.preprocess(emptyToNull, z.enum(SPOOL_STATUSES).nullable()),
    note: optText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.type === "measure" && v.remainingG === null)
      ctx.addIssue({ code: "custom", message: appMsg("validation.needRemaining"), path: ["remainingG"] });
    if (v.type === "print_use" && v.usedG === null)
      ctx.addIssue({ code: "custom", message: appMsg("validation.needUsed"), path: ["usedG"] });
    if (v.type === "status" && v.newStatus === null)
      ctx.addIssue({ code: "custom", message: appMsg("validation.needStatus"), path: ["newStatus"] });
  });

/**
 * Tekercsesemény rögzítése. A maradék SOHA nem kitalált érték:
 *  - mérés → mért (vagy kifejezetten becsültnek jelölt) érték;
 *  - nyomtatás → csak akkor számolunk maradékot, ha van kiinduló érték; az eredmény mindig „becslés”.
 */
export function addSpoolEvent(spoolId: number, input: z.input<typeof spoolEventInput>, db: DBX = getDb()) {
  const v = spoolEventInput.parse(input);
  const s = db.select().from(schema.spools).where(eq(schema.spools.id, spoolId)).get();
  if (!s) throw new AppError("stock.error.spoolNotFound");
  const st = storedT(db);
  const set: Partial<typeof schema.spools.$inferInsert> = { updatedAt: new Date().toISOString() };
  let remainingAfter: number | null = null;
  let delta: number | null = null;
  let estimate = v.isEstimate;

  if (v.type === "measure") {
    remainingAfter = v.remainingG;
    set.remainingG = v.remainingG;
    set.remainingOrigin = v.isEstimate ? "estimate" : "measured";
    if (!v.isEstimate) set.lastMeasuredAt = v.at;
    if (s.remainingG !== null && v.remainingG !== null) delta = v.remainingG - s.remainingG;
  } else if (v.type === "print_use") {
    delta = -(v.usedG as number);
    const base = s.remainingG ?? (s.status === "sealed" || s.remainingOrigin === null ? s.initialWeightG : null);
    if (base !== null && base !== undefined) {
      remainingAfter = Math.max(0, base - (v.usedG as number));
      set.remainingG = remainingAfter;
      set.remainingOrigin = "estimate";
    }
    estimate = true;
    if (s.status === "sealed") {
      set.status = "open";
      set.openedAt = s.openedAt ?? v.at.slice(0, 10);
    }
  } else if (v.type === "status" && v.newStatus) {
    set.status = v.newStatus;
    if (v.newStatus === "open" && !s.openedAt) set.openedAt = v.at.slice(0, 10);
    if (v.newStatus === "empty") {
      set.remainingG = 0;
      set.remainingOrigin = "measured";
      remainingAfter = 0;
    }
    audit(
      "spool",
      spoolId,
      "status",
      st("audit.spool.status", { code: s.code, from: st(spoolStatusKey(s.status)), to: st(spoolStatusKey(v.newStatus)) }),
      db,
    );
  } else if (v.type === "dry") {
    set.moistureState = st("stock.moistureDried", { date: v.at.slice(0, 10) });
  }

  db.insert(schema.spoolEvents)
    .values({
      spoolId,
      type: v.type,
      at: v.at,
      deltaG: delta,
      remainingG: remainingAfter,
      isEstimate: estimate,
      dryTempC: v.dryTempC,
      dryHours: v.dryHours,
      note: v.type === "status" && v.newStatus ? [st(spoolStatusKey(v.newStatus)), v.note].filter(Boolean).join(" – ") : v.note,
    })
    .run();
  db.update(schema.spools).set(set).where(eq(schema.spools.id, spoolId)).run();
  reindexProfile(s.profileId, db);
}
