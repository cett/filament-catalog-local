import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { addNoteAction, deleteProfileAction, saveProfileAction } from "@/app/actions";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

// next/navigation's redirect throws; the test turns it into a value it can read. next/cache and next/headers are inert.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  throw new Error("expected a redirect");
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

describe("server actions: a form is read, the change is made, and the user is redirected with a message", () => {
  it("deleting a profile without spools goes back to the catalog with the success message", async () => {
    const id = createProfile(profile({ productName: "To delete" }));
    const to = await redirectOf(deleteProfileAction(form({ id: String(id) })));
    expect(to.startsWith("/catalog?ok=")).toBe(true);
    expect(getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.id, id)).all()).toHaveLength(0);
  });

  it("adding a note to a profile redirects to its notes section with the success message, and stores the note", async () => {
    const id = createProfile(profile());
    const to = await redirectOf(addNoteAction(form({ profileId: String(id), body: "dried overnight", notedAt: "2026-04-01" })));
    expect(to.startsWith(`/filaments/${id}?`)).toBe(true);
    expect(to).toContain("#jegyzetek");
    const notes = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, id)).all();
    expect(notes.map((n) => n.body)).toEqual(["dried overnight"]);
  });

  it("saving a profile with an invalid form returns the errors and changes nothing", async () => {
    const before = getDb().select().from(schema.materialProfiles).all().length;
    const state = await saveProfileAction({ errors: [] }, form({ id: "", "f.manufacturer": "", "f.productName": "" }));
    expect(state.errors.length).toBeGreaterThan(0);
    expect(getDb().select().from(schema.materialProfiles).all().length).toBe(before);
  });
});
