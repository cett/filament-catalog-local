// Golden pins of the data page (src/app/data/page.tsx), written BEFORE the template adoption of stage B. Same mechanics as
// tests/golden/catalog-page.test.ts and tests/golden/pin.ts (frozen clock, SQL default timestamps rewritten, server actions replaced
// by "action:<name>", files written once on the old code with UPDATE_GOLDEN=1).
//
// What is fixed here, and why:
//  - the machine paths: the page prints dataLocations() (the data folder and the upload folder of the machine). The test replaces
//    that ONE function with fixed example paths (the rest of the module, recentAuditEvents, stays real). The mock decides
//    `uploadsOutside`, so both branches of the page (the extra "uploads folder" row or not) are pinned; the real function is covered
//    by its own cells (tests/pages-other.test.ts and the data-overview cells);
//  - the time zone: fm.dateTime() has NO timeZone, so the audit timestamps follow the machine. TZ is fixed to UTC at the top;
//  - the audit list: the page shows the newest 60 events. The fixtures hold 63 events, so the limit cuts (the three oldest are
//    not on the page), an event without an entity id, one with entity id 0 (falsy: no "#0") and one with a number, the four known
//    entities, and a summary with a quote, an ampersand and angle brackets.
// The empty database cell (no events, no demo data) comes first; the demo data is a flag on a profile (hasDemo), removed again
// for the last cell.
//
// Coverage (v8, the three R6 pins together, over src/app/data/page.tsx): every branch of the render is reached; the only code not
// reached is `generateMetadata` (lines 9-12, a separate export of the page, not part of a render).
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import DataPage from "@/app/data/page";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { routerStub } from "../next-stubs";
import { renderPage } from "../render-page";
import { fixTimestamps, pin } from "./pin";

process.env.TZ = "UTC";

const locations = vi.hoisted(() => ({ outside: false }));
vi.mock("@/server/data-overview", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return {
    ...real,
    dataLocations: () => ({
      dataDir: "/data/example",
      uploadDir: locations.outside ? "/srv/uploads-example" : "/data/example/uploads",
      uploadsOutside: locations.outside,
    }),
  };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("../next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/data",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

type SP = { ok?: string; err?: string };
const cell = async (name: string, sp: SP = {}, locale: "en" | "hu" = "en") => {
  setSetting("language", locale);
  pin(`data-${name}`, await renderPage(DataPage({ searchParams: Promise.resolve(sp) })));
};

function buildFixtures(): void {
  const db = getDb();
  createProfile({ manufacturer: "Acme", productName: "Alpha", materialFamily: "PETG" }); // writes one audit event of its own
  db.update(schema.materialProfiles).set({ isDemo: true }).where(eq(schema.materialProfiles.id, 1)).run();
  const entities = ["profile", "purchase", "spool", "system"];
  for (let i = 0; i < 62; i++) {
    db.insert(schema.auditEvents)
      .values({
        entity: entities[i % 4],
        entityId: i % 5 === 0 ? null : i % 5 === 1 ? 0 : i,
        action: ["create", "update", "status", "delete"][i % 4],
        summary: i % 7 === 0 ? `Event ${i}: "quoted" & <tagged>` : `Event ${i}`,
      })
      .run();
  }
  fixTimestamps();
}

describe("golden pins of the data page", () => {
  beforeAll(() => {
    vi.setSystemTime(new Date("2026-03-10T09:30:00.000Z"));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  describe("empty database", () => {
    it("no events, no demo data", () => cell("empty-en"));
  });

  describe("the fixtures", () => {
    beforeAll(() => {
      setSetting("language", "en");
      buildFixtures();
    });

    it("demo data present, uploads inside the data folder, en", () => cell("list-en"));
    it("demo data present, uploads inside the data folder, hu", () => cell("list-hu", {}, "hu"));
    it("uploads outside the data folder", async () => {
      locations.outside = true;
      try {
        await cell("outside-en");
      } finally {
        locations.outside = false;
      }
    });
    it("a flash message: ok", () => cell("flash-ok", { ok: "Saved & done <1>" }));
    it("a flash message: error", () => cell("flash-err", { err: "Could not save & retry" }));
    it("no demo data", async () => {
      getDb().update(schema.materialProfiles).set({ isDemo: false }).where(eq(schema.materialProfiles.id, 1)).run();
      await cell("nodemo-en");
    });
  });
});
