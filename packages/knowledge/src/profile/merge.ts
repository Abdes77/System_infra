// What all pages gave, joined into one proposal for the business profile, and what to ask the
// tenant (Q45.1104). Pure: nothing is read or written here, and the inputs are not changed. The
// values come from JSON of the database, so every read is checked and a find of another shape than
// its field's is passed over.
import { comparable } from '../text.ts';
import type {
  FoundAddress,
  FoundDay,
  FoundFieldName,
  FoundHours,
  PageFound,
  Sure,
} from './found.ts';
import { profileKey } from './social.ts';

/** The value of each field as the profile stores it: lists for four fields, one value for the others. */
export interface MergedValues {
  names: string[];
  legalName: string;
  registerNumber: string;
  vatNumber: string;
  address: FoundAddress;
  phone: string;
  email: string;
  hours: FoundHours;
  languages: string[];
  colors: string[];
  social: string[];
}
/** One field of the profile as it is stored now. A stored profile may have further fields; they are ignored. */
export interface KnownField {
  readonly value: unknown;
  readonly from: 'website' | 'public' | 'answer' | 'person';
  readonly url: string | null;
  readonly at: string;
}
export type KnownProfile = { readonly [K in FoundFieldName]?: KnownField | undefined };
export interface MergedField<T> {
  value: T;
  from: 'website' | 'public';
  url: string;
}
export interface MergeQuestion {
  readonly field: FoundFieldName;
  readonly values: readonly { value: unknown; url: string; pages: number }[];
}
export interface MergedProfile {
  /** Only the fields to write. */
  fields: { [K in keyof MergedValues]?: MergedField<MergedValues[K]> };
  /** Fields for which pages differ, the winner first, at most 5 values each. */
  questions: MergeQuestion[];
}

const PAGE_LIMIT = 300;
const QUESTION_LIMIT = 5;
const DAYS: readonly FoundDay[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

/** One value as read: what it is equal by, and the writing that is given. */
interface Parsed {
  /** Finds with the same key are one group. */
  readonly key: string;
  /** What a stored value is compared by: finer than `key`, because a fuller address is news. */
  readonly same: string;
  readonly value: unknown;
  /** Of an address: street, postal code, city, region, country; '' where left out. */
  readonly parts?: readonly string[];
}

interface Find extends Parsed {
  readonly page: string;
  readonly url: string;
  readonly sure: Sure;
  /** Its place among the page's finds of the field. */
  readonly place: number;
}

/** What a property of a value from JSON holds; nothing for a value that is no object. */
function own(of: unknown, name: string): unknown {
  return typeof of === 'object' && of !== null && Object.hasOwn(of, name)
    ? (of as Record<string, unknown>)[name]
    : undefined;
}

const plain = (key: string, value: unknown): Parsed | null =>
  key === '' ? null : { key, same: key, value };

const text =
  (keyOf: (value: string) => string) =>
  (raw: unknown): Parsed | null =>
    typeof raw === 'string' ? plain(keyOf(raw), raw) : null;

const lettersAndDigits = (value: string): string =>
  value.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '');
const lower = (value: string): string => value.trim().toLowerCase();
const colorKey = (value: string): string =>
  /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '';
/**
 * Only `https:`. A profile of a known network is equal as `social.ts` says on one page (`www.`,
 * case); any other address by scheme and host without regard to case, one closing slash aside.
 */
function socialKey(value: string): string {
  if (!/^https:\/\//i.test(value)) return '';
  const profile = profileKey(value);
  if (profile !== null) return profile;
  const key = value.replace(/^[^/]*\/\/[^/?#]*/, (start) => start.toLowerCase());
  return key.endsWith('/') ? key.slice(0, -1) : key;
}

function address(raw: unknown): Parsed | null {
  const lines = own(raw, 'lines');
  if (!Array.isArray(lines) || lines.length > 3) return null;
  if (!lines.every((line): line is string => typeof line === 'string')) return null;
  const rest = (['postalCode', 'city', 'region', 'country'] as const).map((name) => own(raw, name));
  if (!rest.every((part): part is string | null => part === null || typeof part === 'string'))
    return null;
  const [postalCode = null, city = null, region = null, country = null] = rest;
  const parts = [
    comparable(lines.join(' ')),
    lettersAndDigits(postalCode ?? ''),
    comparable(city ?? ''),
    comparable(region ?? ''),
    comparable(country ?? ''),
  ];
  if (parts.every((part) => part === '')) return null;
  const [street = '', postal = '', town = ''] = parts;
  // Street and postal code say which address it is. Without a postal code the town has to agree
  // too, and without both everything there is.
  let key = [street, postal];
  if (postal === '') key = street === '' ? parts : [street, postal, town];
  const value: FoundAddress = { lines: [...lines], postalCode, city, region, country };
  return { key: key.join('\n'), same: parts.join('\n'), value, parts };
}

const TIME = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

function hours(raw: unknown): Parsed | null {
  const value = {} as FoundHours;
  const key: string[] = [];
  for (const day of DAYS) {
    const slots = own(raw, day);
    if (!Array.isArray(slots) || slots.length > 3) return null;
    const read: { open: string; close: string }[] = [];
    for (const slot of slots as unknown[]) {
      const open = own(slot, 'open');
      const close = own(slot, 'close');
      if (typeof open !== 'string' || typeof close !== 'string') return null;
      if (!TIME.test(open) || !TIME.test(close) || open >= close) return null;
      read.push({ open, close });
    }
    value[day] = read;
    key.push(
      read
        .map((slot) => `${slot.open}-${slot.close}`)
        .sort()
        .join(','),
    );
  }
  return plain(key.join(';'), value);
}

interface Rule {
  readonly parse: (raw: unknown) => Parsed | null;
  /** How many values a list field holds; 0 for a field with one value. */
  readonly list: number;
  /** How many entries of a page are read. */
  readonly read: number;
}
const one = (parse: Rule['parse']): Rule => ({ parse, list: 0, read: 5 });

const RULES: { readonly [K in FoundFieldName]-?: Rule } = {
  names: { parse: text(comparable), list: 5, read: 5 },
  legalName: one(text(comparable)),
  registerNumber: one(text(lettersAndDigits)),
  vatNumber: one(text(lettersAndDigits)),
  address: one(address),
  phone: one(text(lettersAndDigits)),
  email: one(text(lower)),
  hours: one(hours),
  languages: { parse: text(lower), list: 20, read: 20 },
  colors: { parse: text(colorKey), list: 8, read: 20 },
  social: { parse: text(socialKey), list: 20, read: 20 },
};
const FIELDS = Object.keys(RULES) as FoundFieldName[];

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** The shorter page address first, then the text order. */
const byAddress = (a: string, b: string): number => a.length - b.length || order(a, b);

interface Page {
  readonly url: string;
  readonly from: 'website' | 'public';
  readonly fields: unknown;
}

/** The pages that are read. Past the limit the own website goes first, whatever the order given. */
function readPages(found: readonly unknown[]): Page[] {
  const pages: Page[] = [];
  for (const raw of found) {
    const url = own(raw, 'url');
    const from = own(raw, 'from');
    if (typeof url !== 'string' || (from !== 'website' && from !== 'public')) continue;
    pages.push({ url, from, fields: own(raw, 'fields') });
  }
  if (pages.length <= PAGE_LIMIT) return pages;
  return pages
    .sort(
      (a, b) =>
        order(b.from, a.from) ||
        byAddress(a.url, b.url) ||
        order(JSON.stringify(a.fields) ?? '', JSON.stringify(b.fields) ?? ''),
    )
    .slice(0, PAGE_LIMIT);
}

/** The finds of one field, those of the website and of public pages apart. */
function findsIn(pages: readonly Page[], field: FoundFieldName): { website: Find[]; open: Find[] } {
  const { parse, read } = RULES[field];
  const website: Find[] = [];
  const open: Find[] = [];
  for (const page of pages) {
    const entries = own(page.fields, field);
    if (!Array.isArray(entries)) continue;
    const count = Math.min(entries.length, read);
    for (let place = 0; place < count; place += 1) {
      const entry: unknown = entries[place];
      const url = own(entry, 'url');
      const sure = own(entry, 'sure');
      if (typeof url !== 'string' || (sure !== 1 && sure !== 2 && sure !== 3)) continue;
      const parsed = parse(own(entry, 'value'));
      if (parsed === null) continue;
      (page.from === 'website' ? website : open).push({
        ...parsed,
        page: page.url,
        url,
        sure,
        place,
      });
    }
  }
  return { website, open };
}

/** The finds of one field that count: the website's before public ones, sure ones before unsure. */
function counting(
  pages: readonly Page[],
  field: FoundFieldName,
): { from: 'website' | 'public'; finds: Find[] } {
  const { website, open } = findsIn(pages, field);
  const all = website.length > 0 ? website : open;
  const sureOnes = all.filter((find) => find.sure > 1);
  return {
    from: website.length > 0 ? 'website' : 'public',
    finds: sureOnes.length > 0 ? sureOnes : all,
  };
}

interface Group {
  readonly key: string;
  readonly finds: Find[];
  readonly pages: Set<string>;
  sure: Sure;
  place: number;
  /** The shortest address of its finds. */
  url: string;
}

function add(group: Group, find: Find): void {
  group.pages.add(find.page);
  if (find.sure > group.sure) group.sure = find.sure;
  if (find.place < group.place) group.place = find.place;
  if (byAddress(find.url, group.url) < 0) group.url = find.url;
}

/** True when `a` says nothing that `b` does not say: it is `b` or leaves parts of it out. */
const within = (a: readonly string[], b: readonly string[]): boolean =>
  a.every((part, index) => part === '' || part === b[index]);

/**
 * Looks up which of the items can say all that an address says: those that have one of its parts,
 * the part that fewest have. It spares comparing every address with every other.
 */
function byPart<T>(
  items: Iterable<readonly [readonly string[], T]>,
): (parts: readonly string[]) => ReadonlySet<T> {
  const having = new Map<string, Set<T>>();
  for (const [parts, item] of items) {
    for (const [index, part] of parts.entries()) {
      if (part === '') continue;
      const name = `${index}:${part}`;
      const set = having.get(name) ?? new Set<T>();
      having.set(name, set.add(item));
    }
  }
  return (parts) => {
    let fewest: ReadonlySet<T> | undefined;
    for (const [index, part] of parts.entries()) {
      if (part === '') continue;
      const set = having.get(`${index}:${part}`) ?? new Set<T>();
      if (fewest === undefined || set.size < fewest.size) fewest = set;
    }
    return fewest ?? new Set<T>();
  };
}

/**
 * An address that only leaves parts of another one out is that one's: its page counts for the
 * fuller one. One that fits several says nothing about which of them holds, and counts for none.
 */
function foldPartialAddresses(groups: Group[]): Group[] {
  const shapes = new Map<Group, (readonly string[])[]>();
  for (const group of groups) {
    const distinct = new Map(group.finds.map((find) => [find.same, find.parts ?? []]));
    shapes.set(group, [...distinct.values()]);
  }
  const holds = (fuller: Group, part: Group): boolean =>
    (shapes.get(part) ?? []).every((a) => (shapes.get(fuller) ?? []).some((b) => within(a, b)));
  const candidates = byPart(
    [...shapes].flatMap(([group, all]) => all.map((parts) => [parts, group] as const)),
  );
  const holders = (part: Group): Group[] =>
    [...candidates(shapes.get(part)?.[0] ?? [])].filter(
      (group) => group !== part && holds(group, part),
    );
  // Only an address without street or postal code can be a part of one with another key.
  const partial = new Map<Group, Group[]>();
  for (const group of groups) {
    const [street, postal] = group.finds[0]?.parts ?? [];
    if (street !== '' && postal !== '') continue;
    const fuller = holders(group);
    if (fuller.length > 0) partial.set(group, fuller);
  }
  for (const [part, fuller] of partial) {
    const [first, second] = fuller.filter((group) => !partial.has(group));
    if (first === undefined || second !== undefined) continue;
    for (const find of part.finds) add(first, find);
  }
  return groups.filter((group) => !partial.has(group));
}

function grouped(field: FoundFieldName, finds: readonly Find[]): Group[] {
  const groups = new Map<string, Group>();
  for (const find of finds) {
    let group = groups.get(find.key);
    if (group === undefined) {
      const { key, sure, place, url } = find;
      group = { key, finds: [], pages: new Set(), sure, place, url };
      groups.set(key, group);
    }
    group.finds.push(find);
    add(group, find);
  }
  const all = [...groups.values()];
  return field === 'address' ? foldPartialAddresses(all) : all;
}

/** The writing that is given for a group: the surest find, of an address the surest of the fullest. */
function chosen(group: Group): Find {
  const shapes = new Map(group.finds.map((find) => [find.same, find.parts ?? []]));
  const candidates = byPart([...shapes].map(([same, parts]) => [parts, same] as const));
  const fullest = group.finds.filter(
    ({ parts, same }) =>
      parts === undefined ||
      ![...candidates(parts)].some(
        (other) => other !== same && within(parts, shapes.get(other) ?? []),
      ),
  );
  return fullest.reduce((best, find) => {
    const difference =
      best.sure - find.sure ||
      byAddress(find.url, best.url) ||
      find.place - best.place ||
      order(JSON.stringify(find.value), JSON.stringify(best.value));
    return difference < 0 ? find : best;
  });
}

/**
 * True when the stored value of a field already says what was found. A stored address that is fuller
 * than the found one does: writing the found one would clear its city or postal code.
 */
function saysAlready(field: FoundFieldName, stored: unknown, winners: readonly Find[]): boolean {
  const { parse, list } = RULES[field];
  if (list > 0) {
    return (
      Array.isArray(stored) &&
      stored.length === winners.length &&
      winners.every((find, index) => parse(stored[index])?.same === find.same)
    );
  }
  const known = parse(stored);
  const [winner] = winners;
  if (known === null || winner === undefined) return false;
  return (
    known.same === winner.same ||
    (known.parts !== undefined && winner.parts !== undefined && within(winner.parts, known.parts))
  );
}

export function mergeProfile(old: KnownProfile, found: readonly PageFound[]): MergedProfile {
  const fields: Partial<Record<FoundFieldName, MergedField<unknown>>> = {};
  const questions: MergeQuestion[] = [];
  const pages = readPages(Array.isArray(found) ? found : []);

  for (const field of FIELDS) {
    const stored = own(old, field);
    const origin = own(stored, 'from');
    if (origin === 'person' || origin === 'answer') continue;

    const { from, finds } = counting(pages, field);
    if (finds.length === 0) continue;
    const { list } = RULES[field];
    const groups = grouped(field, finds).sort(
      (a, b) =>
        b.pages.size - a.pages.size ||
        b.sure - a.sure ||
        (list > 0 ? a.place - b.place : 0) ||
        byAddress(a.url, b.url) ||
        order(a.key, b.key),
    );
    const winners = groups.slice(0, list > 0 ? list : 1).map(chosen);
    const [winner] = winners;
    if (winner === undefined) continue;

    if (list === 0 && groups.length > 1 && winner.sure > 1) {
      const values = groups.slice(0, QUESTION_LIMIT).map((group, place) => {
        const { value, url } = place === 0 ? winner : chosen(group);
        return { value, url, pages: group.pages.size };
      });
      questions.push({ field, values });
    }

    // A public page does not replace what the own website said.
    if (from === 'public' && origin === 'website') continue;
    if (origin === from && saysAlready(field, own(stored, 'value'), winners)) continue;
    const value = list > 0 ? winners.map((find) => find.value) : winner.value;
    fields[field] = { value, from, url: winner.url };
  }
  return { fields: fields as MergedProfile['fields'], questions };
}

/** The entries of a value: those of a list, else the value alone; null when one cannot be read. */
function entriesOf(field: FoundFieldName, value: unknown): Parsed[] | null {
  const { parse, list } = RULES[field];
  const all = list === 0 ? [value] : Array.isArray(value) ? (value as unknown[]) : [];
  const parsed = all.map(parse).filter((entry) => entry !== null);
  return parsed.length > 0 && parsed.length === all.length ? parsed : null;
}

/** Whether `b` says all that `a` says: the same value, or an address that `a` leaves parts out of. */
const saidBy = (a: Parsed, b: Parsed): boolean =>
  a.key === b.key || (a.parts !== undefined && b.parts !== undefined && within(a.parts, b.parts));

/**
 * Whether `value` says all that `other` says, both values of the field as the profile stores them:
 * another writing of a number or a name does, and an address of which `other` leaves parts out.
 */
export function saysAll(field: FoundFieldName, value: unknown, other: unknown): boolean {
  const [full, part] = [entriesOf(field, value), entriesOf(field, other)];
  if (full === null || part === null || full.length !== part.length) return false;
  return part.every((entry, index) => {
    const beside = full[index];
    return beside !== undefined && saidBy(entry, beside);
  });
}

/** Whether two values are one answer to the question what the field holds: one says all of the other. */
export const sameAnswer = (field: FoundFieldName, a: unknown, b: unknown): boolean =>
  saysAll(field, a, b) || saysAll(field, b, a);

/** Which of the values of a field, each as the profile stores it, one of the pages gives. */
export function givenByPages(
  field: FoundFieldName,
  values: readonly unknown[],
  found: readonly PageFound[],
): unknown[] {
  const { website, open } = findsIn(readPages(found), field);
  const finds = [...website, ...open];
  return values.filter((value) =>
    entriesOf(field, value)?.every((entry) => finds.some((find) => saidBy(entry, find))),
  );
}

/** A public page that the tenant took back. */
export interface TakenBack {
  readonly found: readonly PageFound[];
  /** Whether the address kept with a value is one of the page's (null: none is kept). */
  isOwn(url: string | null): boolean;
}

/** A value of a public page: its origin is `public`, always. */
export interface PublicValue {
  value: unknown;
  /** The address it was read at. */
  url: string;
}

/**
 * The fields of the stored profile to change when a public page is taken back ("this is not us"):
 * what they hold then, or null to clear one. Only a value from a public page is looked at. `rest`
 * is what the other confirmed pages gave: a value one of them gives too stays, with that page's
 * address; of a list only the entries of the page taken back go. A field nothing is left of gets
 * what the other public pages say, as `mergeProfile` joins it. What the own website says is no
 * answer of this function: such a field is cleared, and the next reading fills it.
 */
export function withoutPage(
  old: KnownProfile,
  page: TakenBack,
  rest: readonly PageFound[],
): { [K in FoundFieldName]?: PublicValue | null } {
  const out: { [K in FoundFieldName]?: PublicValue | null } = {};
  const others = readPages(rest);
  const joined: { [K in FoundFieldName]?: MergedField<unknown> } = mergeProfile({}, rest).fields;

  for (const field of FIELDS) {
    const stored = own(old, field);
    if (own(stored, 'from') !== 'public') continue;
    const { parse, list } = RULES[field];
    const url = own(stored, 'url');
    const named = page.isOwn(typeof url === 'string' ? url : null);
    // A value alone came from the page it names; a list may hold entries of several.
    if (list === 0 && !named) continue;

    const value = own(stored, 'value');
    const entries = list === 0 ? [value] : Array.isArray(value) ? (value as unknown[]) : [];
    const given = new Map(grouped(field, findsIn(others, field).open).map((g) => [g.key, g]));
    const taken = new Set(findsIn(readPages(page.found), field).open.map(({ key }) => key));
    const kept = entries.flatMap((entry) => {
      const key = parse(entry)?.key;
      if (key === undefined) return [];
      const group = given.get(key);
      return group !== undefined || (!named && !taken.has(key)) ? [{ entry, group }] : [];
    });
    if (!named && kept.length === entries.length) continue;

    const [first] = kept;
    const at = named ? first?.group && chosen(first.group).url : url;
    const said = joined[field];
    if (first !== undefined && typeof at === 'string') {
      const left = kept.map(({ entry }) => entry);
      out[field] = { value: list === 0 ? left[0] : left, url: at };
    } else out[field] = said?.from === 'public' ? { value: said.value, url: said.url } : null;
  }
  return out;
}
