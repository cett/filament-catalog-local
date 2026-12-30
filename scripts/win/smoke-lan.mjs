// Próba: a helyi hálózati mód be- és kikapcsolása egy valódi, felépített appon, átmeneti adatmappával.
//
//   npm run build && node scripts/win/smoke-lan.mjs            (bármely gépen; az app a .next/standalone-ból áll össze)
//   node scripts/win/smoke-lan.mjs --package <kicsomagolt mappa>   (Windows: a csomag saját node.exe-jével és .bat fájljaival)
//
// Amit NEM bizonyít (egy gépen belüli forgalom nem megy át a tűzfalon, és nincs párbeszédablak): az UAC- és
// tűzfal-ablak, a "Magán"/"Nyilvános" profil viselkedése, az elérés másik eszközről és a QR beolvasása telefonnal.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const lan = require("./lan.cjs");
const { copyStandalone } = require("./copy-standalone.cjs");
const root = path.resolve(import.meta.dirname, "..", "..");

const packageDir = process.argv[2] === "--package" ? path.resolve(process.argv[3] ?? "") : null;
if (packageDir && process.platform !== "win32") fail("--package needs Windows");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "fc-lan-smoke-"));
const dataDir = path.join(work, "data");
const outFile = path.join(work, "launcher-output.txt");
const env = { ...process.env, FILAMENT_CATALOG_DATA_DIR: dataDir, FILAMENT_CATALOG_NO_BROWSER: "1" };
for (const name of ["DATABASE_URL", "UPLOAD_DIR", "FILAMENT_CATALOG_PORT", "FILAMENT_CATALOG_ALLOWED_HOSTS", "FILAMENT_CATALOG_LAN_IP"]) {
  delete env[name];
}

let appDir;
function fail(message) {
  console.error(`smoke-lan: FAILED: ${message}`);
  if (typeof outFile === "string" && fs.existsSync(outFile)) console.error(fs.readFileSync(outFile, "utf8").slice(-4000));
  stopQuietly();
  process.exit(1);
}
const ok = (message) => console.log(`smoke-lan: ok: ${message}`);
const check = (condition, message) => (condition ? ok(message) : fail(message));

/** Az app összeállítása a standalone kimenetből, ugyanazokkal a fájlokkal, mint a csomag. */
function assemble() {
  const standalone = path.join(root, ".next", "standalone");
  if (!fs.existsSync(path.join(standalone, "server.js"))) fail("run `npm run build` first");
  const app = path.join(work, "app");
  copyStandalone(root, app);
  fs.cpSync(path.join(root, ".next", "static"), path.join(app, ".next", "static"), { recursive: true });
  if (fs.existsSync(path.join(root, "public"))) fs.cpSync(path.join(root, "public"), path.join(app, "public"), { recursive: true });
  fs.cpSync(path.join(root, "drizzle"), path.join(app, "drizzle"), { recursive: true });
  for (const file of ["launcher.cjs", "lan.cjs"]) fs.copyFileSync(path.join(root, "scripts", "win", file), path.join(app, file));
  return app;
}

/**
 * Egy indító-futás. A kimenet fájlba megy, nem csőbe: a háttérben maradó szerver Windowson örökölheti a csövet, és a
 * próba a végéig várna rá.
 */
function launch(bat, args, input = "") {
  const fd = fs.openSync(outFile, "a");
  try {
    const [command, commandArgs] =
      packageDir && bat
        ? [process.env.ComSpec ?? "cmd.exe", ["/d", "/c", path.join(packageDir, bat)]]
        : [packageDir ? path.join(packageDir, "runtime", "node.exe") : process.execPath, [path.join(appDir, "launcher.cjs"), ...args]];
    const r = spawnSync(command, commandArgs, { env, input, stdio: ["pipe", fd, fd], timeout: 180_000, windowsHide: true });
    return r.status;
  } finally {
    fs.closeSync(fd);
  }
}

function stopQuietly() {
  if (appDir) launch("stop.bat", ["--stop"]);
}

/**
 * `agent: false`: minden kérés új kapcsolat. Az alapértelmezett ügynök nyitva tartaná a kapcsolatot a közben leállított
 * szerverhez, és a következő ellenőrzés arról szólna, nem arról, hogy most elérhető-e az app.
 */
function request(host, port, pathname, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = http.request({ host, port, path: pathname, method, headers, agent: false, timeout: 30_000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({ status: 0, body: "" }));
    req.end();
  });
}

const serverState = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "server.json"), "utf8"));
  } catch {
    return null;
  }
};
const output = () => fs.readFileSync(outFile, "utf8");
const quit = (host, port) => request(host, port, "/api/quit", { method: "POST", headers: { "x-fc-quit": "1", "content-length": "0" } });

/** Egy hely közvetlenül az adatbázisba, hogy legyen címke-oldal, amin a cím látszik. */
function addPlace() {
  const Database = require(path.join(appDir, "node_modules", "better-sqlite3"));
  const db = new Database(path.join(dataDir, "filament-catalog.db"));
  try {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'en')").run();
    return db
      .prepare("INSERT INTO locations (name, name_key, kind, code) VALUES ('Smoke shelf', 'smoke shelf', 'shelf', 'SMKE2345')")
      .run().lastInsertRowid;
  } finally {
    db.close();
  }
}

const ruleExists = () =>
  spawnSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "netsh.exe"), lan.ruleShowArgs(), { windowsHide: true })
    .status === 0;

async function main() {
  fs.writeFileSync(outFile, "");
  appDir = packageDir ? path.join(packageDir, "app") : assemble();
  const ip = lan.chooseLanIp({ routed: await lan.routedAddress(), interfaces: os.networkInterfaces() });
  if (!ip) fail("this machine has no private network address, the test cannot run here");

  check(launch("start.bat", []) === 0, "the app starts");
  const port = serverState()?.port;
  check(Number.isInteger(port), "the state file names the port");
  check((await request("127.0.0.1", port, "/api/health")).status === 200, "reachable on the loopback address");
  check((await request(ip, port, "/api/health")).status === 0, "NOT reachable on the network address while the mode is off");

  check(launch(null, ["--lan-on"], "nem\n") === 5, "without the typed confirmation nothing is switched on");
  check(!fs.existsSync(path.join(dataDir, lan.LAN_STATE)), "and no state is written");
  check((await request(ip, port, "/api/health")).status === 0, "and the network address stays closed");

  check(launch("lan-on.bat", ["--lan-on"], "IGEN\n") === 0, "the mode is switched on after IGEN");
  const lanPort = lan.readLanState(dataDir).port;
  check(lanPort === port, "on the port the app had");
  check((await request(ip, port, "/api/health")).status === 200, "reachable on the network address");
  check((await request(ip, port, "/")).status === 200, "the start page answers there");
  check(output().includes(lan.lanUrl(ip, port)), "the address is printed");
  check((await quit(ip, port)).status === 403, "the network cannot quit the app");
  check((await quit("127.0.0.1", port)).status === 403, "nor can the machine itself in this mode");
  const id = addPlace();
  const labels = await request(ip, port, `/locations/labels?place=${id}`);
  check(labels.status === 200 && labels.body.includes(`${lan.lanUrl(ip, port)}/l/SMKE2345`), "the label carries the network address");
  check(labels.body.includes("Local network mode"), "the warning bar is on the page");
  if (packageDir) check(ruleExists(), "the firewall rule is there");

  check(launch("lan-off.bat", ["--lan-off"]) === 0, "the mode is switched off");
  check(!fs.existsSync(path.join(dataDir, lan.LAN_STATE)), "the state file is gone");
  check((await request("127.0.0.1", port, "/api/health")).status === 200, "the app runs again on the loopback address");
  check((await request(ip, port, "/api/health")).status === 0, "NOT reachable on the network address any more");
  if (packageDir) check(!ruleExists(), "the firewall rule is gone");

  check(launch(null, ["--lan-on"], "YES\n") === 0, "switched on again");
  check(launch("stop.bat", ["--stop"]) === 0, "stop works in this mode");
  check((await request("127.0.0.1", port, "/api/health")).status === 0, "nothing answers after the stop");
  check((await request(ip, port, "/api/health")).status === 0, "nothing answers on the network either");
  launch(null, ["--lan-off"]);

  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log("smoke-lan: passed");
}

main().catch((e) => fail(e?.stack ?? String(e)));
