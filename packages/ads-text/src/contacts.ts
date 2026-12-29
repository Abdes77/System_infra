// Phone numbers and web addresses in a line (Q41.307): both have fields of their own in an ad. The
// checks refuse in doubt, so what looks like one is one. No proven claim, brand or name lifts them.
// Every pattern looks a bounded way back and ahead, so the work is linear.
import contactWords from './data/contacts.json' with { type: 'json' };
import figureWords from './data/figures.json' with { type: 'json' };
import {
  type FoldedLine,
  IS_DIGIT,
  IS_WORD,
  oneOf,
  type Place,
  placeIn,
  placesInside,
  placesOf,
} from './match.ts';

/** In a loop over a long line a constant of this file is quicker than an imported one. */
const [WORD_KIND, DIGIT_KIND] = [IS_WORD, IS_DIGIT];

const BORDER = '(?![\\p{L}\\p{N}\\p{M}])';
const START = '(?<![\\p{L}\\p{N}\\p{M}])';

// Phone numbers

/** Stands for a character of a number that is no phone number. */
const BLANK = '¤';
const DOCUMENT = `${START}${oneOf(contactWords.documents)}\\.?(?:\\s${oneOf(contactWords.documentNumbers)}\\.?)?`;
const HOUR = '(?:[01]?\\d|2[0-4])[.:][0-5]\\d';
const YEAR = '(?:19|20)\\d\\d';
/**
 * Amounts, percentages, times, dates and the numbers of licences. More digits than `inAmount` are a
 * phone number behind a sign: "$2125550100". A name has no such amount, but may hide "$5550100".
 */
const notPhone = (inAmount: number) =>
  new RegExp(
    [
      `\\p{Sc}\\s?(?:\\d{1,3}(?:,\\d{3})+|\\d{1,${inAmount}})(?:\\.\\d{1,2})?(?!\\d|[-.,]\\d)`,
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
const NOT_PHONE = notPhone(7);
const NOT_PHONE_IN_NAME = notPhone(6);
/** The last two are the signs of a digit on a key: "5️⃣". */
const BETWEEN = "(?:[\\s.()\\[\\]/\\\\\\-—−―·•*_~:+'\\uFE0F\\u20E3]|,(?!\\s))";
const NO_WORD = `[^\\p{L}\\p{N}${BLANK}]{1,4}`;
/** "212x555x0142", "212 and 555 and 0142": three, three and four digits, whatever stands between. */
const ANY = `[^\\p{N}${BLANK}]{1,7}`;
/** Seven digits or more with signs between them, "212, 555, 0100", or "212x555x0142". */
const PHONE = new RegExp(
  [
    `(?:\\+\\s?)?\\(?\\p{Nd}(?:${BETWEEN}{0,3}\\p{Nd}){6,}`,
    `\\(?\\p{Nd}{3}${NO_WORD}\\p{Nd}{3}${NO_WORD}\\p{Nd}{4}(?!\\p{Nd})`,
    `(?<!\\p{N})\\p{Nd}{3}${ANY}\\p{Nd}{3}${ANY}\\p{Nd}{4}(?!\\p{N})`,
  ].join('|'),
  'gu',
);
const SPOKEN_DIGIT = `(?:\\p{Nd}|(?<!\\p{L})${oneOf([...contactWords.digitWords, ...contactWords.tensWords])}(?!\\p{L}))`;
/** "five five five, zero one two three", "five fifty-five, oh one forty-two" */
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
    // "800-flowers": seven letters are a number, "800-thread" is none.
    `${NO_LETTER}\\(?${TOLL_FREE}\\)?${JOIN}\\p{L}{7}(?![\\p{L}\\d])`,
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

/** Every character of `BETWEEN`. */
const JOINS_DIGITS = new Set(".()[]/\\-—−―·•*_~:+'\uFE0F\u20E3,");
/** Whether a unit is a half of a pair. */
const isHalf = (unit: number): boolean => (unit & 0xf800) === 0xd800;
/**
 * Whether `PHONE` can find something: seven digits with only such signs between them, or three digits
 * side by side. It is quicker than the pattern, which stops at every digit.
 *
 * Only a digit of one unit counts. NFKC leaves few that are pairs, and those are not digits here,
 * though `kinds` marks both halves of a pair: to count them would find phone numbers that were not
 * found before, which is a change of the rules.
 */
function mayHavePhone({ text, kinds }: FoldedLine): boolean {
  if ((kinds.all & DIGIT_KIND) === 0) return false;
  let digits = 0;
  let together = 0;
  let gap = 0;
  for (let at = 0; at < text.length; at++) {
    if (((kinds.at[at] as number) & DIGIT_KIND) !== 0 && !isHalf(text.charCodeAt(at))) {
      digits += 1;
      together = gap === 0 ? together + 1 : 1;
      gap = 0;
      if (digits === 7 || together === 3) return true;
    } else {
      gap += 1;
      if (digits === 0) continue;
      if (gap > 3 || !(text[at] === ' ' || JOINS_DIGITS.has(text[at] as string))) digits = 0;
    }
  }
  return false;
}
/** What the other patterns need at least; most lines have none of it. */
const DIGIT_WORD = new RegExp(
  `(?<!\\p{L})${oneOf([...contactWords.digitWords, ...contactWords.tensWords])}(?!\\p{L})`,
  'u',
);
const THREE_DIGITS = /\d{3}/;
const LETTER = /\p{L}/u;

export function phoneNumbers(text: string, folded: FoldedLine, isName: boolean): Place[] {
  const hasDigits = mayHavePhone(folded);
  const hasWords = DIGIT_WORD.test(folded.text);
  const rest =
    hasDigits || hasWords
      ? folded.text.replace(isName ? NOT_PHONE_IN_NAME : NOT_PHONE, (part) =>
          BLANK.repeat(part.length),
        )
      : '';
  const places = [
    ...(hasDigits ? placesOf(rest, PHONE) : []),
    ...(hasWords ? placesOf(rest, SPOKEN) : []).filter(({ from, to }) =>
      LETTER.test(rest.slice(from, to)),
    ),
  ].map(({ from, to }) => placeIn(folded, from, to));
  const letters = THREE_DIGITS.test(text) ? placesOf(text, LETTERS) : [];
  return inOrder([...places, ...letters]);
}

// Web and email addresses

const { domains, commonDomains, spokenDomains, dotWords, pointWords, dotcomWords, shorteners } =
  contactWords;
const NOT_DOMAIN_ENDINGS = new Set(contactWords.notDomainEndings);
const NOT_DOMAINS = new Set(contactWords.notDomains);
/** "https://", "www", "hxxp", and "wwwexample". */
const PREFIX = new RegExp(`\\p{L}://|${START}(?:h(?:tt|xx)ps?${BORDER}|www)`, 'u');
/** All words, so that the search is linear; those with a full stop inside may be a domain. */
const HOST = /[\p{L}\p{N}\p{M}_-]+(?:[.。][\p{L}\p{N}\p{M}_-]+)*/gu;
/** "@example", "info@example": a name on some platform, or the address of a mailbox. */
const HANDLE = /@(?=[\p{L}_])|(?<=[\p{L}\p{N}])@/u;
/** "example..com": with two full stops only an ending that is one of a domain. */
const DOTTED = new RegExp(`[\\p{L}\\p{N}][.。]{2,4}${oneOf(domains)}${BORDER}`, 'u');
/** "exampledotcom". */
const GLUED = new RegExp(`[\\p{L}\\p{N}]${oneOf(dotcomWords)}${BORDER}`, 'u');
const DOT = oneOf(dotWords);
const BRACKETED = `[([{<]\\s?(?:[.。]|${oneOf([...dotWords, ...pointWords])})\\s?[)\\]}>]`;
/**
 * What makes an address of the word behind it, written so that it does not look like one:
 * "example . com", "example dot com", "example,com". Each is looked for before its words only.
 */
const DISGUISES: { words: ReadonlySet<string>; before: RegExp }[] = [
  { words: domains, before: `(?:\\s[.。]\\s?|\\s?${BRACKETED}\\s?)` },
  { words: commonDomains, before: `(?:[.。]\\s|,|\\s?[·•∙‧]\\s?)` },
  // "Polka dot shop" sells dresses.
  { words: spokenDomains, before: `(?<!polka)[\\s([{<_-]{1,3}${DOT}[\\s)\\]}>_-]{1,3}` },
  // "com" is no word of either language: "example com", "example:com".
  { words: ['com'], before: `(?:[\\s_-]${oneOf(pointWords)}[\\s_-]|[^\\p{L}\\p{N}\\p{M}'.]{1,3})` },
  { words: dotcomWords, before: '\\s' },
].map(({ words, before }) => ({
  words: new Set(words),
  before: new RegExp(`(?<=[\\p{L}\\p{N}\\p{M}])${before}$`, 'u'),
}));
const ENDINGS = new Set(DISGUISES.flatMap(({ words }) => [...words]));
const LONGEST_ENDING = Math.max(...[...ENDINGS].map((word) => word.length));
/** The most characters of a disguise, and one of the word before it. */
const BEFORE = 16;
/** What is an address without the word before it: "bit ly", "w w w", "example.c o m". */
const APART = '[\\s.\\-_*·/]{1,2}';
const BARE = new RegExp(
  `${START}(?:${oneOf(shorteners)}|${['www', 'com', 'http'].map((word) => [...word].join(APART)).join('|')})${BORDER}`,
  'gu',
);
const LABEL = /^\p{L}[\p{L}\p{M}\p{N}]+(?![^_-])|^xn--/u;
/** The longest domain name. */
const LONGEST = 253;

/**
 * A name, a full stop and two letters or more, with no list of the domains there are: "roofs.Call us"
 * is refused too, and wrong anyway. "Node.js", "EE.UU." and "p.ej." are none.
 */
function isDomain(host: string): boolean {
  if (NOT_DOMAINS.has(host)) return false;
  // Any part behind the first: in "example.com.y" the sentence goes on without a space.
  const [, ...labels] = host.split(/[.。]/u);
  return labels.some((label) => {
    const ending = LABEL.exec(label)?.[0];
    return ending !== undefined && !NOT_DOMAIN_ENDINGS.has(ending);
  });
}

/** The signs of the sentence around an address do not belong to it. */
const SIGN_BEFORE = /[\p{P}\p{S}]/u;
const SIGN_AFTER = /[^\P{P}/]/u;

/** Where the disguise before a word begins, or -1. */
function disguiseBefore(line: string, word: string, at: number): number {
  const before = line.slice(Math.max(0, at - BEFORE), at);
  for (const { words, before: pattern } of DISGUISES) {
    const found = words.has(word) ? pattern.exec(before) : null;
    if (found !== null) return at - found[0].length;
  }
  return -1;
}

export function webAddresses(text: string, folded: FoldedLine): Place[] {
  const { text: line, wordBefore, wordAfter, kinds } = folded;
  const places: Place[] = [];
  // Most lines have none of these, and need no look at their parts.
  const isAddress = [
    /:\/\/|www|h(?:tt|xx)p/.test(line) && ((part: string) => PREFIX.test(part)),
    line.includes('@') && ((part: string) => HANDLE.test(part)),
    dotcomWords.some((word) => line.includes(word)) && ((part: string) => GLUED.test(part)),
    /[.。]{2}/.test(line) && ((part: string) => DOTTED.test(part)),
    /[.。]/.test(line) &&
      ((part: string) =>
        /[.。]/.test(part) &&
        placesOf(part, HOST).some(({ from, to }) => isDomain(part.slice(from, to)))),
  ].filter((test) => test !== false);
  for (const { from: index, to } of isAddress.length === 0 ? [] : placesOf(line, /\S+/g)) {
    const part = line.slice(index, to);
    if (!isAddress.some((test) => test(part))) continue;
    let start = 0;
    let end = part.length;
    while (start < end && SIGN_BEFORE.test(part[start] as string)) start++;
    while (end > start && SIGN_AFTER.test(part[end - 1] as string)) end--;
    places.push(placeIn(folded, index + start, index + end));
  }
  const isFound = placesInside(places);
  for (let end = 1; end <= line.length; end++) {
    if (wordBefore[end] !== 1 || wordAfter[end] === 1) continue;
    let wordStart = end - 1;
    while (
      ((kinds.at[wordStart - 1] ?? 0) & WORD_KIND) !== 0 &&
      end - wordStart <= LONGEST_ENDING
    ) {
      wordStart -= 1;
    }
    if (end - wordStart > LONGEST_ENDING) continue;
    const word = line.slice(wordStart, end);
    if (!ENDINGS.has(word)) continue;
    const from = disguiseBefore(line, word, wordStart);
    if (from < 0) continue;
    // "Gross pay. Net pay": a sentence begins with a capital.
    const ending = placeIn(folded, wordStart, end);
    const isSentence = word === 'net' && /^[.。]\s$/.test(line.slice(from, wordStart));
    if (isSentence && text.slice(ending.from, ending.to) === 'Net') continue;
    let start = from;
    while (start > 0 && from - start < LONGEST && line[start - 1] !== ' ') start--;
    const place = placeIn(folded, start, end);
    if (!isFound(place)) places.push(place);
  }
  for (const { from, to } of placesOf(line, BARE)) {
    const place = placeIn(folded, from, to);
    if (!isFound(place)) places.push(place);
  }
  return inOrder(places);
}
