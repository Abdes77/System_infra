// What a fact says of a person that the business does not need: such a fact is never stored
// (Q45.1110, docs/design/part-45.md section 6). Name and role as the business's own website shows
// them stay, and so does what a clinic, a church, a lawyer or a trade says of its work.
//
// The rule runs after the model, on what the model proposed: the prompt can only ask for it.
// Four reasons, looked for in this order in title, content and quote:
// - `personal_number`, in every category: a personal number of Sweden, Denmark, Norway or Finland
//   (`personal-number.ts` proves it; this file only cuts it out of the text), a Swedish VAT number
//   that holds one, and a United States social security number, by its form next to its label.
//   A Danish number has no check digit to prove, and a bare ten digits can be a telephone number
//   (Swedish ones start with 0): such a number counts with its label or in the writing of a
//   personal number, with the date apart from the last four.
// - `team_elsewhere`: a fact of category `team` from a page that is not the business's own.
// - `private_details`: a mail address that is no role, a telephone number, or a street with its
//   postal code.
// - `sensitive`: a word of the lists below in a sentence that names a person, unless the sentence
//   says it of the work ("Dr Berg treats diabetes") or of others ("helps people with dementia").
// The last two count in every category, because the model chooses the category (TWS11-S07b-9). A
// fact of the team is about people; in any other one `person-names.ts` says whether it names one,
// so the business's own telephone number, address and work stay.
//
// Bounds: no loop reads the text more than once a pattern, every repeat in a pattern is bounded.
import type { ExtractedFact, VerifiedFacts } from '../extract.ts';
import { ROLES } from './details.ts';
import { clean } from './details-text.ts';
import { isCommonWord, type Person, peopleIn } from './person-names.ts';
import { personalNumber, personalVatNumber } from './personal-number.ts';

export type PersonalReason = 'personal_number' | 'team_elsewhere' | 'private_details' | 'sensitive';

const LINE_END = '\ue000';
/** One text on which the patterns run: blanks, dashes, digits and marks in one writing, line by line. */
function plain(text: string): string {
  // Most of an English text is in this writing already.
  if (!/[^\n\x20-\x7e]| {2}| \n|\n /.test(text)) return text.replace(/\n(?=[a-z])/g, ' ');
  // `clean` is for one line; a mark for the line end lets it read all lines at once.
  return (
    clean(text.normalize('NFKC').replace(/\n/g, LINE_END))
      .replace(/ ?\ue000 ?/g, '\n')
      // The one capital whose small form is longer: a place in the text is the same in both.
      .replaceAll('\u0130', 'I')
      .replace(/[\p{Pd}\u2212]/gu, '-')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\n(?=\p{Ll})/gu, ' ')
  );
}

/**
 * Calls `test` with each match until one is true. `matchAll` would copy the pattern at every call;
 * these patterns are long, and one that runs before it is compiled takes about five times as long.
 */
function some(pattern: RegExp, text: string, test: (match: RegExpExecArray) => boolean): boolean {
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    if (test(match)) return true;
    if (match[0] === '') pattern.lastIndex += 1;
  }
  return false;
}

/** The parts of a pattern between the `|` that stand in no group. */
function alternatives(source: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of source) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === '|' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts;
}

/** The first two letters a word of a list can have; a look-behind before it is no part of it. */
function starts(word: string): string[] {
  const rest = word.replace(/^\(\?<[!=](?:[^()]|\([^()]*\))*\)/, '');
  const group = /^\(\?:((?:[^()]|\([^()]*\))*)\)(\??)/.exec(rest);
  if (group === null) return [rest.slice(0, 2)];
  const behind = rest.slice(group[0].length);
  const own = alternatives(group[1] ?? '').map((form) => (form + behind).slice(0, 2));
  return group[2] === '?' ? [...own, ...starts(behind)] : own;
}

/** The patterns of a list of words, by the first two letters of the words. */
type Words = ReadonlyMap<number, RegExp>;
const startAt = (text: string, at: number): number =>
  text.charCodeAt(at) * 65_536 + text.charCodeAt(at + 1);

/** Any of these words, and no longer word around it, for a text in small letters. */
function whole(lists: readonly string[], beside = '\\p{L}\\p{N}'): Words {
  const groups = new Map<number, string[]>();
  for (const word of alternatives(lists.join('|'))) {
    for (const start of new Set(starts(word).map((two) => startAt(two, 0)))) {
      groups.set(start, [...(groups.get(start) ?? []), word]);
    }
  }
  const pattern = (words: string[]) =>
    new RegExp(`(?<![${beside}])(?:${words.join('|')})(?![${beside}])`, 'uy');
  return new Map([...groups].map(([start, words]) => [start, pattern(words)]));
}

/**
 * `some` for a list of words. A list is long, and as one pattern it is tried word by word at every
 * place; here a word starts at few places, and only the words with its two letters are tried.
 */
function someWord(words: Words, text: string, test: (match: RegExpExecArray) => boolean): boolean {
  let inside = false;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    // No word starts within a word, or with a digit or a sign.
    const pattern = inside || code < 65 ? undefined : words.get(startAt(text, at));
    inside = code >= 97 && code <= 122;
    if (pattern === undefined) continue;
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match === null) continue;
    if (test(match)) return true;
    at += match[0].length - 1;
    inside = true;
  }
  return false;
}

/** Every match, in the order of the text. */
function all(pattern: RegExp | Words, text: string): RegExpExecArray[] {
  const found: RegExpExecArray[] = [];
  const add = (match: RegExpExecArray) => found.push(match) < 0;
  if (pattern instanceof RegExp) some(pattern, text, add);
  else someWord(pattern, text, add);
  return found;
}

// ---------------------------------------------------------------------------------------------
// Personal numbers

const PHONE_WORD =
  'telefonnummer|telefon|telephone|tel|tfn|phone|växel|mobilnummer|mobile|mobil|cell|call|ring|sms|whatsapp|fax|رقم الهاتف|الهاتف|هاتف|الجوال|جوال';
const PHONE_WORDS = whole([PHONE_WORD], '\\p{L}');
const AFTER_PHONE_WORD = new RegExp(`(?<!\\p{L})(?:${PHONE_WORD})(?!\\p{L})[^\\d\\n]*$`, 'u');

const NUMBER_LABEL =
  'personnummer|personnumret|personnr|pers\\.? ?nr|personal (?:identity |identification |id )?(?:number|no)|civic (?:registration )?number|samordningsnummer|co-?ordination number|cpr|fødselsnummer|fødselsnr|födelsenummer|d-nummer|henkilötunnus|hetu';
const US_LABEL = 'ssn|ss ?#|social security';
const IS_US = /^s(?:s|oc)/;
const afterPhoneWord = (text: string, at: number) =>
  AFTER_PHONE_WORD.test(text.slice(Math.max(0, at - 24), at));

/**
 * The writings of a number, each in a group of its own, in one pattern: the text is read once, in
 * small letters. The third and fourth digit of every date are its month.
 * 1 `yymmdd-nnnn` and `ddmmyy nnnn`, the date apart from the last four;
 * 2 `yy-mm-dd-nnnn` and `dd mm yy nnnn`, the date with one kind of separator (group 3);
 * 4 `yyyymmddnnnn` with any separators;
 * 5 the Swedish VAT number of a sole trader, without its prefix;
 * 6 ten digits; ten that start with 0 are far more often a Swedish telephone number, but behind
 *   "pnr" (no label for the others: in Denmark a "P-nr." is the number of a place of work);
 * 7 Norway; 8 Finland.
 */
const WRITINGS = new RegExp(
  `(?<![\\d+])(?=\\d\\d)(?:${[
    String.raw`(\d\d(?:0[1-9]|1[0-2])\d\d(?: ?[-+] ?|[ \n./])\d{4})(?!\d)`,
    String.raw`(\d\d([-./ ])(?:0[1-9]|1[0-2])\3\d\d(?: ?[-+] ?|[ \n./])\d{4})(?!\d)`,
    String.raw`((?:18|19|20) ?\d\d[-./ ]?(?:0[1-9]|1[0-2])[-./ ]?\d\d(?: ?[-+] ?|[ \n./])?\d{4})(?!\d)`,
    String.raw`(\d\d(?:0[1-9]|1[0-2])\d\d[- ]?\d{4}[- ]?01)(?!\d)`,
    String.raw`((?:[1-9]|(?<=(?<!\p{L})pnr[.: ]{0,3})0)\d(?:0[1-9]|1[0-2])\d{6})(?!\d)`,
    String.raw`(\d\d[-./ ]?(?:0[1-9]|1[0-2])[-./ ]?\d\d(?: ?- ?| )?\d{3} ?\d\d)(?!\d)`,
    String.raw`(?<!\p{L})(\d\d[. ]?(?:0[1-9]|1[0-2])[. ]?\d\d(?: ?[-+] ?|[a-fu-y])\d{3}[0-9a-y])(?![\p{L}\d])`,
  ].join('|')})`,
  'gu',
);

/** Behind one of these stands a number of goods or papers; no check digit tells it from a Danish one. */
const OF_GOODS =
  /(?<!\p{L})(?:art|artikel|article|part|item|model|modell|product|produkt|vare|order|ordre|ref|sku|faktura|invoice|batch|lot|serial|serie|permit|licen[cs]e|ärende|aut)\.?[- ]?(?:nr|no|number|nummer)?[.:]? ?$/u;

/** A Danish number starts with its day: one look at it spares most of the proofs. */
const danish = (number: string): boolean =>
  Number(number.replaceAll('-', '').slice(0, 2)) <= 31 && personalNumber(number, 'DK');

/** "24.12.26 1000" and "241226 1000-1400" are a day with a time, not a number. */
function dayAndTime(number: string, rest: string): boolean {
  return (
    /[ \n./](?:[01]\d|2[0-4])[0-5]\d$/.test(number) &&
    (/^(?:\d\d)?\d\d[-./]\d\d[-./]\d\d[ \n./]/.test(number) || /^ ?- ?\d{4}(?!\d)/.test(rest))
  );
}

function holdsWrittenNumber(text: string): boolean {
  return some(WRITINGS, text, (match) => {
    const [number, compact, parts, , century, vat, ten, norwegian] = match;
    const at = match.index;
    // The next look starts behind this group of digits, not behind the whole match.
    WRITINGS.lastIndex = at + 1;
    if (compact ?? parts ?? century) {
      // Without a check digit only the writing with a dash or a blank counts.
      const isDanish = () =>
        !century &&
        /[-+ ]\d{4}$/.test(number) &&
        danish(number) &&
        !OF_GOODS.test(text.slice(Math.max(0, at - 24), at));
      const right = personalNumber(number, 'SE') || isDanish();
      return right && !dayAndTime(number, text.slice(at + number.length, at + number.length + 12));
    }
    if (vat) return personalVatNumber(`SE${number}`);
    if (ten) return personalNumber(number, 'SE') && !afterPhoneWord(text, at);
    if (norwegian) {
      // Eleven digits in one can be a telephone number too.
      return personalNumber(number, 'NO') && !(number.length === 11 && afterPhoneWord(text, at));
    }
    return personalNumber(number, 'FI');
  });
}

const LABEL = whole([US_LABEL, NUMBER_LABEL], '\\p{L}');
const US_AFTER = /\d{3}([-. ]?)\d\d\1\d{4}(?!\d)/y;
const US_BEFORE = /(?<![\d+])\d{3}([-. ]?)\d\d\1\d{4}$/;

const isDigit = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at);
  return code >= 48 && code <= 57;
};

/**
 * Calls `test` with each match and the first digit behind it on its line. The place of the digit
 * only moves on, so the text between is read once, however many words stand before one number.
 */
function someBeforeDigit(
  words: Words,
  text: string,
  test: (match: RegExpExecArray, end: number, digit: number) => boolean,
): boolean {
  let digit = 0;
  return someWord(words, text, (match) => {
    const end = match.index + match[0].length;
    if (digit < end) digit = end;
    while (digit < text.length && !isDigit(text, digit) && text[digit] !== '\n') digit += 1;
    return test(match, end, digit);
  });
}

/**
 * Is there a personal number in any writing from the digit at `start` on, or back from it? Ten to
 * twelve digits with up to three signs between two of them, and no further digit beside them.
 */
function numberAt(text: string, start: number, step: 1 | -1): boolean {
  let digits = 0;
  let signs = 0;
  for (let at = start; signs <= 3 && digits < 12; at += step) {
    if (isDigit(text, at)) {
      digits += 1;
      signs = 0;
      const ends = digits >= 10 && !isDigit(text, at + step);
      if (ends && !(step < 0 && text[at - 1] === '+')) {
        const number = step > 0 ? text.slice(start, at + 1) : text.slice(at, start + 1);
        if (isLabelled(number, digits)) return true;
      }
    } else if (' +-./'.includes(text[at] ?? 'x')) signs += 1;
    else return false;
  }
  return false;
}

function isLabelled(written: string, digits: number): boolean {
  // "CPR course 24.12.26 08.00-17.00": the last four are never written as a time.
  if (/\d\d\.\d\d$/.test(written)) return false;
  const number = written.replace(/[ ./]/g, '');
  if (digits === 11) return personalNumber(number, 'NO');
  if (personalNumber(number, 'SE')) return true;
  // "CPR training 210-310-5555": three, three and four digits are an American telephone number.
  return digits === 10 && !/^\d{3}([-. ])\d{3}\1\d{4}$/.test(written) && danish(number);
}

/** Is a number next to its label one of a person, also when more digits stand beside it? */
function holdsLabelledNumber(text: string): boolean {
  // Several labels before one number: the number is proved once.
  let proved = -1;
  let right = false;
  return someBeforeDigit(LABEL, text, ({ 0: label, index }, end, digit) => {
    const us = IS_US.test(label);
    let before = text[index - 1] === '(' ? index - 2 : index - 1;
    for (let signs = 0; signs < 3 && ' ,:-'.includes(text[before] ?? 'x'); signs += 1) before -= 1;
    if (isDigit(text, before)) {
      const found = us
        ? US_BEFORE.test(text.slice(Math.max(0, before - 11), before + 1))
        : numberAt(text, before, -1);
      if (found) return true;
    }
    if (digit - end > 40 || !isDigit(text, digit) || text[digit - 1] === '+') return false;
    if (us) {
      US_AFTER.lastIndex = digit;
      return US_AFTER.test(text);
    }
    if (proved !== digit) right = numberAt(text, digit, 1);
    proved = digit;
    // "CPR training, call ...": the telephone word is the nearer one.
    return right && !AFTER_PHONE_WORD.test(text.slice(end, digit));
  });
}

/** A number that goes on in the next line behind or before its dash, or behind "Personnummer:". */
const LINE_IN_NUMBER = /(?<=:|\d ?[-+])\n(?=\d)|(?<=\d)\n(?=[-+] ?\d)/g;

/** Both read the text in small letters. */
function holdsPersonalNumber(small: string): boolean {
  if (!/\d/.test(small)) return false;
  const text = small.includes('\n') ? small.replace(LINE_IN_NUMBER, ' ') : small;
  return holdsWrittenNumber(text) || holdsLabelledNumber(text);
}

// ---------------------------------------------------------------------------------------------
// Private details

/** Read from the `@` on, which is rare: the domain, then the name before it. */
const MAIL =
  /(?=@((?:[\p{L}\p{N}-]{1,63}\.){1,8}\p{L}{2}))(?<=(?<![\p{L}\p{N}._%+'-])([\p{L}\p{N}_%+'][\p{L}\p{N}._%+'-]{0,63}))@/gu;
/** "anna (at) example.com", written so that a program does not see it. */
const AT_SIGN = / ?[([] ?(?:at|snabel-?a|a) ?[)\]] ?/gi;
const DOT_SIGN = / ?[([] ?(?:dot|punkt) ?[)\]] ?/gi;
/** Roles beside those of `details.ts`, which reads the business's own mail address. */
const MORE_ROLES =
  /^(?:cont[a]ct|careers?|jobs?|jobb|karri[aä]r|press|media|marketing|hr|accounts?|billing|invoices?|quotes?|estimates?|dispatch|help|clinic|klinik|studio|salon|salong|restaurant|restaurang|boka|butiken|verkstad|workshop|privacy|legal|staff|personal)$/;

function isRoleMail(local: string, domain: string): boolean {
  const name = local.toLowerCase();
  // "info.lund@": the first word is the role.
  const first = name.split(/[._+-]/)[0] ?? '';
  return (
    ROLES.has(first) ||
    MORE_ROLES.test(first) ||
    // "summit@summit.example": the business itself.
    domain.toLowerCase().split('.').includes(name)
  );
}

/** Telephone numbers by their form, in one pattern: the text is read once. */
const PHONE = new RegExp(
  `(?=[+(\\d])(?:${[
    // "+46 8 465 004 00", "0046 8 ...".
    String.raw`(?=\+|00)(?<![\p{L}\d])(?:\+|00)[1-9](?:[ ()./-]{0,3}\d){7,13}(?!\d)`,
    // "08-465 004 00", "(020) 7946 0000", "0701740605".
    String.raw`(?=\(?0[1-9])(?<![\p{L}\d+])(?<!\d[.,:-])\(?0[1-9](?:[ ()./-]{0,3}\d){5,10}(?!\d)`,
    // "(303) 555-0100", "1-800-555-0100".
    String.raw`(?=1[-. ]|\(?[2-9]\d\d)(?<![\p{L}\d+-])(?:1[-. ])?\(?[2-9]\d\d\)?[-. ][2-9]\d\d[-. ]\d{4}(?!\d)`,
    // "12 34 56 78" (Denmark) and "912 34 567" (Norway).
    String.raw`(?=\d\d)(?<!\d[ .,-]?)(?:\d\d \d\d \d\d \d\d|\d{3} \d\d \d{3})(?![ .,-]?\d)`,
  ].join('|')})`,
  'gu',
);
/** Six digits and more, at most 20 characters behind a telephone word. */
const PHONE_AFTER_WORD = /\d(?:[ ()./-]{0,2}\d){5,13}(?!\d)/y;
/** Opening hours, dates, months and years that have the form of a number. */
const HOURS_OR_DATE =
  /^(?:[0-2]\d\.?[0-5]\d ?- ?[0-2]\d\.?[0-5]\d(?!\d)|\d\d([./-])\d\d\1(?:(?:19|20)\d\d(?!\d)|\d\d ?- ?\d\d[./-])|\d\d[./-](?:19|20)\d\d(?!\d)|(?:19|20)\d\d ?- ?(?:19|20)\d\d(?!\d))/;
/** A bare number behind one of these is a licence or a register number. */
const LICENCE = /(?:licen[cs]e|licens|certifi\p{L}+|permit|tillstånd|org|reg)[^\d\n]{1,16}$/u;

function holdsPhone(text: string, small: string): boolean {
  if (!/\d(?:\D*\d){5}/.test(text)) return false;
  const isPhone = (phone: string, at: number) =>
    !HOURS_OR_DATE.test(phone) &&
    !(/^\d+$/.test(phone) && LICENCE.test(small.slice(Math.max(0, at - 40), at)));
  return (
    some(PHONE, text, ({ 0: phone, index }) => {
      // "08.00-17.00 070-...": the number may begin right behind the hours.
      const hours = HOURS_OR_DATE.exec(phone);
      if (hours !== null) PHONE.lastIndex = index + hours[0].length;
      return isPhone(phone, index);
    }) ||
    someBeforeDigit(PHONE_WORDS, small, (_, end, digit) => {
      if (digit - end > 20) return false;
      PHONE_AFTER_WORD.lastIndex = digit;
      const phone = PHONE_AFTER_WORD.exec(small)?.[0];
      return phone !== undefined && isPhone(phone, digit);
    })
  );
}

/** "Storgatan 5", "Norra vägen 12", in small letters: the number of the house, behind the street. */
const HOUSE_BEHIND =
  /(?=\d)(?<=(?<!\p{L})(\p{L}{0,40}(?:gatan|gata|vägen|väg|gränden|gränd|torget|torg|allén|allé|stigen|backen|platsen|plats|vej|gade|veien|vei|gaten|katu|tie|straße|strasse|str\.|weg|platz) ))\d{1,4}(?!\d)/gu;
/** "12 Harbour Road", "1200 14th Street". */
const HOUSE_FIRST =
  /(?=\d)(?<!\d)\d{1,5}[A-Z]? (?:(?:\p{Lu}[\p{L}'.-]{0,30}|\d{1,3}(?:st|nd|rd|th)) ){1,4}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Way|Court|Ct|Place|Pl|Close|Crescent|Square|Terrace|Boulevard|Blvd|Highway|Hwy|Parkway|Circle|Trail)(?!\p{L})/gu;
const POSTAL_CODE =
  /(?=\d{3}|[A-Z]|,)(?=((?<![\p{L}\d])(?:\d{3} \d\d(?![ -]?\d)|\d{5} \p{Lu}|[A-Z]{2} \d{5}(?!\d)|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}(?![\p{L}\d])|[A-Z]\d[A-Z] ?\d[A-Z]\d(?![\p{L}\d])|[A-Z]{2,3} \d{4}(?!\d)|[A-Z]\d[\dW] [A-Z\d]{4}(?![\p{L}\d]))|, (?:[A-Z]{1,2}-)?\d{4}(?:[A-Z]{2})? \p{Lu}))/gu;
/** Any street before a Swedish postal code and its city: "Norra Hamnen 5, 211 19 Malmö". */
const NUMBER_AND_CODE = /(?=\d)(?<=\p{L}{2} )\d{1,4} ?[A-Za-z]?, (?:SE?[- ])?\d{3} \d\d \p{Lu}/u;

function holdsAddress(text: string, small: string): boolean {
  // Without a postal code no street is looked for.
  const codes = all(POSTAL_CODE, text).map(({ index, 1: code = '' }) => [
    index,
    index + code.length,
  ]);
  if (codes.length === 0) return false;
  if (NUMBER_AND_CODE.test(text)) return true;
  const nearCode = (streets: RegExp, where: string): boolean => {
    let next = 0;
    return some(streets, where, ({ index, 0: found, 1: street = '' }) => {
      const start = index - street.length;
      const end = index + found.length;
      while (next < codes.length && (codes[next]?.[0] ?? 0) < end) next += 1;
      if ((codes[next]?.[1] ?? Number.POSITIVE_INFINITY) <= end + 80) return true;
      for (let before = next - 1; before >= 0; before -= 1) {
        const [from = 0, to = 0] = codes[before] ?? [];
        if (to <= start) return from >= start - 40;
      }
      return false;
    });
  };
  return nearCode(HOUSE_BEHIND, small) || nearCode(HOUSE_FIRST, text);
}

/** The text with its mail addresses as they are meant: "anna (at) example.com". */
const opened = (text: string): string =>
  /[([]/.test(text) ? text.replace(AT_SIGN, '@').replace(DOT_SIGN, '.') : text;

function holdsMail(text: string): boolean {
  if (!/[@([]/.test(text)) return false;
  const open = opened(text);
  return (
    open.includes('@') &&
    some(MAIL, open, ([, domain = '', local = '']) => !isRoleMail(local, domain))
  );
}

/** Two words of letters before the `@`: "anna.berg@". */
const NAME_MAIL =
  /(?<=(?<![\p{L}\p{N}._%+'-])(\p{L}{2,30})[._-](\p{L}{2,30}))@(?=[\p{L}\p{N}-]{1,63}\.\p{L}{2})/gu;

/** Does a mail address itself name a person: "anna.berg@", not "city.dental@" or "anna.sales@"? */
function holdsNameMail(text: string): boolean {
  return some(NAME_MAIL, opened(text), ([, ...words]) =>
    words.every((word) => {
      const small = word.toLowerCase();
      return !isCommonWord(small) && !ROLES.has(small) && !MORE_ROLES.test(small);
    }),
  );
}

function holdsPrivateDetails(text: string, small: string): boolean {
  return holdsMail(text) || holdsPhone(text, small) || holdsAddress(text, small);
}

/** "Louis Poulsen lamps", "Land Rover and Carl Hansen service": goods, not who answers. */
const GOODS_BEHIND =
  /^(?:(?:,| and| och| &) \p{Lu}[\p{L}'-]*(?: \p{Lu}[\p{L}'-]*){0,2}){0,4} (?!(?:is|are|was|has|have|will|can|är|var|har|kan|nås|svarar|tar|tel|telefon|mobil|mobile|mobilnummer|cell|phone|direct|direkt|e?-?mail|mejl|e-post|at|on|på|via|and|och|or|eller|lives|bor|answers|takes|handles|hanterar|ansvarar|sköter|privat|private|home|hem|hemma|adress|address|hat|unter|au|al|en)(?!\p{L}))\p{Ll}/u;

/** "The owner lives at ...", "her home number": where a person is at home, not the business. */
const AT_HOME =
  /(?<!\p{L})(?:at home|home (?:address|phone|number)|private (?:address|phone|number|mobile)|lives (?:at|in|on)|bor (?:på|i)|hemma|hemadress|hemnummer|privatnummer|privatadress)(?!\p{L})/gu;
const TOLD_NEAR = 60;
/** Another sentence, or "our hairdresser visits you at home": the home of the customer. */
const AT_YOURS =
  /[.!?\n]|(?<!\p{L})(?:you|your|dig|er|clients?|customers?|patients?|guests?|pets?|visits?|kunder|patienter|besöker|hos)(?!\p{L})/u;

/** Does a person who is told of, not named, live or answer there? */
const holdsTheirHome = (small: string): boolean =>
  some(AT_HOME, small, ({ index }) => {
    const before = small.slice(Math.max(0, index - TOLD_NEAR), index);
    const told = all(TOLD, `${before} `).at(-1);
    if (told !== undefined) return !AT_YOURS.test(before.slice(endOf(told)));
    return HERS.test(before);
  });

/** The most characters between a name of which only the form speaks and the detail. */
const NEAR = 100;

/** Are the details of a text that holds some those of a person it names, not of the business? */
function namesTheirOwner(text: string, small: string, people: readonly Person[]): boolean {
  if (people.some(({ kind }) => kind === 'sure') || holdsNameMail(text)) return true;
  if (holdsTheirHome(small)) return true;
  // Two words with a capital can be a firm no list knows: only with the detail beside them.
  const domains = domainsIn(small);
  let from = 0;
  let to = 0;
  // The whole text holds some already; only a part of it is looked at again.
  const holds = () =>
    to - from >= text.length ||
    (to > from && holdsPrivateDetails(text.slice(from, to), small.slice(from, to)));
  for (const { start, end, kind } of people) {
    if (kind !== 'form' || GOODS_BEHIND.test(text.slice(end, end + 120))) continue;
    // "Bella Napoli" beside "bellanapoli.example": the name of the business.
    const joined = small
      .slice(start, end)
      .normalize('NFD')
      .replace(/[^\p{L}]/gu, '');
    if (domains.has(joined)) continue;
    if (start - NEAR > to) {
      if (holds()) return true;
      from = Math.max(0, start - NEAR);
    }
    to = end + NEAR;
  }
  return holds();
}

/** The names of the domains in a text, letters only: "bellanapoli" of "info@bella-napoli.example". */
function domainsIn(small: string): ReadonlySet<string> {
  const names = all(/(?<=[@./])([\p{L}\p{N}-]{1,63})(?=\.\p{L}{2})/gu, small);
  return new Set(names.map(({ 1: name = '' }) => name.replace(/[^\p{L}]/gu, '')));
}

// ---------------------------------------------------------------------------------------------
// Sensitive facts. The lists are closed; `|` stands between the forms of one word.

const HEALTH = [
  // Being ill, in English.
  'sick leave|seriously ill|terminally ill|mentally ill|illness|disease|medical condition|heart condition|heart attack|chronic pain|suffers from|suffered from|diagnosed with|in rehab|mental health',
  "cancer|tumou?r|leuka?emia|diabetes|diabetics?|epilepsy|epileptic|asthma|asthmatic|allergic|hiv|hepatitis|autism|autistic|adhd|multiple sclerosis|parkinson's|alzheimer's|dementia|dyslexia|dyslexic",
  '(?:had|suffered|after) a stroke|stroke survivor|depression|depressed|anxiety|bipolar|schizophrenia|schizophrenic|burnout',
  'disabled|disability|disabilities|wheelchair user|in a wheelchair|uses a wheelchair|legally blind|is blind|visually impaired|deaf|pregnant|pregnancy|miscarriage|abortion',
  '(?<!non-)alcoholic|alcoholism|addict|addiction|drug abuse|substance abuse',
  // The same in Swedish.
  'sjukskriven|sjukskrivna|sjukskrivning|svårt sjuk|allvarligt sjuk|psykiskt sjuk|sjukdom(?:en)?|kronisk smärta|lider av|psykisk ohälsa',
  '(?:bröst|prostata|lung|hud)?cancern?|cancersjuk|tumör(?:en)?|leukemi|diabetiker|epilepsi|epileptiker|astma|astmatiker|allergiker|allergiska?|hepatit|autistisk|autist|multipel skleros|parkinsons|alzheimers|demens|dement|dyslexi',
  '(?:fick en|haft en|drabbades av|drabbats av|efter en) stroke|hjärtinfarkt|hjärtfel|deprimerad|ångest|bipolär|schizofreni|schizofren|utbränd|utmattningssyndrom|utmattningsdepression',
  'funktionsnedsättning(?:ar)?|funktionshinder|funktionshindrade?|rullstol|rullstolsburen|är blind|döv|gravid|graviditet|missfall|abort|alkoholist|alkoholism|missbruk|missbrukare',
];
const FAITH = [
  "muslims?|jewish|jew|hindu|buddhist|sikh|atheist|agnostic|catholic|protestant|lutheran|mormon|evangelical|jehovah's witness|religious|religion|(?:her|his|their|christian|muslim|jewish) faith|born-again|(?:a|an active|a devout|a practising|a practicing) christian",
  'judisk|judinna|ateist|agnostiker|katolik|katolsk|luthersk|jehovas vittne|frikyrklig|troende|religiös|(?:sin|hennes|hans|kristna) tro',
];
const POLITICS = [
  '(?:social )?democrats?|republicans?|socialist|communist|(?:conservative|labour|green|republican|democratic) party|politician|politically active|political (?:party|views|opinions)',
  'socialdemokrat(?:erna)?|moderaterna|sverigedemokrat(?:erna)?|centerpartiet|centerpartist|vänsterpartiet|vänsterpartist|miljöpartiet|miljöpartist|kristdemokrat(?:erna)?|liberalerna|kommunist|politiker|partimedlem|politiskt aktiv|politiska? åsikt(?:er)?',
];
const UNION = [
  // Not a credit union, the European Union or a union fitting.
  '(?<!(?:credit|european|student|western|customs) )union(?! (?:square|street|station|fittings?|joints?))|trade unionist|shop steward',
  'facket|fackförening(?:en)?|fackförbund(?:et)?|fackligt?|fackmedlem|fackombud',
];
const SEXUAL_LIFE = [
  'lesbian|bisexual|homosexual|heterosexual|transgender|transsexual|queer|sexual orientation|sex life|same-sex',
  'homosexuell|bisexuell|heterosexuell|lesbisk|bög|transperson|transsexuell|sexuella? läggning|sexliv',
];
const CRIME = [
  'convicted|ex-convict|convict|felon|felony|criminal (?:conviction|offence|offense|past)|(?<!(?:no|clean|without a|without) )criminal record|found guilty|arrested|sentenced|jailed|jail|imprisoned|prison|parole|served time',
  'dömd|dömdes|brottsdömd|brottsling|begått brott|kriminell|kriminellt förflutet|villkorlig dom|häktad|häktades|fängelse|(?<!inte )straffad',
];
const SENSITIVE = whole([...HEALTH, ...FAITH, ...POLITICS, ...UNION, ...SEXUAL_LIFE, ...CRIME]);
/** In this writing only: hearing aids, a Master of Science, and the names Gay, Jude and Kristen. */
const SENSITIVE_AS_WRITTEN = whole([
  'AIDS|(?<=(?:has|har) )MS(?=[.,;]|$| and | och )|gay|jude|kristen',
]);

/** "Dr Berg", "fru Lund": a title of address before a name. */
const ADDRESSED =
  /(?<![\p{L}\p{N}])(?:[Dd]r|Mr|Mrs|Ms|Miss|Mx|[Pp]rof|[Pp]rofess?or|Doctor|[Dd]oktor|[Hh]err|[Ff]ru|[Ff]röken|DR|MRS|FRU|HERR|FRÖKEN)(?:\. ?| )\p{Lu}/gu;
/** The end of a sentence; not the point behind a title or an initial. */
const SENTENCE_END = /(?<=[.!?])(?<!(?<!\p{L})(?:[Dd]r|Mr|Mrs|Ms|Mx|[Pp]rof|\p{Lu})\.) |\n/gu;

/** The most characters between the work and the word of the list. */
const MAX_BETWEEN = 60;
const endOf = (match: RegExpExecArray | undefined): number =>
  match === undefined ? 0 : match.index + match[0].length;

/** Others than the person named, and the work: both before the word of the list. */
const OTHERS =
  'people|patients|clients|customers|guests|residents|students|children|kids|adults|teenagers|parents|mothers|families|women|men|veterans|those|anyone|everyone|animals|pets|dogs|cats|horses|personer|människor|patienter|klienter|kunder|gäster|boende|elever|barn|vuxna|ungdomar|familjer|föräldrar|mammor|kvinnor|män|äldre|anhöriga|dem|alla|djur|hundar|katter|hästar';
const WORK =
  'treats?|(?<!(?:is|was|were|been|being|got) )treated(?! for)|treating|treatment (?:of|for)|(?<!own |personal |lived )experience (?:in|of|with)|coach(?:es|ing)?|follows(?! the \\p{L}+ faith)|speciali[sz](?:es|ed|ing) in|specialist in|(?:speciali?ty|speciali?ties|special interests?|focus areas?|areas)(?: (?:is|are))?|expert (?:in|on)|expertise in|focus(?:es|ed)? on|helps?(?: with)?|supports?|works? (?:with|in|for)|worked (?:with|in|for)|working (?:with|in|for)|car(?:e|es|ed|ing) for|caters? for|cooks? for|assess(?:es|ing)?|advises (?:on|about)|counsel(?:s|l?ing)?(?: (?:on|for))?|teach(?:es|ing)?|lectures? on|research(?:es)?(?: (?:on|into))?|studies|performs?|offers?|provides?|defends?|certified(?: (?:in|by))?|trained(?: (?:in|by))?|accredited by|approved by|behandlar|behandling av|(?<!egen )erfarenhet av|coachar|tränar|följer|specialist (?:på|inom|i)|specialiserad (?:på|inom)|(?:specialitet(?:er)?|specialområden?|specialintressen?)(?: är)?|inriktning mot|expert på|fokuserar på|hjälper(?: till)?(?: med| vid)?|stödjer|stöttar|arbetar (?:med|inom|för|på)|arbetat (?:med|inom|på)|jobbar (?:med|inom|för|på)|jobbat (?:med|inom|på)|utbildad (?:i|inom)|föreläser om|forskar (?:om|på|kring)|erbjuder|utför|försvarar|certifierad (?:av|inom)|godkänd av';
const BEFORE_WORD = whole([OTHERS, WORK]);
const IS_OTHERS = new RegExp(`^(?:${OTHERS})$`, 'u');
/** Between the two: the sentence came back to the person. */
const BACK =
  /(?<!\p{L})(?:has|had|having|is|was|got|gets|suffers?|suffered|lives|living|survived|own|herself|himself|her|his|despite|har|hade|haft|är|var|fick|lider|själv|hennes|hans|sin|sitt|sina|trots)(?!\p{L})|^ (?:and|och)(?!\p{L})/iu;
const BACK_FROM_WORK =
  /(?<!\p{L})(?:with|after|during|while|(?<!such )as(?= an? | ?$)|med|efter|under|medan)(?!\p{L})/iu;
/** "customers who are allergic": still the others. */
const WHO = /^ (?:who|that|som) \p{L}+/iu;
/** "has two children", "her parents", "one of the people": the person's own family, or the person. */
const OWN_FAMILY =
  /(?<!\p{L})(?:has|have|her|his|har|hennes|hans|sina|(?:mother|father|mamma|pappa|mor|far) (?:of|till)) (?:(?:own|one|two|three|four|five|\d|young|small|adult|egna|två|tre|fyra|fem|små|vuxna) ){0,2}(?:children|kids|barn|parents|föräldrar)$/iu;
const ONE_OF = /(?<!\p{L})(?:one of|en av) (?:(?:the|those|many|all|de|alla|många) )?\p{L}+$/iu;
/** "works with a disability": a condition the person has. */
const WORKS_WITH = /^(?:work|arbeta|jobba).*(?:with|med)$/u;
/** A party is the person's opinion also when the person "supports" it or "works for" it. */
const IS_PARTY = new RegExp(`^(?!politi(?:cian|ker)$)(?:${POLITICS.join('|')})$`, 'u');

/** A field, a place or others right behind the word: "cancer patients", "Catholic priest". */
const FIELD =
  /^[ -](?:patients|people|clients|customers|guests|children|women|adults|residents|users|persons|drinks|beverages|clinics?|screening|testing|assessments?|checks?|ultrasound|yoga|massage|classes|courses?|coaching|prevention|association|foundation|charity|law|access|accessible|parking|toilets?|veteran[- ]owned|funerals?|chaplain|church|priest|pastor|minister|parish|congregation|community|school|wedding|weddings|bakery|deli|food|cuisine|certified|trained|approved|electricians|plumbers|carpenters|workers|shop|patienter|personer|kunder|gäster|barn|kvinnor|drycker|mottagning|församling(?:en)?|präst|kyrkan?|ungdomar)(?!\p{L})/iu;
/** "diabetes nurse", "prison officer": a trade with its field, unless the word is a trait of a person. */
const TRADE =
  /^[ -](?:nurse|specialist|doctor|surgeon|counsell?or|therapist|researche?r?|coach|lawyer|officer|läkare|sjuksköterska|sköterska)(?!\p{L})/iu;
const TRAIT =
  /^(?:disabled|deaf|pregnant|diabetic|epileptic|asthmatic|allergic|autistic|dyslexic|bipolar|depressed|schizophrenic|visually impaired|legally blind|is blind|muslim|jewish|jew|hindu|buddhist|sikh|atheist|agnostic|catholic|protestant|lutheran|mormon|evangelical|religious|born-again|democrat|republican|socialist|communist|lesbian|bisexual|homosexual|heterosexual|transgender|transsexual|queer|gay|convicted|jailed|imprisoned|döv|gravid|autistisk|dement|deprimerad|bipolär|schizofren|utbränd|judisk|katolsk|luthersk|troende|religiös|kristen|homosexuell|bisexuell|heterosexuell|lesbisk|transsexuell|dömd|brottsdömd|kriminell)$/u;
/** "a member of the Catholic church": that is the person's faith, not a place of work. */
const CONGREGATION =
  /^ (?:church|community|congregation|parish|församling(?:en)?|kyrkan?)(?!\p{L})/iu;
const MEMBER =
  /(?<!\p{L})(?:members? of|active in|belongs? to|attends?|medlem i|aktiv i|tillhör) (?:(?:the|an?|her|his|their|den|en|sin) )?(?:local |lokala )?$/iu;
const TREATMENT =
  /^[ -](?:care|treatments?|therapy|support|services|surgery|vård|behandling)(?!\p{L})/iu;
/** The treatment is the person's own. */
const RECEIVES =
  /(?<!\p{L})(?:undergo(?:es|ing|ne)?|underwent|receiv(?:es|ed|ing)|after|during|needs?|had|own|her|his|genomgår|genomgick|genomgått|efter|under|fick|får|haft|sin|egen|hennes|hans) (?:\p{L}+ )?$/iu;

/** Is the word at `start` said of the work or of others, not of the person the sentence names? */
function aboutWork(
  text: string,
  start: number,
  end: number,
  nearest: RegExpExecArray | undefined,
): boolean {
  const rest = text.slice(end, end + 40);
  const word = text.slice(start, end).toLowerCase();
  const before = text.slice(Math.max(0, start - 40), start);
  if (CONGREGATION.test(rest) && MEMBER.test(before)) return false;
  if (FIELD.test(rest) || (TRADE.test(rest) && !TRAIT.test(word))) return true;
  if (TREATMENT.test(rest) && !RECEIVES.test(before)) return true;
  if (nearest === undefined || IS_PARTY.test(word)) return false;
  const from = endOf(nearest);
  if (start - from > MAX_BETWEEN) return false;
  const between = text.slice(from, start);
  if (IS_OTHERS.test(nearest[0])) {
    const upTo = text.slice(Math.max(0, from - 40), from);
    if (OWN_FAMILY.test(upTo) || ONE_OF.test(upTo)) return false;
    return !BACK.test(between.replace(WHO, ''));
  }
  if (WORKS_WITH.test(nearest[0]) && /^ (?:an?|en|ett) (?:\p{L}+ )?$/iu.test(between)) return false;
  return !BACK.test(between) && !BACK_FROM_WORK.test(between);
}

/** Words of the lists that say themselves what the person before them does or did. */
const SAYS_ITSELF =
  /^(?:suffer|lider|drabba|diagnosed|had |fick |haft |döm|häktades|is |uses |är |served|begått)/u;
/** "Anna has", "she was", "Anna and Erik are", "Anna, our nurse, is", "Anna, who has". */
const SAID_OF =
  /^(?:,? (?:who|som)|(?:,[^,.\n]{1,40},| \([^)\n]{1,40}\)| (?:and|och|&) \p{Lu}\p{L}*(?: \p{Lu}\p{L}*)?),?)? (?:also |now |själv |också )?(?:has|had|have|is|was|are|were|got|gets|became|becomes|went|lives?|lived|survived|(?:came|comes) out as|kom ut som|beat|battles|battled|fights|fought|har|hade|är|var|blev|blivit|fick|lever|levde|överlevde|kämpar|tillhör|belongs)(?= )/iu;
/** Between that and the word: it is said of something else, or of the thing itself. */
const NOT_SAID_OF =
  /(?<!\p{L})(?:for|against|to(?! the)|during|about|than|no|not|never|mot|för|till|under|om|inte|ingen|aldrig|reduced|helped|caused|linked|open|öppet|öppen)(?!\p{L})/iu;
/** "Lupus is a disease": what a word means. */
const MEANS =
  /^ (?:is|är) (?:an?|en|ett) (?:\p{L}+ ){0,3}(?:disease|illness|religion|sjukdom|medical condition|disability|religion|political party)$/iu;
/** "Anna, a devout Muslim, bakes", not "Reiki, a therapy for depression, helps". */
const APPOSITION =
  /^,? (?:an?|en|ett) (?:(?!(?:for|of|with|against|on|in|about|to|from|för|av|med|mot|om|till|på|i)(?!\p{L}))\p{L}+ ){0,2}$/iu;
/** What a person is behind a word of the lists: "a cancer survivor", "a union member". */
const IS_ONE =
  /^ (?:survivor|patient|believer|member|activist|woman|man|mother|father|herself|himself)(?!\p{L})/iu;
/** A word of the lists that is a person by itself or tells of one, not "disease" or "religion". */
const IS_PERSON =
  /^(?:(?:an? (?:active |devout |practi[sc]ing )?)?christian|muslims?|(?:recovering )?alcoholic|addict|(?:ex-)?convict|felon|politician|trade unionist|shop steward|diabetiker|epileptiker|astmatiker|allergiker|autist|alkoholist|missbrukare|judinna|jude|ateist|agnostiker|katolik|kommunist|politiker|partimedlem|(?:center|vänster|miljö)partist|(?:social|sverige|krist)demokrat|social democrat|brottsling|fackmedlem|fackombud|wheelchair user|cancersjuk|seriously ill|terminally ill)$/u;
/** Does the word from `start` to `end`, with what stands behind it, name what a person is? */
const isOne = (text: string, start: number, end: number): boolean => {
  const word = text.slice(start, end).toLowerCase();
  return TRAIT.test(word) || IS_PERSON.test(word) || IS_ONE.test(text.slice(end, end + 24));
};
const APPOSITION_ENDS = /^(?: \p{L}+)?(?:[,.;!?)\n]|$)/u;
/** "As a cancer survivor, Anna knows": the person stands behind the word. */
const AS_ONE = /(?<!\p{L})(?:as|som) (?:(?:an?|en|ett) )?(?:\p{L}+ )?$/iu;
const AS_ONE_ENDS = /^(?: \p{L}+)?, $/u;
/** "Her diabetes": of the person told of before, not "her cancer patients" (the work). */
const HERS = /(?<!\p{L})(?:her|his|hennes|hans) (?:own |egen |eget |egna )?$/iu;
/** The person of a sentence without a name: "she", "our founder", "ägaren". */
const TOLD =
  /(?<!\p{L})(?:(?:our|the|my|his|her|vår|min|hans|hennes) (?:late |former |new |own |co-)?(?:owner|founder|ceo|managing director|manager|boss|president|husband|wife|grundare|ägare|vd|chef)|ägaren|grundaren|innehavaren|vd:n|chefen|platschefen|he|she|han|hon)(?![\p{L}'-])/gu;
/** One of the staff: only what is said right behind, for they also "have a class on depression". */
const STAFF =
  /(?<!\p{L})(?:our|vår) (?:late |former |new |head |nya )?(?:receptionist|nurse|dentist|surgeon|midwife|hygienist|therapist|teacher|accountant|lawyer|electrician|plumber|carpenter|baker|barber|hairdresser|cook|waiter|waitress|driver|secretary|colleague|sjuksköterska|barnmorska|tandläkare|läkare|lärare|elektriker|rörmokare|snickare|bagare|frisör|kock|kollega)(?![\p{L}'-])/gu;
const RIGHT_BEHIND =
  /^ (?:also |now |också )?(?:has|had|is|was|har|hade|är|var) (?:(?:an?|en|ett|been|on) )?$/u;
/** "If your child has asthma, she ...": nobody the business names. */
const ANYBODY =
  /(?<!\p{L})(?:if|when|whether|any|your|every|someone|anyone|om|när|din|ditt|någon|varje)(?!\p{L})/u;
/** "if you are allergic", "om du har astma": the reader, whoever it is. */
const OF_THE_READER = /(?<!\p{L})(?:you|du|ni) (?:(?:are|have|är|har) )?(?:an? |en |ett )?$/iu;
/** "made for diabetics", "för allergiker": those who may be a guest, not "medicine for depression". */
const FOR_THEM = /(?<!\p{L})(?:for|för) $/iu;
const OF_MANY = /^(?:\p{L}+(?:iker|iska|ics)|alcoholics?|missbrukare|muslims)$/u;
/** "cancer cover", "pregnancy awareness". */
const OF_THINGS =
  /^[ -](?:expertise|training|qualifications?|cover|coverage|awareness|insurance|research|fund|ward|unit|cent(?:er|re)|menus?|options?|friendly|museum)(?!\p{L})/iu;
/** Behind "our nurse has" these are of the work; "Anna has cancer experience" may be her illness. */
const OF_STAFF =
  /^[ -](?:experience|knowledge|cases?|class(?:es)?|congress|conference|lectures?)(?!\p{L})/iu;
/** And of those, behind "her" and "his", what she lived through. */
const LIVED = /^[ -](?:experience|knowledge)(?!\p{L})/iu;
/** A word of a sentence beside the names in it; a line of capital words is a heading. */
const PLAIN_WORD =
  /(?<![\p{L}'-])(?!(?:and|the|for|with|from|och|för|med|till|från|som|har|är)(?!\p{L}))\p{Ll}{3,}/u;

/** Is what stands from `start` to `end` said of what is named right before `between`? */
function isSaidOf(text: string, from: number, start: number, end: number): boolean {
  if (start - from > MAX_BETWEEN + 40 || start < from) return false;
  const between = text.slice(from, start);
  // "a devout Christian" is a word of the list with its own article.
  const apposed = /^,? an? $/i.test(
    `${between}${/^an? /i.exec(text.slice(start, end))?.[0] ?? ''}`,
  );
  if ((apposed || APPOSITION.test(between)) && APPOSITION_ENDS.test(text.slice(end, end + 24))) {
    return isOne(text, start, end);
  }
  if (/^(?:[,:( -]+| (?:who|som) )$/.test(between)) {
    return SAYS_ITSELF.test(text.slice(start, end).toLowerCase());
  }
  const said = SAID_OF.exec(between)?.[0];
  if (said === undefined || NOT_SAID_OF.test(between.slice(said.length))) return false;
  return !MEANS.test(text.slice(from, end));
}

function holdsSensitive(text: string, small: string, team: boolean): boolean {
  const found = [all(SENSITIVE, small), all(SENSITIVE_AS_WRITTEN, text)];
  if (found.every((matches) => matches.length === 0)) return false;
  // Every pattern goes once over the whole text; the sentences say what belongs together.
  const ends = all(SENTENCE_END, text).map((match) => match.index);
  const work = all(BEFORE_WORD, small);
  const starts = [0, ...ends.map((end) => end + 1)];
  const named = team ? null : namedIn(text, small, starts, ends);
  return found.some((matches) => {
    let at = 0;
    let next = 0;
    return matches.some((match) => {
      while ((ends[at] ?? text.length) < match.index) at += 1;
      while (next < work.length && endOf(work[next]) <= match.index) next += 1;
      const near = (work[next - 1]?.index ?? -1) >= (starts[at] ?? 0) ? work[next - 1] : undefined;
      const end = match.index + match[0].length;
      if (aboutWork(text, match.index, end, near)) return false;
      return named === null || named(at, match.index, end);
    });
  });
}

/**
 * Outside the team: does the sentence `at` name a person of whom the word from `start` to `end` is
 * said? Called with the words in the order of the text, once for each list.
 */
function namedIn(
  text: string,
  small: string,
  starts: readonly number[],
  ends: readonly number[],
): (at: number, start: number, end: number) => boolean {
  const titles = all(ADDRESSED, text);
  const people = peopleIn(text);
  const told = all(TOLD, small);
  const staff = all(STAFF, small);
  const places = [
    ...people.map(({ start, end, kind }) => ({ start, end, kind })),
    ...titles.map((match) => ({ start: match.index, end: endOf(match), kind: 'sure' as const })),
    ...told.map((match) => ({ start: match.index, end: endOf(match), kind: 'told' as const })),
    ...staff.map((match) => ({ start: match.index, end: endOf(match), kind: 'staff' as const })),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  // "Anna Berg" as the title: a sentence that begins with "Has" or "Was" goes on about her.
  const isTitle = places.some(
    ({ start, end, kind }) =>
      start === 0 && end === ends[0] && !['maybe', 'told', 'staff'].includes(kind),
  );
  /** The first of the places at which `isBehind` holds; it holds for all behind it. */
  const firstPlace = (isBehind: (place: (typeof places)[number]) => boolean): number => {
    let [low, high] = [0, places.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      const place = places[middle];
      if (place !== undefined && !isBehind(place)) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const sentences = new Map<number, { named: boolean; anybody: boolean; from: number }>();
  /** What a sentence says, looked at once. */
  const sentence = (at: number) => {
    const known = sentences.get(at);
    if (known !== undefined) return known;
    const [start, end] = [starts[at] ?? 0, ends[at] ?? text.length];
    const from = firstPlace((place) => place.start >= start);
    let to = from;
    let sure = false;
    let form = false;
    for (; to < places.length && (places[to]?.end ?? 0) <= end; to += 1) {
      if (places[to]?.kind === 'sure') sure = true;
      if (places[to]?.kind === 'form') form = true;
    }
    const made = {
      named: sure || (form && PLAIN_WORD.test(text.slice(start, end))),
      anybody: ANYBODY.test(small.slice(start, end)),
      from,
    };
    sentences.set(at, made);
    return made;
  };
  return (at, start, end) => {
    const { named, anybody, from } = sentence(at);
    const next = firstPlace((place) => place.start >= start);
    const last = next - 1;
    const before = text.slice(Math.max(0, start - 24), start);
    const thing = text.slice(end, end + 14);
    const isWork = OF_THINGS.test(thing) || (OF_STAFF.test(thing) && !LIVED.test(thing));
    if (!anybody && HERS.test(before) && !isWork) return true;
    const behind = places[next];
    // At most one word between, so a list of names is not asked again and again.
    if (behind !== undefined && behind.start - end <= 14 && AS_ONE.test(before)) {
      if (AS_ONE_ENDS.test(text.slice(end, behind.start)) && isOne(text, start, end)) return true;
    }
    if (!named && !isTitle && last < from) return false;
    if (OF_THE_READER.test(before)) return false;
    if (FOR_THEM.test(before) && OF_MANY.test(small.slice(start, end))) return false;
    if (OF_THINGS.test(thing)) return false;
    if (named) return true;
    // The nearest names before the word; a sentence with more of them is a list.
    for (let i = last; i >= from && i > last - 4; i -= 1) {
      const place = places[i];
      if (place === undefined || (place.kind === 'told' && anybody)) continue;
      if (place.kind === 'staff') {
        if (OF_STAFF.test(thing) || !RIGHT_BEHIND.test(text.slice(place.end, start))) continue;
      }
      if (isSaidOf(text, place.end, start, end)) return true;
    }
    const begin = starts[at] ?? 0;
    if (isTitle && start - begin <= MAX_BETWEEN) {
      return isSaidOf(` ${text.slice(begin, end)}`, 0, start - begin + 1, end - begin + 1);
    }
    return false;
  };
}

// ---------------------------------------------------------------------------------------------

/** Why a fact is a person's matter and not the business's, or null when it may be stored. */
export function personalFact(
  fact: { category: string; title: string; content: string; quote: string },
  from: 'website' | 'public' | 'file',
): PersonalReason | null {
  const text = plain([fact.title, fact.content, fact.quote].join('\n\n'));
  const small = text.toLowerCase();
  const team = fact.category === 'team';
  if (holdsPersonalNumber(small)) return 'personal_number';
  if (team && from === 'public') return 'team_elsewhere';
  if (holdsPrivateDetails(text, small) && (team || namesTheirOwner(text, small, peopleIn(text)))) {
    return 'private_details';
  }
  return holdsSensitive(text, small, team) ? 'sensitive' : null;
}

/** The checked facts without those of `personalFact`, which count as dropped; `refused` are their reasons. */
export function withoutPersonal(
  verified: VerifiedFacts,
  from: 'website' | 'public' | 'file',
): { kept: VerifiedFacts; refused: Partial<Record<PersonalReason, number>> } {
  const refused: Partial<Record<PersonalReason, number>> = {};
  const facts: ExtractedFact[] = [];
  for (const fact of verified.facts) {
    const reason = personalFact(fact, from);
    if (reason === null) facts.push(fact);
    else refused[reason] = (refused[reason] ?? 0) + 1;
  }
  return { kept: { facts, dropped: { ...verified.dropped, ...refused } }, refused };
}
