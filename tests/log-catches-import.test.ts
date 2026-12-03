// The two import catches that used to drop their cause: importFileAction (the file cannot be read) and importJsonExport (one source
// of a profile is invalid). Each now writes one warn line, and what the user gets is exactly what it was. The lines must carry no
// user data: no file name, no file content (the message of a JSON.parse error quotes a piece of the file), no profile or source value.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { importFileAction } from "@/app/actions";
import { tFor } from "@/i18n/core";
import { importJsonExport } from "@/server/export";
import { setSetting } from "@/server/settings";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// the real importJsonExport, except when a cell asks it to fail with a given error (a system or database error has a code)
const forced = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock("@/server/export", async (original) => {
  const real = await original<typeof import("@/server/export")>();
  return {
    ...real,
    importJsonExport: (...args: Parameters<typeof real.importJsonExport>) => {
      if (forced.error) throw forced.error;
      return real.importJsonExport(...args);
    },
  };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const en = tFor("en");
beforeAll(() => setSetting("language", "en"));

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  forced.error = null;
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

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
const fileForm = (name: string, text: string) => {
  const fd = new FormData();
  fd.append("file", new File([text], name));
  return fd;
};
const lines = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.map((c: unknown[]) => JSON.parse(String(c[0])));

describe("importFileAction: an unreadable file is logged by the kind of error only", () => {
  it("writes one warn line with the event and the error name, and redirects with the same message as before", async () => {
    const url = await redirectOf(importFileAction(fileForm("export.json", "{ not json")));
    expect(url).toBe(`/data?err=${encodeURIComponent(en("data.import.unreadable"))}`);
    const [only, ...rest] = lines(warn);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ level: "warn", event: "import_file.unreadable", err: "SyntaxError" });
    expect(Object.keys(only)).toEqual(["level", "event", "ts", "err"]);
    expect(error).not.toHaveBeenCalled();
  });

  it("adds the string code of a system or database error, and still not its message", async () => {
    forced.error = Object.assign(new Error("EACCES: permission denied, open '/home/someone/secret-folder/db.sqlite'"), { code: "EACCES" });
    const url = await redirectOf(importFileAction(fileForm("export.json", "{}")));
    expect(url).toBe(`/data?err=${encodeURIComponent(en("data.import.unreadable"))}`);
    const [only, ...rest] = lines(warn);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ level: "warn", event: "import_file.unreadable", err: "Error", code: "EACCES" });
    expect(Object.keys(only)).toEqual(["level", "event", "ts", "err", "code"]);
    for (const leak of ["secret-folder", "someone", "permission denied", "db.sqlite"])
      expect(String(warn.mock.calls[0][0])).not.toContain(leak);
  });

  it("logs a thrown value that is not an Error as non-error, with nothing of what it holds", async () => {
    forced.error = "SECRET-THROWN-TEXT" as unknown as Error;
    await redirectOf(importFileAction(fileForm("export.json", "{}")));
    expect(lines(warn)).toMatchObject([{ event: "import_file.unreadable", err: "non-error" }]);
    expect(String(warn.mock.calls[0][0])).not.toContain("SECRET");
  });

  it("carries neither the file name nor a piece of the content, although the parse error quotes one", async () => {
    // JSON.parse says: Unexpected token 'S', "SECRET-CON"... is not valid JSON: the message holds the start of the file
    const content = "SECRET-CONTENT-17 not json at all";
    expect(() => JSON.parse(content)).toThrow(/SECRET/);
    await redirectOf(importFileAction(fileForm('we"ird<name>&file.json', content)));
    const raw = String(warn.mock.calls[0][0]);
    for (const leak of ["SECRET", "CONTENT", "ird", "name", "<", ">", "&", ".json"]) expect(raw).not.toContain(leak);
  });

  it("writes nothing for a good file, an empty form and a file that is too large", async () => {
    const good = fileForm(
      "export.json",
      JSON.stringify({ format: "filament-catalog-export", version: 1, profiles: [], purchases: [], spools: [] }),
    );
    await redirectOf(importFileAction(good));
    await redirectOf(importFileAction(new FormData()));
    const big = new FormData();
    big.append("file", new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.json"));
    await redirectOf(importFileAction(big));
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("importJsonExport: an invalid source is logged by its error, and still reported with the profile reference", () => {
  const fields = (o: Record<string, unknown> = {}) => ({
    manufacturer: "LogCo",
    brand: "LogBrand",
    product_name: "Log profile",
    sku: "LOG-1",
    material_family: "PLA",
    material_name_raw: "PLA",
    color_name: "Green",
    diameter_mm: 1.75,
    net_weight_g: 1000,
    ...o,
  });
  // every file names a profile that does not exist yet (a matching profile would be skipped together with its sources)
  let n = 0;
  const exportFile = (sources: Record<string, unknown>[]) => ({
    format: "filament-catalog-export",
    version: 1,
    profiles: [{ ref: 77, fields: fields({ sku: `LOG-${++n}`, product_name: `Log profile ${n}` }), sources }],
    purchases: [],
    spools: [],
  });

  it("writes one warn line per bad source, and the report line is unchanged", () => {
    const report = importJsonExport(
      exportFile([
        { ref: 1, url: "not a url at all", title: "Bad source one", source_type: "seller" },
        { ref: 2, url: "https://example.test/ok", title: "Good source", source_type: "manufacturer" },
        { ref: 3, url: "javascript:alert(1)", title: "Bad source two", source_type: "seller" },
      ]),
      en,
    );
    expect(report.errors).toEqual([en("import.error.badSource", { ref: 77 }), en("import.error.badSource", { ref: 77 })]);
    const all = lines(warn);
    expect(all).toHaveLength(2);
    for (const line of all) {
      expect(line).toMatchObject({ level: "warn", event: "import_json.bad_source" });
      expect(Object.keys(line)).toEqual(["level", "event", "ts", "err"]);
      expect(line.err).toMatch(/^ZodError: /);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it("carries no value of the source or of the profile", () => {
    importJsonExport(exportFile([{ ref: 1, url: "not a url at all", title: "Bad source one", source_type: "seller" }]), en);
    const raw = String(warn.mock.calls[0][0]);
    for (const leak of ["not a url at all", "Bad source one", "Log profile", "LogCo", "LOG-"]) expect(raw).not.toContain(leak);
  });

  // The line of this event keeps the message of the error (errFields), unlike the file one: the message here is a validation issue
  // that names the field and the limit, and it holds no value of the source. Each case puts a marker into the field it breaks.
  it.each([
    ["url", { url: "https://example.test/" + "MARK-URL-".repeat(250) }, /"path": \[\s*"url"\s*\]/, "<=2000 characters"],
    ["title", { title: "MARK-TITLE-".repeat(40) }, /"path": \[\s*"title"\s*\]/, "<=300 characters"],
    ["fields", { fields: ["MARK-FIELD-".repeat(10)] }, /"path": \[\s*"fields",\s*0\s*\]/, "<=80 characters"],
    ["retrieved_at", { retrieved_at: "MARK-RETRIEVED-".repeat(4) }, /"path": \[\s*"retrievedAt"\s*\]/, "<=40 characters"],
  ])("keeps the message that names the broken %s and the limit, and none of its value", (_name, broken, path, limit) => {
    const source = { ref: 1, url: "https://example.test/ok", title: "Fine title", source_type: "seller", ...broken };
    const report = importJsonExport(exportFile([source]), en);
    expect(report.errors).toEqual([en("import.error.badSource", { ref: 77 })]);
    const [line, ...rest] = lines(warn);
    expect(rest).toEqual([]);
    expect(line.err).toMatch(/^ZodError: /);
    expect(line.err).toMatch(path);
    expect(line.err).toContain(limit);
    expect(line.err.length).toBeLessThanOrEqual(300);
    expect(line).not.toHaveProperty("code");
    expect(String(warn.mock.calls[0][0])).not.toContain("MARK");
  });

  it("a source with an invalid source_type and another with a title over 300 characters: only the title one is skipped, and neither sentinel is in the log", () => {
    const report = importJsonExport(
      exportFile([
        { ref: 1, url: "https://example.test/a", title: "Type sentinel source", source_type: "SENTINEL-TYPE-not-a-type" },
        { ref: 2, url: "https://example.test/b", title: "SENTINEL-TITLE-" + "t".repeat(300), source_type: "seller" },
      ]),
      en,
    );
    // an unknown source_type is not an error: the import reads it as "secondary" (so it is not skipped and writes no line)
    expect(report.errors).toEqual([en("import.error.badSource", { ref: 77 })]);
    const [line, ...rest] = lines(warn);
    expect(rest).toEqual([]);
    expect(Object.keys(line)).toEqual(["level", "event", "ts", "err"]);
    expect(line.err).toMatch(/"path": \[\s*"title"\s*\]/);
    expect(line.err).toContain("<=300 characters");
    expect(line.err).not.toContain("sourceType");
    expect(String(warn.mock.calls[0][0])).not.toContain("SENTINEL");
    expect(String(warn.mock.calls[0][0])).not.toContain("Type sentinel");
  });

  it("one source with both an invalid source_type and a title over 300 characters gives one line that names the title only", () => {
    const report = importJsonExport(
      exportFile([
        { ref: 1, url: "https://example.test/ok", title: "SENTINEL-TITLE-" + "t".repeat(300), source_type: "SENTINEL-TYPE-not-a-type" },
      ]),
      en,
    );
    expect(report.errors).toEqual([en("import.error.badSource", { ref: 77 })]);
    const [line, ...rest] = lines(warn);
    expect(rest).toEqual([]);
    expect(line.err).toMatch(/"path": \[\s*"title"\s*\]/);
    expect(line.err).not.toContain("sourceType");
    expect(String(warn.mock.calls[0][0])).not.toContain("SENTINEL");
  });

  it("writes nothing when every source is valid", () => {
    const report = importJsonExport(
      exportFile([{ ref: 1, url: "https://example.test/ok", title: "Good source", source_type: "manufacturer" }]),
      en,
    );
    expect(report.errors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });
});
