// --lan-off of the Windows launcher against stand-in processes: it must not say the mode is off while anything still
// listens. The launcher runs from a copy next to a stub server.js. Not on Windows, where it would touch the firewall.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const STUB_SERVER = `require("node:http")
  .createServer((req, res) => res.end("ok"))
  .listen(Number(process.env.PORT), process.env.HOSTNAME);`;

/** Accepts connections and never answers, like a server whose event loop is stuck in a request. */
const silentListener = (port: number, host: string) =>
  `require("node:net").createServer(() => {}).listen(${port}, "${host}", () => console.log("up"));`;

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

describe.skipIf(process.platform === "win32")("switching the local network mode off", () => {
  let work: string;
  let dataDir: string;
  let port: number;
  const standIns: ChildProcess[] = [];

  // asynchronous on purpose: a killed stand-in is only reaped while this process's event loop runs
  const launcher = (mode: string) =>
    new Promise<{ code: number; output: string }>((resolve) => {
      const env = {
        ...process.env,
        FILAMENT_CATALOG_DATA_DIR: dataDir,
        FILAMENT_CATALOG_PORT: String(port),
        FILAMENT_CATALOG_NO_BROWSER: "1",
        FILAMENT_CATALOG_LAN_IP: "",
      };
      execFile(process.execPath, [path.join(work, "launcher.cjs"), mode], { env }, (error, stdout, stderr) =>
        resolve({ code: typeof error?.code === "number" ? error.code : error ? 1 : 0, output: stdout + stderr }),
      );
    });

  async function standIn(host = "127.0.0.1"): Promise<ChildProcess> {
    const child = spawn(process.execPath, ["-e", silentListener(port, host)], { stdio: ["ignore", "pipe", "inherit"] });
    standIns.push(child);
    await new Promise((resolve) => child.stdout!.once("data", resolve));
    return child;
  }

  const writeState = (pid: number) =>
    fs.writeFileSync(path.join(dataDir, "server.json"), JSON.stringify({ pid, port, lan: `http://192.168.1.20:${port}` }));
  const gone = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

  beforeEach(async () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), "fc-lan-off-"));
    dataDir = path.join(work, "data");
    fs.mkdirSync(dataDir);
    port = await freePort();
    for (const file of ["launcher.cjs", "lan.cjs"]) {
      fs.copyFileSync(path.resolve(import.meta.dirname, "..", "scripts", "win", file), path.join(work, file));
    }
    fs.writeFileSync(path.join(work, "server.js"), STUB_SERVER);
    fs.writeFileSync(path.join(dataDir, "lan.json"), JSON.stringify({ port }));
  });

  afterEach(async () => {
    await launcher("--stop");
    for (const child of standIns.splice(0)) child.kill("SIGKILL");
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  });

  it("stops an instance that no longer answers, and starts the app again", async () => {
    const hung = await standIn();
    writeState(hung.pid!);

    const { code, output } = await launcher("--lan-off");

    expect(output).toContain("Local network mode is off.");
    expect(code).toBe(0);
    expect(gone(hung)).toBe(true);
    expect(fs.existsSync(path.join(dataDir, "lan.json"))).toBe(false);
    const state = JSON.parse(fs.readFileSync(path.join(dataDir, "server.json"), "utf8"));
    expect(state).toMatchObject({ port, lan: null });
  }, 60_000);

  it("waits for a start in progress and stops what it brought up", async () => {
    const lock = path.join(dataDir, "starting.lock");
    fs.writeFileSync(lock, "");
    const starting = await standIn();
    setTimeout(() => {
      writeState(starting.pid!);
      fs.rmSync(lock);
    }, 1500);

    const { code, output } = await launcher("--lan-off");

    expect(output).toContain("starting right now");
    expect(code).toBe(0);
    expect(gone(starting)).toBe(true);
  }, 60_000);

  it("does not say the mode is off while something it cannot stop still listens", async () => {
    // a --foreground window: it listens on every address and writes no state file
    const foreground = await standIn("0.0.0.0");

    const { code, output } = await launcher("--lan-off");

    expect(output).toContain(`something still listens on port ${port}`);
    expect(output).not.toContain("Local network mode is off.");
    expect(code).toBe(4);
    expect(gone(foreground)).toBe(false);

    // lan.json is gone by now: a second run must still know which port to look at
    const again = await launcher("--lan-off");
    expect(again.output).toContain(`something still listens on port ${port}`);
    expect(again.code).toBe(4);

    foreground.kill("SIGKILL");
    await new Promise((resolve) => foreground.once("exit", resolve));
    const closed = await launcher("--lan-off");
    expect(closed.output).toContain("Local network mode is off.");
    expect(closed.code).toBe(0);
    expect(fs.existsSync(path.join(dataDir, "lan-off.json"))).toBe(false);
  }, 60_000);

  it("cannot vouch for a damaged setting when there is no port to check", async () => {
    fs.writeFileSync(path.join(dataDir, "lan.json"), "not json");

    const { code, output } = await launcher("--lan-off");

    expect(output).toContain("it cannot be checked");
    expect(output).not.toContain("Local network mode is off.");
    expect(code).toBe(4);
  }, 60_000);
});
