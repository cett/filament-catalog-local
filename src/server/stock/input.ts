import { z } from "zod";
import { tk } from "@/i18n/core";
import { appMsg } from "@/i18n/errors";
import { emptyToNull, optionalDecimal } from "@/lib/parse";

export const optText = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
/** Opcionális szám. Ha `labelKey` van, a hibaüzenet lefordított és megnevezi a mezőt (pl. a „Használtam” űrlapnál). */
export const optNum = (min: number, max: number, labelKey?: string) => {
  const field = labelKey ? tk(labelKey) : null;
  const num = z.number(field ? { error: appMsg("validation.number", { field }) } : undefined).finite();
  const ranged = num
    .min(min, field ? appMsg("validation.min", { field, min }) : undefined)
    .max(max, field ? appMsg("validation.max", { field, max }) : undefined);
  return z.preprocess(optionalDecimal, ranged.nullable());
};
export const optDate = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), appMsg("validation.invalidDate"))
    .nullable(),
);
