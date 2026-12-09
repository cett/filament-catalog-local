import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// scripts/docker-update.sh is run for real, in a temporary world: a real git clone with a local bare repository as its origin
// (so `git pull --ff-only` is the real one) and a `docker` stand-in first on the PATH that writes every call to a log and
// answers from environment variables. No Docker is needed, and nothing outside the temporary folder is touched. The image
// itself is proved by the CI smoke test (.github/workflows/docker.yml), not here.

const SCRIPT = path.resolve(import.meta.dirname, "../scripts/docker-update.sh");
const describePosix = process.platform === "win32" ? describe.skip : describe;

// The stand-in. Calls it knows: compose version|build|stop|start|up|ps|logs, and inspect --format <template> <id>.
const DOCKER_STUB = `#!/usr/bin/env bash
echo "docker $*" >> "$STUB_LOG"
if [ "$1" = "compose" ]; then
  shift
  case "$1" in
    version) exit 0 ;;
    build) exit "\${STUB_BUILD_EXIT:-0}" ;;
    stop)
      # a clean shutdown flushes the write-ahead log: the stand-in appends to it, so a snapshot taken BEFORE the stop is visible
      if [ -n "\${STUB_STOP_APPEND:-}" ]; then printf 'FLUSHED' >> "$STUB_STOP_APPEND"; fi
      exit "\${STUB_STOP_EXIT:-0}" ;;
    start) exit "\${STUB_START_EXIT:-0}" ;;
    up) exit "\${STUB_UP_EXIT:-0}" ;;
    ps) ids="\${STUB_PS_IDS-container-a}"; [ -n "$ids" ] && printf '%s\\n' $ids; exit 0 ;;
    logs) echo "stub log line"; exit 0 ;;
  esac
  exit 0
fi
if [ "$1" = "inspect" ]; then
  case "$3" in
    *State.Status*) echo "\${STUB_STATE:-running}" ;;
    *)
      if [ -n "\${STUB_HEALTH_FILE:-}" ] && [ -s "$STUB_HEALTH_FILE" ]; then
        head -n 1 "$STUB_HEALTH_FILE"
        tail -n +2 "$STUB_HEALTH_FILE" > "$STUB_HEALTH_FILE.next" && mv "$STUB_HEALTH_FILE.next" "$STUB_HEALTH_FILE"
      else
        echo "\${STUB_HEALTH:-healthy}"
      fi ;;
  esac
  exit 0
fi
exit 0
`;

// A fixed clock for the one test of two updates inside one second.
const DATE_STUB = `#!/usr/bin/env bash
if [ "$1" = "+%Y%m%d-%H%M%S" ]; then echo "20261209-120000"; else exec /bin/date "$@"; fi
`;

const GIT_ENV = {
  GIT_AUTHOR_NAME: "tester",
  GIT_AUTHOR_EMAIL: "tester@example.test",
  GIT_COMMITTER_NAME: "tester",
  GIT_COMMITTER_EMAIL: "tester@example.test",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: { ...process.env, ...GIT_ENV }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

type World = {
  root: string;
  repo: string;
  other: string;
  compose: string;
  data: string;
  bin: string;
  log: string;
};

let world: World;

function makeWorld(): World {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "docker-update-test-"));
  const remote = path.join(root, "remote.git");
  const repo = path.join(root, "repo");
  const other = path.join(root, "other");
  const compose = path.join(root, "compose");
  const data = path.join(compose, "data");
  const bin = path.join(root, "bin");
  for (const d of [compose, data, bin]) fs.mkdirSync(d, { recursive: true });
  git(root, "init", "--bare", "-b", "main", remote);
  git(root, "clone", remote, repo);
  git(repo, "checkout", "-b", "main");
  fs.writeFileSync(path.join(repo, "file.txt"), "one\n");
  git(repo, "add", ".");
  git(repo, "commit", "-m", "first");
  git(repo, "push", "-u", "origin", "main");
  git(root, "clone", remote, other);
  fs.writeFileSync(path.join(bin, "docker"), DOCKER_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(compose, "docker-compose.yml"), "services: {}\n");
  fs.writeFileSync(path.join(data, "filament-catalog.db"), "DB-BYTES");
  fs.writeFileSync(path.join(data, "filament-catalog.db-wal"), "WAL-BYTES");
  fs.writeFileSync(path.join(data, "filament-catalog.db-shm"), "SHM-BYTES");
  return { root, repo, other, compose, data, bin, log: path.join(root, "docker.log") };
}

/** A new commit on origin, so the next `git pull` in the clone has something to fast-forward to. */
function pushNewCommit(w: World) {
  git(w.other, "pull", "--ff-only");
  fs.appendFileSync(path.join(w.other, "file.txt"), "more\n");
  git(w.other, "commit", "-am", "second");
  git(w.other, "push");
}

type RunResult = { status: number | null; stdout: string; stderr: string; calls: string[]; ms: number };

function run(args: string[] = [], env: Record<string, string> = {}, shell = "bash", cwd = world.compose): RunResult {
  const started = Date.now();
  // the log of the docker stand-in holds the calls of THIS run only (a test may run the script more than once)
  fs.rmSync(world.log, { force: true });
  const r = spawnSync(shell, [SCRIPT, ...args], {
    cwd,
    encoding: "utf8",
    // a script that never ends (a wait without an end) must fail the test, not hang the run: spawnSync blocks the worker
    timeout: 30_000,
    env: {
      PATH: `${world.bin}${path.delimiter}${process.env.PATH ?? ""}`,
      HOME: world.root,
      NODE_ENV: "test",
      ...GIT_ENV,
      STUB_LOG: world.log,
      REPO_DIR: world.repo,
      COMPOSE_DIR: world.compose,
      HEALTH_TIMEOUT: "2",
      HEALTH_INTERVAL: "0.1",
      ...env,
    },
  });
  const log = fs.existsSync(world.log) ? fs.readFileSync(world.log, "utf8") : "";
  // only the compose verbs matter for the order; the inspect calls are counted separately
  const calls = log
    .split("\n")
    .filter((l) => l.startsWith("docker compose "))
    .map((l) => l.slice("docker compose ".length));
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls, ms: Date.now() - started };
}

const verbs = (r: RunResult) => r.calls.map((c) => c.split(" ")[0]).filter((x) => x !== "version");
const snapshots = () => {
  const dir = path.join(world.data, "backups");
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

beforeEach(() => {
  world = makeWorld();
});
afterEach(() => {
  fs.rmSync(world.root, { recursive: true, force: true });
});

describePosix("docker-update.sh: no new commit", () => {
  it("says it is up to date, exits 0 and touches nothing in Docker", () => {
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Already up to date");
    expect(verbs(r)).toEqual([]); // not even the build
    expect(snapshots()).toEqual([]);
  });

  it("builds anyway with --force", () => {
    const r = run(["--force"]);
    expect(r.status).toBe(0);
    expect(verbs(r)).toContain("build");
    expect(verbs(r)).toContain("up");
    expect(snapshots()).toHaveLength(1);
  });
});

describePosix("docker-update.sh: the order of the steps", () => {
  it("builds first, WHILE the old container runs, then stops, then starts, then looks at the health", () => {
    pushNewCommit(world);
    const r = run();
    expect(r.status).toBe(0);
    const v = verbs(r).filter((x) => x !== "version");
    expect(v.slice(0, 3)).toEqual(["build", "stop", "up"]);
    expect(v.slice(3).every((x) => x === "ps")).toBe(true);
    expect(r.stdout).toContain("Healthy after");
    // the clone was really moved to the new commit
    expect(fs.readFileSync(path.join(world.repo, "file.txt"), "utf8")).toContain("more");
  });

  it("takes the snapshot AFTER the stop: it holds what the stopping container wrote into the -wal file", () => {
    pushNewCommit(world);
    const wal = path.join(world.data, "filament-catalog.db-wal");
    const r = run([], { STUB_STOP_APPEND: wal });
    expect(r.status).toBe(0);
    const [name] = snapshots();
    expect(fs.readFileSync(path.join(world.data, "backups", name, "filament-catalog.db-wal"), "utf8")).toBe("WAL-BYTESFLUSHED");
  });

  it.each(["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"])("finds the compose file named %s", (name) => {
    fs.renameSync(path.join(world.compose, "docker-compose.yml"), path.join(world.compose, name));
    pushNewCommit(world);
    expect(run().status).toBe(0);
  });

  it("passes SERVICE to build, stop, up, ps and logs", () => {
    pushNewCommit(world);
    const r = run([], { SERVICE: "web", STUB_HEALTH: "starting", HEALTH_TIMEOUT: "0" });
    expect(r.status).toBe(1);
    for (const verb of ["build", "stop", "up -d", "ps -q", "logs --tail 40"]) {
      expect(
        r.calls.some((c) => c.startsWith(verb) && c.endsWith(" web")),
        verb,
      ).toBe(true);
    }
  });

  it("without SERVICE the verbs carry no service name", () => {
    pushNewCommit(world);
    const r = run();
    expect(r.calls).toContain("build");
    expect(r.calls).toContain("stop");
    expect(r.calls).toContain("up -d");
    expect(r.calls).toContain("ps -q");
  });
});

describePosix("docker-update.sh: a failed build", () => {
  it("leaves the old container alone: no stop, no start, no up, no snapshot, a non-zero exit", () => {
    pushNewCommit(world);
    const r = run([], { STUB_BUILD_EXIT: "1" });
    expect(r.status).toBe(1);
    expect(verbs(r).filter((x) => x !== "version")).toEqual(["build"]);
    expect(r.stderr).toContain("old container was not touched");
    expect(snapshots()).toEqual([]);
  });
});

describePosix("docker-update.sh: the snapshot", () => {
  it("copies all three files of the database byte for byte into backups/pre-update-<time>/", () => {
    pushNewCommit(world);
    const r = run();
    expect(r.status).toBe(0);
    const names = snapshots();
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^pre-update-\d{8}-\d{6}$/);
    const dir = path.join(world.data, "backups", names[0]);
    expect(fs.readdirSync(dir).sort()).toEqual(["filament-catalog.db", "filament-catalog.db-shm", "filament-catalog.db-wal"]);
    expect(fs.readFileSync(path.join(dir, "filament-catalog.db"), "utf8")).toBe("DB-BYTES");
    expect(fs.readFileSync(path.join(dir, "filament-catalog.db-wal"), "utf8")).toBe("WAL-BYTES");
    expect(fs.readFileSync(path.join(dir, "filament-catalog.db-shm"), "utf8")).toBe("SHM-BYTES");
    expect(r.stdout).toContain(dir);
  });

  it("copies only the files that exist (a clean shutdown leaves no -wal and no -shm)", () => {
    fs.rmSync(path.join(world.data, "filament-catalog.db-wal"));
    fs.rmSync(path.join(world.data, "filament-catalog.db-shm"));
    pushNewCommit(world);
    expect(run().status).toBe(0);
    const dir = path.join(world.data, "backups", snapshots()[0]);
    expect(fs.readdirSync(dir)).toEqual(["filament-catalog.db"]);
  });

  it("copies a lone -wal file too (the .db alone would be a wrong copy)", () => {
    fs.rmSync(path.join(world.data, "filament-catalog.db"));
    fs.rmSync(path.join(world.data, "filament-catalog.db-shm"));
    pushNewCommit(world);
    expect(run().status).toBe(0);
    const dir = path.join(world.data, "backups", snapshots()[0]);
    expect(fs.readdirSync(dir)).toEqual(["filament-catalog.db-wal"]);
  });

  it("with no database yet (a first install) makes no snapshot, says so, and still starts the container", () => {
    for (const f of fs.readdirSync(world.data)) fs.rmSync(path.join(world.data, f));
    pushNewCommit(world);
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("nothing to snapshot");
    expect(snapshots()).toEqual([]);
    expect(verbs(r)).toContain("up");
  });

  it("uses DB_FILE for the name of the database, and a relative DATA_DIR is relative to COMPOSE_DIR", () => {
    const custom = path.join(world.compose, "mydata");
    fs.mkdirSync(custom);
    fs.writeFileSync(path.join(custom, "other.db"), "OTHER-BYTES");
    pushNewCommit(world);
    // started from another folder: the relative DATA_DIR still means mydata inside COMPOSE_DIR
    const r = run([], { DATA_DIR: "mydata", DB_FILE: "other.db" }, "bash", world.root);
    expect(r.status).toBe(0);
    const dir = path.join(custom, "backups");
    const [name] = fs.readdirSync(dir);
    expect(fs.readFileSync(path.join(dir, name, "other.db"), "utf8")).toBe("OTHER-BYTES");
    // the default data folder was not used
    expect(fs.existsSync(path.join(world.data, "backups"))).toBe(false);
  });

  it("gives a second snapshot of the same second its own folder (nothing is overwritten)", () => {
    fs.writeFileSync(path.join(world.bin, "date"), DATE_STUB, { mode: 0o755 });
    expect(run(["--force"]).status).toBe(0);
    fs.writeFileSync(path.join(world.data, "filament-catalog.db"), "DB-BYTES-2");
    expect(run(["--force"]).status).toBe(0);
    expect(snapshots()).toEqual(["pre-update-20261209-120000", "pre-update-20261209-120000-1"]);
    expect(fs.readFileSync(path.join(world.data, "backups", "pre-update-20261209-120000", "filament-catalog.db"), "utf8")).toBe("DB-BYTES");
    expect(fs.readFileSync(path.join(world.data, "backups", "pre-update-20261209-120000-1", "filament-catalog.db"), "utf8")).toBe(
      "DB-BYTES-2",
    );
  });

  describe("what the container could have planted in the data folder (it writes there as uid 1000)", () => {
    it.each(["filament-catalog.db", "filament-catalog.db-wal", "filament-catalog.db-shm"])(
      "a symbolic link in place of %s is refused: nothing is copied, the old container is started again",
      (name) => {
        const secret = path.join(world.root, "outside-secret.txt");
        fs.writeFileSync(secret, "NOT-FOR-A-SNAPSHOT");
        fs.rmSync(path.join(world.data, name), { force: true });
        fs.symlinkSync(secret, path.join(world.data, name));
        pushNewCommit(world);
        const r = run();
        expect(r.status).toBe(1);
        expect(r.stderr).toContain("is a symbolic link");
        expect(verbs(r)).toEqual(["build", "stop", "start"]);
        expect(snapshots()).toEqual([]);
        expect(fs.readFileSync(secret, "utf8")).toBe("NOT-FOR-A-SNAPSHOT");
      },
    );

    it("a symbolic link in place of the backups folder is refused: nothing is written or removed behind it", () => {
      const elsewhere = path.join(world.root, "elsewhere");
      fs.mkdirSync(path.join(elsewhere, "pre-update-20200101-000001"), { recursive: true });
      fs.writeFileSync(path.join(elsewhere, "pre-update-20200101-000001", "keep.txt"), "precious");
      fs.symlinkSync(elsewhere, path.join(world.data, "backups"));
      pushNewCommit(world);
      const r = run([], { KEEP: "1" });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("backups is a symbolic link");
      expect(verbs(r)).toEqual(["build", "stop", "start"]);
      expect(fs.readdirSync(elsewhere)).toEqual(["pre-update-20200101-000001"]);
      expect(fs.readFileSync(path.join(elsewhere, "pre-update-20200101-000001", "keep.txt"), "utf8")).toBe("precious");
    });

    it("a symbolic link as DATA_DIR itself is fine (the container cannot replace the mount point)", () => {
      const real = path.join(world.root, "real-data");
      fs.renameSync(world.data, real);
      fs.symlinkSync(real, world.data);
      pushNewCommit(world);
      expect(run().status).toBe(0);
      expect(fs.readdirSync(path.join(real, "backups"))).toHaveLength(1);
    });
  });

  it.runIf(process.getuid?.() !== 0)("a file that cannot be read fails the snapshot: old container back, no half snapshot left", () => {
    const wal = path.join(world.data, "filament-catalog.db-wal");
    fs.chmodSync(wal, 0o000);
    pushNewCommit(world);
    try {
      const r = run();
      expect(r.status).toBe(1);
      expect(verbs(r)).toEqual(["build", "stop", "start"]);
      expect(snapshots()).toEqual([]);
    } finally {
      fs.chmodSync(wal, 0o644);
    }
  });

  it("when the snapshot cannot be made: the new version is NOT started, the old container is started again, exit 1", () => {
    // a FILE where the backups folder should be: mkdir fails
    fs.writeFileSync(path.join(world.data, "backups"), "not a folder");
    pushNewCommit(world);
    const r = run();
    expect(r.status).toBe(1);
    const v = verbs(r).filter((x) => x !== "version");
    expect(v).toEqual(["build", "stop", "start"]);
    expect(r.stderr).toContain("NOT started");
  });
});

describePosix("docker-update.sh: how many snapshots stay (KEEP)", () => {
  const seed = (names: string[]) => {
    for (const n of names) {
      fs.mkdirSync(path.join(world.data, "backups", n), { recursive: true });
      fs.writeFileSync(path.join(world.data, "backups", n, "filament-catalog.db"), n);
    }
  };

  it("removes the OLDEST snapshots beyond KEEP, counting the new one, and nothing that is not a pre-update-* folder", () => {
    seed(["pre-update-20200101-000001", "pre-update-20200101-000002", "pre-update-20200101-000003", "pre-update-20200101-000004"]);
    fs.mkdirSync(path.join(world.data, "backups", "my-own-folder"));
    // looks like a snapshot name from far away, is not one of ours: counted by a loose "pre-update-*" match, removed by a careless one
    fs.mkdirSync(path.join(world.data, "backups", "pre-update-mine"));
    fs.writeFileSync(path.join(world.data, "backups", "pre-update-20200101-000009"), "a file with the name of a snapshot");
    fs.writeFileSync(path.join(world.data, "backups", "pre-update-notes.txt"), "a file, not a folder");
    pushNewCommit(world);
    const r = run([], { KEEP: "3" });
    expect(r.status).toBe(0);
    const left = snapshots();
    const folders = left.filter((n) => fs.statSync(path.join(world.data, "backups", n)).isDirectory());
    // the new snapshot (2026...) and the two newest old ones stay; everything that is not a snapshot folder of ours is untouched
    expect(folders.filter((n) => /^pre-update-\d{8}-\d{6}$/.test(n))).toEqual([
      "pre-update-20200101-000003",
      "pre-update-20200101-000004",
      expect.stringMatching(/^pre-update-20\d{6}-\d{6}$/),
    ]);
    for (const own of ["my-own-folder", "pre-update-mine", "pre-update-20200101-000009", "pre-update-notes.txt"])
      expect(left).toContain(own);
    expect(left).toHaveLength(7);
  });

  it("KEEP=1 leaves only the snapshot of this run", () => {
    seed(["pre-update-20200101-000001", "pre-update-20200101-000002"]);
    pushNewCommit(world);
    expect(run([], { KEEP: "1" }).status).toBe(0);
    const left = snapshots();
    expect(left).toHaveLength(1);
    expect(left[0]).not.toMatch(/^pre-update-2020/);
  });

  it("removes nothing while there are not more than KEEP snapshots (the default is 5)", () => {
    seed(["pre-update-20200101-000001", "pre-update-20200101-000002", "pre-update-20200101-000003", "pre-update-20200101-000004"]);
    pushNewCommit(world);
    expect(run().status).toBe(0);
    expect(snapshots()).toHaveLength(5);
  });

  it("the counter variant of a second (-1) counts as newer than the plain name, so the plain one goes first", () => {
    seed(["pre-update-20200101-000001", "pre-update-20200101-000001-1", "pre-update-20200101-000002"]);
    pushNewCommit(world);
    expect(run([], { KEEP: "3" }).status).toBe(0);
    expect(snapshots().filter((n) => n.startsWith("pre-update-2020"))).toEqual([
      "pre-update-20200101-000001-1",
      "pre-update-20200101-000002",
    ]);
  });

  it("a symbolic link named like a snapshot is not counted, not followed and not removed", () => {
    const outside = path.join(world.root, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "keep-me.txt"), "precious");
    seed(["pre-update-20200101-000001", "pre-update-20200101-000003"]);
    const link = path.join(world.data, "backups", "pre-update-20200101-000002");
    fs.symlinkSync(outside, link);
    pushNewCommit(world);
    expect(run([], { KEEP: "1" }).status).toBe(0);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(outside, "keep-me.txt"), "utf8")).toBe("precious");
    // the real folders were pruned as usual: only the new snapshot is left besides the link
    expect(snapshots().filter((n) => n !== "pre-update-20200101-000002")).toHaveLength(1);
  });
});

describePosix("docker-update.sh: the wait for the health", () => {
  it("waits through 'starting' and succeeds when the container turns healthy", () => {
    pushNewCommit(world);
    const healthFile = path.join(world.root, "health-seq");
    fs.writeFileSync(healthFile, "starting\nstarting\nhealthy\n");
    const r = run([], { STUB_HEALTH_FILE: healthFile });
    expect(r.status).toBe(0);
    expect(
      fs
        .readFileSync(world.log, "utf8")
        .split("\n")
        .filter((l) => l.includes("State.Health")).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it("a container that never gets healthy: non-zero exit, the log tail, the snapshot path, and NO rollback", () => {
    pushNewCommit(world);
    const r = run([], { STUB_HEALTH: "unhealthy", HEALTH_TIMEOUT: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not healthy after 1s");
    expect(r.stderr).toContain("stub log line");
    const [name] = snapshots();
    expect(r.stderr).toContain(path.join(world.data, "backups", name));
    expect(r.stderr).toContain("NO automatic rollback");
    // after the up, only looks: no stop, no start, no down, no restore of the data
    const afterUp = verbs(r).slice(verbs(r).indexOf("up") + 1);
    expect(afterUp.length).toBeGreaterThan(0);
    expect(afterUp.every((x) => x === "ps" || x === "logs")).toBe(true);
    expect(fs.readFileSync(path.join(world.data, "filament-catalog.db"), "utf8")).toBe("DB-BYTES");
  });

  it("an exited container fails at once with its state, without waiting for the timeout", () => {
    pushNewCommit(world);
    const r = run([], { STUB_STATE: "exited", STUB_HEALTH: "starting", HEALTH_TIMEOUT: "30" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("is exited");
    expect(r.ms).toBeLessThan(10_000);
  });

  it("a container without a health check cannot be confirmed: non-zero exit with that reason", () => {
    pushNewCommit(world);
    const r = run([], { STUB_HEALTH: "none" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no health check");
  });

  it("no container after up -d is a failure, not a success", () => {
    pushNewCommit(world);
    const r = run([], { STUB_PS_IDS: "" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no container is running");
  });

  it("every container of the project must be healthy, not only the first", () => {
    pushNewCommit(world);
    const r = run([], { STUB_PS_IDS: "container-a container-b", STUB_HEALTH: "starting", HEALTH_TIMEOUT: "1" });
    expect(r.status).toBe(1);
    const inspects = fs
      .readFileSync(world.log, "utf8")
      .split("\n")
      .filter((l) => l.includes("State.Health"));
    expect(inspects.some((l) => l.endsWith("container-a"))).toBe(true);
    expect(inspects.some((l) => l.endsWith("container-b"))).toBe(true);
  });

  it("a failing stop ends the run before any snapshot or start, with exit 1", () => {
    pushNewCommit(world);
    const r = run([], { STUB_STOP_EXIT: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("stop failed");
    expect(verbs(r)).toEqual(["build", "stop"]);
    expect(snapshots()).toEqual([]);
  });

  describe("an update that did not finish is tried again, although git has nothing new", () => {
    const state = () => fs.readFileSync(path.join(world.compose, ".docker-update.state"), "utf8").trim();

    it("after a failed build: the next run builds without --force, and the state ends as deployed", () => {
      pushNewCommit(world);
      expect(run([], { STUB_BUILD_EXIT: "1" }).status).toBe(1);
      expect(state()).toMatch(/^started [0-9a-f]{40}$/);
      const again = run();
      expect(again.status).toBe(0);
      expect(again.stdout).toContain("did not finish");
      expect(verbs(again)).toContain("build");
      expect(state()).toMatch(/^deployed [0-9a-f]{40}$/);
    });

    it("after a version that did not come up healthy: the next run builds again", () => {
      pushNewCommit(world);
      expect(run([], { STUB_HEALTH: "starting", HEALTH_TIMEOUT: "0" }).status).toBe(1);
      expect(state()).toMatch(/^started /);
      expect(verbs(run())).toContain("build");
    });

    it("after a finished update the same run is 'up to date' again, and the state is not touched", () => {
      pushNewCommit(world);
      expect(run().status).toBe(0);
      const before = state();
      const r = run();
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("Already up to date");
      expect(verbs(r)).toEqual([]);
      expect(state()).toBe(before);
    });

    it("the state holds the commit that was built", () => {
      pushNewCommit(world);
      expect(run().status).toBe(0);
      expect(state()).toBe(`deployed ${git(world.repo, "rev-parse", "HEAD")}`);
    });
  });

  it("a failing up -d is reported with the snapshot and no rollback", () => {
    pushNewCommit(world);
    const r = run([], { STUB_UP_EXIT: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("up -d failed");
    expect(r.stderr).toContain("NO automatic rollback");
    expect(verbs(r).filter((x) => x !== "version")).toEqual(["build", "stop", "up"]);
  });
});

describePosix("docker-update.sh: refusals before anything is touched", () => {
  const untouched = (r: RunResult) => expect(verbs(r).filter((x) => x !== "version")).toEqual([]);

  it("a pull that cannot fast-forward (a local commit on top of an older origin) stops before the build", () => {
    pushNewCommit(world);
    // another file than the one origin changed: a merge would succeed, only --ff-only refuses
    fs.writeFileSync(path.join(world.repo, "local.txt"), "local only\n");
    git(world.repo, "add", "local.txt");
    git(world.repo, "commit", "-m", "local");
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("git pull --ff-only failed");
    untouched(r);
  });

  it("no compose file: names the four it looks for, touches nothing", () => {
    fs.rmSync(path.join(world.compose, "docker-compose.yml"));
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("compose.yaml");
    untouched(r);
  });

  it("REPO_DIR that is not a git clone", () => {
    const r = run([], { REPO_DIR: world.bin });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("not a git clone");
    untouched(r);
  });

  it("a relative REPO_DIR is relative to the folder the script is started from, not to COMPOSE_DIR it changes into", () => {
    pushNewCommit(world);
    // started from the root of the test world: "repo" means root/repo, while compose/repo does not exist
    const r = run([], { REPO_DIR: "repo" }, "bash", world.root);
    expect(r.status).toBe(0);
    expect(verbs(r)).toContain("build");
  });

  it.each([
    ["KEEP", "0"],
    ["KEEP", "abc"],
    ["KEEP", "-1"],
    ["KEEP", "2.5"],
    ["HEALTH_TIMEOUT", "soon"],
    ["HEALTH_INTERVAL", "x"],
    ["DB_FILE", "../x.db"],
    ["DB_FILE", "sub/x.db"],
  ])("%s=%s is refused", (name, value) => {
    pushNewCommit(world);
    const r = run([], { [name]: value });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(name);
    untouched(r);
  });

  it("an unknown argument is a usage error (exit 2)", () => {
    const r = run(["--nope"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("unknown argument");
    untouched(r);
  });

  it("--help prints the usage and exits 0 without doing anything", () => {
    const r = run(["--help"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("docker-update.sh [--force]");
    untouched(r);
  });

  it("refuses while another update holds the lock, and does not remove that lock", () => {
    fs.mkdirSync(path.join(world.compose, ".docker-update.lock"));
    pushNewCommit(world);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("another update is running");
    untouched(r);
    expect(fs.existsSync(path.join(world.compose, ".docker-update.lock"))).toBe(true);
  });

  it("releases the lock when it is done: after a success, a failed build and a failed health check", () => {
    const lock = path.join(world.compose, ".docker-update.lock");
    expect(run(["--force"]).status).toBe(0);
    expect(fs.existsSync(lock)).toBe(false);
    expect(run(["--force"], { STUB_BUILD_EXIT: "1" }).status).toBe(1);
    expect(fs.existsSync(lock)).toBe(false);
    expect(run(["--force"], { STUB_HEALTH: "starting", HEALTH_TIMEOUT: "0" }).status).toBe(1);
    expect(fs.existsSync(lock)).toBe(false);
  });
});

describePosix("docker-update.sh: the system bash of macOS (3.2) runs it too", () => {
  it.runIf(fs.existsSync("/bin/bash"))("a full update with /bin/bash", () => {
    pushNewCommit(world);
    const r = run([], {}, "/bin/bash");
    expect(r.status).toBe(0);
    expect(snapshots()).toHaveLength(1);
  });
});
