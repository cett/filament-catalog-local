import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";
import { runScript, tempStore, useStore, type ScriptRun } from "./script-helpers";

// scripts/backup.ts and scripts/restore.ts, run as the commands (`npm run db:backup`, `npm run db:restore`) in the test process
// against a store of their own in the temp directory.

let store: ReturnType<typeof tempStore>;
let restoreEnv: () => void;
beforeEach(() => {
  store = tempStore();
  restoreEnv = useStore(store);
});
afterEach(() => {
  restoreEnv();
  store.cleanup();
});

const backupScript = () => import("../scripts/backup");
const restoreScript = () => import("../scripts/restore");

/** The backup script ends when it has printed the line of the database, or has failed: it works asynchronously. */
const backupDone = (r: ScriptRun) => r.exit !== undefined || r.log.some((l) => l.startsWith("Adatbázis mentve")) || r.error.length > 0;
const runBackup = (args: string[], cwd?: string) => runScript(backupScript, args, { exitThrows: false, until: backupDone, cwd });

const names = (dir: string) => fs.readdirSync(dir).sort();
const profilesIn = (file: string): number => {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM material_profiles").get() as { n: number }).n;
  } finally {
    db.close();
  }
};
const integrityOf = (file: string): unknown => {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return db.pragma("integrity_check", { simple: true });
  } finally {
    db.close();
  }
};
/** A store with `count` profiles, opened and left open (the scripts close it themselves). */
const seedStore = (count: number) => {
  getDb();
  for (let i = 0; i < count; i++) createProfile(profile({ sku: `SKU-${i}` }));
};

describe("scripts/backup.ts: the database and the uploads, kept as the newest N", () => {
  it("writes a consistent copy of the database into ./backups of the working directory and says where", async () => {
    seedStore(2);
    const cwd = path.join(store.dir, "work");
    fs.mkdirSync(cwd);
    const r = await runBackup([], cwd);
    expect(r.exit).toBeUndefined();
    const files = names(path.join(cwd, "backups"));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^filament-catalog-\d{8}-\d{6}\.db$/);
    const copy = path.join(cwd, "backups", files[0]!);
    expect(integrityOf(copy)).toBe("ok");
    expect(profilesIn(copy)).toBe(2);
    expect(r.log[0]).toBe(`Adatbázis mentve: ${copy} (forrás: ${store.db})`);
  });

  it("takes the directory from --dir, relative to the working directory or absolute", async () => {
    seedStore(1);
    const cwd = path.join(store.dir, "work");
    fs.mkdirSync(cwd);
    await runBackup(["--dir", "out/nightly"], cwd);
    expect(names(path.join(cwd, "out", "nightly"))).toHaveLength(1);
    const absolute = path.join(store.dir, "elsewhere");
    seedStore(1);
    await runBackup(["--dir", absolute], cwd);
    expect(names(absolute)).toHaveLength(1);
    expect(fs.existsSync(path.join(cwd, "backups"))).toBe(false);
  });

  it("copies the uploads into uploads-<stamp> next to the database copy, and not an empty or missing upload directory", async () => {
    seedStore(1);
    const dir = path.join(store.dir, "backups");
    await runBackup(["--dir", dir]);
    expect(names(dir).filter((f) => f.startsWith("uploads-"))).toEqual([]); // no upload directory at all
    fs.mkdirSync(store.uploads, { recursive: true });
    seedStore(1);
    await runBackup(["--dir", dir]);
    expect(names(dir).filter((f) => f.startsWith("uploads-"))).toEqual([]); // an empty one
    fs.writeFileSync(path.join(store.uploads, "0123456789abcdef0123456789abcdef.pdf"), "pdf bytes");
    seedStore(1);
    const r = await runBackup(["--dir", dir]);
    const copies = names(dir).filter((f) => f.startsWith("uploads-"));
    expect(copies).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, copies[0]!, "0123456789abcdef0123456789abcdef.pdf"), "utf8")).toBe("pdf bytes");
    expect(r.log.some((l) => l === `Feltöltések mentve: ${path.join(dir, copies[0]!)}`)).toBe(true);
  });

  function oldBackups(dir: string, count: number) {
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 1; i <= count; i++) {
      const stamp = `2020010${i}-000000`;
      fs.writeFileSync(path.join(dir, `filament-catalog-${stamp}.db`), "old");
      fs.mkdirSync(path.join(dir, `uploads-${stamp}`));
    }
  }

  it("keeps the newest --keep copies of the database and of the uploads, removes the older ones, and touches nothing else", async () => {
    seedStore(1);
    fs.mkdirSync(store.uploads, { recursive: true });
    fs.writeFileSync(path.join(store.uploads, "f.pdf"), "x");
    const dir = path.join(store.dir, "backups");
    oldBackups(dir, 5);
    fs.writeFileSync(path.join(dir, "notes.txt"), "mine");
    fs.mkdirSync(path.join(dir, "filament-catalog-folder")); // a directory with the file prefix is not a database copy
    fs.writeFileSync(path.join(dir, "uploads-file"), "mine"); // a file with the directory prefix is not an upload copy
    const r = await runBackup(["--keep", "2", "--dir", dir]);
    const left = names(dir);
    expect(left.filter((f) => /^filament-catalog-\d/.test(f))).toHaveLength(2); // the new one and the newest old one
    expect(left).toContain("filament-catalog-20200105-000000.db");
    expect(left).not.toContain("filament-catalog-20200104-000000.db");
    expect(left.filter((f) => /^uploads-\d/.test(f))).toHaveLength(2);
    expect(left).toContain("uploads-20200105-000000");
    expect(left).not.toContain("uploads-20200104-000000");
    for (const keptAlone of ["notes.txt", "filament-catalog-folder", "uploads-file"]) expect(left).toContain(keptAlone);
    expect(r.log.filter((l) => l.startsWith("Régi mentés törölve:"))).toHaveLength(8); // 4 databases and 4 upload copies
    expect(r.log).toContain("Régi mentés törölve: filament-catalog-20200101-000000.db");
  });

  it.each([
    ["0", 14, "zero is not a count: the default of 14 is used"],
    ["abc", 14, "text is not a count: the default of 14 is used"],
    ["-3", 1, "a negative count keeps one copy, the one just made"],
    ["3", 3, "a count is taken as it is"],
  ])("--keep %s keeps %i copies (%s)", async (value, kept) => {
    seedStore(1);
    const dir = path.join(store.dir, "backups");
    oldBackups(dir, 9);
    for (let i = 10; i <= 16; i++) fs.writeFileSync(path.join(dir, `filament-catalog-202001${i}-000000.db`), "old"); // 16 old database copies
    await runBackup(["--keep", value, "--dir", dir]);
    expect(names(dir).filter((f) => /^filament-catalog-\d/.test(f))).toHaveLength(kept);
  });

  it("a --keep or --dir with no value after it is the default", async () => {
    seedStore(1);
    const cwd = path.join(store.dir, "work");
    fs.mkdirSync(cwd);
    oldBackups(path.join(cwd, "backups"), 3);
    // The script opens the database with the migrations of its working directory, as the real command run from the project.
    fs.cpSync(path.resolve("drizzle"), path.join(cwd, "drizzle"), { recursive: true });
    const keep = await runBackup(["--keep"], cwd);
    expect(keep.error).toEqual([]);
    expect(names(path.join(cwd, "backups")).filter((f) => /^filament-catalog-\d/.test(f))).toHaveLength(4); // the default keeps 14
    const dir = await runBackup(["--dir"], cwd);
    // Before, this second run failed unnoticed (no migrations in the working directory); only the folder was checked.
    expect(dir.error).toEqual([]);
    expect(dir.log[0]).toMatch(/^Adatbázis mentve: /);
    expect(fs.existsSync(path.join(cwd, "backups"))).toBe(true);
  });

  it("closes the database when it is done, so no WAL or SHM file is left beside it", async () => {
    seedStore(1);
    expect(fs.existsSync(`${store.db}-wal`)).toBe(true); // the premise: an open database in WAL mode has them
    await runBackup(["--dir", path.join(store.dir, "backups")]);
    expect(fs.existsSync(`${store.db}-wal`)).toBe(false);
    expect(fs.existsSync(`${store.db}-shm`)).toBe(false);
  });

  it("a backup that cannot be made says so on stderr and exits 1, and writes no copy", async () => {
    seedStore(1);
    const blocker = path.join(store.dir, "a-file");
    fs.writeFileSync(blocker, "not a directory");
    const r = await runBackup(["--dir", blocker]);
    expect(r.exit).toBe(1);
    expect(r.error[0]).toMatch(/^A mentés sikertelen: /);
    expect(r.log).toEqual([]);
    expect(fs.readFileSync(blocker, "utf8")).toBe("not a directory");
  });
});

describe("scripts/restore.ts: a backup back in place, after the checks", () => {
  const run = (args: string[]) => runScript(restoreScript, args);
  const backupOf = async (count: number): Promise<string> => {
    seedStore(count);
    const dir = path.join(store.dir, "made");
    const r = await runBackup(["--dir", dir]);
    expect(r.exit).toBeUndefined();
    closeDb();
    fs.rmSync(path.dirname(store.db), { recursive: true, force: true }); // the store of the cell starts empty again; only the backup stays
    return path.join(
      dir,
      names(dir).find((f) => f.endsWith(".db"))!,
    );
  };

  it("needs the path of a backup: none, a flag in its place, and a file that does not exist all stop with exit 1", async () => {
    for (const args of [[], ["--yes"], [path.join(store.dir, "missing.db"), "--yes"]]) {
      const r = await run(args);
      expect(r.exit, JSON.stringify(args)).toBe(1);
      expect(r.error).toEqual(["Add meg a visszaállítandó mentés útvonalát."]);
    }
  });

  it("needs --yes, and changes nothing without it", async () => {
    const backup = await backupOf(1);
    seedStore(3);
    const r = await run([backup]);
    expect(r.exit).toBe(1);
    expect(r.error[0]).toContain("--yes");
    expect(names(path.dirname(store.db)).filter((f) => f.includes("before-restore"))).toEqual([]);
    expect(profilesIn(store.db)).toBe(3);
  });

  it("refuses a file that is not an SQLite database, and a database that is not a catalog, and names what it found", async () => {
    seedStore(3);
    closeDb();
    const text = path.join(store.dir, "notes.db");
    fs.writeFileSync(text, "this is not a database file at all, only text that is long enough to be read as a header");
    const r1 = await run([text, "--yes"]);
    expect(r1.exit).toBe(1);
    expect(r1.error[0]).toBe("A megadott fájl nem érvényes Filament Catalog mentés (integrity_check: unreadable ).");

    const other = path.join(store.dir, "other.db");
    const o = new Database(other);
    o.exec("CREATE TABLE something_else (id INTEGER)");
    o.close();
    const r2 = await run([other, "--yes"]);
    expect(r2.exit).toBe(1);
    expect(r2.error[0]).toBe("A megadott fájl nem érvényes Filament Catalog mentés (integrity_check: ok ).");
    expect(profilesIn(store.db)).toBe(3); // the live database is untouched by both refusals
    expect(names(path.dirname(store.db)).filter((f) => f.includes("before-restore"))).toEqual([]);
  });

  it("refuses a damaged copy of a catalog: the table is there, the integrity check is not ok, and the live database stays", async () => {
    seedStore(3);
    closeDb();
    const damaged = path.join(store.dir, "damaged.db");
    const d = new Database(damaged);
    d.pragma("journal_mode = DELETE");
    d.exec("CREATE TABLE material_profiles (id INTEGER PRIMARY KEY, sku TEXT, name TEXT); CREATE INDEX ix_sku ON material_profiles(sku)");
    const add = d.prepare("INSERT INTO material_profiles (sku, name) VALUES (?, ?)");
    for (let i = 0; i < 400; i++) add.run(`SKU-${i}`, `${"name ".repeat(20)}${i}`);
    d.close();
    const bytes = fs.readFileSync(damaged);
    bytes.fill(0xff, bytes.length - 4096 + 20, bytes.length - 4096 + 200); // the last page: a leaf of the table or the index; page 1 (the schema) is intact
    fs.writeFileSync(damaged, bytes);
    expect(integrityOf(damaged)).not.toBe("ok"); // the premise of the cell: the file opens and has the table, only the check fails
    const r = await run([damaged, "--yes"]);
    expect(r.exit).toBe(1);
    expect(r.error[0]).toContain("A megadott fájl nem érvényes Filament Catalog mentés (integrity_check: *** in database main ***");
    expect(names(path.dirname(store.db)).filter((f) => f.includes("before-restore"))).toEqual([]);
    expect(profilesIn(store.db)).toBe(3);
  });

  it("puts the backup in place, keeps a copy of the database it replaces, and removes the WAL and SHM files of the old one", async () => {
    const backup = await backupOf(1); // one profile in the backup
    seedStore(4);
    closeDb(); // the application is stopped, as the script asks
    fs.writeFileSync(`${store.db}-wal`, "stale wal");
    fs.writeFileSync(`${store.db}-shm`, "stale shm");
    const r = await run([backup, "--yes"]);
    expect(r.exit).toBeUndefined();
    expect(r.thrown).toBeUndefined();
    // looked at BEFORE the database is opened: opening a database in WAL mode creates both files again
    expect(fs.existsSync(`${store.db}-wal`)).toBe(false);
    expect(fs.existsSync(`${store.db}-shm`)).toBe(false);
    expect(profilesIn(store.db)).toBe(1);
    const safety = names(path.dirname(store.db)).filter((f) => f.startsWith("test.db.before-restore-"));
    expect(safety).toHaveLength(1);
    expect(profilesIn(path.join(path.dirname(store.db), safety[0]!))).toBe(4); // the replaced database, as it was
    expect(r.log[0]).toBe(`A jelenlegi adatbázis elmentve: ${path.join(path.dirname(store.db), safety[0]!)}`);
    expect(r.log[1]).toBe(`Visszaállítva: ${backup} → ${store.db}`);
    expect(r.log[2]).toContain("Indítsd újra az alkalmazást");
  });

  it("with no database in place yet it creates the directory and the file, and makes no safety copy", async () => {
    const backup = await backupOf(2);
    closeDb();
    fs.rmSync(path.dirname(store.db), { recursive: true, force: true });
    const r = await run([backup, "--yes"]);
    expect(r.exit).toBeUndefined();
    expect(names(path.dirname(store.db))).toEqual(["test.db"]); // before the database is opened (that creates the WAL files)
    expect(profilesIn(store.db)).toBe(2);
    expect(r.log.some((l) => l.startsWith("A jelenlegi adatbázis elmentve"))).toBe(false);
    expect(r.log[0]).toBe(`Visszaállítva: ${backup} → ${store.db}`);
  });

  it("a flag in the place of the path is not a path, even when a file of that name exists in the working directory", async () => {
    const backup = await backupOf(1);
    const cwd = path.join(store.dir, "work");
    fs.mkdirSync(cwd);
    fs.copyFileSync(backup, path.join(cwd, "--yes")); // a valid backup, named like the flag
    const r = await runScript(restoreScript, ["--yes"], { cwd });
    expect(r.exit).toBe(1);
    expect(r.error).toEqual(["Add meg a visszaállítandó mentés útvonalát."]);
    expect(fs.existsSync(store.db)).toBe(false);
  });

  it("a second restore keeps the safety copy of the first: every copy has a name of its own", async () => {
    const backup = await backupOf(1);
    seedStore(4);
    closeDb();
    await run([backup, "--yes"]); // the 4-profile database is kept as the first safety copy
    closeDb();
    await new Promise((resolve) => setTimeout(resolve, 5)); // the name carries the time in milliseconds
    await run([backup, "--yes"]); // the 1-profile database that the first restore put in place is the second
    const dir = path.dirname(store.db);
    const safety = names(dir).filter((f) => f.startsWith("test.db.before-restore-"));
    expect(safety).toHaveLength(2);
    for (const f of safety) expect(f).toMatch(/^test\.db\.before-restore-\d{13}$/);
    expect(safety.map((f) => profilesIn(path.join(dir, f))).sort()).toEqual([1, 4]);
  });

  it("takes a backup path relative to the working directory", async () => {
    const backup = await backupOf(1);
    closeDb();
    const r = await runScript(restoreScript, [path.basename(backup), "--yes"], { cwd: path.dirname(backup) });
    expect(r.exit).toBeUndefined();
    expect(r.log.some((l) => l === `Visszaállítva: ${backup} → ${store.db}`)).toBe(true);
  });
});
