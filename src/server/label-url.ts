// Where the base address of a label comes from, and what is said about it. The pages and the capability both ask here.

import { allowedHostsSetting, lanUrlSetting } from "@/config/env";
import { getDb, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { isLoopbackUrl, parseLabelBaseUrl, type LabelUrlWarning } from "@/lib/label-base-url";
import { isAllowedHost, parseAllowedHosts } from "@/proxy";
import { getLabelBaseUrl, saveLabelBaseUrl } from "./app-settings";

/** The address of this machine on the local network while the Windows launcher's LAN mode is on, else null. */
export const lanAddress = (): string | null => parseLabelBaseUrl(lanUrlSetting() ?? "");

/**
 * The base address in effect: the saved one, else the local network address, else the one the page was reached on. A caller
 * that looks at no page (an agent) passes null and may get null back. Another source of the address goes here, and nowhere else.
 */
export function resolveLabelBaseUrl(viewedOrigin: string | null, db: DBX = getDb()): string | null {
  return getLabelBaseUrl(db) ?? lanAddress() ?? viewedOrigin;
}

/** Whether the app answers under this address: the host filter (src/proxy.ts) refuses a name that is not on its list. */
const isOwnAddress = (origin: string): boolean => isAllowedHost(new URL(origin).host, parseAllowedHosts(allowedHostsSetting()).hosts);

/** What is wrong with a valid address from the point of view of a phone. Nothing here refuses it. */
export function labelUrlWarnings(origin: string): LabelUrlWarning[] {
  const out: LabelUrlWarning[] = [];
  if (isLoopbackUrl(origin)) out.push("loopback");
  if (!isOwnAddress(origin)) out.push("hostNotAllowed");
  // in LAN mode: a saved address that is not the machine's address of today, or the reminder to keep that address fixed
  const lan = lanAddress();
  if (lan !== null) out.push(origin === lan ? "reserveAddress" : "notLanAddress");
  return out;
}

/**
 * The save an agent may make. The address ends up printed on physical labels that people open with a phone, so an agent cannot
 * point them at another server: only a name this app answers to is taken. The owner, on the Settings page, may save any host.
 */
export function saveLabelBaseUrlByAgent(text: string, db: DBX = getDb()): void {
  const url = parseLabelBaseUrl(text);
  if (url !== null && !isOwnAddress(url)) throw new AppError("settings.labelBaseUrl.hostNotAllowed");
  saveLabelBaseUrl(text, db);
}
