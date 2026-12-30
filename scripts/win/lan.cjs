"use strict";
// A helyi hálózati (LAN) mód tiszta logikája, a launcher.cjs-től külön, hogy Windows nélkül is tesztelhető legyen:
// az állapotfájl (lan.json), a LAN-cím kiválasztása, az indítandó szerver környezete, a tűzfal-parancsok és a
// megerősítés. Ez a modul semmit nem indít el és nem ír ki; egyedül a lan.json-hoz és (a címhez) egy UDP sockethez nyúl.
//
// A mód alapból ki van kapcsolva. NINCS jelszó: LAN-módban a határ a figyelő cím és a tűzfal, nem a Host fejléc
// (az csak a DNS rebinding ellen véd, egy távoli kliens bármit küldhet benne).

const dgram = require("node:dgram");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const LAN_STATE = "lan.json";
const RULE_NAME = "Filament Catalog LAN";
/** Ugyanaz az alak, amit a src/proxy.ts elfogad a hosztlistában: más névvel csak egy figyelmeztetés keletkezne. */
const HOST_NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;

const isPort = (v) => Number.isInteger(v) && v >= 1024 && v <= 65535;

/** A fájl megléte a bekapcsolt állapot; a sérült fájl kikapcsoltnak számít (broken), hogy kétség esetén zárva legyen. */
function readLanState(dataDir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dataDir, LAN_STATE), "utf8");
  } catch (e) {
    return e.code === "ENOENT" ? { on: false } : { on: false, broken: true };
  }
  try {
    const port = JSON.parse(text).port;
    return isPort(port) ? { on: true, port } : { on: false, broken: true };
  } catch {
    return { on: false, broken: true };
  }
}

function writeLanState(dataDir, port) {
  if (!isPort(port)) throw new Error(`invalid port: ${port}`);
  fs.writeFileSync(path.join(dataDir, LAN_STATE), JSON.stringify({ port }));
}

const removeLanState = (dataDir) => fs.rmSync(path.join(dataDir, LAN_STATE), { force: true });

/** RFC 1918: 10/8, 172.16/12, 192.168/16. */
function isPrivateIPv4(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** A gép nem belső, privát IPv4-címei, az os.networkInterfaces() sorrendjében. */
function privateAddresses(interfaces) {
  const found = Object.values(interfaces)
    .flatMap((list) => list ?? [])
    .filter((i) => (i.family === "IPv4" || i.family === 4) && !i.internal && isPrivateIPv4(i.address))
    .map((i) => i.address);
  return [...new Set(found)];
}

/**
 * A címkékre és a kiírásba kerülő cím. A FILAMENT_CATALOG_LAN_IP felülírás a felhasználó döntése: bármely érvényes, nem
 * loopback IPv4 lehet (egy hibás érték nem esik vissza csendben a találgatásra). Különben az alapértelmezett útvonal
 * címe, ha privát, és csak utána az első privát cím; publikus címet magától soha nem választ.
 */
function chooseLanIp({ override, routed, interfaces }) {
  const typed = (override ?? "").trim();
  if (typed !== "") return net.isIPv4(typed) && !typed.startsWith("127.") && typed !== "0.0.0.0" ? typed : null;
  if (routed && isPrivateIPv4(routed)) return routed;
  return privateAddresses(interfaces)[0] ?? null;
}

/** Az alapértelmezett útvonal interfészének címe. Az UDP connect csomagot nem küld; a 192.0.2.1 dokumentációs cím. */
function routedAddress() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    const done = (ip) => {
      try {
        socket.close();
      } catch {
        /* már zárva */
      }
      resolve(ip);
    };
    socket.once("error", () => done(null));
    try {
      socket.connect(9, "192.0.2.1", () => {
        try {
          done(socket.address().address);
        } catch {
          done(null);
        }
      });
    } catch {
      done(null);
    }
  });
}

const lanUrl = (ip, port) => `http://${ip}:${port}`;

/** A felhasználó saját listája megmarad, mögé kerülnek a gép privát címei, a hirdetett cím és a gép neve. */
function allowedHosts(userValue, addresses, computer) {
  const own = [...addresses, (computer ?? "").toLowerCase()].filter((name) => HOST_NAME.test(name));
  const user = (userValue ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([...user, ...own])].join(",");
}

/**
 * A szerver folyamatának környezete (helyben módosítja az `env`-et). LAN nélkül ugyanaz, mint a mód előtt volt.
 * LAN-módban minden IPv4-címen figyel, és a /api/quit NEM engedélyezett, akkor sem, ha a felhasználó környezetében
 * be volt állítva: különben a hálózatról bárki leállíthatná az appot.
 */
function applyServerEnv(env, { dataDir, port, foreground, lan }) {
  env.NODE_ENV = "production";
  env.HOSTNAME = lan ? "0.0.0.0" : "127.0.0.1";
  env.PORT = String(port);
  env.DATABASE_URL = `file:${path.join(dataDir, "filament-catalog.db")}`;
  env.UPLOAD_DIR = path.join(dataDir, "uploads");
  env.NEXT_TELEMETRY_DISABLED = "1";
  if (lan) {
    delete env.FILAMENT_CATALOG_ALLOW_QUIT;
    env.FILAMENT_CATALOG_ALLOWED_HOSTS = allowedHosts(
      env.FILAMENT_CATALOG_ALLOWED_HOSTS,
      [...privateAddresses(lan.interfaces), lan.ip],
      lan.computer,
    );
    env.FILAMENT_CATALOG_LAN_URL = lanUrl(lan.ip, port);
  } else {
    // ezt csak az indító adhatja: egy örökölt érték hamis LAN-jelzést mutatna
    delete env.FILAMENT_CATALOG_LAN_URL;
    // Háttérben futva az app "Kilépés" gombja az egyetlen kényelmes leállítás: csak ekkor engedjük a /api/quit-et.
    if (!foreground) env.FILAMENT_CATALOG_ALLOW_QUIT = "1";
  }
  return env;
}

// ── Windows tűzfal ───────────────────────────────────────────────────────────

/** Bejövő TCP a rögzített porton, csak a mellékelt node.exe-nek, csak magánhálózaton és csak a helyi alhálózatról. */
const ruleAddArgs = (port, program) => [
  "advfirewall",
  "firewall",
  "add",
  "rule",
  `name=${RULE_NAME}`,
  "dir=in",
  "action=allow",
  "protocol=TCP",
  `localport=${port}`,
  `program=${program}`,
  "profile=private",
  "remoteip=localsubnet",
];
const ruleShowArgs = () => ["advfirewall", "firewall", "show", "rule", `name=${RULE_NAME}`, "verbose"];
const ruleDeleteArgs = () => ["advfirewall", "firewall", "delete", "rule", `name=${RULE_NAME}`];

/** Egy szöveg PowerShell szimpla idézőjelben; a tipográfiai aposztrófokat is annak veszi, ezért azokat is duplázzuk. */
const psQuote = (s) => `'${String(s).replace(/['‘’‚‛]/g, "$&$&")}'`;

/** Több netsh parancs egy szkriptben (egyetlen UAC kérdés); a kilépési kód az utolsóé. */
const netshScript = (commands) =>
  [...commands.map((args) => `& netsh.exe ${args.map(psQuote).join(" ")} | Out-Null`), "exit $LASTEXITCODE"].join("\n");

const encodedCommand = (script) => Buffer.from(script, "utf16le").toString("base64");

/** Ugyanaz a szkript emelt joggal (UAC); elutasított kérdésnél 1223 a kilépési kód. */
const elevatedScript = (script) =>
  [
    "try {",
    `  $p = Start-Process powershell.exe -ArgumentList '-NoProfile','-EncodedCommand','${encodedCommand(script)}' -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
    "  exit $p.ExitCode",
    "} catch { exit 1223 }",
  ].join("\n");

/**
 * A meglévő szabály ehhez a porthoz és ehhez a node.exe-hez tartozik? A címkék nyelvfüggők, az értékek nem. A netsh a
 * konzol kódlapján ír, ezért az útvonal ékezetes betűi (pl. a felhasználónévben) bárminek látszhatnak: a helyükön
 * néhány tetszőleges, de nem mappahatár karakter lehet.
 */
function ruleMatches(output, port, program) {
  const pattern = String(program)
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/[^ -~]/g, "[^\\\\\\r\\n]{1,4}");
  return new RegExp(pattern).test(output.toLowerCase()) && new RegExp(`(^|\\D)${port}(\\D|$)`, "m").test(output);
}

/** A LAN-címet viselő interfész hálózati profilja: Public, Private vagy DomainAuthenticated. */
const profileScript = (ip) =>
  `Get-NetIPAddress -IPAddress ${psQuote(ip)} -ErrorAction Stop | ForEach-Object { (Get-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex).NetworkCategory }`;

/** A "profile=private" szabály csak magánhálózaton hat. Üres (ismeretlen) válasznál nem állítunk semmit. */
const profileBlocks = (output) => /\b(Public|DomainAuthenticated)\b/i.test(output);

// ── megerősítés ──────────────────────────────────────────────────────────────

const WARNING_HU = [
  "Helyi hálózati mód. NINCS jelszó: bárki, aki ugyanazon a hálózaton van (vendég telefonja, okoseszköz is),",
  "- látja az összes adatodat, a vásárlásokat, árakat és a feltöltött számlákat,",
  "- letöltheti a teljes mentést,",
  "- módosíthat és törölhet bármit (visszaállítani csak mentésből lehet),",
  "- bekapcsolhatja az ügynök-hozzáférést és saját tokent készíthet.",
  "Csak saját, megbízható hálózaton használd, vendég- vagy nyilvános Wi-Fi-n ne. Kikapcsolás: lan-off.bat.",
  'A "Kilépés" gomb ebben a módban nem látszik; leállítás: stop.bat.',
];
const WARNING_EN = [
  "Local network mode. There is NO password: anyone on the same network (a guest's phone or a smart device too)",
  "- sees all your data, the purchases, the prices and the uploaded invoices,",
  "- can download the full backup,",
  "- can change and delete anything (only a backup brings it back),",
  "- can switch on the agent access and make a token of their own.",
  "Use it only on your own, trusted network, never on a guest or public Wi-Fi. To switch it off: lan-off.bat.",
  'The "Quit" button is not shown in this mode; stop the app with stop.bat.',
];

/** Csak a beírt IGEN / YES folytatja. */
const confirmed = (answer) => /^(igen|yes)$/i.test((answer ?? "").trim());

module.exports = {
  LAN_STATE,
  RULE_NAME,
  WARNING_EN,
  WARNING_HU,
  allowedHosts,
  applyServerEnv,
  chooseLanIp,
  confirmed,
  elevatedScript,
  encodedCommand,
  isPrivateIPv4,
  lanUrl,
  netshScript,
  privateAddresses,
  profileBlocks,
  profileScript,
  psQuote,
  readLanState,
  removeLanState,
  routedAddress,
  ruleAddArgs,
  ruleDeleteArgs,
  ruleMatches,
  ruleShowArgs,
  writeLanState,
};
