import { errFields, log } from "@/lib/log";
import { json } from "@/server/api-response";
import { pingDatabase } from "@/server/database-ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Documented exception of the route helpers: the body is {status, db}, not {error}; the launcher and the smoke test pin it.
export function GET() {
  try {
    pingDatabase();
    return json({ status: "ok", db: "ok" }, { noStore: true });
  } catch (e) {
    log.warn("health.db_unavailable", errFields(e));
    return json({ status: "error", db: "unavailable" }, { status: 503 });
  }
}
