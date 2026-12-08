import fs from "node:fs";
import { NextResponse } from "next/server";
import { documentIdSchema, parseInput } from "@/lib/parse-input";
import { jsonError } from "@/server/api-response";
import { getDocument } from "@/server/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  // an id that is not a positive whole number is the same 404 as an id without a document (NOT a 400)
  const parsed = parseInput(documentIdSchema, id);
  const found = parsed.ok ? getDocument(parsed.data) : null;
  if (!found) return jsonError("not_found", 404);
  const data = fs.readFileSync(found.file);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": found.doc.mime,
      "Content-Length": String(data.length),
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.doc.originalName)}`,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
