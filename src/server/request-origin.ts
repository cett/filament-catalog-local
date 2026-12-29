import { headers } from "next/headers";
import { parseLabelBaseUrl } from "@/lib/label-base-url";

/**
 * The scheme, host and port the current page was reached on. The Host header is the one the host filter (src/proxy.ts) has
 * already accepted, so it is a name of this machine or one the operator listed; the scheme is the proxy's, or http.
 */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const proto = h.get("x-forwarded-proto") === "https" ? "https" : "http";
  return parseLabelBaseUrl(`${proto}://${h.get("host") ?? ""}`) ?? "http://127.0.0.1";
}
