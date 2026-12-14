import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DATABASE_URL,
  DEFAULT_UPLOAD_DIR,
  ENV_VARS,
  databaseUrl,
  allowedHostsSetting,
  isDevelopment,
  quitEnabled,
  RETIRED_ENV_VARS,
  retiredEnvSet,
  uploadDirSetting,
} from "@/config/env";

afterEach(() => vi.unstubAllEnvs());

const ROOT = path.resolve(__dirname, "..");

describe("the getters read the environment when asked, exactly as the code did before", () => {
  it("databaseUrl: the default when absent, the value as it is otherwise (an empty one too)", () => {
    vi.stubEnv("DATABASE_URL", undefined as unknown as string);
    expect(databaseUrl()).toBe("file:./data/filament-catalog.db");
    expect(databaseUrl()).toBe(DEFAULT_DATABASE_URL);
    vi.stubEnv("DATABASE_URL", "file:/tmp/x.db");
    expect(databaseUrl()).toBe("file:/tmp/x.db");
    vi.stubEnv("DATABASE_URL", "");
    expect(databaseUrl()).toBe("");
  });

  it("uploadDirSetting: the default when absent, the value as it is otherwise (an empty one too)", () => {
    vi.stubEnv("UPLOAD_DIR", undefined as unknown as string);
    expect(uploadDirSetting()).toBe("./data/uploads");
    expect(uploadDirSetting()).toBe(DEFAULT_UPLOAD_DIR);
    vi.stubEnv("UPLOAD_DIR", "/srv/up");
    expect(uploadDirSetting()).toBe("/srv/up");
    vi.stubEnv("UPLOAD_DIR", "");
    expect(uploadDirSetting()).toBe("");
  });

  it("retiredEnvSet: names the removed catalogue variable only while it is set, never its value", () => {
    expect(RETIRED_ENV_VARS).toEqual(["FILAMENT_CATALOG_SPOOLMANDB_URL"]);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", undefined as unknown as string);
    expect(retiredEnvSet()).toEqual([]);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "https://mirror.example.test/f.json");
    expect(retiredEnvSet()).toEqual(["FILAMENT_CATALOG_SPOOLMANDB_URL"]);
    vi.stubEnv("FILAMENT_CATALOG_SPOOLMANDB_URL", "");
    expect(retiredEnvSet()).toEqual(["FILAMENT_CATALOG_SPOOLMANDB_URL"]);
  });

  it("allowedHostsSetting: an empty string when absent, the value as it is otherwise (the proxy parses it)", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", undefined as unknown as string);
    expect(allowedHostsSetting()).toBe("");
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "filament.home, 192.0.2.20");
    expect(allowedHostsSetting()).toBe("filament.home, 192.0.2.20");
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "");
    expect(allowedHostsSetting()).toBe("");
  });

  it("quitEnabled: only the exact value 1", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", "1");
    expect(quitEnabled()).toBe(true);
    for (const off of ["", "0", "true", "yes", " 1", "1 ", "11"]) {
      vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", off);
      expect(quitEnabled(), `value ${JSON.stringify(off)}`).toBe(false);
    }
    vi.stubEnv("FILAMENT_CATALOG_ALLOW_QUIT", undefined as unknown as string);
    expect(quitEnabled()).toBe(false);
  });

  it("isDevelopment: only the exact value development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(isDevelopment()).toBe(true);
    for (const other of ["production", "test", "", "Development"]) {
      vi.stubEnv("NODE_ENV", other);
      expect(isDevelopment(), `value ${JSON.stringify(other)}`).toBe(false);
    }
  });

  it("a change between two calls is seen (nothing is cached at start-up)", () => {
    vi.stubEnv("DATABASE_URL", "file:a.db");
    expect(databaseUrl()).toBe("file:a.db");
    vi.stubEnv("DATABASE_URL", "file:b.db");
    expect(databaseUrl()).toBe("file:b.db");
  });
});

describe("the list of variables and .env.example stay in step", () => {
  const example = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
  // a variable line is `NAME=value`, commented out or not; prose comments never contain an equals sign
  const lines = [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=(.*)$/gm)].map((m) => ({ name: m[1], value: m[2] }));

  it("lists exactly the variables of ENV_VARS, each once and in the same order", () => {
    expect(lines.map((l) => l.name)).toEqual(ENV_VARS.map((v) => v.name));
  });

  it("shows each default as it is in the code, and an empty value where there is none", () => {
    for (const spec of ENV_VARS) {
      const line = lines.find((l) => l.name === spec.name);
      expect(line?.value, spec.name).toBe(spec.defaultValue ?? "");
    }
  });

  it("repeats each description above its variable", () => {
    for (const spec of ENV_VARS) {
      // the example drops the Markdown-like quotes the TypeScript text uses and lower-cases nothing else
      const text = spec.description.replaceAll('"', "").replaceAll("\\\\", "\\");
      expect(example, spec.name).toContain(`# ${text}\n# ${spec.name}=`);
    }
  });

  it("has unique names, and every default is a plain string", () => {
    const names = ENV_VARS.map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
    for (const v of ENV_VARS) expect(v.defaultValue === null || typeof v.defaultValue === "string").toBe(true);
  });
});

describe("no variable is used that the list does not know", () => {
  // a retired variable is still a known name: the catalogue one is read as a starting value (legacyCatalogSetting)
  const known = new Set([...ENV_VARS.map((v) => v.name), ...RETIRED_ENV_VARS]);

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
    });

  it("every process.env.NAME in src is in the list", () => {
    for (const file of walk(path.join(ROOT, "src"))) {
      for (const m of fs.readFileSync(file, "utf8").matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        expect(known.has(m[1]), `${path.relative(ROOT, file)}: ${m[1]}`).toBe(true);
      }
    }
  });

  it("every FILAMENT_CATALOG_* name the launcher uses is in the list (the launcher is only read, never changed)", () => {
    const launcher = fs.readFileSync(path.join(ROOT, "scripts", "win", "launcher.cjs"), "utf8");
    const used = new Set([...launcher.matchAll(/\bFILAMENT_CATALOG_[A-Z_]+\b/g)].map((m) => m[0]));
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) expect(known.has(name), name).toBe(true);
  });
});
