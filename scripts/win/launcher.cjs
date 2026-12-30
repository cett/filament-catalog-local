"use strict";
// A Windows-csomag indítója: a start.bat futtatja a mellékelt node.exe-vel.
// Alapmód: ez a (látható, rövid életű) folyamat ugyanezt a fájlt "--server" móddal ABLAK NÉLKÜL a háttérben elindítja,
// megvárja, hogy az app válaszoljon, megnyitja a böngészőt, majd kilép (az ablak bezárul).
// A háttérben futó szerver állapota: <adatmappa>/server.json (pid, port, LAN-cím); naplója: launcher.log.
// Már futó példány esetén csak a böngészőt nyitja meg. Leállítás: az app "Kilépés" gombja, vagy --stop (stop.bat).
// Módok: (nincs) indítás a háttérben | --stop leállítás | --foreground ablakban futó mód (hibakereséshez)
//        | --lan-on / --lan-off helyi hálózati mód (lan-on.bat / lan-off.bat); a tiszta logikája a lan.cjs-ben van.
//
// Felülírható környezeti változók (alapból egyik sem kell):
//   FILAMENT_CATALOG_DATA_DIR    az adatok mappája (alap: %LOCALAPPDATA%\FilamentCatalog)
//   FILAMENT_CATALOG_PORT        rögzített port (alap: az első szabad 3210-től felfelé); LAN-módban a tárolt port él
//   FILAMENT_CATALOG_NO_BROWSER  "1": ne nyisson böngészőt
//   FILAMENT_CATALOG_LAN_IP      LAN-módban a gép hirdetett címe (alap: az alapértelmezett útvonal címe)

const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { spawn, spawnSync } = require("node:child_process");
const lan = require("./lan.cjs");

const STATE = "server.json";
const LOG = "launcher.log";
const LOCK = "starting.lock";
// a port, amelyet egy kikapcsolásnak még zártnak kell látnia
const OFF_PENDING = "lan-off.json";

const HOST = "127.0.0.1";
const FIRST_PORT = 3210;
const PORT_TRIES = 50;
const HEALTH_TIMEOUT_MS = 90_000;
// hosszabb, mint a leghosszabb indulás: ennél régebbi zár egy félbeszakadt indításé
const LOCK_STALE_MS = 120_000;

function say(hu, en) {
  console.log(`  ${hu}`);
  console.log(`  ${en}`);
  console.log("");
}

function fail(hu, en, code) {
  console.error("");
  console.error("  HIBA / ERROR");
  console.error(`  ${hu}`);
  console.error(`  ${en}`);
  process.exit(code);
}

function portFree(port, host = HOST) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

/** LAN-módban mindkét címen szabadnak kell lennie: van rendszer, amely a két figyelőt egymás mellett is engedi. */
const portFreeForLan = async (port) => (await portFree(port, HOST)) && (await portFree(port, "0.0.0.0"));

async function choosePort(free = portFree) {
  const fixed = process.env.FILAMENT_CATALOG_PORT;
  if (fixed !== undefined && fixed !== "") {
    const port = Number(fixed);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      fail(
        `A FILAMENT_CATALOG_PORT értéke érvénytelen: "${fixed}" (1024 és 65535 közötti szám kell).`,
        `FILAMENT_CATALOG_PORT is invalid: "${fixed}" (expected a number between 1024 and 65535).`,
        2,
      );
    }
    if (!(await free(port))) {
      fail(
        `A kért ${port}-es port foglalt. Adj meg másikat, vagy töröld a FILAMENT_CATALOG_PORT változót.`,
        `The requested port ${port} is in use. Choose another one or unset FILAMENT_CATALOG_PORT.`,
        2,
      );
    }
    return port;
  }
  for (let port = FIRST_PORT; port < FIRST_PORT + PORT_TRIES; port++) {
    if (await free(port)) return port;
  }
  const last = FIRST_PORT + PORT_TRIES - 1;
  fail(
    `Nincs szabad port ${FIRST_PORT} és ${last} között. Zárj be néhány programot, vagy indítsd újra a gépet.`,
    `No free port between ${FIRST_PORT} and ${last}. Close some programs or restart the computer.`,
    2,
  );
}

function chooseDataDir() {
  const custom = process.env.FILAMENT_CATALOG_DATA_DIR;
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const dir = path.resolve(custom && custom.trim() ? custom.trim() : path.join(base, "FilamentCatalog"));
  try {
    fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch (e) {
    fail(
      `Az adatmappa nem hozható létre vagy nem írható: ${dir} (${e.code || e.message})`,
      `The data folder cannot be created or is not writable: ${dir} (${e.code || e.message})`,
      3,
    );
  }
  return dir;
}

function health(port, host = HOST) {
  return new Promise((resolve) => {
    // agent: false: egy nyitva tartott kapcsolat a már leállított példányé lehet
    const req = http.get({ host, port, path: "/api/health", agent: false, timeout: 5000 }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(0));
  });
}

async function waitHealthy(port) {
  const until = Date.now() + HEALTH_TIMEOUT_MS;
  let last = 0;
  while (Date.now() < until) {
    last = await health(port);
    if (last === 200) return true;
    await new Promise((r) => setTimeout(r, last === 503 ? 1500 : 300));
  }
  return last;
}

function openBrowser(url) {
  if (process.env.FILAMENT_CATALOG_NO_BROWSER === "1" || process.platform !== "win32") return;
  const cmd = process.env.ComSpec || path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe");
  try {
    spawn(cmd, ["/d", "/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch {
    /* a címet kiírtuk, kézzel is megnyitható */
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readState(dataDir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dataDir, STATE), "utf8"));
    return Number.isInteger(s.pid) && Number.isInteger(s.port) ? s : null;
  } catch {
    return null;
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Az állapotfájl szerinti példány tényleg fut és válaszol? */
async function runningInstance(dataDir) {
  const st = readState(dataDir);
  if (!st || !alive(st.pid)) return null;
  return (await health(st.port)) === 200 ? st : null;
}

/**
 * Fogad-e még kapcsolatot a port? Csak az elutasítás jelent nemet: a lefagyott szerver is figyel (a kapcsolat felépül,
 * vagy az idő fut le), ezért a kétes eset igennek számít.
 */
function accepts(port, host = HOST) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(5000, () => done(true));
    socket.once("connect", () => done(true));
    socket.once("error", (e) => done(e.code !== "ECONNREFUSED"));
  });
}

/**
 * A módváltáshoz: nem csak az egészséges példány számít, hanem minden, amelyik még figyel (a lefagyott vagy hibásan
 * válaszoló is), különben tovább figyelne a hálózaton.
 */
async function listeningInstance(dataDir) {
  const st = readState(dataDir);
  if (!st || !alive(st.pid)) return null;
  return (await accepts(st.port)) ? st : null;
}

function startInProgress(dataDir) {
  try {
    return Date.now() - fs.statSync(path.join(dataDir, LOCK)).mtimeMs <= LOCK_STALE_MS;
  } catch {
    return false;
  }
}

/** Egy éppen induló példány még nincs az állapotfájlban: megvárjuk, különben a módváltás mellett a régi módban jönne fel. */
async function waitForStart(dataDir) {
  if (!startInProgress(dataDir)) return;
  say("Az alkalmazás éppen indul: megvárjuk.", "The app is starting right now: waiting for it.");
  while (startInProgress(dataDir)) await sleep(500);
}

/** Leállítja a háttérben futó példányt; true, ha a folyamat tényleg megszűnt. */
async function stopInstance(dataDir, st) {
  // LAN-módban a /api/quit le van tiltva, ott nincs mire várni
  if (!st.lan) {
    await postQuit(st.port);
    for (let i = 0; i < 20 && alive(st.pid); i++) await sleep(250);
  }
  if (alive(st.pid)) {
    try {
      process.kill(st.pid);
    } catch {
      /* már leállt, vagy nem a miénk: a következő sor eldönti */
    }
    for (let i = 0; i < 20 && alive(st.pid); i++) await sleep(250);
  }
  if (alive(st.pid)) return false;
  try {
    // csak a saját állapotfájlját: közben egy új példány már beírhatta a magáét
    if (readState(dataDir)?.pid === st.pid) fs.rmSync(path.join(dataDir, STATE), { force: true });
  } catch {
    /* nem lényeges */
  }
  return true;
}

function stopFailed(instance) {
  const reachable = Boolean(instance.lan);
  fail(
    `A futó alkalmazást nem sikerült leállítani${reachable ? ", a hálózatról még elérhető lehet" : ""}. Indítsd újra a gépet.`,
    `The running app could not be stopped${reachable ? " and may still be reachable from the network" : ""}. Restart the computer.`,
    4,
  );
}

function readVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version || "";
  } catch {
    return "";
  }
}

function banner() {
  console.log("");
  console.log(`  Filament Catalog ${readVersion()}`);
  console.log("  ----------------------------------------");
}

// ── helyi hálózati mód ───────────────────────────────────────────────────────

async function currentLanIp() {
  return lan.chooseLanIp({
    override: process.env.FILAMENT_CATALOG_LAN_IP,
    routed: await lan.routedAddress(),
    interfaces: os.networkInterfaces(),
  });
}

/** A tárolt mód és a hozzá tartozó cím; a kétes helyzeteket (sérült fájl, nincs cím) ki is mondja. */
async function readMode(dataDir) {
  const stored = lan.readLanState(dataDir);
  const ip = stored.on ? await currentLanIp() : null;
  if (stored.broken) {
    say(
      "A helyi hálózati mód beállítása (lan.json) sérült, ezért a mód ki van kapcsolva. Újra bekapcsolni: lan-on.bat.",
      "The local network setting (lan.json) is damaged, so the mode is off. To switch it on again: lan-on.bat.",
    );
  }
  if (stored.on && !ip) {
    say(
      "Nincs helyi hálózati cím: az alkalmazás most csak ezen a gépen érhető el. Csatlakozz a hálózathoz, majd start.bat.",
      "There is no local network address: the app is reachable on this computer only. Connect to the network, then start.bat.",
    );
  }
  return { ...stored, ip, url: ip ? lan.lanUrl(ip, stored.port) : null };
}

const system32 = (...parts) => path.join(process.env.SystemRoot || "C:\\Windows", "System32", ...parts);
const run = (file, args) => spawnSync(file, args, { encoding: "utf8", windowsHide: true, timeout: 300_000 });
const netsh = (args) => run(system32("netsh.exe"), args);
const powershell = (script) =>
  run(system32("WindowsPowerShell", "v1.0", "powershell.exe"), [
    "-NoProfile",
    "-NonInteractive",
    "-EncodedCommand",
    lan.encodedCommand(script),
  ]);
const ruleExists = () => netsh(lan.ruleShowArgs()).status === 0;

/** Először a saját jogán próbálja; ha az nem elég, emelt joggal (UAC). */
function runElevated(script) {
  if (powershell(script).status !== 0) powershell(lan.elevatedScript(script));
}

function skipFirewall() {
  say("A tűzfal-lépés csak Windowson van: kihagyva.", "The firewall step is for Windows only: skipped.");
}

function openFirewall(port) {
  if (process.platform !== "win32") return skipFirewall();
  say(
    "Tűzfal-szabály beállítása; a Windows rendszergazdai engedélyt kérhet.",
    "Setting the firewall rule; Windows may ask for administrator permission.",
  );
  runElevated(lan.netshScript([lan.ruleDeleteArgs(), lan.ruleAddArgs(port, process.execPath)]));
}

/** true, ha a végén nincs szabály. */
function closeFirewall() {
  if (process.platform !== "win32") {
    skipFirewall();
    return true;
  }
  if (!ruleExists()) return true;
  say(
    "Tűzfal-szabály törlése; a Windows rendszergazdai engedélyt kérhet.",
    "Removing the firewall rule; Windows may ask for administrator permission.",
  );
  runElevated(lan.netshScript([lan.ruleDeleteArgs()]));
  if (!ruleExists()) return true;
  say(
    `A tűzfal-szabály megmaradt. Futtasd újra a lan-off.bat fájlt, vagy töröld kézzel: Windows Defender tűzfal, Bejövő szabályok, "${lan.RULE_NAME}".`,
    `The firewall rule is still there. Run lan-off.bat again, or delete it by hand: Windows Defender Firewall, Inbound Rules, "${lan.RULE_NAME}".`,
  );
  return false;
}

function readPendingPort(dataDir) {
  try {
    const { port } = JSON.parse(fs.readFileSync(path.join(dataDir, OFF_PENDING), "utf8"));
    return Number.isInteger(port) ? port : null;
  } catch {
    return null;
  }
}

const writePendingPort = (dataDir, port) => fs.writeFileSync(path.join(dataDir, OFF_PENDING), JSON.stringify({ port }));

/** Amiért telefonról mégsem lenne elérhető: hiányzó szabály, vagy nem magánhálózati profil. Semmit nem állít át. */
function firewallNotes(url) {
  if (process.platform !== "win32") return;
  const { hostname, port } = new URL(url);
  const rule = netsh(lan.ruleShowArgs());
  if (rule.status !== 0 || !lan.ruleMatches(rule.stdout ?? "", Number(port), process.execPath)) {
    say(
      "Nincs megfelelő tűzfal-szabály: telefonról valószínűleg nem érhető el. Futtasd a lan-on.bat fájlt és engedélyezd; ha a Windows maga kérdez rá, csak a magánhálózatot engedd.",
      "There is no matching firewall rule: a phone probably cannot reach the app. Run lan-on.bat and allow it; if Windows asks by itself, allow private networks only.",
    );
  }
  if (lan.profileBlocks(powershell(lan.profileScript(hostname)).stdout ?? "")) {
    say(
      "Ez a hálózat a Windows szerint nem magánhálózat, ezért a szabály nem hat. Ha a saját, megbízható hálózatod: Gépház, Hálózat és internet, a kapcsolat tulajdonságai, Magánhálózat.",
      "Windows does not treat this network as private, so the rule does not apply. If it is your own, trusted network: Settings, Network & internet, the connection's properties, Private network.",
    );
  }
}

function sayLan(url) {
  say(`A hálózatról: ${url}`, `On the network: ${url}`);
  say(
    "Helyi hálózati mód: NINCS jelszó, a hálózaton bárki mindent lát és módosíthat. Kikapcsolás: lan-off.bat.",
    "Local network mode: NO password, anyone on the network can see and change everything. To switch it off: lan-off.bat.",
  );
  firewallNotes(url);
}

/** A start.bat ablaka magától bezárulna: LAN-módban megvárja, hogy a címet és a figyelmeztetést elolvassák. */
function holdWindow() {
  if (!process.stdin.isTTY) return Promise.resolve();
  say("Nyomj meg egy billentyűt az ablak bezárásához.", "Press any key to close this window.");
  return new Promise((resolve) => {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.once("data", () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      resolve();
    });
  });
}

function readAnswer(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.once("close", () => resolve(""));
    rl.question(prompt, (answer) => {
      resolve(answer);
      rl.close();
    });
  });
}

/** --lan-on: figyelmeztetés, beírt megerősítés, rögzített port, tűzfal-szabály, a futó példány újraindítása. */
async function lanOn() {
  banner();
  const dataDir = chooseDataDir();
  for (const line of [...lan.WARNING_HU, "", ...lan.WARNING_EN]) console.log(`  ${line}`);
  console.log("");
  say(
    "Előtte készíts mentést: az alkalmazás Adatkezelés oldalán „Biztonsági mentés letöltése”.",
    "Make a backup first: \"Download backup\" on the Data page of the app.",
  );
  const answer = await readAnswer("  Bekapcsolod? Írd be: IGEN / To switch it on type YES: ");
  console.log("");
  if (!lan.confirmed(answer)) {
    say("Semmi sem változott.", "Nothing was changed.");
    process.exit(5);
  }
  const ip = await currentLanIp();
  if (!ip) {
    fail(
      "Nincs helyi hálózati cím (csatlakozz a hálózathoz, vagy add meg a FILAMENT_CATALOG_LAN_IP változót). Semmi sem változott.",
      "There is no local network address (connect to the network, or set FILAMENT_CATALOG_LAN_IP). Nothing was changed.",
      6,
    );
  }

  await waitForStart(dataDir);
  const running = await listeningInstance(dataDir);
  if (running && !(await stopInstance(dataDir, running))) stopFailed(running);
  const stored = lan.readLanState(dataDir);
  // a már rögzített port marad (a kinyomtatott címkék miatt), különben lehetőleg az, amelyiken eddig futott
  let port = stored.on ? stored.port : null;
  if (!port) port = running && (await portFreeForLan(running.port)) ? running.port : await choosePort(portFreeForLan);
  lan.writeLanState(dataDir, port);
  openFirewall(port);

  if (running) {
    await startInBackground({ hold: false });
  } else {
    sayLan(lan.lanUrl(ip, port));
    say("Indítás: start.bat.", "Start the app with start.bat.");
  }
  say(
    "Címkenyomtatás előtt rögzítsd a gép címét a routerben (DHCP-foglalás), különben a címkék elavulnak.",
    "Before printing labels reserve this computer's address in the router (DHCP reservation), or the labels go stale.",
  );
}

/**
 * --lan-off: az állapot törlése ELŐSZÖR (egy félbeszakadt kikapcsolás is zárt módot hagy), aztán a tűzfal-szabály, és
 * csak utána a leállítás: ha az nem sikerül, a hálózat felől akkor is zárva van. "Ki van kapcsolva" csak akkor, ha a
 * port már nem fogad kapcsolatot.
 */
async function lanOff() {
  banner();
  const dataDir = chooseDataDir();
  const stored = lan.readLanState(dataDir);
  const known = stored.on ? stored.port : readPendingPort(dataDir);
  // a lan.json törlése ELŐTT jegyezzük fel: ha ez a futás elbukik vagy csak figyelmeztet, a következő is tudja, mit nézzen
  if (known) writePendingPort(dataDir, known);
  lan.removeLanState(dataDir);
  const ruleGone = closeFirewall();
  await waitForStart(dataDir);
  const running = await listeningInstance(dataDir);
  if (running && !(await stopInstance(dataDir, running))) stopFailed(running);

  const port = known ?? running?.port;
  if (port && (await accepts(port, (await currentLanIp()) ?? HOST))) {
    writePendingPort(dataDir, port);
    say(
      `FIGYELEM: a beállítás törölve, de a ${port}-es porton még figyel valami (például egy nyitva maradt --foreground ablak), az app a hálózatról elérhető lehet. Zárd be, vagy indítsd újra a gépet.`,
      `WARNING: the setting is removed, but something still listens on port ${port} (for example a --foreground window left open), so the app may be reachable from the network. Close it, or restart the computer.`,
    );
    process.exitCode = 4;
  } else {
    fs.rmSync(path.join(dataDir, OFF_PENDING), { force: true });
    if (stored.broken && !port) {
      say(
        "FIGYELEM: a beállítás sérült volt, ezért nem ellenőrizhető, figyel-e még valami a hálózaton. Zárj be minden Filament Catalog ablakot, vagy indítsd újra a gépet.",
        "WARNING: the setting was damaged, so it cannot be checked whether anything still listens on the network. Close every Filament Catalog window, or restart the computer.",
      );
      process.exitCode = 4;
    } else if (!ruleGone) {
      say(
        "Az alkalmazás már nem figyel a hálózaton, de a tűzfal-szabály megmaradt (lásd fent).",
        "The app no longer listens on the network, but the firewall rule is still there (see above).",
      );
      process.exitCode = 4;
    } else {
      say("A helyi hálózati mód ki van kapcsolva.", "Local network mode is off.");
    }
  }
  say(
    "Nézd meg a Beállításokban: vond vissza az ismeretlen tokeneket, kapcsold ki az MCP-t és a REST-et, ha nem te kapcsoltad be, és ellenőrizd a címke alapcímet és a katalógus címét.",
    "Check in Settings: revoke the tokens you do not know, switch off MCP and REST unless you turned them on, and check the label base address and the catalogue address.",
  );
  if (running) await startInBackground({ hold: false });
}

// ── módok ────────────────────────────────────────────────────────────────────

/** A szerver (és csak a szerver) folyamata: háttérben (--server) vagy ablakban (--foreground). */
async function runServer(foreground) {
  process.title = "Filament Catalog";
  const appDir = __dirname;
  const dataDir = chooseDataDir();
  const mode = await readMode(dataDir);
  let port;
  if (mode.on) {
    // LAN-módban a port rögzített: a kinyomtatott QR-kódok erre mutatnak, ezért nem lép tovább a következőre
    port = mode.port;
    if (!(await portFreeForLan(port))) {
      fail(
        `A helyi hálózati mód ${port}-es portja foglalt. Zárd be, ami használja (vagy stop.bat), majd indítsd újra. Másik porthoz: lan-off.bat, majd lan-on.bat.`,
        `Port ${port} of the local network mode is in use. Close what uses it (or stop.bat), then start again. For another port: lan-off.bat, then lan-on.bat.`,
        2,
      );
    }
  } else {
    port = await choosePort();
  }
  const url = `http://${HOST}:${port}`;

  // A felhasználónál nincs .env: mindent itt állítunk be.
  lan.applyServerEnv(process.env, {
    dataDir,
    port,
    foreground,
    lan: mode.ip ? { ip: mode.ip, interfaces: os.networkInterfaces(), computer: os.hostname() } : null,
  });

  if (foreground) {
    banner();
    say(`Adatok mappája: ${dataDir}`, `Data folder:    ${dataDir}`);
    say("Indítás…", "Starting…");
  }

  require(path.join(appDir, "server.js"));

  const ok = await waitHealthy(port);
  if (ok !== true) {
    fail(
      ok === 503
        ? `Az adatbázis nem nyitható meg itt: ${dataDir}. Lehet, hogy a víruskereső blokkolja, vagy a fájl sérült.`
        : "Az alkalmazás nem indult el időben. Zárd be ezt az ablakot, és próbáld újra.",
      ok === 503
        ? `The database cannot be opened in: ${dataDir}. Your antivirus may be blocking it, or the file is damaged.`
        : "The app did not start in time. Close this window and try again.",
      4,
    );
  }

  if (foreground) {
    console.log("  ========================================");
    say(`Fut: ${url}`, `Running: ${url}`);
    if (mode.url) sayLan(mode.url);
    say(
      "Hagyd nyitva ezt az ablakot, amíg használod. A bezárása leállítja az alkalmazást.",
      "Keep this window open while you use the app. Closing it stops the app.",
    );
    openBrowser(url);
    return;
  }

  const stateFile = path.join(dataDir, STATE);
  fs.writeFileSync(stateFile, JSON.stringify({ pid: process.pid, port, url, lan: mode.url }));
  process.on("exit", () => {
    try {
      if (readState(dataDir)?.pid === process.pid) fs.unlinkSync(stateFile);
    } catch {
      /* nem lényeges */
    }
  });
}

function tailOfLog(file) {
  try {
    return fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(-12).join("\n");
  } catch {
    return "";
  }
}

function tryLock(lockFile) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.closeSync(fs.openSync(lockFile, "wx"));
      return true;
    } catch {
      try {
        if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_STALE_MS) fs.unlinkSync(lockFile);
        else return false;
      } catch {
        /* közben eltűnt: újra próbáljuk */
      }
    }
  }
  return false;
}

/** Alapmód: indítás a háttérben, böngésző megnyitása, kilépés. */
async function startInBackground({ hold = true } = {}) {
  banner();
  const dataDir = chooseDataDir();
  const mode = await readMode(dataDir);
  // LAN-módban (vagy ha annak kellene lennie) az ablak nem zárulhat be olvasatlanul
  const linger = async (ms) => {
    if (!hold) return;
    if (mode.on || mode.broken) await holdWindow();
    else await sleep(ms);
  };

  const existing = await runningInstance(dataDir);
  if (existing) {
    if ((existing.lan ?? null) === mode.url) {
      say(`Az alkalmazás már fut: ${existing.url}`, `The app is already running: ${existing.url}`);
      openBrowser(existing.url);
      if (mode.url) sayLan(mode.url);
      await linger(1500);
      return;
    }
    say(
      "A hálózati mód vagy a gép címe megváltozott: az alkalmazás újraindul.",
      "The network mode or the computer's address changed: the app restarts.",
    );
    if (!(await stopInstance(dataDir, existing))) stopFailed(existing);
  }

  const lockFile = path.join(dataDir, LOCK);
  if (!tryLock(lockFile)) {
    // Másik indítás van folyamatban (pl. kétszer kattintottak): megvárjuk az eredményét.
    say("Az alkalmazás már indul…", "The app is already starting…");
    const until = Date.now() + HEALTH_TIMEOUT_MS;
    while (Date.now() < until) {
      const st = await runningInstance(dataDir);
      if (st) {
        openBrowser(st.url);
        await sleep(1000);
        return;
      }
      await sleep(500);
    }
    fail("Az indítás nem sikerült. Próbáld újra.", "Starting did not succeed. Please try again.", 4);
  }

  const logFile = path.join(dataDir, LOG);
  let started = null;
  try {
    fs.rmSync(path.join(dataDir, STATE), { force: true });
    say(`Adatok mappája: ${dataDir}`, `Data folder:    ${dataDir}`);
    say("Indítás…", "Starting…");

    const fd = fs.openSync(logFile, "w");
    let exitCode = null;
    const child = spawn(process.execPath, [__filename, "--server"], {
      detached: true,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
      env: process.env,
    });
    child.on("exit", (code) => {
      exitCode = code ?? 1;
    });
    child.on("error", () => {
      exitCode = 1;
    });
    child.unref();

    const until = Date.now() + HEALTH_TIMEOUT_MS + 10_000;
    while (Date.now() < until && exitCode === null) {
      const st = readState(dataDir);
      if (st && st.pid === child.pid && (await health(st.port)) === 200) {
        started = st;
        break;
      }
      await sleep(300);
    }
    if (!started) {
      const log = tailOfLog(logFile);
      if (exitCode === null) {
        try {
          process.kill(child.pid);
        } catch {
          /* már leállt */
        }
      }
      console.error("");
      console.error("  HIBA / ERROR");
      if (log) console.error(log.replace(/^/gm, "  "));
      else console.error("  Az alkalmazás nem indult el. / The app did not start.");
      console.error(`  Napló / log: ${logFile}`);
      // a process.exit a finally ágat átugorja: a zár ne várakoztassa a következő indítást vagy módváltást
      fs.rmSync(lockFile, { force: true });
      process.exit(exitCode || 4);
    }
  } finally {
    // a zár csak az indulás idejére kell: a billentyűre várás alatt egy második start.bat már a futó példányt látja
    try {
      fs.unlinkSync(lockFile);
    } catch {
      /* nem lényeges */
    }
  }

  console.log("  ========================================");
  say(`Fut: ${started.url}`, `Running: ${started.url}`);
  if (started.lan) {
    sayLan(started.lan);
    say(
      "Az alkalmazás a háttérben fut, az ablak bezárása nem állítja le. Leállítás: stop.bat.",
      "The app runs in the background, closing the window does not stop it. To stop it: stop.bat.",
    );
  } else {
    say(
      "Az alkalmazás a háttérben fut. Ez az ablak mindjárt bezárul. Leállítás: „Kilépés” gomb az alkalmazásban, vagy stop.bat.",
      "The app runs in the background. This window closes in a moment. To stop it: the \"Quit\" button in the app, or stop.bat.",
    );
  }
  openBrowser(started.url);
  await linger(3500);
}

function postQuit(port) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: HOST,
        port,
        path: "/api/quit",
        method: "POST",
        headers: { "x-fc-quit": "1", "content-length": 0 },
        agent: false,
        timeout: 4000,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(false));
    req.end();
  });
}

/** --stop: a háttérben futó példány leállítása. */
async function stopRunning() {
  banner();
  const dataDir = chooseDataDir();
  const st = readState(dataDir);
  if (!st || !alive(st.pid)) {
    say("Az alkalmazás nem fut.", "The app is not running.");
    try {
      fs.rmSync(path.join(dataDir, STATE), { force: true });
    } catch {
      /* nem lényeges */
    }
    return;
  }
  if (!(await stopInstance(dataDir, st))) stopFailed(st);
  say("Az alkalmazás leállt.", "The app has stopped.");
  await sleep(1500);
}

const MODES = new Map([
  ["--server", () => runServer(false)],
  ["--foreground", () => runServer(true)],
  ["--stop", stopRunning],
  ["--lan-on", lanOn],
  ["--lan-off", lanOff],
]);
const entry = MODES.get(process.argv[2]) ?? (() => startInBackground());
entry().catch((e) => {
  fail(`Váratlan hiba: ${e && e.message ? e.message : e}`, `Unexpected error: ${e && e.message ? e.message : e}`, 1);
});
