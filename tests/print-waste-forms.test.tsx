// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { eq } from "drizzle-orm";
import type { ReactElement } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addPrintEntryAction, addSpoolEventAction, updatePrintAction } from "@/app/actions";
import { PrintEntryForm } from "@/components/print-entry-form";
import { getDb, schema } from "@/db/client";
import { I18nProvider } from "@/i18n/client";
import en from "@/i18n/en.json";
import hu from "@/i18n/hu.json";
import { failReasonKey, FAIL_REASONS } from "@/server/stock/print-waste";
import { setSetting } from "@/server/settings";
import { changeText, parseChange, readChangeForm } from "@/server/spool-event-form";
import { newSpool } from "./capabilities-helpers";

// Waste grams and failure reason on the forms: the three forms send them, the actions read only the one the failed box allows
// (the server forms post both), and the back-dated summary carries them through unchanged.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));
afterEach(cleanup);

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (m) return decodeURIComponent(m[1]);
    throw e;
  }
  throw new Error("the action did not redirect");
}
const lastPrint = () => getDb().select().from(schema.prints).all().at(-1)!;
const facts = (id: number) => {
  const p = getDb().select().from(schema.prints).where(eq(schema.prints.id, id)).get()!;
  return { failed: p.failed, wasteG: p.wasteG, failReason: p.failReason };
};

const used = (spool: { id: number }, over: Record<string, string>) =>
  form({
    profileId: "1",
    spoolId: String(spool.id),
    type: "print_use",
    at: "2026-08-01",
    usedG: "40",
    note: "Part",
    printWasteG: "",
    printFailReason: "",
    ...over,
  });

describe("the used form", () => {
  it("reads the waste of a successful print and the reason of a failed one, and drops the other", async () => {
    await redirectOf(() => addSpoolEventAction(used(newSpool(), { printWasteG: "12,5", printFailReason: "clog" })));
    expect(facts(lastPrint().id)).toEqual({ failed: false, wasteG: 12.5, failReason: null });
    await redirectOf(() => addSpoolEventAction(used(newSpool(), { printFailed: "on", printWasteG: "12", printFailReason: "clog" })));
    expect(facts(lastPrint().id)).toEqual({ failed: true, wasteG: null, failReason: "clog" });
  });

  it("a back-dated event carries them to the summary and back, key for key", () => {
    for (const over of [{ printWasteG: "7" }, { printFailed: "on", printFailReason: "design" }] as Record<string, string>[]) {
      const change = readChangeForm(used(newSpool(), { kind: "add", ...over }), "2026-08-01");
      // the fingerprint of the summary hashes the change as text: the same keys in the same order after the round trip
      expect(changeText(parseChange(changeText(change)))).toBe(changeText(change));
      expect(parseChange(changeText(change))).toEqual(change);
      expect(change).toMatchObject({ input: { printWasteG: over.printWasteG ?? "", printFailReason: over.printFailReason ?? "" } });
    }
  });
});

describe("the multi-spool entry and the edit form", () => {
  const entry = (spool: { id: number }, over: Record<string, string>) =>
    form({ name: "Part", at: "2026-08-01", lines: JSON.stringify([{ spoolId: String(spool.id), usedG: "40" }]), ...over });

  it("the entry action stores what the failed box allows, and says why it refuses", async () => {
    await redirectOf(() => addPrintEntryAction(entry(newSpool(), { wasteG: "5", failReason: "clog" })));
    expect(facts(lastPrint().id)).toEqual({ failed: false, wasteG: 5, failReason: null });
    await redirectOf(() => addPrintEntryAction(entry(newSpool(), { failed: "1", wasteG: "5", failReason: "stopped" })));
    expect(facts(lastPrint().id)).toEqual({ failed: true, wasteG: null, failReason: "stopped" });
    const url = await redirectOf(() => addPrintEntryAction(entry(newSpool(), { wasteG: "41" })));
    expect(url).toContain("err=The waste must be between 0 and the grams of the print (40 g).");
  });

  it("the edit action changes them, follows the failed box, and keeps them when the form lacks the fields", async () => {
    await redirectOf(() => addPrintEntryAction(entry(newSpool(), { wasteG: "5" })));
    const id = lastPrint().id;
    const save = (over: Record<string, string>) =>
      redirectOf(() => updatePrintAction(form({ id: String(id), name: "Part", note: "", ...over })));

    await save({});
    expect(facts(id)).toEqual({ failed: false, wasteG: 5, failReason: null });
    await save({ wasteG: "8", failReason: "clog" });
    expect(facts(id)).toEqual({ failed: false, wasteG: 8, failReason: null });
    await save({ failed: "1", wasteG: "8", failReason: "clog" });
    expect(facts(id)).toEqual({ failed: true, wasteG: null, failReason: "clog" });
    await save({ failed: "1", wasteG: "", failReason: "" });
    expect(facts(id)).toEqual({ failed: true, wasteG: null, failReason: null });
  });

  it("the entry form shows the waste field for a successful print and the reasons for a failed one", () => {
    const ui: ReactElement = (
      <I18nProvider locale="en">
        <PrintEntryForm action={() => undefined} spools={[{ id: 1, label: "S" }]} printers={[]} today="2026-08-01" />
      </I18nProvider>
    );
    const { container } = render(ui);
    expect(container.querySelector('input[name="wasteG"]')).not.toBeNull();
    expect(container.querySelector('select[name="failReason"]')).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Failed print" }));
    expect(container.querySelector('input[name="wasteG"]')).toBeNull();
    const options = [...container.querySelectorAll('select[name="failReason"] option')].map((o) => o.getAttribute("value"));
    expect(options).toEqual(["", ...FAIL_REASONS]);
  });
});

describe("the labels", () => {
  it.each([
    ["hu", hu as Record<string, string>],
    ["en", en as Record<string, string>],
  ])("every reason has a label in %s", (_, messages) => {
    for (const reason of FAIL_REASONS) expect(messages[failReasonKey(reason)]).toBeTruthy();
  });
});
