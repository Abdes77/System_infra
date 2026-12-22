// Days of an account (Q41.912). TikTok writes a moment as `YYYY-MM-DD HH:MM:SS` in UTC; the
// contract speaks of days in the account's own zone.

const UTC_TEXT = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** The day (YYYY-MM-DD) in `timeZone` at TikTok's moment, or null when either cannot be read. */
export function dayInZone(utcText: unknown, timeZone: string): string | null {
  if (typeof utcText !== 'string') return null;
  // Without a zone `Intl` would take the zone of the machine.
  if (typeof timeZone !== 'string' || timeZone === '') return null;
  const [, day, time] = UTC_TEXT.exec(utcText) ?? [];
  const at = new Date(`${day}T${time}Z`);
  // A day past the end of its month either has no time or rolls into the next month.
  if (Number.isNaN(at.getTime()) || !at.toISOString().startsWith(`${day}T${time}`)) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(at);
  } catch {
    return null; // a zone that `Intl` does not know
  }
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}
