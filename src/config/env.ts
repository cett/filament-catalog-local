// The one place that reads the environment of the app. Everything else asks this module, so there is a single list of
// the variables, their defaults and who owns them (the same list is mirrored in `.env.example`, and a test keeps the
// two, and the names the launcher uses, from drifting apart).
//
// The values are read when asked for, never once at start-up, on purpose: the database layer re-opens when
// DATABASE_URL changes, and the tests change the environment between calls. Every value is read exactly as the code
// read it before this module existed (an absent variable gives the default, an empty one is kept as it is), so
// nothing here rejects or reinterprets a value; a bad value still fails where it is used.
//
// Not covered: the variables of the build and test tooling (E2E_*, CI, CHECKS_RESULT, ...) and the operating system
// ones the Windows launcher and packager read; they are not settings of the running app. `next.config.ts` reads
// NODE_ENV itself because it runs before the app, outside src.

export type EnvVarSpec = {
  name: string;
  /** "app": read by the server code through this module; "launcher": read or set by the Windows launcher. */
  owner: "app" | "launcher";
  /** The value used when the variable is absent, or null when there is none (the variable is optional or not ours). */
  defaultValue: string | null;
  description: string;
};

export const DEFAULT_DATABASE_URL = "file:./data/filament-catalog.db";
export const DEFAULT_UPLOAD_DIR = "./data/uploads";
export const DEFAULT_SPOOLMANDB_URL = "https://donkie.github.io/SpoolmanDB/filaments.json";

/** Every environment variable of the app and its launcher, in the order `.env.example` lists them. */
export const ENV_VARS: readonly EnvVarSpec[] = [
  {
    name: "DATABASE_URL",
    owner: "app",
    defaultValue: DEFAULT_DATABASE_URL,
    description: "The SQLite database: file:<path>, a plain path, or :memory:. A relative path is relative to the working directory.",
  },
  {
    name: "UPLOAD_DIR",
    owner: "app",
    defaultValue: DEFAULT_UPLOAD_DIR,
    description: "Where uploaded documents are stored. A relative path is relative to the working directory.",
  },
  {
    name: "FILAMENT_CATALOG_SPOOLMANDB_URL",
    owner: "app",
    defaultValue: DEFAULT_SPOOLMANDB_URL,
    description:
      "The address of the SpoolmanDB filament list the new-filament search downloads. Only https (http only on this computer, for tests); empty or the word off switches the search off. Set an address only if you host your own copy.",
  },
  {
    name: "FILAMENT_CATALOG_ALLOW_QUIT",
    owner: "app",
    defaultValue: null,
    description: 'Only the value "1" enables POST /api/quit. The Windows launcher sets it; leave it unset everywhere else.',
  },
  {
    name: "FILAMENT_CATALOG_ALLOWED_HOSTS",
    owner: "app",
    defaultValue: null,
    description:
      "Optional comma separated host names (no port, no scheme, no wildcard) the app answers to besides 127.0.0.1, localhost and [::1], for example filament.home,192.168.1.20. Needed behind a reverse proxy or on the address of the machine; it is not a sign-in. An invalid item is skipped with one warning at start-up.",
  },
  {
    name: "NODE_ENV",
    owner: "app",
    defaultValue: null,
    description: 'Set by Next.js and the launcher. "development" turns on the missing-translation warnings.',
  },
  {
    name: "FILAMENT_CATALOG_DATA_DIR",
    owner: "launcher",
    defaultValue: null,
    description: "Windows launcher: the folder of the data (default: %LOCALAPPDATA%\\FilamentCatalog).",
  },
  {
    name: "FILAMENT_CATALOG_PORT",
    owner: "launcher",
    defaultValue: null,
    description: "Windows launcher: a fixed port, 1024 to 65535 (default: the first free port from 3210 up).",
  },
  {
    name: "FILAMENT_CATALOG_NO_BROWSER",
    owner: "launcher",
    defaultValue: null,
    description: 'Windows launcher: "1" does not open a browser.',
  },
  {
    name: "PORT",
    owner: "launcher",
    defaultValue: null,
    description: "Set by the launcher and by the Docker image (3000) for the Next.js server it starts.",
  },
  {
    name: "HOSTNAME",
    owner: "launcher",
    defaultValue: null,
    description:
      "Set by the launcher (the loopback address) and by the Docker image (0.0.0.0, every address of the container) for the Next.js server it starts.",
  },
  {
    name: "NEXT_TELEMETRY_DISABLED",
    owner: "launcher",
    defaultValue: null,
    description: 'Set by the launcher to "1".',
  },
];

/** The database setting as given, or the default. The file itself is resolved by the database layer. */
export const databaseUrl = (): string => process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;

/** The upload directory setting as given, or the default. The path is resolved by the database layer. */
export const uploadDirSetting = (): string => process.env.UPLOAD_DIR ?? DEFAULT_UPLOAD_DIR;

/**
 * True when a catalogue address setting means "switched off": empty, only spaces, or the word "off" (any case, spaces around it
 * ignored). The word exists because an empty variable cannot be set everywhere (on Windows `set NAME=` removes the variable).
 * One rule for every reader of the setting: the getter, the page and the catalogue module.
 */
export const isCatalogOff = (value: string): boolean => {
  const v = value.trim().toLowerCase();
  return v === "" || v === "off";
};

/**
 * The address of the SpoolmanDB list as given, or the default. A value that switches the catalogue off (see `isCatalogOff`) comes
 * back as "". Whether the address is allowed (https, no credentials) is the downloader's decision, not this module's.
 */
export const spoolmanDbUrl = (): string => {
  const raw = process.env.FILAMENT_CATALOG_SPOOLMANDB_URL ?? DEFAULT_SPOOLMANDB_URL;
  return isCatalogOff(raw) ? "" : raw;
};

/**
 * The extra host names setting as given ("" when absent). The list is parsed, and its items checked, by `src/proxy.ts`, which is
 * the only reader; it asks on every request, so a value given at run time (`docker run -e`) is what counts.
 */
export const allowedHostsSetting = (): string => process.env.FILAMENT_CATALOG_ALLOWED_HOSTS ?? "";

/** True only for the exact value "1". */
export const quitEnabled = (): boolean => process.env.FILAMENT_CATALOG_ALLOW_QUIT === "1";

/** True only in `next dev`. */
export const isDevelopment = (): boolean => process.env.NODE_ENV === "development";
