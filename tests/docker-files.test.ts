import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENV_VARS } from "@/config/env";
import { parseAllowedHosts } from "@/proxy";

// The files that make the container image are text, and the image itself cannot be built in a unit test (that is the CI smoke test,
// .github/workflows/docker.yml). What can be pinned here is what must not drift: the variables the image sets are variables
// the app knows, the quit endpoint stays off, the process is not root, the health check really works, the ignore file keeps
// the build inputs, the compose example publishes on the loopback address only.

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const dockerfile = read("Dockerfile");
const lines = dockerfile.split("\n");

/** The instructions of the Dockerfile: continuation lines joined, comments and blank lines dropped. */
function instructions(): { op: string; args: string }[] {
  const out: { op: string; args: string }[] = [];
  let acc = "";
  for (const raw of lines) {
    if (acc === "" && (raw.trim() === "" || raw.trim().startsWith("#"))) continue;
    if (raw.trim().startsWith("#")) continue;
    acc += (acc ? " " : "") + raw.replace(/\\\s*$/, "").trim();
    if (!/\\\s*$/.test(raw)) {
      const m = /^(\w+)\s+([\s\S]*)$/.exec(acc);
      if (m) out.push({ op: m[1].toUpperCase(), args: m[2] });
      acc = "";
    }
  }
  return out;
}
const ins = instructions();
const runtimeStart = ins.findIndex((i) => i.op === "FROM" && /\bAS runtime\b/i.test(i.args));
const runtime = ins.slice(runtimeStart);

describe("Dockerfile", () => {
  it("has two stages on the same Debian-based Node 22 image (glibc: the prebuilt better-sqlite3 binary)", () => {
    const froms = ins.filter((i) => i.op === "FROM").map((i) => i.args);
    expect(froms).toEqual(["node:22-bookworm-slim AS build", "node:22-bookworm-slim AS runtime"]);
  });

  it("installs from the lock file without running scripts (no C++ toolchain in the image), manifests first for the layer cache", () => {
    const build = ins.slice(0, runtimeStart).filter((i) => i.op === "RUN" || i.op === "COPY");
    expect(build.map((i) => `${i.op} ${i.args}`)).toEqual([
      "COPY package.json package-lock.json ./",
      "RUN npm ci --ignore-scripts",
      "COPY . .",
      "RUN npm run build",
    ]);
  });

  it("sets in the runtime stage only variables the app knows, with the values the docs promise", () => {
    const env = runtime.filter((i) => i.op === "ENV").flatMap((i) => i.args.split(/\s+/).filter((t) => t.includes("=")));
    const values = Object.fromEntries(env.map((t) => [t.slice(0, t.indexOf("=")), t.slice(t.indexOf("=") + 1)]));
    const known = new Set(ENV_VARS.map((v) => v.name));
    for (const name of Object.keys(values)) expect(known.has(name), name).toBe(true);
    expect(values).toEqual({
      NODE_ENV: "production",
      HOSTNAME: "0.0.0.0",
      PORT: "3000",
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: "file:/data/filament-catalog.db",
      UPLOAD_DIR: "/data/uploads",
    });
  });

  it("never switches the quit endpoint on, in any stage and in any form", () => {
    // the instructions only: the comments of the file say in words that it is NOT set
    expect(ins.map((i) => i.args).join("\n")).not.toContain("FILAMENT_CATALOG_ALLOW_QUIT");
  });

  it("does not set the database or the upload folder in the build stage (the build must not see a database)", () => {
    const build = ins.slice(0, runtimeStart).filter((i) => i.op === "ENV");
    for (const i of build) expect(i.args).not.toMatch(/DATABASE_URL|UPLOAD_DIR/);
  });

  it("copies the standalone server, the static files and the migrations from the build stage, owned by the unprivileged user", () => {
    const copies = runtime.filter((i) => i.op === "COPY").map((i) => i.args);
    expect(copies).toEqual([
      "--from=build --chown=node:node /app/.next/standalone ./",
      "--from=build --chown=node:node /app/.next/static ./.next/static",
      "--from=build --chown=node:node /app/drizzle ./drizzle",
    ]);
  });

  it("ends as the user node (not root), after the last instruction that needs root", () => {
    const users = runtime.map((i, idx) => ({ ...i, idx })).filter((i) => i.op === "USER");
    expect(users.map((u) => u.args)).toEqual(["node"]);
    const lastRun = Math.max(...runtime.map((i, idx) => (i.op === "RUN" ? idx : -1)));
    expect(users[0].idx).toBeGreaterThan(lastRun);
    // the data folder is created and handed over before the switch
    const run = runtime
      .filter((i) => i.op === "RUN")
      .map((i) => i.args)
      .join(" ");
    expect(run).toContain("mkdir -p /data/uploads");
    expect(run).toContain("chown -R node:node /data");
  });

  it("has one volume, /data, and exposes the port the app listens on", () => {
    expect(runtime.filter((i) => i.op === "VOLUME").map((i) => i.args)).toEqual(["/data"]);
    expect(runtime.filter((i) => i.op === "EXPOSE").map((i) => i.args)).toEqual(["3000"]);
  });

  it("starts the standalone server directly (node server.js), from the application folder", () => {
    expect(runtime.filter((i) => i.op === "WORKDIR").map((i) => i.args)).toEqual(["/app"]);
    expect(runtime.filter((i) => i.op === "CMD").map((i) => i.args)).toEqual(['["node", "server.js"]']);
  });

  describe("the health check", () => {
    const hc = runtime.find((i) => i.op === "HEALTHCHECK");
    const cmd = hc ? (JSON.parse(hc.args.slice(hc.args.indexOf("CMD") + 3).trim()) as string[]) : [];

    it("is there, runs often enough for an update to be confirmed within the script's wait, and asks /api/health with Node (no curl)", () => {
      expect(hc).toBeDefined();
      expect(hc!.args).toMatch(/--interval=10s/);
      expect(cmd[0]).toBe("node");
      expect(cmd.join(" ")).toContain("/api/health");
    });

    // The exit code of the health command against port `port` (the command is the one of the Dockerfile, run as it is).
    const exitCodeAt = (port: number | string) =>
      spawnSync(process.execPath, cmd.slice(1), {
        env: { PATH: process.env.PATH ?? "", PORT: String(port), NODE_ENV: "production" },
        timeout: 15000,
      }).status;

    // spawnSync blocks this process, so a stand-in server in this very process could not answer: it lives in a child process.
    async function exitCodeWhenServerAnswers(status: number): Promise<number | null> {
      const src = `const s=require("http").createServer((q,r)=>{r.statusCode=${status};r.end("x")});s.listen(0,"127.0.0.1",()=>console.log(s.address().port))`;
      const server = spawn(process.execPath, ["-e", src], { stdio: ["ignore", "pipe", "inherit"] });
      try {
        const port = await new Promise<string>((resolve, reject) => {
          server.stdout.once("data", (d) => resolve(String(d).trim()));
          server.once("error", reject);
        });
        return exitCodeAt(port);
      } finally {
        server.kill();
      }
    }

    it("exits 0 for a 200 answer", async () => {
      expect(await exitCodeWhenServerAnswers(200)).toBe(0);
    });

    it.each([503, 500, 404, 301])("exits 1 for a %i answer (only 200 is healthy)", async (status) => {
      expect(await exitCodeWhenServerAnswers(status)).toBe(1);
    });

    it("exits 1 when nothing listens on the port", async () => {
      // a port that was free a moment ago: listen on 0, read the port, close again
      const probe = http.createServer();
      await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
      const port = (probe.address() as AddressInfo).port;
      await new Promise<void>((r) => probe.close(() => r()));
      expect(exitCodeAt(port)).toBe(1);
    });
  });
});

describe(".dockerignore", () => {
  const entries = read(".dockerignore")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));

  it.each(["node_modules", ".next", "data", ".git", "coverage", "dist", "playwright-report", "test-results", ".env*"])(
    "excludes %s",
    (e) => {
      expect(entries).toContain(e);
    },
  );

  it("keeps .env.example (the exception comes AFTER the .env* rule: the last matching rule wins)", () => {
    expect(entries.indexOf("!.env.example")).toBeGreaterThan(entries.indexOf(".env*"));
  });

  it("does not exclude anything the build needs", () => {
    const needed = [
      "src",
      "drizzle",
      "package.json",
      "package-lock.json",
      "next.config.ts",
      "tsconfig.json",
      "postcss.config.mjs",
      "scripts",
      "e2e",
      "tests",
    ];
    for (const n of needed) {
      expect(fs.existsSync(path.join(ROOT, n)), `${n} exists`).toBe(true);
      expect(
        entries.filter((e) => !e.startsWith("!")).map((e) => e.replace(/^\*\*\//, "")),
        n,
      ).not.toContain(n);
    }
    // src/data is the tutorial data, part of the source: only the root data folder is excluded
    expect(entries).not.toContain("**/data");
    expect(fs.existsSync(path.join(ROOT, "src/data"))).toBe(true);
  });
});

describe("docker-compose.example.yml", () => {
  const compose = read("docker-compose.example.yml");

  it("builds from this folder and restarts unless stopped, with a small init process", () => {
    expect(compose).toMatch(/^ {4}build: \.$/m);
    expect(compose).toMatch(/^ {4}restart: unless-stopped$/m);
    expect(compose).toMatch(/^ {4}init: true$/m);
  });

  it("publishes the port on the loopback address only, and the data folder as /data", () => {
    const ports = [...compose.matchAll(/^ {6}- "([^"]+)"$/gm)].map((m) => m[1]);
    expect(ports).toEqual(["127.0.0.1:3210:3000"]);
    expect(compose).toMatch(/^ {6}- \.\/data:\/data$/m);
  });

  it("sets the time zone and nothing that opens the app up (no quit switch, no privileged mode, no host network)", () => {
    expect(compose).toMatch(/^ {6}TZ: \S+$/m);
    const code = compose
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    expect(code).not.toMatch(/FILAMENT_CATALOG_ALLOW_QUIT|privileged|network_mode|cap_add|user:/);
  });

  it("shows FILAMENT_CATALOG_ALLOWED_HOSTS as a commented-out example, never switched on, with names the app accepts", () => {
    const code = compose
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    // off by default: an unset variable keeps the three local names only
    expect(code).not.toContain("FILAMENT_CATALOG_ALLOWED_HOSTS");
    const example = /^ {6}# FILAMENT_CATALOG_ALLOWED_HOSTS: "([^"]*)"$/m.exec(compose);
    expect(example, "the commented example line").not.toBeNull();
    // the example must be a value the app really takes: every item valid, none dropped
    const parsed = parseAllowedHosts(example![1]);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.hosts).toEqual(["filament.home", "192.168.1.20"]);
    // the port comment says that publishing the port alone is not enough
    expect(compose).toMatch(/Publishing the port is NOT enough[\s\S]*FILAMENT_CATALOG_ALLOWED_HOSTS/);
  });

  it("carries no healthcheck of its own: it comes from the image", () => {
    const code = compose
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    expect(code).not.toContain("healthcheck");
  });
});

describe(".github/workflows/docker.yml", () => {
  const wf = read(".github/workflows/docker.yml");

  it("only reads the repository and uses no secret, no event text and no pull_request_target", () => {
    expect(wf).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(wf).not.toMatch(/secrets\.|pull_request_target|\$\{\{/);
  });

  it("starts on a pull request and on a push to main, for the same paths", () => {
    const section = (name: string) => {
      const m = new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}\\w|^\\w)`, "m").exec(wf);
      return [...(m?.[1] ?? "").matchAll(/^ {6}- (\S+)$/gm)].map((x) => x[1]);
    };
    const paths = section("pull_request");
    expect(section("push")).toEqual(paths);
    for (const p of [
      "Dockerfile",
      ".dockerignore",
      "docker-compose.example.yml",
      "package*.json",
      "next.config.ts",
      "drizzle/**",
      "src/db/**",
      ".github/workflows/docker.yml",
    ]) {
      expect(paths, p).toContain(p);
    }
    expect(wf).toMatch(/push:\n {4}branches: \[main\]/);
  });

  it("also starts when the host check changes, because the smoke test proves it on the real image", () => {
    const section = /^ {2}pull_request:\n([\s\S]*?)(?=^ {2}\w)/m.exec(wf)?.[1] ?? "";
    expect(section).toContain("      - src/proxy.ts\n");
  });

  it("builds the image and runs the smoke script on it", () => {
    expect(wf).toContain("docker build --tag filament-catalog:smoke .");
    expect(wf).toContain("bash scripts/docker-smoke.sh filament-catalog:smoke");
  });
});

describe("scripts/docker-smoke.sh: the host check on the real image", () => {
  const code = read("scripts/docker-smoke.sh")
    .split("\n")
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n");

  it("refuses a foreign Host with 403, and a listed-name Host with 403 too while the setting is not given", () => {
    expect(code).toContain("-H 'Host: evil.example'");
    expect(code).toMatch(/-H 'Host: filament\.home' "\$BASE\/api\/health"\)" = "403"/);
  });

  it("starts a container with the setting given at run time and expects 200 for the listed name", () => {
    expect(code).toContain("start_container -e FILAMENT_CATALOG_ALLOWED_HOSTS=filament.home");
    expect(code).toMatch(/-H 'Host: filament\.home' "\$BASE\/api\/health"\)" = "200"/);
  });

  it("keeps the guard strict with the setting given: a lookalike and a foreign name are still 403", () => {
    expect(code).toMatch(/-H 'Host: evil\.filament\.home' "\$BASE\/api\/health"\)" = "403"/);
    expect(code).toMatch(
      /-H 'Host: evil\.example' "\$BASE\/api\/health"\)" = "403" \] \|\| fail "a foreign Host is not refused with the setting given"/,
    );
  });

  it("start_container passes the extra arguments before the image name", () => {
    expect(code).toMatch(/docker run -d [^\n]*"\$@" "\$IMAGE"/);
  });
});

describe("the shell scripts", () => {
  it.skipIf(process.platform === "win32")("are executable", () => {
    for (const f of ["scripts/docker-update.sh", "scripts/docker-smoke.sh"]) {
      expect(fs.statSync(path.join(ROOT, f)).mode & 0o111, f).not.toBe(0);
    }
  });

  it("start with a bash shebang and stop on errors", () => {
    for (const f of ["scripts/docker-update.sh", "scripts/docker-smoke.sh"]) {
      const text = read(f);
      expect(text.startsWith("#!/usr/bin/env bash\n"), f).toBe(true);
      expect(text, f).toContain("set -euo pipefail");
    }
  });

  it("the update script never rolls back by itself: it names no command that restores or removes the container", () => {
    const code = read("scripts/docker-update.sh")
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    expect(code).not.toMatch(/compose (down|rm|restart|kill)|docker (rm|stop|kill)|git (checkout|reset|revert)/);
  });
});

describe("the docs", () => {
  it.each([
    ["docs/en/3-operations.md", "## Running in Docker"],
    ["docs/hu/3-operations.md", "## Futtatás Dockerben"],
  ])("%s has the Docker section, and it names the update script and the safe port", (file, heading) => {
    const text = read(file);
    const at = text.indexOf(`\n${heading}\n`);
    expect(at).toBeGreaterThan(0);
    const section = text.slice(at);
    for (const needle of [
      "scripts/docker-update.sh",
      "127.0.0.1:3210",
      "chown 1000:1000",
      "-wal",
      "FILAMENT_CATALOG_ALLOW_QUIT",
      "pre-update-",
    ]) {
      expect(section, needle).toContain(needle);
    }
  });

  it.each(["docs/en/3-operations.md", "docs/hu/3-operations.md"])(
    "%s: the PORT and HOSTNAME rows say that the Docker image sets them",
    (file) => {
      for (const name of ["PORT", "HOSTNAME"]) {
        const row = read(file)
          .split("\n")
          .find((l) => l.startsWith(`| \`${name}\` |`));
        expect(row, name).toBeDefined();
        expect(row, name).toContain("Docker");
      }
    },
  );

  it("the PORT and HOSTNAME descriptions of the code say it too", () => {
    for (const name of ["PORT", "HOSTNAME"]) {
      expect(ENV_VARS.find((v) => v.name === name)?.description, name).toContain("Docker image");
    }
  });
});
