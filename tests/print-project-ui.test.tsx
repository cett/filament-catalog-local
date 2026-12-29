import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setPrintProjectAction } from "@/app/actions";
import CostsPage from "@/app/costs/page";
import PrintsPage from "@/app/prints/page";
import { ProjectDatalist } from "@/components/project-datalist";
import { getDb, schema } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { addPrintEntry } from "@/server/stock/print-entry";
import { profile } from "./helpers";

// The project on the pages: the cost line's link and the print list it opens, the suggestions, and the list's filters.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
  usePathname: () => "/prints",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const noSpool = {
  status: "sealed",
  initialWeightG: 20000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

const db = () => getDb();
let spoolId: number;

beforeAll(() => setSetting("language", "en"));
beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  spoolId = addSpool(createProfile(profile({ sku: `UI-${Math.random()}`, colorName: "Red" })), { ...noSpool }).id;
});

const add = (name: string, project: string | null, failed = false) =>
  addPrintEntry({ name, project, at: "2026-08-01", failed, lines: [{ spoolId, usedG: 10 }] });

const decode = (html: string) => html.replace(/&amp;/g, "&");
const page = async (el: Promise<React.ReactNode>) => decode(renderToStaticMarkup(<I18nProvider locale="en">{await el}</I18nProvider>));
const costs = (sp: Record<string, string>) => page(CostsPage({ searchParams: Promise.resolve(sp) }));
const prints = (sp: Record<string, string>) => page(PrintsPage({ searchParams: Promise.resolve(sp) }));
/** The names of the listed rows, from the links to the print pages. */
const listed = (html: string) => [...html.matchAll(/href="\/prints\/\d+"[^>]*>([^<]*)</g)].map((m) => m[1]).sort();

describe("the costs page's project lines", () => {
  it("links a line to the print list with its key, the resolved window and every active filter", async () => {
    add("Chair", "Garage", true);
    const html = await costs({ period: "all", maker: "", color: "Red", outcome: "failed", from: "2026-01-01" });
    expect(html).toContain('href="/prints?group=p%3Agarage&from=2026-01-01&color=Red&outcome=failed"');
  });

  it("says which kind a line is", async () => {
    add("Chair", "Garage");
    add("Vase", null);
    const html = await costs({ period: "all" });
    expect(html).toMatch(/group=p%3Agarage"[^>]*>Garage<\/a> <span class="badge">project</);
    expect(html).toMatch(/group=n%3Avase"[^>]*>Vase<\/a> <span class="badge">model</);
  });
});

describe("the print list", () => {
  it("with a group keeps it in the filter form, and the notice's link drops it", async () => {
    add("Chair", "Garage");
    add("Vase", null);
    const html = await prints({ group: "p:garage", color: "Red" });
    expect(listed(html)).toEqual(["Chair"]);
    expect(html).toContain('<input type="hidden" name="group" value="p:garage"/>');
    expect(html).toContain('href="/prints?color=Red"');
    expect(await prints({})).not.toContain("These are the prints of one row");
  });

  it("filters by project and outcome, and the old failed=1 address still means failed", async () => {
    add("Chair", "Garage", true);
    add("Table", "Garage");
    add("Vase", null);
    expect(listed(await prints({ project: "Garage" }))).toEqual(["Chair", "Table"]);
    expect(listed(await prints({ failed: "1" }))).toEqual(["Chair"]);
    expect(listed(await prints({ outcome: "ok" }))).toEqual(["Table", "Vase"]);
    expect(listed(await prints({ outcome: "ok", failed: "1" }))).toEqual(["Table", "Vase"]);
  });

  it("shows the project under the name", async () => {
    add("Chair", "Garage");
    expect(await prints({})).toContain('<span class="block text-xs text-muted">Garage</span>');
  });
});

describe("the list's project action", () => {
  it("sets the typed project, refuses an empty one, and clears on its own mode", async () => {
    const id = add("Chair", null);
    const fd = (text: string) => {
      const data = new FormData();
      data.set("ids", String(id));
      data.set("setProject", text);
      return data;
    };
    const project = () => db().select().from(schema.prints).where(eq(schema.prints.id, id)).get()!.project;
    await expect(setPrintProjectAction("set", fd("Garage"))).rejects.toThrow("REDIRECT /prints?ok=");
    expect(project()).toBe("Garage");
    await expect(setPrintProjectAction("set", fd("  "))).rejects.toThrow("REDIRECT /prints?err=");
    expect(project()).toBe("Garage");
    // the text of the input is posted with a clear too, and is not read
    await expect(setPrintProjectAction("clear", fd("Attic"))).rejects.toThrow("REDIRECT /prints?ok=");
    expect(project()).toBeNull();
  });
});

describe("the project suggestions", () => {
  it("are one datalist with each project once, and nothing without a project", async () => {
    add("Vase", null);
    expect(renderToStaticMarkup(<ProjectDatalist />)).toBe("");
    add("Chair", "Garage");
    add("Table", "garage ");
    expect(renderToStaticMarkup(<ProjectDatalist />)).toMatch(
      /^<datalist id="print-projects"><option value="garage"(\/>|><\/option>)<\/datalist>$/i,
    );
    const html = await prints({});
    expect(html.match(/<datalist/g)).toHaveLength(1);
    db().delete(schema.spoolEvents).run();
    db().delete(schema.prints).where(eq(schema.prints.project, "Garage")).run();
    expect(await prints({})).not.toContain("<datalist");
  });
});
