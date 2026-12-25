// Calendar days as numbers.

/** Days since 1970-01-01 of a real `YYYY-MM-DD`, else null. */
export function dayNumber(day: string): number | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!parts) return null;
  const [year, month, date] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const at = new Date(0);
  // Not `Date.UTC`, which reads the years 0 to 99 as 1900 to 1999.
  at.setUTCFullYear(year, month - 1, date);
  // A day that does not exist rolls over into another month.
  const real = at.getUTCMonth() === month - 1 && at.getUTCDate() === date;
  return real ? at.getTime() / 86_400_000 : null;
}
