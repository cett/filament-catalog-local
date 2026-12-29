import { ZodError } from "zod";
import { AppError } from "@/i18n/errors";

// The stable, machine-readable error codes of the capability layer (the shared executor, and later the MCP and REST transports).
//
// The server's errors live as i18n KEYS (AppError and appMsg), not as kinds, so the table below maps a KEY to a code. The code is
// the contract: a code is never removed or renamed, only added (a client may branch on it). The message text is NOT a contract.
// tests/error-codes.test.ts scans the source: every key that can be thrown is in this table, and a key in the table that no code
// throws any more is refused, so the table cannot drift from the code in either direction.

/** The codes, each with the HTTP status the REST transport answers with (the MCP transport sets `isError` and carries the code). */
export const ERROR_CODES = {
  unauthorized: 401,
  // a browser page of another origin called an agent endpoint (the MCP endpoint already answers with this word)
  forbidden_origin: 403,
  not_found: 404,
  method_not_allowed: 405,
  invalid_input: 400,
  confirm_required: 400,
  preview_required: 409,
  preview_stale: 409,
  conflict: 409,
  // the same client_ref came with another capability or another input: never a silent overwrite
  client_ref_conflict: 409,
  rule_violation: 422,
  payload_too_large: 413,
  // a call that came too soon after the last one of its kind: details.retry_after_seconds says how long to wait
  rate_limited: 429,
  internal: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

/**
 * One row per i18n key that an AppError or an appMsg can carry. The keys of the validation family are the details of an
 * `invalid_input`; a key that a service throws as an AppError decides its own code.
 */
export const ERROR_CODE_BY_KEY: Record<string, ErrorCode> = {
  "backupCopy.error.rateLimited": "rate_limited",
  "backupCopy.error.running": "rate_limited",
  "clientRef.error.conflict": "client_ref_conflict",
  "catalog.bulk.error.none": "invalid_input",
  "catalog.bulk.error.noBag": "invalid_input",
  "catalog.bulk.error.notBag": "rule_violation",
  "catalog.bulk.error.notBagged": "rule_violation",
  "catalog.bulk.error.slotTarget": "rule_violation",
  "catalogFill.error.alreadyExists": "conflict",
  "common.noFile": "invalid_input",
  "data.import.tooLarge": "payload_too_large",
  "data.import.unreadable": "invalid_input",
  "drying.thresholds.invalid": "invalid_input",
  "equipment.error.allEmpty": "invalid_input",
  "equipment.error.dryerNameTaken": "conflict",
  "equipment.error.dryerNotFound": "not_found",
  "equipment.error.dryerRange": "invalid_input",
  "error.invalidId": "invalid_input",
  "location.convert.error.duplicate": "rule_violation",
  "location.convert.error.problems": "rule_violation",
  "location.convert.error.stale": "preview_stale",
  "location.convert.error.unknown": "rule_violation",
  "location.error.bagHasChildren": "rule_violation",
  "location.error.bagInBag": "rule_violation",
  "location.error.bagNotBag": "rule_violation",
  "location.error.bagNotEmpty": "rule_violation",
  "location.error.bagSpoolState": "rule_violation",
  "location.error.bagSpoolTwice": "rule_violation",
  "location.error.cycle": "rule_violation",
  "location.error.dryCount": "rule_violation",
  "location.error.dryFuture": "invalid_input",
  "location.error.dryerTooHot": "rule_violation",
  "location.error.equipmentUnknown": "not_found",
  "location.error.kind": "invalid_input",
  "location.error.name": "invalid_input",
  "location.error.nameTaken": "conflict",
  "location.error.notEmpty": "rule_violation",
  "location.error.notFound": "not_found",
  "location.error.noHome": "rule_violation",
  "location.error.openBackdated": "rule_violation",
  "location.error.pathTooLong": "rule_violation",
  "location.error.eventBackdated": "rule_violation",
  "location.error.slotChanged": "rule_violation",
  "location.error.slotCrowded": "rule_violation",
  "location.error.undoChanged": "rule_violation",
  "location.error.slotHasChildren": "rule_violation",
  "location.error.slotOccupied": "rule_violation",
  "location.error.slotTakesNoEmpty": "rule_violation",
  "location.error.slotTwice": "rule_violation",
  "location.error.underSlot": "rule_violation",
  "prints.error.lineBackdated": "rule_violation",
  "prints.error.mergeFew": "invalid_input",
  "prints.error.mergeMissing": "not_found",
  "prints.error.mergeNoTarget": "invalid_input",
  "prints.error.mergeTooLong": "rule_violation",
  "prints.error.noLines": "invalid_input",
  "prints.error.noneTicked": "invalid_input",
  "prints.error.notFound": "not_found",
  "prints.error.pickSpool": "invalid_input",
  "prints.error.printerUnknown": "not_found",
  "prints.error.projectEmpty": "invalid_input",
  "prints.error.reasonOnSuccess": "invalid_input",
  "prints.error.reasonUnknown": "invalid_input",
  "prints.error.tooLong": "invalid_input",
  "prints.error.wasteOnFailed": "invalid_input",
  "prints.error.wasteRange": "rule_violation",
  "prints.recalc.blocked": "rule_violation",
  "profile.error.hasStock": "conflict",
  "profile.error.invalidSpecs": "invalid_input",
  "profile.error.notDeletable": "conflict",
  "profile.error.noteNotFound": "not_found",
  "profile.error.notFound": "not_found",
  "profile.error.printProfileNotFound": "not_found",
  "profile.error.sourceNotFound": "not_found",
  "purchase.error.pickProfile": "invalid_input",
  "settings.advanced.cacheTtl.invalid": "invalid_input",
  "settings.advanced.fitHardEase.invalid": "invalid_input",
  "settings.advanced.fitReserve.invalid": "invalid_input",
  "settings.advanced.uploadMax.invalid": "invalid_input",
  "settings.catalog.invalid": "invalid_input",
  "settings.lowStock.invalid": "invalid_input",
  "settings.mcp.tokenName.invalid": "invalid_input",
  "settings.mcp.tokenName.taken": "conflict",
  "stock.error.currencyUnconfirmed": "rule_violation",
  "stock.error.removalUnconfirmed": "confirm_required",
  "stock.error.batchBackdated": "preview_required",
  "stock.error.eventBackdated": "preview_required",
  "stock.error.eventChangeBlocked": "rule_violation",
  "stock.error.eventNotFound": "not_found",
  "stock.error.eventPlanChanged": "preview_stale",
  "stock.error.planChanged": "preview_stale",
  "stock.error.spoolCodeNotFound": "not_found",
  "stock.error.spoolCodeNotFoundMore": "not_found",
  "stock.error.spoolCodeNotFoundNoStock": "not_found",
  "stock.error.spoolNotFound": "not_found",
  "stock.error.unknownItem": "not_found",
  "stock.error.unknownProfile": "not_found",
  "stock.error.unknownPurchase": "not_found",
  "stock.error.updateBlocked": "rule_violation",
  "system_currency.invalid": "invalid_input",
  "system_currency.locked": "conflict",
  "system_currency.purchase_mismatch": "conflict",
  "upload.error.badType": "invalid_input",
  "upload.error.documentNotFound": "not_found",
  "upload.error.empty": "invalid_input",
  "upload.error.invalidKind": "invalid_input",
  "upload.error.tooLarge": "payload_too_large",
  "validation.country": "invalid_input",
  "validation.currencyCode": "invalid_input",
  "validation.eans": "invalid_input",
  "validation.eansTooMany": "invalid_input",
  "validation.greaterThan": "invalid_input",
  "validation.hex": "invalid_input",
  "validation.hexList": "invalid_input",
  "validation.integer": "invalid_input",
  "validation.invalidDate": "invalid_input",
  "validation.invalidValue": "invalid_input",
  "validation.itemRequired": "invalid_input",
  "validation.max": "invalid_input",
  "validation.min": "invalid_input",
  "validation.needPrintName": "invalid_input",
  "validation.needRemaining": "invalid_input",
  "validation.needStatus": "invalid_input",
  "validation.needUsed": "invalid_input",
  "validation.number": "invalid_input",
  "validation.required": "invalid_input",
  "validation.tagTooLong": "invalid_input",
  "validation.tagsTooMany": "invalid_input",
  "validation.url": "invalid_input",
};

/** The code of a thrown value: an AppError by its key, a ZodError is a bad input, and anything else (or an unknown key) is internal. */
export function errorCodeOf(e: unknown): ErrorCode {
  if (e instanceof AppError) return ERROR_CODE_BY_KEY[e.key] ?? "internal";
  if (e instanceof ZodError) return "invalid_input";
  return "internal";
}

/** The HTTP status of a code (the REST transport, a later slice, reads it from here). */
export const httpStatusOf = (code: ErrorCode): number => ERROR_CODES[code];
