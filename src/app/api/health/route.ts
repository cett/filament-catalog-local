import { getSqlite } from "@/db/client";
import { json } from "@/server/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Documented exception of the route helpers: the body is {status, db}, not {error}; the launcher and the smoke test pin it.
export function GET() {
  try {
    getSqlite().prepare("SELECT 1").get();
    return json({ status: "ok", db: "ok" }, { noStore: true });
  } catch {
    return json({ status: "error", db: "unavailable" }, { status: 503 });
  }
}
