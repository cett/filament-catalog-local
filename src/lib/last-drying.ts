/**
 * The last drying of a spool as one line: the date, then the temperature and the hours when they are stored, joined by " · ".
 * Null when the spool has no last drying, so the caller renders nothing. Pure, so the filament page and the catalog print the
 * same text.
 */
export function lastDryingLine(
  s: { lastDriedAt: string | null; lastDryTempC: number | null; lastDryHours: number | null },
  date: (v: string | null | undefined) => string,
): string | null {
  if (!s.lastDriedAt) return null;
  const parts = [date(s.lastDriedAt)];
  if (s.lastDryTempC != null) parts.push(`${s.lastDryTempC} °C`);
  if (s.lastDryHours != null) parts.push(`${s.lastDryHours} h`);
  return parts.join(" · ");
}
