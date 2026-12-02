import { AppError } from "@/i18n/errors";

// Readers for the FormData a server action receives. A field that is missing, or that holds a file, reads as the empty text.

/** The text of a form field: "" when the field is missing or is a file. */
export const formString = (fd: FormData, key: string): string => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

/** The field as a positive whole number (an id); anything else is the "invalid id" error. */
export const formPositiveInt = (fd: FormData, key: string): number => {
  const n = Number(formString(fd, key));
  if (!Number.isInteger(n) || n <= 0) throw new AppError("error.invalidId");
  return n;
};
