import { z } from "zod";
import { tFor } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { getUploadMaxBytes } from "@/server/app-settings";
import { loadDemo, removeDemo } from "@/server/demo";
import { importSummary } from "@/server/export";
import { IMPORT_MAX_BYTES, importDataFile } from "@/server/export/import-file";
import { deleteDocument, DOC_KINDS, saveUploadBytes } from "@/server/uploads";
import { dataImportText, demoRemoveText, documentDeleteText } from "./confirm-text";
import { defineCapability } from "./types";

// The documents (photos and data sheets of a filament profile), the data import (a CSV or the JSON export) and the DEMO data. The
// domain calls are the ones the form actions make; a file arrives here as base64 (a document) or as text (an import).

const profileId = z.number().int().positive();
const documentId = z.number().int().positive();

export const documentCapabilities = [
  defineCapability({
    name: "document_upload",
    description:
      "Store one document (a photo, a technical or a safety data sheet) on a filament profile. The type is read from the content: " +
      "jpg, png, webp or pdf, up to the upload limit of the settings. Not idempotent: it takes no client_ref and a repeated call " +
      "stores the document again, so read the documents of the profile with profile_get before repeating a call that timed out.",
    kind: "write",
    actions: ["uploadAction"],
    input: z.object({
      profile_id: profileId,
      kind: z.enum(DOC_KINDS).describe("photo, tds (technical data sheet), sds (safety data sheet) or other"),
      file_name: z.string().min(1).describe("the name the file is shown with"),
      content_base64: z.string().min(1).describe("the file, base64 encoded"),
    }),
    // base64 is 4 bytes of text for 3 of file: the body may be the upload limit of the settings (read per call) times 4/3, and a
    // little more for the JSON around it. Over REST only; over MCP the global 1 MiB cap holds (see maxBodyBytes in types.ts).
    maxBodyBytes: () => Math.ceil((getUploadMaxBytes() * 4) / 3) + 4 * 1024,
    run: async (a) => {
      const r = await saveUploadBytes(a.profile_id, a.file_name, Buffer.from(a.content_base64, "base64"), a.kind);
      if (!r.ok) throw r.error;
      return { document_id: r.id };
    },
  }),
  defineCapability({
    name: "document_delete",
    description: "Delete one document of a filament profile, with its file.",
    kind: "destructive",
    actions: ["deleteDocumentAction"],
    input: z.object({ profile_id: profileId, document_id: documentId }),
    confirmText: documentDeleteText,
    run: (a) => deleteDocument(a.profile_id, a.document_id),
  }),
  defineCapability({
    name: "data_import",
    description:
      "Import a file of filament profiles: a CSV (the header is the snake_case field names) or the JSON export of the app. " +
      "A row that matches a stored profile is skipped; the result is the report: the counts, the skipped rows, the warnings and the errors.",
    kind: "destructive",
    actions: ["importFileAction"],
    input: z.object({
      file_name: z.string().min(1).describe("the file name; a name ending in .csv is read as CSV, anything else as JSON"),
      content: z.string().describe("the text of the file, up to 20 MiB"),
    }),
    confirmText: dataImportText,
    // the file is text inside a JSON string, and the escape of a quote, a backslash or a newline is two characters for one: twice the
    // limit of the file is the worst case of a file that is within it; the domain checks the real 20 MiB (data.import.tooLarge)
    maxBodyBytes: () => 2 * IMPORT_MAX_BYTES + 64 * 1024,
    run: (a) => {
      const t = tFor("en");
      const r = importDataFile(a.file_name, Buffer.from(a.content, "utf8"), t);
      if (!r.ok) {
        if (r.refusal === "no_file") throw new AppError("common.noFile");
        if (r.refusal === "too_large") throw new AppError("data.import.tooLarge");
        throw new AppError("data.import.unreadable");
      }
      return { ...r.report, summary: importSummary(r.report, t) };
    },
  }),
  defineCapability({
    name: "demo_load",
    description: "Load the DEMO data: invented filament profiles and purchases, marked DEMO. Your own data is not touched.",
    kind: "write",
    actions: ["loadDemoAction"],
    input: z.object({}),
    run: () => loadDemo(),
  }),
  defineCapability({
    name: "demo_remove",
    description: "Remove every DEMO item. Your own data is not touched.",
    kind: "destructive",
    actions: ["removeDemoAction"],
    input: z.object({}),
    confirmText: demoRemoveText,
    run: () => removeDemo(),
  }),
];
