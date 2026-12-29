// Where the base address of a label comes from, and what is said about it. The pages and the capability both ask here.

import { allowedHostsSetting } from "@/config/env";
import { getDb, type DBX } from "@/db/client";
import { isLoopbackUrl, type LabelUrlWarning } from "@/lib/label-base-url";
import { isAllowedHost, parseAllowedHosts } from "@/proxy";
import { getLabelBaseUrl } from "./app-settings";

/**
 * The base address in effect: the saved one, else the one the page was reached on. A caller that looks at no page (an agent)
 * passes null and may get null back. Another source of the address goes here, and nowhere else.
 */
export function resolveLabelBaseUrl(viewedOrigin: string | null, db: DBX = getDb()): string | null {
  return getLabelBaseUrl(db) ?? viewedOrigin;
}

/** What is wrong with a valid address from the point of view of a phone. Nothing here refuses it. */
export function labelUrlWarnings(origin: string): LabelUrlWarning[] {
  const out: LabelUrlWarning[] = [];
  if (isLoopbackUrl(origin)) out.push("loopback");
  // the host filter answers 403 to a name that is not on its list
  if (!isAllowedHost(new URL(origin).host, parseAllowedHosts(allowedHostsSetting()).hosts)) out.push("hostNotAllowed");
  return out;
}
