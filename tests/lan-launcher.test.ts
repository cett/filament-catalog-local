import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isAllowedHost, parseAllowedHosts } from "@/proxy";

// The pure part of the Windows launcher's local network mode (scripts/win/lan.cjs): off by default and off when in doubt,
// no public address picked, the server environment of both modes, and a firewall rule for private networks only.

type Interfaces = Record<string, { family: string; address: string; internal: boolean }[]>;
type Lan = { ip: string; interfaces: Interfaces; computer: string };
type LanModule = {
  LAN_STATE: string;
  WARNING_HU: string[];
  WARNING_EN: string[];
  readLanState(dir: string): { on: boolean; port?: number; broken?: boolean };
  writeLanState(dir: string, port: number): void;
  removeLanState(dir: string): void;
  isPrivateIPv4(ip: string): boolean;
  privateAddresses(interfaces: Interfaces): string[];
  chooseLanIp(o: { override?: string; routed: string | null; interfaces: Interfaces }): string | null;
  allowedHosts(user: string | undefined, addresses: string[], computer: string): string;
  applyServerEnv(
    env: Record<string, string>,
    o: { dataDir: string; port: number; foreground: boolean; lan: Lan | null },
  ): Record<string, string>;
  ruleAddArgs(port: number, program: string): string[];
  ruleDeleteArgs(): string[];
  psQuote(s: string): string;
  netshScript(commands: string[][]): string;
  elevatedScript(script: string): string;
  ruleMatches(output: string, port: number, program: string): boolean;
  profileBlocks(output: string): boolean;
  confirmed(answer: string | undefined): boolean;
};
const lan = createRequire(import.meta.url)("../scripts/win/lan.cjs") as LanModule;

const card = (address: string, more: Partial<{ family: string; internal: boolean }> = {}) => ({
  family: "IPv4",
  internal: false,
  address,
  ...more,
});
const INTERFACES: Interfaces = {
  lo: [card("127.0.0.1", { internal: true })],
  eth: [card("fe80::1", { family: "IPv6" }), card("203.0.113.9"), card("192.168.1.20")],
  vpn: [card("10.8.0.2"), card("192.168.1.20")],
};

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-lan-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the state file: present means on", () => {
  const stored = () => path.join(dir, lan.LAN_STATE);

  it("is off without the file, keeps the port once written, and is off again after removal", () => {
    expect(lan.readLanState(dir)).toEqual({ on: false });
    lan.writeLanState(dir, 3210);
    expect(lan.readLanState(dir)).toEqual({ on: true, port: 3210 });
    lan.removeLanState(dir);
    expect(lan.readLanState(dir)).toEqual({ on: false });
    expect(() => lan.removeLanState(dir)).not.toThrow();
  });

  it.each(["", "{", "null", "[]", "{}", '{"port":"3210"}', '{"port":80}', '{"port":70000}', '{"port":3210.5}'])(
    "a damaged file (%s) is off, not on",
    (text) => {
      fs.writeFileSync(stored(), text);
      expect(lan.readLanState(dir)).toEqual({ on: false, broken: true });
    },
  );

  it("an unreadable file is off too", () => {
    fs.mkdirSync(stored());
    expect(lan.readLanState(dir)).toEqual({ on: false, broken: true });
  });

  it("never stores a port that would not be read back", () => {
    expect(() => lan.writeLanState(dir, 80)).toThrow();
    expect(fs.existsSync(stored())).toBe(false);
  });
});

describe("the address of the machine", () => {
  it.each(["10.0.0.1", "172.16.0.1", "172.31.255.254", "192.168.0.7"])("%s is private", (ip) => {
    expect(lan.isPrivateIPv4(ip)).toBe(true);
  });

  it.each(["172.15.0.1", "172.32.0.1", "192.169.0.1", "8.8.8.8", "100.64.0.1", "169.254.1.1", "127.0.0.1", "10.0.0.256", "::1", ""])(
    "%s is not",
    (ip) => {
      expect(lan.isPrivateIPv4(ip)).toBe(false);
    },
  );

  it("lists the private IPv4 addresses that are not internal, once each", () => {
    expect(lan.privateAddresses(INTERFACES)).toEqual(["192.168.1.20", "10.8.0.2"]);
  });

  it("takes the address of the default route, and the first private one when that one is public or unknown", () => {
    expect(lan.chooseLanIp({ routed: "10.8.0.2", interfaces: INTERFACES })).toBe("10.8.0.2");
    expect(lan.chooseLanIp({ routed: "203.0.113.9", interfaces: INTERFACES })).toBe("192.168.1.20");
    expect(lan.chooseLanIp({ routed: null, interfaces: INTERFACES })).toBe("192.168.1.20");
  });

  it("gives none when the machine has no private address", () => {
    expect(lan.chooseLanIp({ routed: "203.0.113.9", interfaces: { eth: [card("203.0.113.9")] } })).toBeNull();
  });

  it("takes a typed override, and does not guess past a wrong one", () => {
    expect(lan.chooseLanIp({ override: " 100.64.0.5 ", routed: "10.8.0.2", interfaces: INTERFACES })).toBe("100.64.0.5");
    for (const override of ["127.0.0.1", "0.0.0.0", "printer.lan", "192.168.1"]) {
      expect(lan.chooseLanIp({ override, routed: "10.8.0.2", interfaces: INTERFACES })).toBeNull();
    }
    expect(lan.chooseLanIp({ override: "  ", routed: "10.8.0.2", interfaces: INTERFACES })).toBe("10.8.0.2");
  });
});

describe("the hosts the app answers to in LAN mode", () => {
  it("keeps the user's list and adds the addresses and the computer name, in a form the host filter takes", () => {
    const value = lan.allowedHosts("filament.home, 192.168.1.20", ["192.168.1.20", "10.8.0.2"], "DESKTOP-AB12");
    expect(value).toBe("filament.home,192.168.1.20,10.8.0.2,desktop-ab12");
    const parsed = parseAllowedHosts(value);
    expect(parsed.rejected).toEqual([]);
    expect(isAllowedHost("10.8.0.2:3210", parsed.hosts)).toBe(true);
    expect(isAllowedHost("evil.example:3210", parsed.hosts)).toBe(false);
  });

  it("leaves out a computer name the filter would refuse", () => {
    expect(lan.allowedHosts(undefined, ["10.0.0.2"], "Gép Kettő")).toBe("10.0.0.2");
  });
});

describe("the environment of the server", () => {
  const options = { dataDir: "/data", port: 3210, foreground: false };
  const base = {
    NODE_ENV: "production",
    PORT: "3210",
    DATABASE_URL: `file:${path.join("/data", "filament-catalog.db")}`,
    UPLOAD_DIR: path.join("/data", "uploads"),
    NEXT_TELEMETRY_DISABLED: "1",
  };

  it("without LAN mode is what it was: the loopback address, the quit button in the background only", () => {
    expect(lan.applyServerEnv({}, { ...options, lan: null })).toEqual({
      ...base,
      HOSTNAME: "127.0.0.1",
      FILAMENT_CATALOG_ALLOW_QUIT: "1",
    });
    expect(lan.applyServerEnv({}, { ...options, foreground: true, lan: null })).toEqual({ ...base, HOSTNAME: "127.0.0.1" });
  });

  it("without LAN mode keeps the user's hosts and drops an inherited LAN address", () => {
    const env = lan.applyServerEnv(
      { FILAMENT_CATALOG_ALLOWED_HOSTS: "filament.home", FILAMENT_CATALOG_LAN_URL: "http://192.168.1.20:3210" },
      { ...options, lan: null },
    );
    expect(env.FILAMENT_CATALOG_ALLOWED_HOSTS).toBe("filament.home");
    expect(env).not.toHaveProperty("FILAMENT_CATALOG_LAN_URL");
  });

  it("in LAN mode listens on every address and never lets the network quit the app", () => {
    const env = lan.applyServerEnv(
      { FILAMENT_CATALOG_ALLOW_QUIT: "1" },
      { ...options, lan: { ip: "192.168.1.20", interfaces: INTERFACES, computer: "PC1" } },
    );
    expect(env).toEqual({
      ...base,
      HOSTNAME: "0.0.0.0",
      FILAMENT_CATALOG_ALLOWED_HOSTS: "192.168.1.20,10.8.0.2,pc1",
      FILAMENT_CATALOG_LAN_URL: "http://192.168.1.20:3210",
    });
  });
});

describe("the firewall rule", () => {
  const program = "C:\\Users\\Zoé O'Neil\\Filament Catalog\\runtime\\node.exe";

  it("lets in the bundled node.exe only, on the fixed port, from the local subnet of a private network", () => {
    const args = lan.ruleAddArgs(3210, program);
    expect(args.slice(0, 4)).toEqual(["advfirewall", "firewall", "add", "rule"]);
    for (const part of ["dir=in", "protocol=TCP", "localport=3210", `program=${program}`, "profile=private", "remoteip=localsubnet"]) {
      expect(args).toContain(part);
    }
  });

  it("quotes for PowerShell, the typographic apostrophes too", () => {
    expect(lan.psQuote("O'Neil")).toBe("'O''Neil'");
    expect(lan.psQuote("a\u2019; calc; \u2018")).toBe("'a\u2019\u2019; calc; \u2018\u2018'");
  });

  it("runs the commands in one script, and the elevated one carries exactly that script", () => {
    const script = lan.netshScript([lan.ruleDeleteArgs(), lan.ruleAddArgs(3210, program)]);
    expect(script.split("\n")).toHaveLength(3);
    expect(script).toContain("'program=C:\\Users\\Zoé O''Neil\\");
    expect(script.endsWith("exit $LASTEXITCODE")).toBe(true);
    const elevated = lan.elevatedScript(script);
    expect(elevated).toContain("-Verb RunAs");
    const encoded = /'-EncodedCommand','([A-Za-z0-9+/=]+)'/.exec(elevated)![1]!;
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe(script);
  });

  it("is recognised by its port and program, whatever the language of the listing", () => {
    const listing = `Szabály neve: Filament Catalog LAN\r\nHelyi port: 3210\r\nProgram: ${program.toUpperCase()}\r\n`;
    expect(lan.ruleMatches(listing, 3210, program)).toBe(true);
    expect(lan.ruleMatches(listing, 321, program)).toBe(false);
    expect(lan.ruleMatches(listing.replace("3210", "32100"), 3210, program)).toBe(false);
    expect(lan.ruleMatches(listing, 3210, "C:\\new\\runtime\\node.exe")).toBe(false);
  });

  it("is recognised when netsh wrote the accented letters of the path in the console code page", () => {
    const accented = "C:\\Users\\T\u00fck\u00f6r\\Filament (1)\\runtime\\node.exe";
    const listing = (written: string) => `Helyi port: 3210\r\nProgram: ${written}\r\n`;
    expect(lan.ruleMatches(listing(accented), 3210, accented)).toBe(true);
    // the bytes of an OEM code page read back as UTF-8
    expect(lan.ruleMatches(listing("C:\\Users\\T\ufffdk\ufffdr\\Filament (1)\\runtime\\node.exe"), 3210, accented)).toBe(true);
    // the loose letter never swallows a folder
    expect(lan.ruleMatches(listing("C:\\Users\\T\\k\\r\\Filament (1)\\runtime\\node.exe"), 3210, accented)).toBe(false);
    expect(lan.ruleMatches(listing("C:\\Users\\Other\\Filament (1)\\runtime\\node.exe"), 3210, accented)).toBe(false);
  });

  it("does not work on a public or domain network, and nothing is said when the profile is unknown", () => {
    expect(lan.profileBlocks("Public\r\n")).toBe(true);
    expect(lan.profileBlocks("DomainAuthenticated\r\n")).toBe(true);
    expect(lan.profileBlocks("Private\r\n")).toBe(false);
    expect(lan.profileBlocks("")).toBe(false);
  });
});

describe("switching it on", () => {
  it.each(["IGEN", "igen", " YES \r", "yes"])("goes on after %j", (answer) => {
    expect(lan.confirmed(answer)).toBe(true);
  });

  it.each(["", "i", "y", "nem", "no", "IGEN!", "yes please", undefined])("does not after %j", (answer) => {
    expect(lan.confirmed(answer)).toBe(false);
  });

  it("says first that there is no password, in both languages", () => {
    expect(lan.WARNING_HU.join(" ")).toContain("NINCS jelszó");
    expect(lan.WARNING_EN.join(" ")).toContain("NO password");
  });
});
