// Golden pin of the spool forms of the filament detail page for spools whose received-at and opened-at are stored as FULL
// timestamps. The date inputs of the spool form print `s?.receivedAt?.slice(0, 10)` and `s?.openedAt?.slice(0, 10)`: a stored
// "2026-01-12T08:30:00.000Z" must show as "2026-01-12" in the input. Every spool of tests/golden/filament-page.test.ts stores a
// date-only value ("2026-01-01"), for which the slice is a no-op, so dropping it rendered the same bytes (two survivors of the
// spool form adoption). This file closes the gap with NEW cells only; existing golden files are untouched.
//
// The cells were generated ONCE, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/filament-spool-dates.test.ts`, on a clean export
// of the code BEFORE the spool form adoption (the hand-built form), and are never edited or regenerated. Same mechanics as the
// other pins (frozen clock, TZ fixed to UTC, SQL default timestamps rewritten, server actions replaced by "action:<name>").
//
// Fixture: one profile with two spools. Spool 1 has both dates stored as full timestamps (written straight into the database:
// the validated inputs keep a date-only text), spool 2 has only the received date as a timestamp and no opened date, so the
// `?? ""` branch of the opened date is pinned next to the sliced one.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import FilamentPage from "@/app/filaments/[id]/page";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";
import { fixTimestamps, pin } from "./pin";

// before any Date is formatted
process.env.TZ = "UTC";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/filaments",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const cell = async (name: string, lang: string) => {
  setSetting("language", lang);
  pin(
    `filament-spool-dates-${name}`,
    await renderPage(FilamentPage({ params: Promise.resolve({ id: "1" }), searchParams: Promise.resolve({}) })),
  );
};

function buildFixtures(): void {
  const db = getDb();
  createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" });
  const first = addSpool(1, { status: "open", initialWeightG: 1000, remainingG: 400, remainingOrigin: "measured" } as Parameters<
    typeof addSpool
  >[1]);
  const second = addSpool(1, { status: "sealed", initialWeightG: 1000 } as Parameters<typeof addSpool>[1]);
  // stored FULL timestamps: the validated inputs would have kept a date-only text
  db.update(schema.spools)
    .set({ receivedAt: "2026-01-12T08:30:00.000Z", openedAt: "2026-01-20T17:45:00.000Z" })
    .where(eq(schema.spools.id, first.id))
    .run();
  db.update(schema.spools).set({ receivedAt: "2026-02-03T23:59:59.000Z" }).where(eq(schema.spools.id, second.id)).run();
  fixTimestamps();
}

describe("golden pins of the filament page: spool forms with stored timestamps", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
    setSetting("language", "en");
    buildFixtures();
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("the spool forms, English", () => cell("en", "en"));
});
