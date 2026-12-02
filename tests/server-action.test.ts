import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { tFor } from "@/i18n/core";
import { AppError, appMsg } from "@/i18n/errors";
import { back, flashUrl, guard, runForm, stringEntries, zmsg } from "@/server/action";

// The action helpers in isolation: the flash URL as a pure string (against the old template copied verbatim), the order
// of revalidate and redirect, and that `guard` revalidates on the error branch too. Both mocks write to one log.

const log = vi.hoisted(() => [] as string[]);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    log.push(`redirect ${url}`);
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => {
    log.push(`revalidate ${args.join(" ")}`);
  },
}));
vi.mock("@/i18n/server", async () => {
  const { tFor: tForLocale } = await import("@/i18n/core");
  return { getT: async () => ({ t: tForLocale("hu"), locale: "hu" }) };
});

const t = tFor("hu");

/** The `back` template of the code before this module existed, copied verbatim: the oracle for flashUrl. */
const legacyUrl = (path: string, kind: "ok" | "err", msg: string, hash = ""): string =>
  `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}${hash}`;

/** Runs `run` with a clean log and returns the calls it made; the mocked redirect is turned into the URL. */
async function calls(run: () => unknown): Promise<string[]> {
  log.length = 0;
  try {
    await run();
  } catch (e) {
    if (!(e instanceof Error && e.message.startsWith("REDIRECT:"))) throw e;
  }
  return [...log];
}

describe("flashUrl", () => {
  const PATHS = ["/filaments/1", "/catalog", "/purchases?page=2", "/catalog?q=a&b=c", "/", "", "/a?", "/a#x"];
  const HASHES = ["", "#jegyzetek", "#a b", "#"];
  const MESSAGES = [
    "",
    "plain",
    "a & b",
    "50% done",
    "x#y",
    "two words",
    'say "hi"',
    "it's",
    "árvíztűrő tükörfúrógép",
    "emoji 🙂 ok",
    "a=b&c=d?e",
    '""',
    "line\nbreak",
    "·",
  ];

  it("matches the old template byte for byte over every path, kind, hash and message (Object.is)", () => {
    let checked = 0;
    for (const path of PATHS)
      for (const kind of ["ok", "err"] as const)
        for (const hash of HASHES)
          for (const msg of MESSAGES) {
            expect(Object.is(flashUrl(path, kind, msg, hash), legacyUrl(path, kind, msg, hash))).toBe(true);
            checked++;
          }
    expect(checked).toBe(PATHS.length * 2 * HASHES.length * MESSAGES.length);
  });

  it("defaults the hash to an empty string, exactly like the old template", () => {
    for (const path of PATHS)
      for (const msg of MESSAGES) expect(Object.is(flashUrl(path, "ok", msg), legacyUrl(path, "ok", msg))).toBe(true);
  });

  it("is not a tautology: literal expectations for the two joins, the encoding and the hash", () => {
    expect(flashUrl("/a", "ok", "x & y")).toBe("/a?ok=x%20%26%20y");
    expect(flashUrl("/a?p=1", "err", "bad")).toBe("/a?p=1&err=bad");
    expect(flashUrl("/a", "ok", "m", "#h")).toBe("/a?ok=m#h");
    expect(flashUrl("/a?p=1", "err", "50%", "#h")).toBe("/a?p=1&err=50%25#h");
    expect(flashUrl("/a", "ok", "")).toBe("/a?ok=");
    // the hash is appended as it is, never encoded
    expect(flashUrl("/a", "ok", "m", "#a b")).toBe("/a?ok=m#a b");
  });
});

describe("back", () => {
  it("redirects to the flash URL and nothing else", async () => {
    expect(await calls(() => back("/filaments/7", "err", "bad & worse", "#profilok"))).toStrictEqual([
      `redirect ${legacyUrl("/filaments/7", "err", "bad & worse", "#profilok")}`,
    ]);
  });

  it("joins with & when the path already has a query", async () => {
    expect(await calls(() => back("/purchases?page=2", "ok", "done"))).toStrictEqual(["redirect /purchases?page=2&ok=done"]);
  });
});

describe("guard", () => {
  it("success: runs fn exactly once, revalidates the root layout, then redirects with the translated ok message", async () => {
    const fn = vi.fn();
    expect(await calls(() => guard("/filaments/1", "#jegyzetek", "note.added", fn))).toStrictEqual([
      "revalidate / layout",
      `redirect ${legacyUrl("/filaments/1", "ok", t("note.added"), "#jegyzetek")}`,
    ]);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(t("note.added")).not.toBe("note.added");
  });

  it("an AppError revalidates the layout too (the error branch) and redirects with ?err= and the translated message", async () => {
    expect(
      await calls(() =>
        guard("/filaments/1", "#forrasok", "source.added", () => {
          throw new AppError("error.invalidId");
        }),
      ),
    ).toStrictEqual(["revalidate / layout", `redirect ${legacyUrl("/filaments/1", "err", t("error.invalidId"), "#forrasok")}`]);
    expect(t("error.invalidId")).not.toBe("error.invalidId");
  });

  it("joins the distinct messages of a zod error with a middle dot", async () => {
    const schema = z.object({ a: z.string().min(1, appMsg("error.invalidId")), b: z.string().min(1, "second raw message") });
    const out = await calls(() => guard("/x", "", "note.added", () => void schema.parse({ a: "", b: "" })));
    expect(out).toStrictEqual([
      "revalidate / layout",
      `redirect ${legacyUrl("/x", "err", `${t("error.invalidId")} · second raw message`)}`,
    ]);
  });

  it("a plain Error keeps its message, a non-Error throw becomes the unknown-error message", async () => {
    expect(
      await calls(() =>
        guard("/x", "", "note.added", () => {
          throw new Error("raw message");
        }),
      ),
    ).toStrictEqual(["revalidate / layout", `redirect ${legacyUrl("/x", "err", "raw message")}`]);
    expect(
      await calls(() =>
        guard("/x", "", "note.added", () => {
          throw "just a string";
        }),
      ),
    ).toStrictEqual(["revalidate / layout", `redirect ${legacyUrl("/x", "err", t("error.unknown"))}`]);
  });

  it("fn is SYNC: a rejected promise it returns is not awaited, so the ok branch runs (do not widen fn to async)", async () => {
    const late = Promise.reject(new Error("late"));
    late.catch(() => undefined);
    expect(await calls(() => guard("/x", "", "note.added", () => late as unknown as void))).toStrictEqual([
      "revalidate / layout",
      `redirect ${legacyUrl("/x", "ok", t("note.added"))}`,
    ]);
  });

  it("the path and hash the caller passes are used as they are (an empty hash gives no hash)", async () => {
    expect(await calls(() => guard("/catalog?returnTo=1", "", "note.added", () => undefined))).toStrictEqual([
      "revalidate / layout",
      `redirect /catalog?returnTo=1&ok=${encodeURIComponent(t("note.added"))}`,
    ]);
  });
});

describe("zmsg", () => {
  it("translates with the request's translator", async () => {
    expect(await zmsg(new AppError("error.invalidId"))).toStrictEqual([t("error.invalidId")]);
    expect(await zmsg(new Error("raw"))).toStrictEqual(["raw"]);
    expect(await zmsg(42)).toStrictEqual([t("error.unknown")]);
  });
});

describe("stringEntries", () => {
  it("keeps every string entry, skips files, and the last duplicate wins", () => {
    const fd = new FormData();
    fd.append("a", "1");
    fd.append("empty", "");
    fd.append("dup", "first");
    fd.append("dup", "second");
    fd.append("file", new File(["x"], "x.txt"));
    expect(stringEntries(fd)).toStrictEqual({ a: "1", empty: "", dup: "second" });
  });

  it("an empty form gives an empty object", () => {
    expect(stringEntries(new FormData())).toStrictEqual({});
  });
});

describe("runForm", () => {
  it("success: returns the value of run, runs it exactly once, and touches neither revalidate nor redirect", async () => {
    const run = vi.fn(() => 42);
    log.length = 0;
    expect(await runForm(run, { a: "1" })).toStrictEqual({ failed: null, value: 42 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(log).toStrictEqual([]);
  });

  it("a throw becomes exactly { errors, values } (no ok key), translated, with the values handed back as they are", async () => {
    const values = { a: "1", b: "" };
    const out = await runForm(() => {
      throw new AppError("error.invalidId");
    }, values);
    expect(out).toStrictEqual({ failed: { errors: [t("error.invalidId")], values } });
    expect(log).toStrictEqual([]);
  });

  it("a zod error lists its distinct messages, a plain Error keeps its text, a non-Error is the unknown error", async () => {
    const schema = z.object({ a: z.string().min(1, appMsg("error.invalidId")), b: z.string().min(1, "second raw message") });
    expect(await runForm(() => schema.parse({ a: "", b: "" }), {})).toStrictEqual({
      failed: { errors: [t("error.invalidId"), "second raw message"], values: {} },
    });
    expect(
      await runForm(() => {
        throw new SyntaxError("Unexpected token");
      }, {}),
    ).toStrictEqual({ failed: { errors: ["Unexpected token"], values: {} } });
    expect(
      await runForm(() => {
        throw "just a string";
      }, {}),
    ).toStrictEqual({ failed: { errors: [t("error.unknown")], values: {} } });
  });

  it("run is SYNC: a rejected promise it returns is the value, not a failure (do not widen run to async)", async () => {
    const late = Promise.reject(new Error("late"));
    late.catch(() => undefined);
    const out = await runForm(() => late, {});
    expect(out).toStrictEqual({ failed: null, value: late });
  });
});
