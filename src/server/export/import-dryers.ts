import { asc, eq } from "drizzle-orm";
import { schema, type DBX } from "@/db/client";
import type { TFn } from "@/i18n/core";
import { translateError } from "@/i18n/errors";
import { dryerInput, dryerNameKey } from "../equipment";
import type { exportFileSchema } from "./import-schema";

// The dryers of an imported file, brought in before the places that name them. A dryer is matched to a stored one by its name,
// the way two stored dryers may not share one; a stored dryer is never changed. A row that breaks a rule is left out and
// named; the file is not refused for it.

type FileDryer = ReturnType<typeof exportFileSchema.parse>["dryers"][number];

export function importDryers(rows: FileDryer[], tx: DBX, errors: string[], t: TFn): void {
  if (rows.length === 0) return;
  const T = schema.dryerProfiles;
  const stored = tx.select({ name: T.name }).from(T).all();
  // a nameless dryer matches nothing, so it only goes into an empty list: a second import must not add it again
  const wasEmpty = stored.length === 0;
  const names = new Set(stored.map((d) => dryerNameKey(d.name)));
  let first: number | null = null;
  let marked: number | null = null;
  rows.forEach((row, i) => {
    const read = dryerInput.safeParse({
      name: row.name,
      minC: row.min_c,
      maxC: row.max_c,
      zones: row.zones,
      capacitySpools: row.capacity_spools,
      powerW: row.power_w,
    });
    if (!read.success) {
      errors.push(t("import.error.dryer", { row: i + 1, message: translateError(read.error, t)[0] ?? "" }));
      return;
    }
    const v = read.data;
    if (Object.values(v).every((x) => x === null)) return;
    const key = dryerNameKey(v.name);
    if (key === null ? !wasEmpty : names.has(key)) return;
    if (key !== null) names.add(key);
    const { id } = tx
      .insert(T)
      .values({ ...v, active: false })
      .returning({ id: T.id })
      .get();
    first ??= id;
    if (row.default === true) marked ??= id;
  });
  // exactly one default: the one the file marks when the list was empty, else the stored one stays
  if (tx.select({ id: T.id }).from(T).where(eq(T.active, true)).get()) return;
  const heir = marked ?? first ?? tx.select({ id: T.id }).from(T).orderBy(asc(T.id)).get()?.id;
  if (heir !== undefined) tx.update(T).set({ active: true }).where(eq(T.id, heir)).run();
}
