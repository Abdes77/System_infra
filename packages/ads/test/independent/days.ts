// Local days, months and weeks of the independent proof, made without the package's calendar. Time is
// a whole number of minutes since 1970 in UTC, a day a whole number of days since 1970, a month
// twelve times its year plus its number from 0.

const formats = new Map<string, Intl.DateTimeFormat>();
const begins = new Map<string, Map<number, number>>();

export const DAY = 1440;

/** What a calendar on the wall shows in the zone. */
function wallDay(zone: string, minute: number): number {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    formats.set(zone, format);
  }
  const [month = 0, day = 0, year = 0] = format
    .format(minute * 60_000)
    .split('/')
    .map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** The first minute of a local day, found by halving what the wall shows. */
export function beginOf(zone: string, day: number): number {
  let known = begins.get(zone);
  if (known === undefined) {
    known = new Map();
    begins.set(zone, known);
  }
  const found = known.get(day);
  if (found !== undefined) return found;
  let low = (day - 1) * DAY + 540; // still the day before, even 14 hours east
  let high = day * DAY + 900; // the day itself, even 12 hours west
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (wallDay(zone, middle) >= day) high = middle;
    else low = middle;
  }
  known.set(day, high);
  return high;
}

export function dayAt(zone: string, minute: number): number {
  let day = Math.floor(minute / DAY) + 1;
  while (beginOf(zone, day) > minute) day--;
  return day;
}

export const dayText = (day: number): string =>
  new Date(day * 86_400_000).toISOString().slice(0, 10);
export const dayNumber = (text: string): number => Date.parse(`${text}T00:00:00Z`) / 86_400_000;
export const instant = (minute: number): string => new Date(minute * 60_000).toISOString();

export function monthOf(day: number): number {
  const date = new Date(day * 86_400_000);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}
export const firstOf = (month: number): number =>
  Date.UTC(Math.floor(month / 12), month % 12, 1) / 86_400_000;
export const lengthOf = (month: number): number => firstOf(month + 1) - firstOf(month);
/** Days left in the month, the day itself among them. */
export const leftInMonth = (day: number): number => firstOf(monthOf(day) + 1) - day;

/** The first day of the week; 0: weeks begin on Sunday, 1: on Monday. 1 January 1970 was a Thursday. */
export const weekOf = (day: number, startsOn: 0 | 1): number => day - ((day + 4 - startsOn) % 7);
/** Days left in the week, the day itself among them. */
export const leftInWeek = (day: number, startsOn: 0 | 1): number => weekOf(day, startsOn) + 7 - day;
