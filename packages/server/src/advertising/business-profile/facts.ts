// Google's answer for a location, turned into exactly the facts we may keep (Q41.2303; the rules are
// the table "Facts" of autobuild/steps/TADQ-common.md, section 3). The function is pure and imports
// nothing: the connector registry that server-admin loads imports this file.

export interface BusinessProfileFacts {
  title: string;
  categories: string[];
  address: {
    country: string | null;
    region: string | null;
    city: string | null;
    postalCode: string | null;
    street: string | null;
  } | null;
  areas: string[];
  phone: string | null;
  website: string | null;
  hours: string[];
  services: { name: string; text: string | null }[];
  description: string | null;
  language: string | null;
}

const MAX_BYTES = 30_000;
const MAX_WEBSITE = 2_048;
const DAYS = new Set([
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
]);

// --- Text ---

const SPACES = /[\t\n\v\f\r\u0085\u2028\u2029\p{Zs}]/gu;
/** Every other control and format character but the two joiners; a half surrogate pair too. */
const INVISIBLE = /(?![\u200C\u200D])[\p{Cc}\p{Cf}\p{Cs}]/gu;
const JOINABLE = String.raw`[\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}]`;
/** A joiner that does not stand between two letters, marks or emoji. */
const LOOSE_JOINER = new RegExp(
  `(?<!${JOINABLE})[\\u200C\\u200D]|[\\u200C\\u200D](?!${JOINABLE})`,
  'gu',
);
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The text cut at the last whole character, as a reader sees it, that fits `max` UTF-16 units. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = 0;
  // Only the head is segmented, with the code point after the limit: a segment's end depends on no more.
  for (const { segment } of graphemes.segment(text.slice(0, max + 2))) {
    if (end + segment.length > max) break;
    end += segment.length;
  }
  while (end > 0 && ' \u200C\u200D'.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

/** One clean line of at most `max` UTF-16 units, or null: no string, or nothing left of it. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const line = value
    .replace(SPACES, ' ')
    .replace(INVISIBLE, '')
    .replace(LOOSE_JOINER, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return cut(line, max) || null;
}

// --- Members ---

type Members = Record<string, unknown>;

const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
/** A member of another type than Google names counts as missing. */
const objectOf = (value: unknown): Members => (isObject(value) ? value : {});
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The first `max` different texts of the values, each cleaned. */
function eachOnce(values: unknown[], max: number, length: number): string[] {
  const kept = new Set<string>();
  for (const value of values) {
    if (kept.size === max) break;
    const text = cleanText(value, length);
    if (text !== null) kept.add(text);
  }
  return [...kept];
}

// --- Facts ---

function addressOf(value: unknown): BusinessProfileFacts['address'] {
  const from = objectOf(value);
  // Whole lines: only the joined street is cut, or a later line would stand behind a cut one.
  const lines = listOf(from.addressLines)
    .map((line) => cleanText(line, Number.POSITIVE_INFINITY))
    .filter((line) => line !== null);
  const address = {
    country: cleanText(from.regionCode, 200),
    region: cleanText(from.administrativeArea, 200),
    city: cleanText(from.locality, 200),
    postalCode: cleanText(from.postalCode, 200),
    street: cleanText(lines.join(', '), 200),
  };
  return Object.values(address).every((part) => part === null) ? null : address;
}

function websiteOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const written = value.trim();
  if (written.length > MAX_WEBSITE || /[\p{Zs}\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(written))
    return null;
  try {
    const url = new URL(written);
    return url.protocol === 'https:' && url.username === '' && url.password === '' ? written : null;
  } catch {
    return null;
  }
}

/** `08:00` of a `TimeOfDay`, or null when it is no time from 00:00 to 24:00. */
function timeOf(value: unknown): string | null {
  if (!isObject(value)) return null;
  const hours = typeof value.hours === 'number' ? value.hours : 0;
  const minutes = typeof value.minutes === 'number' ? value.minutes : 0;
  const whole =
    Number.isInteger(hours) &&
    Number.isInteger(minutes) &&
    hours >= 0 &&
    minutes >= 0 &&
    minutes < 60;
  if (!whole || hours > 24 || (hours === 24 && minutes > 0)) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

const dayOf = (value: unknown): string | null =>
  typeof value === 'string' && DAYS.has(value) ? value : null;

function hoursOf(periods: unknown[]): string[] {
  const hours: string[] = [];
  for (const entry of periods) {
    if (hours.length === 14) break;
    const period = objectOf(entry);
    const openDay = dayOf(period.openDay);
    const closeDay = dayOf(period.closeDay);
    const open = timeOf(period.openTime);
    const close = timeOf(period.closeTime);
    if (openDay === null || closeDay === null || open === null || close === null) continue;
    hours.push(`${openDay} ${open}-${closeDay === openDay ? '' : `${closeDay} `}${close}`);
  }
  return hours;
}

/** The names of the service types that the categories offer, by their id. */
function serviceNamesOf(categories: unknown[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const category of categories) {
    for (const entry of listOf(objectOf(category).serviceTypes)) {
      const type = objectOf(entry);
      const name = cleanText(type.displayName, 120);
      if (typeof type.serviceTypeId === 'string' && name !== null)
        names.set(type.serviceTypeId, name);
    }
  }
  return names;
}

function servicesOf(
  items: unknown[],
  names: Map<string, string>,
): BusinessProfileFacts['services'] {
  const services: BusinessProfileFacts['services'] = [];
  for (const entry of items) {
    if (services.length === 100) break;
    const item = objectOf(entry);
    const structured = objectOf(item.structuredServiceItem);
    let name: string | null = null;
    let description: unknown;
    if (isObject(item.freeFormServiceItem)) {
      const label = objectOf(item.freeFormServiceItem.label);
      name = cleanText(label.displayName, 120);
      description = label.description;
    } else if (typeof structured.serviceTypeId === 'string') {
      name = names.get(structured.serviceTypeId) ?? null;
      description = structured.description;
    }
    if (name !== null) services.push({ name, text: cleanText(description, 300) });
  }
  return services;
}

/** Makes the facts fit 30,000 bytes: the services' texts go first, the last one first, then services. */
function fitBytes(facts: BusinessProfileFacts): BusinessProfileFacts {
  const utf8 = new TextEncoder();
  const tooLarge = () => utf8.encode(JSON.stringify(facts)).length > MAX_BYTES;
  for (let at = facts.services.length - 1; at >= 0 && tooLarge(); at -= 1) {
    const service = facts.services[at];
    if (service) service.text = null;
  }
  while (facts.services.length > 0 && tooLarge()) facts.services.pop();
  return facts;
}

/**
 * The location of an answer of `accounts.locations`. What must be refused throws a `RangeError` whose
 * message is a code and never a text of the answer.
 */
export function readLocation(body: unknown): {
  id: string;
  verified: boolean;
  closed: boolean;
  facts: BusinessProfileFacts;
} {
  if (!isObject(body)) throw new RangeError('location_body');
  const id =
    typeof body.name === 'string' ? /^locations\/([0-9]+)$/.exec(body.name)?.[1] : undefined;
  if (id === undefined) throw new RangeError('location_name');
  const title = cleanText(body.title, 200);
  if (title === null) throw new RangeError('location_title');

  const categoriesOf = objectOf(body.categories);
  const categories = [categoriesOf.primaryCategory, ...listOf(categoriesOf.additionalCategories)];
  const areas = listOf(objectOf(objectOf(body.serviceArea).places).placeInfos);

  return {
    id,
    verified: objectOf(body.metadata).hasVoiceOfMerchant === true,
    closed: objectOf(body.openInfo).status === 'CLOSED_PERMANENTLY',
    facts: fitBytes({
      title,
      categories: eachOnce(
        categories.map((category) => objectOf(category).displayName),
        10,
        100,
      ),
      address: addressOf(body.storefrontAddress),
      areas: eachOnce(
        areas.map((area) => objectOf(area).placeName),
        20,
        100,
      ),
      phone: cleanText(objectOf(body.phoneNumbers).primaryPhone, 40),
      website: websiteOf(body.websiteUri),
      hours: hoursOf(listOf(objectOf(body.regularHours).periods)),
      services: servicesOf(listOf(body.serviceItems), serviceNamesOf(categories)),
      description: cleanText(objectOf(body.profile).description, 750),
      language: cleanText(body.languageCode, 35),
    }),
  };
}
