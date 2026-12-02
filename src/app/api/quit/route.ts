import { type NextRequest } from "next/server";
import { quitEnabled } from "@/config/env";
import { json } from "@/server/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A Windows-csomag indítója (launcher.cjs) állítja be a FILAMENT_CATALOG_ALLOW_QUIT=1 értéket, mert ott az app
// ablak nélkül, a háttérben fut, és a felhasználónak kell tudnia leállítani. Máshol (fejlesztés, tesztek) a végpont tiltott.
const enabled = quitEnabled;

// Documented exception of the route helpers: the bodies are {enabled} and {ok}, not {error}; the launcher calls this route.
export function GET() {
  return json({ enabled: enabled() }, { noStore: true });
}

export function POST(req: NextRequest) {
  // Egyedi fejléc: idegen weboldal böngészőből nem tud ilyet előzetes (preflight) engedély nélkül küldeni.
  if (!enabled() || req.headers.get("x-fc-quit") !== "1") {
    return json({ ok: false }, { status: 403, noStore: true });
  }
  setTimeout(() => process.exit(0), 300);
  return json({ ok: true }, { noStore: true });
}
