import { z } from "zod";
import { tk } from "@/i18n/core";
import { appMsg } from "@/i18n/errors";
import { isHttpUrl } from "@/lib/normalize";
import { emptyToNull, optionalDecimal } from "@/lib/parse";
import { cleanProject, PROJECT_MAX } from "./print-project";
import { FAIL_REASONS } from "./print-waste";

export const optText = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
/** A print's project, or none (empty or blank). The one input rule of every path that writes it. */
export const optProject = z.preprocess(
  (v) => (typeof v === "string" ? cleanProject(v) : (v ?? null)),
  z
    .string()
    .max(PROJECT_MAX, appMsg("validation.max", { field: tk("prints.project"), max: PROJECT_MAX }))
    .nullable(),
);
/** Opcionális http(s) link. A hibaüzenet a `labelKey` mezőt nevezi meg (ugyanaz a szöveg, mint a profil url-mezőinél). */
export const optHttpUrl = (max: number, labelKey: string) => {
  const field = tk(labelKey);
  return z.preprocess(
    emptyToNull,
    z.string().trim().max(max, appMsg("validation.max", { field, max })).refine(isHttpUrl, appMsg("validation.url", { field })).nullable(),
  );
};
/** Opcionális szám. Ha `labelKey` van, a hibaüzenet lefordított és megnevezi a mezőt (pl. a „Használtam” űrlapnál). */
export const optNum = (min: number, max: number, labelKey?: string) => {
  const field = labelKey ? tk(labelKey) : null;
  const num = z.number(field ? { error: appMsg("validation.number", { field }) } : undefined).finite();
  const ranged = num
    .min(min, field ? appMsg("validation.min", { field, min }) : undefined)
    .max(max, field ? appMsg("validation.max", { field, max }) : undefined);
  return z.preprocess(optionalDecimal, ranged.nullable());
};
/** A print's waste grams, or none (empty). The upper end is what the most lines of one print can use. */
export const optWasteG = optNum(0, 400000, "spool.event.waste");
/** A print's failure reason: one of the known keys, or none (empty). */
export const optFailReason = z.preprocess(emptyToNull, z.enum(FAIL_REASONS, { error: appMsg("prints.error.reasonUnknown") }).nullable());
export const optDate = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), appMsg("validation.invalidDate"))
    .nullable(),
);
