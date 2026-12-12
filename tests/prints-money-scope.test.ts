import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { fmtMoney, makeFormat } from "@/lib/format";
import { SYSTEM_CURRENCY_KEY } from "@/lib/system-currency";
import { getMoneyScope, setSystemCurrency } from "@/server/system-currency";

// The print list and the print page show a cost in the system currency when every purchase is in it (the same scope as the
// purchases page). The helper chain is tested on the real database; the two pages are pinned by reading their source, so a
// page that formats with the bare locale again fails here.

const ROOT = path.resolve(__dirname, "..");
const PAGES = ["src/app/prints/page.tsx", "src/app/prints/[id]/page.tsx"];

beforeEach(() => {
  getSqlite().prepare("delete from purchases").run();
  getSqlite().prepare("delete from settings where key = ?").run(SYSTEM_CURRENCY_KEY);
});

describe("a print cost follows the system currency", () => {
  it("with no purchases yet the system currency is the scope, and a HUF cost shows in it", () => {
    setSystemCurrency("EUR");
    const scope = getMoneyScope();
    expect(scope).toEqual({ currency: "EUR", uniform: true });
    expect(makeFormat("hu", scope).money(10, "HUF")).toBe(fmtMoney(10, "EUR", "hu"));
  });

  it("a purchase in another currency switches the scope to the row currency", () => {
    setSystemCurrency("EUR");
    getDb().insert(schema.purchases).values({ purchasedAt: "2026-05-01", seller: "Shop A", currency: "USD" }).run();
    const scope = getMoneyScope();
    expect(scope.uniform).toBe(false);
    expect(makeFormat("hu", scope).money(10, "USD")).toBe(fmtMoney(10, "USD", "hu"));
  });
});

describe("the print pages use the money scope", () => {
  it.each(PAGES)("%s formats with the scope, not the bare locale", (page) => {
    const src = fs.readFileSync(path.join(ROOT, page), "utf8");
    expect(src).toContain("makeFormat(locale, getMoneyScope())");
    expect(src).not.toMatch(/makeFormat\(locale\)/);
  });

  it("the print list no longer uses the purchases-only empty start", () => {
    const src = fs.readFileSync(path.join(ROOT, "src/app/prints/page.tsx"), "utf8");
    expect(src).not.toContain("EmptyStart");
    expect(src).toContain('href="/prints/new"');
  });
});
