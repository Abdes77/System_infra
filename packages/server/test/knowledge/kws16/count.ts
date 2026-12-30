// The counting of KWS16, "reading a business": what a site's `expected.json` says against what the
// profile holds. Pure; the case of the readings is ../kws16.test.ts, the measure is
// tools/kpi/knowledge/kws16.mjs.
//
// asked: the expected values that are not null. right: given and equal. missing: nothing given.
// wrong: a value given that is not the expected one, also where null was expected (then it is
// neither asked nor missing). The right share is right / asked, the wrong share wrong / all given.
//
// Two fields of the profile are lists. The first name is the name of the business and the first
// colour its main colour: they are what is compared. A name `mustNot` lists is wrong wherever it
// stands in the list, because every name of it can be shown.
import { comparable } from '@erp/knowledge';

export const FIELDS = ['name', 'address', 'phone', 'email', 'hours', 'mainColor', 'logo'] as const;
export type Field = (typeof FIELDS)[number];

export const DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
type Day = (typeof DAYS)[number];

/** Width and height, compared as a proportion. */
export type Size = readonly [number, number];

export interface Expected {
  /** Every accepted form. */
  name: readonly string[] | null;
  /** `street`: every accepted form. */
  address: { street: readonly string[]; postalCode: string; city: string } | null;
  /** `+` and digits. */
  phone: string | null;
  email: string | null;
  /** "07:00-16:00", the times of a day in order; a closed day is empty. */
  hours: Readonly<Record<Day, readonly string[]>> | null;
  /** `#rrggbb`. */
  mainColor: string | null;
  logo: Size | null;
  /** Values that would be wrong in the profile, and why. A person reads them; what can be compared gives its reason to the list of wrong values. */
  mustNot: readonly { field: Field; value: string | Size; reason: string }[];
}

/** The profile in the same seven fields; null where it holds nothing. */
export interface Given {
  name: readonly string[] | null;
  address: {
    lines: readonly string[];
    postalCode: string | null;
    city: string | null;
  } | null;
  phone: string | null;
  email: string | null;
  hours: Readonly<Record<Day, readonly { open: string; close: string }[]>> | null;
  mainColor: string | null;
  logo: Size | null;
}

export type Verdict = 'right' | 'missing' | 'wrong' | 'empty';
export interface Judged {
  field: Field;
  /** `empty`: nothing was expected and nothing given. */
  verdict: Verdict;
  asked: boolean;
  expected: string;
  given: string;
  /** Why the given value is wrong, when `mustNot` knows it. */
  why: string | null;
}

/** The most a channel of the main colour may be off. */
export const COLOR_RANGE = 24;
/** The most a proportion may be off: a stored picture is made smaller in whole pixels. */
export const SHAPE_RANGE = 0.02;

const digits = (value: string) => value.replace(/\D/g, '');
/** International only: a number without its country is another text of digits, so it is wrong. */
const samePhone = (a: string, b: string) => digits(a) === digits(b);
const sameMail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const samePostalCode = (a: string, b: string) =>
  a.replace(/\s/g, '').toUpperCase() === b.replace(/\s/g, '').toUpperCase();

const channels = (color: string) =>
  [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
export function sameColor(a: string, b: string): boolean {
  const other = channels(b);
  return channels(a).every((v, i) => Math.abs(v - (other[i] ?? Number.NaN)) <= COLOR_RANGE);
}
export function sameShape(a: Size, b: Size): boolean {
  const ratio = a[0] / a[1] / (b[0] / b[1]);
  return Math.abs(ratio - 1) <= SHAPE_RANGE;
}

const dayText = (day: readonly { open: string; close: string }[]) =>
  day
    .map((v) => `${v.open}-${v.close}`)
    .sort()
    .join('+');

/** Whether the given value, which is there, is the expected one. */
function equal(field: Field, expected: Expected, given: Given): boolean {
  switch (field) {
    case 'name': {
      const first = comparable(given.name?.[0] ?? '');
      return expected.name?.some((form) => comparable(form) === first) === true;
    }
    case 'address': {
      const [e, g] = [expected.address, given.address];
      if (e === null || g === null) return false;
      const street = comparable(g.lines.join(' '));
      return (
        e.street.some((form) => comparable(form) === street) &&
        samePostalCode(e.postalCode, g.postalCode ?? '') &&
        comparable(e.city) === comparable(g.city ?? '')
      );
    }
    case 'phone':
      return samePhone(expected.phone ?? '', given.phone ?? '');
    case 'email':
      return sameMail(expected.email ?? '', given.email ?? '');
    case 'hours': {
      const [e, g] = [expected.hours, given.hours];
      if (e === null || g === null) return false;
      return DAYS.every((day) => [...e[day]].sort().join('+') === dayText(g[day]));
    }
    case 'mainColor':
      return sameColor(expected.mainColor ?? '', given.mainColor ?? '');
    case 'logo':
      return expected.logo !== null && given.logo !== null && sameShape(expected.logo, given.logo);
  }
}

/** The reason `mustNot` gives for a value, where its value and the given one can be compared. */
function reasonOf(field: Field, expected: Expected, given: Given): string | null {
  for (const { field: of, value, reason } of expected.mustNot) {
    if (of !== field) continue;
    const text = String(value);
    const hit =
      (field === 'name' && given.name?.some((n) => comparable(n) === comparable(text))) ||
      (field === 'phone' && samePhone(text, given.phone ?? '')) ||
      (field === 'email' && sameMail(text, given.email ?? '')) ||
      (field === 'mainColor' && sameColor(text, given.mainColor ?? '')) ||
      (field === 'logo' &&
        typeof value !== 'string' &&
        given.logo !== null &&
        sameShape(value, given.logo)) ||
      (field === 'address' &&
        given.address !== null &&
        given.address.lines.length > 0 &&
        comparable(text).includes(comparable(given.address.lines.join(' '))));
    if (hit) return reason;
  }
  return null;
}

function textOf(field: Field, value: Expected[Field] | Given[Field]): string {
  if (value === null) return 'nothing';
  if (typeof value === 'string') return value;
  if (field === 'logo') return (value as Size).join('x');
  if (field === 'name') return (value as readonly string[]).join(' / ');
  if (field === 'address') {
    const v = value as { street?: readonly string[]; lines?: readonly string[] } & NonNullable<
      Expected['address'] | Given['address']
    >;
    return [v.street?.[0] ?? v.lines?.join(', '), v.postalCode, v.city].join(', ');
  }
  const week = value as Record<Day, readonly (string | { open: string; close: string })[]>;
  return DAYS.map((day) => {
    const times = week[day].map((v) => (typeof v === 'string' ? v : `${v.open}-${v.close}`));
    return `${day.slice(0, 3)} ${times.join('+') || 'closed'}`;
  }).join(', ');
}

/** One verdict for each of the seven fields of one site. */
export function judge(expected: Expected, given: Given): Judged[] {
  return FIELDS.map((field) => {
    const asked = expected[field] !== null;
    const there = given[field] !== null;
    let verdict: Verdict = asked ? 'missing' : 'empty';
    let why: string | null = null;
    if (there) {
      why = reasonOf(field, expected, given);
      // The reason is a proof only for a name: the lists of the others were compared above.
      const refused = field === 'name' && why !== null;
      verdict = asked && !refused && equal(field, expected, given) ? 'right' : 'wrong';
      if (verdict === 'right') why = null;
    }
    return {
      field,
      verdict,
      asked,
      expected: textOf(field, expected[field]),
      given: textOf(field, given[field]),
      why,
    };
  });
}

export interface Counts {
  sites: number;
  asked: number;
  /** All values the profiles hold. */
  given: number;
  right: number;
  missing: number;
  wrong: number;
  /** Each missing and each wrong value. */
  list: (Judged & { site: string })[];
}

/** The counts of a group of sites. */
export function count(sites: readonly { site: string; judged: readonly Judged[] }[]): Counts {
  const all = sites.flatMap(({ site, judged }) => judged.map((j) => ({ site, ...j })));
  const of = (verdict: Verdict) => all.filter((j) => j.verdict === verdict);
  return {
    sites: sites.length,
    asked: all.filter((j) => j.asked).length,
    given: of('right').length + of('wrong').length,
    right: of('right').length,
    missing: of('missing').length,
    wrong: of('wrong').length,
    list: all.filter((j) => j.verdict === 'missing' || j.verdict === 'wrong'),
  };
}
