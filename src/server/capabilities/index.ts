import { auditReadCapabilities } from "./audit-read";
import { backupCapabilities } from "./backup";
import { costReadCapabilities } from "./costs-read";
import { documentCapabilities } from "./document";
import { equipmentCapabilities } from "./equipment";
import { locationCapabilities } from "./location";
import { metaCapabilities } from "./meta";
import { printCapabilities } from "./print";
import { printReadCapabilities } from "./print-read";
import { profileCapabilities } from "./profile";
import { profileReadCapabilities } from "./profile-read";
import { purchaseCapabilities } from "./purchase";
import { purchaseReadCapabilities } from "./purchase-read";
import { settingsCapabilities } from "./settings";
import { spoolCapabilities } from "./spool";
import { spoolReadCapabilities } from "./spool-read";
import type { Capability } from "./types";

// The registry: every entity file adds its entries here, and nothing else lists capabilities. The order is the order of the
// entity files, then of the entries in each file (the machine description keeps it, so a snapshot is stable).

/** The version of the capability description: MINOR for a new capability or a new optional field, MAJOR for anything that breaks a client. */
export const SCHEMA_VERSION = "1.14";

export const CAPABILITIES: readonly Capability[] = [
  ...spoolCapabilities,
  ...spoolReadCapabilities,
  ...printCapabilities,
  ...printReadCapabilities,
  ...profileCapabilities,
  ...profileReadCapabilities,
  ...purchaseCapabilities,
  ...purchaseReadCapabilities,
  ...documentCapabilities,
  ...settingsCapabilities,
  ...auditReadCapabilities,
  ...costReadCapabilities,
  ...equipmentCapabilities,
  ...backupCapabilities,
  ...locationCapabilities,
  ...metaCapabilities(() => CAPABILITIES, SCHEMA_VERSION),
];

const byName = new Map(CAPABILITIES.map((c) => [c.name, c] as const));
if (byName.size !== CAPABILITIES.length) throw new Error("two capabilities share a name");

export const getCapability = (name: string): Capability | undefined => byName.get(name);

export { execute, type ExecuteResult } from "./execute";
export { describeCapabilities } from "./describe";
export type { Capability, CapabilityContext, CapabilityKind, CapabilitySource } from "./types";
