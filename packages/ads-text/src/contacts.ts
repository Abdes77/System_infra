// Phone numbers and web addresses in a line (Q41.307): both have fields of their own in an ad. The
// checks refuse in doubt, so what looks like one is one. No proven claim, brand or name lifts them.
// Every pattern looks a bounded way back and ahead, so the work is linear.
import contactWords from './data/contacts.json' with { type: 'json' };
import figureWords from './data/figures.json' with { type: 'json' };
import { type FoldedLine, oneOf, type Place, placeIn, placesInside } from './match.ts';

const BORDER = '(?![\\p{L}\\p{N}\\p{M}])';
const START = '(?<![\\p{L}\\p{N}\\p{M}])';

// Phone numbers

/** Stands for a character of a number that is no phone number. */
const BLANK = '¤';
const DOCUMENT = `${START}${oneOf(contactWords.documents)}\\.?(?:\\s${oneOf(contactWords.documentNumbers)}\\.?)?`;
const HOUR = '(?:[01]?\\d|2[0-4])[.:][0-5]\\d';
const YEAR = '(?:19|20)\\d\\d';
/** Amounts, percentages, times, dates and the numbers of licences. */
const NOT_PHONE = new RegExp(
  [
    // More digits than these are a phone number behind a sign, or with commas: "$2125550100".
    '\\p{Sc}\\s?(?:\\d{1,3}(?:,\\d{3})+|\\d{1,7})(?:\\.\\d{1,2})?(?!\\d|[-.,]\\d)',
    '(?<![\\d,])\\d{1,3}(?:,\\d{3}){1,2}(?!\\d|,\\d)',
    '(?<!\\d[-.\\s]?)\\d+(?:[.,]\\d+)?\\s?%',
    `(?<!\\d[-.\\s]?)${HOUR}(?:\\s?-\\s?${HOUR})?(?![-.:\\s]?\\d)`,
    `(?<!\\d[-./\\s]?)(?:\\d{1,2}([-./])\\d{1,2}\\1${YEAR}|${YEAR}([-./])\\d{1,2}\\2\\d{1,2})(?![-./\\s]?\\d)`,
    `(?<!\\d[-./()\\s]{0,2})${YEAR}(?:\\s?[-/]\\s?${YEAR})?(?![-./()\\s]{0,2}\\d)`,
    // "$1500-2500", "1500-2500 sq ft"
    '\\p{Sc}\\d{4}-\\d{4}(?![-.,]?\\d)',
    `(?<!\\d[-./()\\s]{0,2})\\d{4}-\\d{4}(?=\\s${oneOf(figureWords.units)}${BORDER})`,
    `(?=\\d{7})(?<=${DOCUMENT}[\\s.:#]{0,3}\\p{L}{0,6}-?)\\d{7,9}(?!\\d|[-.]\\d)`,
  ].join('|'),
  'gu',
);
/** The last two are the signs of a digit on a key: "5️⃣". */
const BETWEEN = "(?:[\\s.()\\[\\]/\\\\\\-—−―·•*_~:+'\\uFE0F\\u20E3]|,(?!\\s))";
const NO_WORD = `[^\\p{L}\\p{N}${BLANK}]{1,4}`;
/** Seven digits or more with signs between them, or "212, 555, 0100". */
const PHONE = new RegExp(
  [
    `(?:\\+\\s?)?\\(?\\p{Nd}(?:${BETWEEN}{0,3}\\p{Nd}){6,}`,
    `\\(?\\p{Nd}{3}${NO_WORD}\\p{Nd}{3}${NO_WORD}\\p{Nd}{4}(?!\\p{Nd})`,
  ].join('|'),
  'gu',
);
const SPOKEN_DIGIT = `(?:\\p{Nd}|(?<!\\p{L})${oneOf(contactWords.digitWords)}(?!\\p{L}))`;
/** "five five five, zero one two three" */
const SPOKEN = new RegExp(`${SPOKEN_DIGIT}(?:[\\s,.()/—-]{0,3}${SPOKEN_DIGIT}){6,}`, 'gu');
const NO_LETTER = '(?<![\\p{L}\\d])';
const SIGN = '[-\u2010-\u2013. ]';
const JOIN = '[-\u2010-\u2013.]';
const TOLL_FREE = '8(?:00|33|44|55|66|77|88)';
/** "1-800-FLOWERS", "212-555-HELP". Read in the line as given: the capitals make the number. */
const LETTERS = new RegExp(
  [
    `${NO_LETTER}(?:\\+?1${SIGN}{1,2})?\\(?(?:${TOLL_FREE}\\)?${SIGN}{1,2}|\\d{3}\\)?${JOIN}|\\d{3}\\) )(?=(?:\\d|${SIGN}){0,8}[A-Z])[A-Z\\d](?:${SIGN}?[A-Z\\d]){6,}(?![\\p{L}\\d])`,
    `${NO_LETTER}\\+?1${SIGN}${TOLL_FREE}${JOIN}[\\p{L}\\d](?:${JOIN}?[\\p{L}\\d]){6,}`,
    // "1800flowers"; "800FLOWERS" and "1800-FLOWERS" in capitals only: "1855-victorian" is a year.
    `${NO_LETTER}\\+?1${JOIN}?\\(?${TOLL_FREE}\\)?\\p{L}{7,}`,
    `${NO_LETTER}(?:\\+?1${SIGN}?)?\\(?${TOLL_FREE}\\)?${JOIN}?[A-Z](?:${JOIN}?[A-Z]){6,}(?![\\p{L}\\d])`,
  ].join('|'),
  'gu',
);

/** In order; a place inside another one, or a second one at the same start, is left out. */
function inOrder(places: readonly Place[]): Place[] {
  const sorted = [...places].sort((a, b) => a.from - b.from || b.to - a.to);
  let last = 0;
  return sorted.filter(({ to }) => {
    if (to <= last) return false;
    last = to;
    return true;
  });
}

export function phoneNumbers(text: string, folded: FoldedLine): Place[] {
  const rest = folded.text.replace(NOT_PHONE, (part) => BLANK.repeat(part.length));
  const places = [PHONE, SPOKEN].flatMap((pattern) =>
    Array.from(rest.matchAll(pattern), ({ 0: found, index }) => ({ found, index }))
      .filter(({ found }) => pattern === PHONE || /\p{L}/u.test(found))
      .map(({ found, index }) => placeIn(folded, index, index + found.length)),
  );
  const letters = Array.from(text.matchAll(LETTERS), ({ 0: found, index }) => ({
    from: index,
    to: index + found.length,
  }));
  return inOrder([...places, ...letters]);
}

// Web and email addresses

const { domains, commonDomains, dotWords, dotcomWords, notDomainEndings, notDomains } =
  contactWords;
/** "https://", "www". */
const PREFIX = new RegExp(`\\p{L}://|${START}(?:https?|www\\d?)${BORDER}`, 'u');
/** All words, so that the search is linear; those with a full stop inside may be a domain. */
const HOST = /[\p{L}\p{N}\p{M}_-]+(?:[.。][\p{L}\p{N}\p{M}_-]+)*/gu;
/** Written so that it does not look like one: "example . com", "example dot com", "example,com". */
const DISGUISED = new RegExp(
  [
    `(?:\\s[.。]\\s?|\\s?[([{<]\\s?[.。]\\s?[)\\]}>]\\s?)${oneOf(domains)}${BORDER}`,
    `(?:[.。]\\s|,|\\s?[·•∙‧]\\s?)${oneOf(commonDomains)}${BORDER}`,
    `[\\s([{<_-]{1,3}${oneOf(dotWords)}[\\s)\\]}>_-]{1,3}${oneOf(commonDomains)}${BORDER}`,
    `\\s${oneOf(dotcomWords)}${BORDER}`,
  ]
    .map((pattern) => `(?<=[\\p{L}\\p{N}\\p{M}])${pattern}`)
    .join('|'),
  'gu',
);
/** The longest domain name. */
const LONGEST = 253;

/**
 * A name, a full stop and two letters or more, with no list of the domains there are: "roofs.Call us"
 * is refused too, and wrong anyway. "Node.js", "EE.UU." and "p.ej." are none.
 */
function isDomain(host: string): boolean {
  if (notDomains.includes(host)) return false;
  // Any part behind the first: in "example.com.y" the sentence goes on without a space.
  const [, ...labels] = host.split(/[.。]/u);
  return labels.some((label) => {
    const ending = /^\p{L}[\p{L}\p{M}\p{N}]+(?![^_-])|^xn--/u.exec(label)?.[0];
    return ending !== undefined && !notDomainEndings.includes(ending);
  });
}

export function webAddresses(text: string, folded: FoldedLine): Place[] {
  const line = folded.text;
  const places: Place[] = [];
  for (const { 0: part, index } of line.matchAll(/\S+/gu)) {
    const isAddress =
      PREFIX.test(part) || Array.from(part.matchAll(HOST), ([host]) => host).some(isDomain);
    if (!isAddress) continue;
    // The signs of the sentence around it do not belong to it.
    let start = 0;
    let end = part.length;
    while (start < end && /[\p{P}\p{S}]/u.test(part[start] as string)) start++;
    while (end > start && /[^\P{P}/]/u.test(part[end - 1] as string)) end--;
    places.push(placeIn(folded, index + start, index + end));
  }
  const isFound = placesInside(places);
  for (const { 0: found, index } of line.matchAll(DISGUISED)) {
    // "Gross pay. Net pay": a sentence begins with a capital.
    const ending = placeIn(folded, index + found.lastIndexOf('net'), index + found.length);
    if (/^[.。]\snet$/u.test(found) && text.slice(ending.from, ending.to) === 'Net') continue;
    let start = index;
    while (start > 0 && index - start < LONGEST && line[start - 1] !== ' ') start--;
    const place = placeIn(folded, start, index + found.length);
    if (!isFound(place)) places.push(place);
  }
  return inOrder(places);
}
