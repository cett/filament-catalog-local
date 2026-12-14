import { NextResponse } from "next/server";
import { getT } from "@/i18n/server";
import { todayIso } from "@/lib/format";
import { exportFormatSchema, parseInput } from "@/lib/parse-input";
import { CACHE_NO_STORE, jsonError } from "@/server/api-response";
import { exportJson, exportProfilesCsv, exportSpoolsCsv } from "@/server/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/export?format=json | csv-profiles | csv-spools – a saját adatok letöltése */
export async function GET(req: Request) {
  const { t } = await getT();
  // an absent format is the JSON export (the schema's default); anything else that is not one of the three is the 400
  const parsed = parseInput(exportFormatSchema, new URL(req.url).searchParams.get("format") ?? undefined);
  if (!parsed.ok) return jsonError("bad_format", 400, "format: json | csv-profiles | csv-spools");
  const stamp = todayIso();
  const dl = (name: string, type: string, body: string) =>
    new NextResponse(body, {
      headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": CACHE_NO_STORE },
    });
  if (parsed.data === "csv-profiles")
    return dl(`${t("export.file.profiles")}-${stamp}.csv`, "text/csv; charset=utf-8", exportProfilesCsv());
  if (parsed.data === "csv-spools") return dl(`${t("export.file.spools")}-${stamp}.csv`, "text/csv; charset=utf-8", exportSpoolsCsv());
  return dl(`filament-catalog-${stamp}.json`, "application/json; charset=utf-8", JSON.stringify(exportJson(t), null, 2));
}
