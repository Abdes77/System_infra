// The telephone numbers and mail addresses a page calls private ("Privat mobil 070-...", "Home:",
// "070-... (privat)"): a person's, never the business's, on its own website neither. The word has
// to belong to the number: it stands directly before it, with at most a telephone word and a name
// between them, in the line above, or directly behind it. "Privatkunder: 08-..." (whom the business
// serves), "hemsida", "Hemtjänst 08-..." and "home repairs 020 ..." are no such word, nor is "home" as
// the end of a name ("Example Care Home 020 ...") or alone on a line, where it is a menu's.
//
// Languages: those of the other labels (details-text.ts), Swedish, English and Arabic, and the word
// for home of Danish and Norwegian, which share the other words with Swedish.
//
// Bounds: `lines` are at most 2,000 characters each (details-text.ts). A line's labels are found in
// one pass, and around each of them at most 160 characters are read.
import type { Line } from './details-text.ts';

/** What says that the number or address behind it is one: "privat MOBIL", "home NUMBER". */
const KIND =
  'telefonnummer|telefonnr|telefon|telefonen|mobilnummer|mobilnr|mobiltelefon|mobilen|mobil|mobile|cell phone|cell|telephone|phone number|phone|tel\\.?|tfn\\.?|tlf\\.?|nummer|number|nr\\.?|e-postadress|e-post|epost|mejladress|mejl|mailadress|e-mail address|email address|e-mail|email|mail|رقم الهاتف|رقم|الهاتف|هاتف|تلفون|الجوال|جوال|الموبايل|موبايل|البريد الإلكتروني';
const PRIVATE = 'privata?|private|الخاص|خاص|الشخصي|شخصي';
const HOME = 'hemma|hem|home|hjemme|hjem|المنزل|منزل|البيت';
const LABEL = new RegExp(
  `(?<![\\p{L}\\p{N}@./_-])(?:${[
    // One word: "hemtelefon", "privatnummer". "personal" alone is Swedish for the staff.
    '(?<one>(?:privat|hem|hjemme)(?:telefonnummer|telefon|mobilnummer|mobil|nummer|nr\\.?|tel\\.?|tlf\\.?|mejl|mail|e-post|epost)|personal (?:mobile|cell phone|cell|phone|number|email|e-mail))',
    `(?<before>(?:${PRIVATE}|(?<home1>${HOME}))(?:[ -](?:${KIND})){1,2})`,
    `(?<behind>(?:${KIND})[ (/,:-]{1,3}(?:${PRIVATE}|bostad|(?<home2>${HOME}))(?:[ -](?:${KIND}))?)`,
    `(?<bare>${PRIVATE}|(?<home3>${HOME}))`,
  ].join('|')})(?![\\p{L}\\p{N}@_])`,
  'giu',
);
const MAX_LABELS = 60;

/** "Companies & private: 08-...": whom the business serves; not "08-... / privat 070-...". */
const AND =
  /(?<!\d\)? ?)(?:[&+/]|(?<!\p{L})(?:och|and|og|eller|or|samt|både|both|und|u\.|oder|ja|tai|و)) ?$/iu;
/** The same without an "and": "Företag, privat: 08-...", "Kundservice privat: 08-...". */
const CUSTOMERS =
  /(?<!\p{L})(?:(?:företag|bedrift|erhverv|gewerbe|firmen|kassen?|commercial|business)[ ,/–-]{1,3}|(?:kund|kunde|kunden)(?:tjänst|service|center|support|dienst)[ ,–-]{1,3}|customer (?:services?|support)[ ,–-]{1,3}|(?:boka|bokning|support|försäljning|sales|bookings?)[ ,–-]{1,3})$/iu;
/** Where "home" starts something of its own: "Example Care Home" and "Care at home" do not. */
const START =
  /(?:^|[|•·;,:(–—!?.\d-] ?|(?<!\p{L})(?:my|his|her|their|min|mitt|hans|hennes) |['’]s? |(?:^|[|•·;,:(–—.-] ?|(?<!\p{L})(?:me|him|her|them|hours) )at )$/iu;
/** Signs, and a name between a label and its number: "Privat mobil till Anna Exempel: 070-...". */
const TO_VALUE =
  /^[ )\],:.–—-]*(?:(?:till|til|för|to|of|for) )?(?:\p{Lu}[\p{L}\p{M}'’-]{0,30}(?:[ ,:)]{1,3}|$)){0,3}[ :.–—-]*/u;
const SIGNS = /^[ )\]:.–—-]*/;
const NUMBER_END = /(?:^|[^\d])(\+?[\d(][\d ()./–-]{4,40}\d)$/;

export interface PrivateText {
  /** What stands behind a label: a number or an address is private when the text starts with it. */
  readonly starts: string[];
  /** Numbers and addresses that a label behind them calls private. */
  readonly whole: string[];
}

/** The number or the address a text ends with. */
function lastOf(text: string): string | null {
  const number = NUMBER_END.exec(text)?.[1];
  if (number !== undefined) return number;
  const word = text.slice(text.lastIndexOf(' ') + 1);
  return word.includes('@') ? word : null;
}

export function privateIn(lines: readonly Pick<Line, 'text'>[]): PrivateText {
  const out: PrivateText = { starts: [], whole: [] };
  for (let at = 0; at < lines.length; at += 1) {
    const { text } = lines[at] as Line;
    let labels = 0;
    for (const match of text.matchAll(LABEL)) {
      labels += 1;
      if (labels > MAX_LABELS) break;
      const { one, bare, home1, home2, home3 } = match.groups ?? {};
      const before = text.slice(Math.max(0, match.index - 60), match.index);
      const rest = text.slice(match.index + match[0].length).slice(0, 160);
      const isHome = (home1 ?? home2 ?? home3) !== undefined;

      // "070-... (privat)", "070-... privat": of the number before it.
      const inside = before.endsWith('(') && rest.startsWith(')');
      if (inside || (!isHome && /^ ?(?:$|[|•·;,.)])/.test(rest))) {
        const said = lastOf(before.replace(/[ ,(–—-]+$/, ''));
        if (said !== null) {
          out.whole.push(said);
          continue;
        }
      }
      if ((bare ?? match.groups?.before) !== undefined && AND.test(before)) continue;
      if (bare !== undefined && home3 === undefined && CUSTOMERS.test(before)) continue;
      // The Arabic word for private is the one for special too: "special offer: 08-...".
      const isEither = isHome || /\p{Script=Arabic}/u.test(bare ?? '');
      if (isEither && !START.test(before)) continue;
      const named = one !== undefined || (bare === undefined && home2 === undefined);
      const value = rest.replace(named ? TO_VALUE : SIGNS, '');
      if (value !== '') out.starts.push(value);
      else if (before === '' && (home3 === undefined || rest.includes(':'))) {
        // The label alone on its line: of what the next one starts with.
        out.starts.push((lines[at + 1]?.text ?? '').slice(0, 160));
      }
    }
  }
  return out;
}
