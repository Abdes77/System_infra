// What the visible text of a page says in words: its lines with the section each stands in, the
// labelled values, addresses with a postal code, and a legal name by its form.
// Bounds: the text is read to 200,000 characters, a line longer than 2,000 is not read at all (a
// cut line could cut a value). Every pattern is bounded or runs on such a short line.
import { comparable } from '../text.ts';
import type { FoundAddress } from './found.ts';

export const MAX_TEXT = 200_000;
export const MAX_LINE = 2_000;
const MAX_ADDRESS_LINE = 200;

/** `staff`, `reviews`, `others`: what stands there is not the business's own phone, mail or address. */
export type Section = 'own' | 'kontakt' | 'staff' | 'reviews' | 'others' | 'credit';

export interface Line {
  readonly text: string;
  readonly section: Section;
}

const HEADINGS: readonly (readonly [Section, RegExp])[] = [
  [
    'staff',
    /^(?:team|our team|our people|(?:our )?team members|meet (?:the|our) (?:team|staff)|the team|our staff|staff|employees|management|leadership|personal|personalen|vår personal|medarbetare|medarbetarna|våra medarbetare|anställda|teamet|vårt team|möt (?:teamet|vårt team)|vi som jobbar här|ledning|ledningsgrupp|styrelsen?|kontaktpersoner|säljare|våra säljare|sales team|فريقنا|فريق العمل|طاقم العمل)[:!]?$/i,
  ],
  [
    'reviews',
    /^(?:reviews?|(?:client |customer )?testimonials?|(?:customer|google) reviews|what (?:our )?(?:customers|clients|people) say(?: about us)?|omdömen(?: från (?:våra )?kunder)?|recensioner|kundrecensioner|kundomdömen|(?:vad )?våra kunder säger(?: om oss)?|referenser|references|آراء العملاء)[:!]?$/i,
  ],
  [
    'others',
    /^(?:(?:our |våra )?(?:partners|partner|sponsors|sponsorer|dealers|distributors|återförsäljare|leverantörer|samarbetspartners?|suppliers|resellers)):?$/i,
  ],
  [
    'kontakt',
    /^(?:kontakt|kontakta oss|kontaktuppgifter|cont[a]ct|cont[a]ct us|address|adress|find us|hitta hit|hitta till oss|besök oss|visit us|اتصل بنا|تواصل معنا):?$/i,
  ],
  [
    'own',
    /^(?:öppettider|opening hours|hours|om oss|about|about us|tjänster|våra tjänster|services|our services|products|produkter|news|nyheter|footer|ساعات العمل|من نحن):?$/i,
  ],
];

/** The maker of the website names himself: that line and the three after it. */
const CREDIT =
  /(?:web(?:b)?design|design|hemsidan?|website|site|webbplats|produktion|powered|created|developed|produced|designed) ?(?::|by\b|av\b)|^web(?:b)?design\b|^(?:webbyrå|webbutveckling|web development|web agency|webb) ?(?::|by |av )|تصميم الموقع/i;
/** "Made by" and the like only before a name: "made by hand" is no credit. */
const MADE_BY =
  /(?<!\p{L})(?:[Mm]ade|[Bb]uilt|[Bb]ygg[dt]|[Ss]kapa[dt]|[Uu]tveckla[dt]) (?:by|av) \p{Lu}/u;

const EASTERN = /[\u0660-\u0669\u06f0-\u06f9]/g;

export function clean(line: string): string {
  return line
    .replace(/\p{Cf}/gu, '')
    .replace(EASTERN, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replace(/\s+/g, ' ')
    .trim();
}

export function linesOf(text: string): Line[] {
  const out: Line[] = [];
  let section: Section = 'own';
  let credit = 0;
  for (const raw of text.slice(0, MAX_TEXT).split('\n')) {
    if (raw.length > MAX_LINE) continue;
    const line = clean(raw);
    if (line === '') continue;
    if (line.length <= 60) {
      const heading = HEADINGS.find(([, pattern]) => pattern.test(line));
      if (heading !== undefined) section = heading[0];
    }
    if (CREDIT.test(line) || MADE_BY.test(line)) credit = 4;
    out.push({ text: line, section: credit > 0 ? 'credit' : section });
    if (credit > 0) credit -= 1;
  }
  return out;
}

export const isOwn = (section: Section): boolean => section === 'own' || section === 'kontakt';

export type LabelKind =
  | 'phone'
  | 'fax'
  | 'mail'
  | 'orgnr'
  | 'cvr'
  | 'ytunnus'
  | 'ein'
  | 'taxid'
  | 'bn'
  | 'regno'
  | 'vat'
  | 'address';

const LABELS: Readonly<Record<LabelKind, string>> = {
  fax: 'tel/fax|telefax|fax|faks|f(?=:)|فاكس',
  phone:
    'telefonnummer|telefon|tel\\.|tel|phone number|phone|växel|mobile|mobil|call us|ring oss|رقم الهاتف|الهاتف|هاتف|تلفون|الجوال|جوال',
  mail: 'e-postadress|e-post|epost|e-mail|email|mail|البريد الإلكتروني',
  orgnr:
    'organisationsnummer|organisationsnr|organisationsnumret|org\\. ?nummer|org\\. ?nr|orgnr|org nr|org number',
  cvr: 'cvr-nr|cvr nr|cvr',
  ytunnus: 'y-tunnus|fo-nummer',
  ein: 'employer identification number|ein',
  taxid: 'federal tax id|tax id',
  bn: 'business number',
  regno:
    'compan[y] registration number|compan[y] registration no|compan[y] number|compan[y] no|registration number|registration no|reg\\. ?no|registered number',
  vat: 'vat registration number|vat reg no|vat number|vat no|vat|momsregistreringsnummer|momsreg\\. ?nr|momsregnr|momsnummer|momsnr|moms\\.nr',
  address:
    'besöksadress|postadress|gatuadress|visiting address|postal address|address|adress|العنوان',
};
const KINDS = Object.keys(LABELS) as LabelKind[];
const LABEL = new RegExp(
  `(?<![\\p{L}\\p{N}@./_-])(?:${KINDS.map((kind) => `(${LABELS[kind]})`).join('|')})(?![\\p{L}@_])`,
  'giu',
);

export interface Labelled {
  readonly kind: LabelKind;
  /** What follows the label, or the next line when nothing does. */
  readonly value: string;
  readonly section: Section;
}

/** The value without the signs and filler words between it and its label. */
function labelValue(rest: string): string {
  let out = rest;
  for (let round = 0; round < 3; round += 1) {
    let start = 0;
    while (start < out.length && ' :.-–—#'.includes(out[start] as string)) start += 1;
    out = out.slice(start).replace(/^(?:no|nr|number|nummer|on|på|at)(?![\p{L}])/iu, '');
  }
  return out.trim();
}

export function labelledIn(lines: readonly Line[]): Labelled[] {
  const out: Labelled[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const { text, section } = lines[at] as Line;
    for (const part of text.split(/[|•·;]| [–—] /)) {
      const found = [...part.matchAll(LABEL)].slice(0, 12);
      for (let i = 0; i < found.length; i += 1) {
        const match = found[i] as RegExpExecArray;
        const kind = KINDS[match.slice(1).findIndex((group) => group !== undefined)] as LabelKind;
        const end = found[i + 1]?.index ?? part.length;
        let value = labelValue(part.slice(match.index + match[0].length, end));
        if (value === '' && found.length === i + 1) {
          const next = lines[at + 1]?.text ?? '';
          if (next.search(LABEL) !== 0) value = next;
        }
        if (value !== '') out.push({ kind, value, section });
      }
    }
  }
  return out;
}

const COUNTRY_WORDS: Readonly<Record<string, string>> = {
  sweden: 'SE',
  sverige: 'SE',
  السويد: 'SE',
  denmark: 'DK',
  danmark: 'DK',
  norway: 'NO',
  norge: 'NO',
  finland: 'FI',
  suomi: 'FI',
  germany: 'DE',
  deutschland: 'DE',
  france: 'FR',
  italy: 'IT',
  italia: 'IT',
  spain: 'ES',
  españa: 'ES',
  netherlands: 'NL',
  'the netherlands': 'NL',
  nederland: 'NL',
  belgium: 'BE',
  austria: 'AT',
  österreich: 'AT',
  poland: 'PL',
  polska: 'PL',
  portugal: 'PT',
  ireland: 'IE',
  luxembourg: 'LU',
  hungary: 'HU',
  bulgaria: 'BG',
  cyprus: 'CY',
  slovenia: 'SI',
  slovakia: 'SK',
  estonia: 'EE',
  latvia: 'LV',
  lithuania: 'LT',
  croatia: 'HR',
  greece: 'GR',
  romania: 'RO',
  czechia: 'CZ',
  malta: 'MT',
  'united kingdom': 'GB',
  uk: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'great britain': 'GB',
  'united states': 'US',
  usa: 'US',
  canada: 'CA',
  kanada: 'CA',
};

export const countryOfWord = (word: string): string | null => {
  const key = word.trim().toLowerCase().replace(/\.$/, '');
  return Object.hasOwn(COUNTRY_WORDS, key) ? (COUNTRY_WORDS[key] as string) : null;
};

const US_STATES = new Set(
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(
    ' ',
  ),
);
const PROVINCES = new Set('AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' '));

const CITY = String.raw`\p{Lu}[\p{L}\p{M}'.-]{0,30}(?: [\p{L}][\p{L}\p{M}'.-]{0,30}){0,3}`;
const pattern = (source: string) => new RegExp(`^${source}$`, 'u');

interface Place {
  readonly postalCode: string;
  readonly city: string | null;
  readonly region: string | null;
  readonly country: string | null;
}

/** Forms of a postal code with its city; `only` are the countries a plain number is read for. */
const FORMS: readonly {
  readonly re: RegExp;
  readonly only?: readonly string[];
  readonly read: (m: RegExpExecArray, hint: string | null) => Place | null;
}[] = [
  {
    re: pattern(String.raw`(?:SE[- ]?)?(\d{3} \d{2}) (${CITY})`),
    read: (m, hint) => ({
      postalCode: m[1] as string,
      city: m[2] as string,
      region: null,
      country: hint !== null && ['SE', 'CZ', 'SK', 'GR'].includes(hint) ? hint : null,
    }),
  },
  {
    re: pattern(String.raw`(?:(${CITY}),? )?([A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})`),
    read: (m) => ({
      postalCode: m[2] as string,
      city: m[1] ?? null,
      region: null,
      country: 'GB',
    }),
  },
  {
    re: pattern(String.raw`(?:(${CITY}),? )?([A-Z]{2}) (\d{5}(?:-\d{4})?)`),
    read: (m) =>
      US_STATES.has(m[2] as string)
        ? { postalCode: m[3] as string, city: m[1] ?? null, region: m[2] as string, country: 'US' }
        : null,
  },
  {
    re: pattern(String.raw`(?:(${CITY}),? )?([A-Z]{2}) ([A-Z]\d[A-Z] ?\d[A-Z]\d)`),
    read: (m) =>
      PROVINCES.has(m[2] as string)
        ? { postalCode: m[3] as string, city: m[1] ?? null, region: m[2] as string, country: 'CA' }
        : null,
  },
  { re: pattern(String.raw`(\d{4} ?[A-Z]{2}) (${CITY})`), only: ['NL'], read: plain },
  { re: pattern(String.raw`(\d{2}-\d{3}) (${CITY})`), only: ['PL'], read: plain },
  { re: pattern(String.raw`(\d{4}-\d{3}) (${CITY})`), only: ['PT'], read: plain },
  {
    re: pattern(String.raw`(\d{4}) (${CITY})`),
    only: ['DK', 'NO', 'BE', 'AT', 'HU', 'BG', 'CY', 'SI', 'LU'],
    read: plain,
  },
  {
    re: pattern(String.raw`(\d{5}) (${CITY})`),
    only: ['SE', 'DE', 'FR', 'IT', 'ES', 'FI', 'EE', 'HR', 'LT'],
    read: plain,
  },
];

function plain(m: RegExpExecArray, hint: string | null): Place {
  return { postalCode: m[1] as string, city: m[2] as string, region: null, country: hint };
}

function placeOf(part: string, hint: string | null): Place | null {
  if (part.length > 80) return null;
  for (const form of FORMS) {
    if (form.only !== undefined && (hint === null || !form.only.includes(hint))) continue;
    const match = form.re.exec(part);
    const place = match === null ? null : form.read(match, hint);
    if (place !== null) return place;
  }
  return null;
}

const STREET_WORD =
  /(?:gatan|vägen|gata|gränd|torget|vej|gade|strasse|straße|str\.|weg|platz)(?![\p{L}])|(?<![\p{L}])(?:road|street|avenue|ave|lane|drive|boulevard|blvd|way|box|suite|rue|via|calle|court|place|square|st|rd)(?![\p{L}])/iu;

const digitsIn = (text: string): number => text.match(/\d/g)?.length ?? 0;

function isStreet(text: string): boolean {
  if (text.length > MAX_ADDRESS_LINE || /[@©:]/.test(text)) return false;
  // More digits are a phone or a register number.
  if (!/\p{L}/u.test(text) || digitsIn(text) > 7) return false;
  // "Bakery since 1998" ends with a year, not with a house number.
  if (/ (?:19|20)\d\d$/.test(text) && !/box \d{4}$/i.test(text)) return false;
  const numbered =
    /\p{L}{2} ?\d{1,4}[A-Za-z]?$/u.test(text) || /^\d{1,5}[A-Za-z]? \p{Lu}/u.test(text);
  return numbered || (/\d/.test(text) && STREET_WORD.test(text));
}

/** A line that may stand above the street: another street line, or a part of the building. */
const isUpperLine = (text: string): boolean =>
  isStreet(text) &&
  (STREET_WORD.test(text) ||
    /^(?:unit|floor|level|våning|vån|plan|hus|lokal)(?!\p{L})/iu.test(text));

/** The street lines: from the street on (a name before it can be a person's), without a phone number. */
function streetsOf(list: readonly string[]): string[] {
  const start = list.findIndex(isStreet);
  return start < 0 ? [] : list.slice(start).filter((part) => digitsIn(part) <= 7);
}

export interface TextAddress {
  readonly address: FoundAddress;
  readonly labelled: boolean;
}

const ADDRESS_LABEL =
  /^(?:besöksadress|postadress|gatuadress|visiting address|postal address|address|adress|العنوان) ?:? ?/iu;

const parts = (text: string): string[] =>
  text
    .split(/[,،]/)
    .slice(0, 8)
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** Every address block of the business's own lines. `hint` is the page's country, if it has one. */
export function addressesIn(lines: readonly Line[], hint: string | null): TextAddress[] {
  const out: TextAddress[] = [];
  // The pieces of each line: a bar or a bullet keeps two things apart.
  const flat: { text: string; labelled: boolean; section: Section }[] = [];
  let label = false;
  for (const line of lines) {
    for (const piece of line.text.split(/[|•·]/)) {
      const text = piece.trim();
      if (text === '') continue;
      const rest = text.replace(ADDRESS_LABEL, '');
      const here = rest !== text;
      if (rest !== '') flat.push({ text: rest, labelled: here || label, section: line.section });
      label = here && rest === '';
    }
  }
  for (let at = 0; at < flat.length && out.length < 20; at += 1) {
    const line = flat[at] as (typeof flat)[number];
    if (!isOwn(line.section) || line.text.length > 400 || !/\d/.test(line.text)) continue;
    const list = parts(line.text);
    let said = countryOfWord(list.at(-1) ?? '');
    if (said !== null) list.pop();
    else said = countryOfWord(flat[at + 1]?.text ?? '');
    for (let i = 0; i < list.length; i += 1) {
      let place = placeOf(list[i] as string, said ?? hint);
      let before = i;
      if (place !== null && place.city === null && i > 0) {
        // "Springfield, IL 62701": the city is the part before.
        const city = list[i - 1] as string;
        if (city.length <= 40 && !/\d/.test(city)) {
          place = { ...place, city };
          before = i - 1;
        }
      }
      if (place === null) continue;
      let streets = list.slice(0, before).filter((part) => part.length <= MAX_ADDRESS_LINE);
      let labelled = line.labelled;
      if (streets.length === 0) {
        for (let back = 1; back <= 2; back += 1) {
          const above = flat[at - back];
          if (above === undefined || !isOwn(above.section)) break;
          const found = streetsOf(parts(above.text));
          if (found.length === 0 || (back === 2 && !found.some(isUpperLine))) break;
          streets = [...found, ...streets];
          labelled ||= above.labelled;
        }
      } else {
        streets = streetsOf(streets);
      }
      if (streets.length > 3 || place.city === null) break;
      if (streets.length === 0 && !labelled && said === null) break;
      if (place.city.length > 60) break;
      out.push({
        address: {
          lines: streets,
          postalCode: place.postalCode,
          city: place.city,
          region: place.region,
          country: said ?? place.country,
        },
        labelled: labelled || line.section === 'kontakt',
      });
      break;
    }
  }
  return out;
}

const FORM =
  /^(?:AB|HB|KB|GmbH|Ltd\.?|Limited|LLC|L\.L\.C\.|Inc\.?|Oy|A\/S|ApS|AS|B\.V\.|S\.A\.|SARL|S\.r\.l\.)$/;
const COPYRIGHT = /©|\(c\)|(?<![\p{L}])copyright(?![\p{L}])/iu;

/** The copyright of a picture or a map is somebody else's; a photographer's own name is not meant. */
const OF_PICTURE =
  /^(?:foto|fotograf|photos?|bild|bilder|images?|map|maps|karta|kartdata)(?!\p{L})|(?<!\p{L})(?:foto|photos?|bild|bilder|images?) ?(?::|by |av )/iu;
/** What follows is the group a business belongs to. */
const PART_OF =
  /(?<!\p{L})(?:(?:a )?(?:part|member|subsidiary) of|(?:en )?del av|dotterbolag till)(?!\p{L})/iu;

export const isCopyright = (line: string): boolean =>
  COPYRIGHT.test(line) && !OF_PICTURE.test(line);

/** The words of one name up to its legal form, or from "Aktiebolag" on. */
function nameIn(part: string): string | null {
  const words = part
    .replace(/©|\(c\)|copyright/giu, ' ')
    .replace(/(?:19|20)\d\d(?: ?[-–] ?(?:19|20)\d\d)?/g, ' ')
    .replace(/all rights reserved\.?|alla rättigheter förbehållna\.?/giu, ' ')
    .split(' ')
    .filter((word) => word !== '')
    .slice(0, 40);
  const bare = words.map((word) => word.replace(/[,;:]$/, ''));
  const first = bare[0] ?? '';
  if (/^Aktiebolag(?:et)?$/.test(first) && words.length >= 2 && words.length <= 6) {
    return words.join(' ').replace(/[,;:.]$/, '');
  }
  const end = bare.findIndex((word) => FORM.test(word) || /^Aktiebolag(?:et)?$/.test(word));
  if (end < 1) return null;
  let start = end;
  while (start > 0 && end - start < 8) {
    const word = words[start - 1] as string;
    if (!/^(?:[\p{Lu}\p{N}][^,;:]*,?|&|och|and|i)$/u.test(word)) break;
    start -= 1;
  }
  while (start < end && !/^[\p{Lu}\p{N}]/u.test(words[start] as string)) start += 1;
  if (start === end) return null;
  return [...words.slice(start, end), bare[end] as string].join(' ');
}

/** Legal names that stand next to a copyright sign or a register number. */
export function legalNamesIn(lines: readonly Line[]): string[] {
  const out: string[] = [];
  const numbered = (line: Line | undefined) => {
    return (
      line !== undefined &&
      /(?:org\.? ?nr|organisationsnummer|cvr|vat|momsreg|y-tunnus|registration n|compan[y] n|reg\.? ?no)/i.test(
        line.text,
      )
    );
  };
  for (let at = 0; at < lines.length && out.length < 20; at += 1) {
    const line = lines[at] as Line;
    if (!isOwn(line.section) || line.text.length > 400) continue;
    const near = numbered(line) || numbered(lines[at + 1]) || numbered(lines[at - 1]);
    if (!near && !isCopyright(line.text)) continue;
    for (const part of line.text.split(/[|•·;]| [–—-] |(?<=\.) (?=\p{Lu})/u)) {
      const name = nameIn((part.split(PART_OF)[0] as string).trim());
      if (name !== null && name.length <= 200 && comparable(name) !== '') out.push(name);
    }
  }
  return out;
}
