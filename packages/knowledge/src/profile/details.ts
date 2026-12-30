// The details of the business one page gives: names, legal name, numbers, address, phone, mail and
// languages. A wrong value is worse than a missing one, so what can be read two ways is left out or
// given with `sure: 1`, and nothing that is a person's is given: no number of a person, no phone or
// mail of a staff member, a reviewer or the maker of the website, no fax, and no phone or mail the
// page calls private (details-private.ts), whatever else says it.
//
// Bounds: the text is read to 200,000 characters and a line to 2,000 (details-text.ts), JSON-LD to
// 8 objects deep and 2,000 values (details-jsonld.ts), `contacts` to 40, the title to 500. At most
// 60 phone candidates, mail candidates and number candidates each are checked, at most 5 values a
// field are given. A value longer than the profile takes is dropped, never cut: names and address
// lines 200, numbers 60, phone 40, mail 254, at most 3 address lines.
import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js/max';

import { comparable, looksLikeInstruction } from '../text.ts';
import { type Business, type Businesses, businessesIn, own, values } from './details-jsonld.ts';
import { privateIn } from './details-private.ts';
import {
  addressesIn,
  clean,
  countryOfWord,
  isCopyright,
  isOwn,
  type Labelled,
  type Line,
  labelledIn,
  legalNamesIn,
  linesOf,
} from './details-text.ts';
import type { Found, FoundAddress, FoundFields, ProfilePage, Sure } from './found.ts';
import { companyNumber } from './numbers.ts';
import { personalNumber } from './personal-number.ts';

const MAX_ENTRIES = 5;
const MAX_CANDIDATES = 60;
const MAX_LINKS_READ = 40;
/** Private numbers of a text that are read; a page of more is no page of one business. */
const MAX_PRIVATE = 200;

/** Values of one field: one of each key, with the best of what is said of it. */
class Bag<T> {
  private readonly items = new Map<string, { value: T; sure: Sure }>();

  add(key: string, value: T, sure: Sure): void {
    const item = this.items.get(key);
    if (item === undefined) this.items.set(key, { value, sure });
    else if (sure > item.sure) item.sure = sure;
  }

  /** Without the values whose key is one of these. */
  without(isOne: (key: string) => boolean): this {
    for (const key of this.items.keys()) if (isOne(key)) this.items.delete(key);
    return this;
  }

  /** For a field a business has one of: two readings are both a guess, unless one is surer. */
  oneOnly(): this {
    const all = [...this.items.values()];
    const best = Math.max(0, ...all.map((item) => item.sure));
    const alone = all.filter((item) => item.sure === best).length === 1;
    if (all.length > 1) {
      for (const item of all) if (!alone || item.sure !== best) item.sure = 1;
    }
    return this;
  }

  list(url: string): Found<T>[] | undefined {
    if (this.items.size === 0) return undefined;
    return [...this.items.values()]
      .sort((a, b) => b.sure - a.sure)
      .slice(0, MAX_ENTRIES)
      .map(({ value, sure }) => ({ value, url, sure }));
  }
}

const least = (a: Sure, b: Sure): Sure => (a < b ? a : b);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

const ENDINGS = new Set(
  'se dk no fi de fr it es nl be at pl pt ie lu hu bg cy si sk ee lv lt hr gr ro cz mt us ca au sa ae eg'.split(
    ' ',
  ),
);
const LANGUAGES: Readonly<Record<string, string>> = {
  sv: 'SE',
  da: 'DK',
  nb: 'NO',
  nn: 'NO',
  fi: 'FI',
};

interface Guess {
  readonly country: string | null;
  /** Only the language of the page says it. */
  readonly weak: boolean;
}

function countryOf(host: string, lang: string | null, said: string | null): Guess {
  if (said !== null) return { country: said, weak: false };
  const ending = host.slice(host.lastIndexOf('.') + 1);
  if (ending === 'uk') return { country: 'GB', weak: false };
  if (ENDINGS.has(ending)) return { country: ending.toUpperCase(), weak: false };
  const [language = '', ...rest] = (lang ?? '').slice(0, 40).split('-');
  const region = rest.find((part) => /^[A-Za-z]{2}$/.test(part));
  const country = region?.toUpperCase() ?? LANGUAGES[language.toLowerCase()] ?? null;
  return { country, weak: true };
}

function languageOf(page: ProfilePage): Found<string>[] | undefined {
  const lang = page.lang?.trim() ?? '';
  if (lang.length > 40 || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(lang)) return undefined;
  let tag: string;
  try {
    tag = Intl.getCanonicalLocales(lang)[0] ?? '';
  } catch {
    return undefined;
  }
  if (tag === '' || tag === 'und' || tag === 'mul' || tag === 'zxx') return undefined;
  // Site builders leave `en` on pages in other languages.
  const sample = page.text.slice(0, 5_000);
  const other = (sample.match(/[\u0600-\u06ff]|[åäöæø]/gi)?.length ?? 0) > sample.length / 40;
  return [{ value: tag, url: page.url, sure: tag.startsWith('en') && other ? 1 : 3 }];
}

const PLACEHOLDER_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'domain.com',
  'yourdomain.com',
  'yoursite.com',
  'mysite.com',
  'email.com',
  'sentry.io',
  'wixpress.com',
  'sentry.wixpress.com',
]);
/** Sites stand under these hosts; the host itself is the maker's of the shop or site, not theirs. */
const SITE_HOSTS = new Set(
  'myshopify.com wixsite.com wordpress.com squarespace.com webflow.io weebly.com jimdosite.com blogspot.com github.io netlify.app vercel.app business.site godaddysites.com mystrikingly.com webnode.se webnode.com'.split(
    ' ',
  ),
);
export const ROLES: ReadonlySet<string> = new Set(
  'info kontakt hello hej office order orders sales support booking bokning admin mail post shop butik reception service kundtjanst kundservice offert enquiries inquiries team welcome faktura ekonomi'.split(
    ' ',
  ),
);
const MAIL = /^[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,8}\p{L}{2,24}$/u;

interface Mail {
  readonly value: string;
  readonly sure: Sure;
  readonly role: boolean;
  /** `first.last@`: a person's address. */
  readonly person: boolean;
  readonly ours: boolean;
}

function mailOf(raw: string, host: string): Mail | null {
  let text = raw.trim();
  if (text.length > 254) return null;
  while (/[.,;:)\]>]$/.test(text)) text = text.slice(0, -1);
  if (!MAIL.test(text) || isPersonal(text.slice(0, text.indexOf('@')))) return null;
  const at = text.lastIndexOf('@');
  const local = text.slice(0, at).toLowerCase();
  const domain = text.slice(at + 1).toLowerCase();
  if (
    /^(?:no-?reply|do-?not-?reply|noreply.*|your\.?(?:name|email)|name|email|user|username|example|test)$/.test(
      local,
    )
  ) {
    return null;
  }
  if (/\.(?:png|jpe?g|gif|webp|svg|avif|ico)$/.test(domain)) return null;
  const bare = domain.replace(/^www\./, '');
  const ours =
    bare === host ||
    (host.endsWith(`.${bare}`) && !SITE_HOSTS.has(bare)) ||
    bare.endsWith(`.${host}`);
  if (PLACEHOLDER_DOMAINS.has(domain) && domain !== host) return null;
  const role = ROLES.has(local);
  const person = !role && /^\p{L}{2,}[._-]\p{L}{2,}$/u.test(local);
  const named = host.split('.').includes(local);
  const sure: Sure = !ours || person ? 1 : role || named ? 3 : 2;
  return { value: `${local}@${domain}`, sure, role, person, ours };
}

const isPersonal = (text: string): boolean =>
  (['SE', 'DK', 'NO', 'FI'] as const).some((country) => personalNumber(text, country));

interface Phone {
  readonly value: string;
  readonly key: string;
  /** False when only its length is right. */
  readonly valid: boolean;
}

const TIME = '(?:[01]?\\d|2[0-4])(?:[.]?[0-5]\\d)';
/** Opening hours ("08.00-17.00", "0900 - 1600") and dates, which can have the form of a number. */
const HOURS_OR_DATE = new RegExp(
  `^(?:${TIME} ?- ?${TIME}|(?:19|20)\\d\\d[-./]\\d\\d[-./]\\d\\d|\\d\\d[-./]\\d\\d[-./](?:19|20)\\d\\d)$`,
);

/** Reads phone numbers, each written text once and no more than a fixed number of them. */
function phoneReader(guess: Guess): (candidate: string) => Phone | null {
  const seen = new Map<string, Phone | null>();
  return (candidate) => {
    const text = plainDashes(candidate).trim();
    if (text.length > 40 || (text.match(/\d/g)?.length ?? 0) < 6) return null;
    // A Swedish phone number starts with 0 or +; what else has the form of a person's number is one.
    if (!/^[+(0]/.test(text) && isPersonal(text)) return null;
    if (HOURS_OR_DATE.test(text)) return null;
    if (guess.country === 'SE' && companyNumber(text, 'SE') !== null) return null;
    const known = seen.get(text);
    if (known !== undefined) return known;
    if (seen.size >= MAX_CANDIDATES * 2) return null;
    const country = (guess.country ?? undefined) as CountryCode | undefined;
    let phone: Phone | null = null;
    try {
      const number = parsePhoneNumberFromString(text, country);
      // A country only the language names is not enough for a number that is merely possible.
      const enough =
        number !== undefined &&
        (number.isValid() ||
          // A zero left at the start is a sign of more than one number in the text.
          (number.isPossible() &&
            !number.nationalNumber.startsWith('0') &&
            (text.startsWith('+') || !guess.weak)));
      if (number !== undefined && enough) {
        const value = number.formatInternational();
        if (value.length <= 40) phone = { value, key: number.number, valid: number.isValid() };
      }
    } catch {
      // A country the library does not know: no number.
    }
    seen.set(text, phone);
    return phone;
  };
}

const plainDashes = (text: string): string => text.replace(/[\p{Pd}\u2212]/gu, '-');
const digitCount = (text: string): number => text.match(/\d/g)?.length ?? 0;

/**
 * The number a run of digits starts with. Hours ("08-465 004 12 (8-17)") or the end of a second
 * number ("08-465 004 12/13") behind it are no part of it.
 */
function phoneIn(run: string, read: (candidate: string) => Phone | null): Phone | null {
  const text = run.replace(/[^\d)]{1,45}$/, '');
  for (const sign of ['(', '/']) {
    const at = text.lastIndexOf(sign);
    if (at > 0 && digitCount(text.slice(0, at)) >= 7) {
      return phoneIn(text.slice(0, at), read);
    }
  }
  if (HOURS_OR_DATE.test(text)) return null;
  const valid = (match: RegExpExecArray | null): Phone | null => {
    const head = match === null ? null : read(match[1] as string);
    return head?.valid === true ? head : null;
  };
  const range = valid(/^(.{6,40}\d) ?- ?\d{1,2}$/.exec(text));
  const tail = /^(.{6,40}) (\d{1,2})(?:\.\d\d)? ?- ?(\d{1,2})(?:\.\d\d)?$/.exec(text);
  if (tail !== null && Number(tail[2]) < Number(tail[3]) && Number(tail[3]) <= 24) {
    const head = valid(tail);
    // "… 12 - 14" can be hours and can be the last digits of two numbers.
    if (head !== null) return range !== null && tail[2]?.length === 2 ? null : head;
  }
  const whole = read(text);
  return whole?.valid === true ? whole : (range ?? whole);
}

/** The numbers a labelled value starts with. */
function phonesAt(value: string, read: (candidate: string) => Phone | null): Phone[] {
  const out: Phone[] = [];
  for (const piece of plainDashes(value.slice(0, 120))
    .split(/,| \/ | or | eller /)
    .slice(0, 3)) {
    const run = /^ ?(\+?[\d(][\d ()./-]{3,45})/.exec(piece)?.[1];
    const phone = run === undefined ? null : phoneIn(run, read);
    if (phone === null) break;
    out.push(phone);
  }
  return out;
}

const RUN = /\+?\d[\d ()./-]{5,38}/g;

function string(value: unknown, max: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && value.length > max * 2) return null;
  const text = clean(String(value));
  return text === '' || text.length > max || looksLikeInstruction(text) ? null : text;
}

function jsonAddress(
  value: unknown,
  ids: Businesses['byId'],
  hint: string | null,
): FoundAddress | null {
  if (typeof value === 'string') {
    if (value.length > 600) return null;
    const lines: Line[] = [{ text: `Address: ${clean(value)}`, section: 'own' }];
    return addressesIn(lines, hint)[0]?.address ?? null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const id = own(value, '@id');
  const node = typeof id === 'string' && Object.keys(value).length === 1 ? ids.get(id) : value;
  if (node === undefined) return null;
  const street = values(own(node, 'streetAddress'));
  const lines: string[] = [];
  for (const entry of street.slice(0, 4)) {
    if (typeof entry !== 'string' || entry.length > 800) return null;
    for (const raw of entry.split('\n')) {
      const line = clean(raw);
      if (line === '') continue;
      if (line.length > 200 || lines.length >= 3 || looksLikeInstruction(line)) return null;
      lines.push(line);
    }
  }
  const text = (key: string) => string(own(node, key), 100);
  let country: unknown = own(node, 'addressCountry');
  if (typeof country === 'object' && country !== null) country = own(country, 'name');
  const word = string(country, 60);
  let code: string | null = null;
  if (word !== null) {
    code = /^[A-Za-z]{2}$/.test(word) ? word.toUpperCase() : countryOfWord(word);
    if (code === 'UK') code = 'GB';
  }
  const address = {
    lines,
    postalCode: text('postalCode'),
    city: text('addressLocality'),
    region: text('addressRegion'),
    country: code,
  };
  const placed = address.postalCode !== null || address.city !== null;
  const whole = lines.length > 0 || (address.postalCode !== null && address.city !== null);
  return placed && whole ? address : null;
}

const addressKey = (a: FoundAddress) =>
  `${comparable(a.lines[0] ?? '')}|${(a.postalCode ?? a.city ?? '').replace(/ /g, '').toLowerCase()}`;

/** Which countries a label of a register number speaks of. */
function registerCountries(kind: Labelled['kind'], page: string | null): string[] {
  switch (kind) {
    case 'orgnr':
      return ['SE', 'NO'];
    case 'cvr':
      return ['DK'];
    case 'ytunnus':
      return ['FI'];
    case 'ein':
      return ['US'];
    case 'taxid':
      return page === 'US' ? ['US'] : [];
    case 'bn':
      return ['CA'];
    case 'regno':
      // An EIN has no check digit and is taken only next to its own label, not next to a licence's.
      return page === null || page === 'US' ? [''] : [page];
    default:
      return page === null ? [''] : [page];
  }
}

/** The number a labelled value starts with: the longest run of its first words that is one. */
function numberAt(value: string, countries: readonly string[]) {
  const words = value.slice(0, 60).split(' ').slice(0, 6);
  for (let count = words.length; count > 0; count -= 1) {
    let text = words.slice(0, count).join(' ');
    while (/[.,;:)]$/.test(text)) text = text.slice(0, -1);
    for (const country of countries) {
      const number = companyNumber(text, country);
      if (number !== null) return number;
    }
  }
  return null;
}

function namesIn(
  page: ProfilePage,
  host: string,
  lines: readonly Line[],
  names: Bag<string>,
): void {
  const site = string(page.siteName, 200);
  if (site !== null) names.add(comparable(site), site, 2);
  const title = (page.title ?? '').slice(0, 500);
  const copyright = lines
    .filter((line) => isOwn(line.section) && isCopyright(line.text))
    .slice(0, 5)
    .map((line) => ` ${comparable(line.text)} `);
  const labels = new Set(host.split('.').slice(0, -1));
  for (const part of title.split(/ [|\-–—] |[|·]|: /).slice(0, 8)) {
    const name = string(part, 200);
    if (name === null) continue;
    const key = comparable(name);
    if (key.length < 2 || /^(?:home|start|hem|startsida|welcome|välkommen|الرئيسية)$/.test(key))
      continue;
    const joined = key.replace(/ /g, '');
    const ascii = joined.normalize('NFKD').replace(/\p{M}/gu, '');
    if (
      copyright.some((line) => line.includes(` ${key} `)) ||
      labels.has(joined) ||
      labels.has(ascii)
    ) {
      names.add(key, name, 1);
    }
  }
}

/** Which numbers (by `Phone.key`) and mail addresses the page calls private, in its text or a link. */
function privateOf(
  lines: readonly Line[],
  links: ProfilePage['contacts'],
  read: (candidate: string) => Phone | null,
  host: string,
): { phone(key: string): boolean; mail(value: string): boolean } {
  const phones = new Set<string>();
  const mails = new Set<string>();
  /** The same as digits, for a page whose country, and with it the number, is not known. */
  const digits = new Set<string>();
  const add = (text: string, isStart: boolean) => {
    const word = text.slice(0, 254).split(' ', 1)[0] ?? '';
    if (word.includes('@')) {
      // "Private: info@": whom the address is for, not whose it is.
      const mail = mailOf(word, host);
      if (mail !== null && !mail.role) mails.add(mail.value);
      return;
    }
    const list = isStart ? phonesAt(text, read) : [phoneIn(plainDashes(text), read)];
    for (const phone of list) if (phone !== null) phones.add(phone.key);
    const run = /^\+?[\d(][\d ()./-]{4,40}/.exec(plainDashes(text))?.[0].replace(/\D/g, '') ?? '';
    if (run.length >= 8 && run.length <= 15) digits.add(run.slice(-8));
  };
  const { starts, whole } = privateIn(lines);
  for (const text of starts.slice(0, MAX_PRIVATE)) add(text, true);
  for (const text of whole.slice(0, MAX_PRIVATE)) add(text, false);
  for (const { value, label } of links) {
    // The words of the link itself, as if its number stood behind them.
    const words = clean((label ?? '').slice(0, 200));
    if (words === '') continue;
    const shown = value.slice(0, 80);
    const said = privateIn([{ text: `${words}: ${shown}` }]);
    for (const text of said.starts) add(text, true);
    for (const text of said.whole) add(text, false);
  }
  return {
    phone: (key) => phones.has(key) || digits.has(key.slice(-8)),
    mail: (value) => mails.has(value),
  };
}

export function contactFrom(
  page: ProfilePage,
): Pick<
  FoundFields,
  | 'names'
  | 'legalName'
  | 'registerNumber'
  | 'vatNumber'
  | 'address'
  | 'phone'
  | 'email'
  | 'languages'
> {
  const host = hostOf(page.url);
  const lines = linesOf(page.text);
  const labelled = labelledIn(lines);
  const found = businessesIn(page.structured, page.url);

  const names = new Bag<string>();
  const legal = new Bag<string>();
  const registers = new Bag<string>();
  const vats = new Bag<string>();
  const addresses = new Bag<FoundAddress>();
  const phones = new Bag<string>();
  const mails = new Bag<string>();

  // Addresses first: their country says how numbers are read.
  const early = countryOf(host, page.lang, null).country;
  const structured: { address: FoundAddress; sure: Sure }[] = [];
  for (const business of found.list) {
    for (const value of business.values.get('address') ?? []) {
      const address = jsonAddress(value, found.byId, early);
      if (address !== null) structured.push({ address, sure: business.sure });
    }
  }
  const written = addressesIn(lines, early);
  for (const { address, sure } of structured) addresses.add(addressKey(address), address, sure);
  for (const { address, labelled: named } of written) {
    addresses.add(addressKey(address), address, named ? 2 : 1);
  }
  // An address that is only a guess can be a partner's: it says less than the host's ending, and
  // no more than the language does.
  const only = (list: readonly FoundAddress[]): string | null => {
    const all = new Set(list.map((entry) => entry.country).filter((country) => country !== null));
    return all.size === 1 ? ([...all][0] ?? null) : null;
  };
  const ownData = structured.filter((entry) => entry.sure > 1).map((entry) => entry.address);
  const named = written.filter((entry) => entry.labelled).map((entry) => entry.address);
  let guess = countryOf(host, page.lang, only(ownData.length > 0 ? ownData : named));
  if (guess.weak) {
    const guessed = only([...structured, ...written].map((entry) => entry.address));
    if (guessed !== null) guess = { country: guessed, weak: true };
  }
  const readPhone = phoneReader(guess);

  const links = page.contacts.slice(0, MAX_LINKS_READ);

  // What the page shows as somebody else's: a fax, or what stands under staff, reviews or others.
  const notPhones = new Set<string>();
  const notMails = new Set<string>();
  const ourPhones = new Set<string>();
  const ourMails = new Set<string>();
  let elsewhere = 0;
  for (const line of lines) {
    if (isOwn(line.section) || elsewhere >= MAX_CANDIDATES) continue;
    for (const run of plainDashes(line.text).match(RUN)?.slice(0, 4) ?? []) {
      const phone = phoneIn(run, readPhone);
      elsewhere += 1;
      if (phone !== null) notPhones.add(phone.key);
    }
    if (line.text.includes('@')) {
      for (const word of line.text.split(' ').slice(0, 40)) {
        const mail = word.includes('@') ? mailOf(word, host) : null;
        if (mail !== null) notMails.add(mail.value);
      }
    }
  }

  // What the page calls private is nobody's business number, also where it stands a second time.
  const isPrivate = privateOf(lines, links, readPhone, host);

  const faxes = new Set<string>();
  /** The same as digits, for a page whose country, and with it the number, is not known. */
  let faxDigits = '';
  let numbers = 0;
  let phoneLabels = 0;
  let mailLabels = 0;
  for (const entry of labelled) {
    const { kind, value, section } = entry;
    if (kind === 'fax') {
      for (const phone of phonesAt(value, readPhone)) faxes.add(phone.key);
      if (faxDigits.length < 2_000) faxDigits += `x${value.slice(0, 40).replace(/\D/g, '')}`;
      continue;
    }
    if (!isOwn(section) || kind === 'address') continue;
    if (kind === 'phone') {
      phoneLabels += 1;
      if (phoneLabels > MAX_CANDIDATES) continue;
      for (const phone of phonesAt(value, readPhone)) {
        ourPhones.add(phone.key);
        phones.add(phone.key, phone.value, 2);
      }
    } else if (kind === 'mail') {
      mailLabels += 1;
      if (mailLabels > MAX_CANDIDATES) continue;
      const word = value
        .slice(0, 300)
        .split(' ')
        .slice(0, 3)
        .find((w) => w.includes('@'));
      const mail = word === undefined ? null : mailOf(word, host);
      if (mail === null) continue;
      ourMails.add(mail.value);
      mails.add(mail.value, mail.value, least(mail.sure, 2));
    } else {
      numbers += 1;
      if (numbers > MAX_CANDIDATES) continue;
      const countriesOf =
        kind === 'vat' ? [guess.country ?? ''] : registerCountries(kind, guess.country);
      // Next to "VAT", British numbers stand without their prefix.
      const british = kind === 'vat' && guess.country === 'GB' && /^\d/.test(value);
      const number = numberAt(british ? `GB${value}` : value, countriesOf);
      if (number === null) continue;
      (number.kind === 'vat' ? vats : registers).add(number.value, number.value, 2);
    }
  }

  for (const link of links) {
    if (link.kind !== 'phone' || !/fax|faks|فاكس/i.test((link.label ?? '').slice(0, 200))) continue;
    const fax = link.value.length <= 40 ? readPhone(link.value) : null;
    if (fax !== null) faxes.add(fax.key);
  }
  for (const business of found.list) {
    fromBusiness(business);
  }

  function fromBusiness(business: Business): void {
    const { sure } = business;
    const all = (key: Parameters<Business['values']['get']>[0]) => business.values.get(key) ?? [];
    const american = guess.country === 'US';
    for (const value of all('faxNumber')) {
      const text = string(value, 40);
      const fax = text === null ? null : readPhone(text);
      if (fax !== null) faxes.add(fax.key);
    }
    for (const value of all('name')) {
      const name = string(value, 200);
      if (name !== null) names.add(comparable(name), name, sure);
    }
    for (const value of all('legalName')) {
      const name = string(value, 200);
      if (name !== null) legal.add(comparable(name), name, sure);
    }
    for (const key of ['vatID', 'taxID', 'identifier'] as const) {
      for (let value of all(key)) {
        if (typeof value === 'object' && value !== null) {
          const label = `${String(string(own(value, 'propertyID'), 60))} ${String(string(own(value, 'name'), 60))}`;
          // Any other identifier (a shop's own id, a DUNS number) is not a register number.
          if (
            key === 'identifier' &&
            !(
              american ? /\bein\b|\btax|employer/i : /vat|org|cvr|y-tunnus|moms|registration/i
            ).test(label)
          ) {
            continue;
          }
          value = own(value, 'value');
        } else if (key === 'identifier' && !/^[A-Z]{2}/.test(String(string(value, 60)))) {
          continue;
        }
        const text = string(value, 60);
        const number = text === null ? null : companyNumber(text, guess.country ?? '');
        if (number === null) continue;
        (number.kind === 'vat' ? vats : registers).add(number.value, number.value, sure);
      }
    }
    for (const value of all('telephone')) {
      const text = string(value, 40);
      const phone = text === null ? null : readPhone(text);
      if (phone === null) continue;
      if (faxes.has(phone.key) && !ourPhones.has(phone.key)) {
        // The page calls the same number its fax: one of the two is wrong.
        phones.add(phone.key, phone.value, 1);
        continue;
      }
      ourPhones.add(phone.key);
      phones.add(phone.key, phone.value, sure);
    }
    for (const value of all('email')) {
      const text = string(value, 262);
      const mail = text === null ? null : mailOf(text.replace(/^mailto:/i, ''), host);
      if (mail === null) continue;
      ourMails.add(mail.value);
      mails.add(mail.value, mail.value, least(mail.sure === 1 ? 1 : 3, sure));
    }
  }

  // Where the words of a link stand: a link "Call Anna" shows no number, but its heading does tell.
  const ownText = lines.filter((line) => isOwn(line.section)).map((line) => line.text);
  const otherText = lines.filter((line) => !isOwn(line.section)).map((line) => line.text);
  const [ownWords, otherWords] = [ownText.join('\n'), otherText.join('\n')];
  const digitsOf = (list: readonly string[]) => list.map((t) => t.replace(/\D/g, '')).join('x');
  const [ownDigits, otherDigits] = [digitsOf(ownText), digitsOf(otherText)];
  /** The page shows this number only as a fax or only under somebody else's heading. */
  const isOther = (key: string): boolean => {
    const end = key.slice(-8);
    return faxDigits.includes(end) || (otherDigits.includes(end) && !ownDigits.includes(end));
  };
  const placeOf = (raw: string | null): 'own' | 'elsewhere' | 'both' => {
    const label = raw === null || raw.length > 200 ? '' : clean(raw);
    if (label.length < 2 || !otherWords.includes(label)) return 'own';
    return ownWords.includes(label) ? 'both' : 'elsewhere';
  };
  const linked: Mail[] = [];
  for (const link of links) {
    const place = placeOf(link.label);
    if (link.kind === 'phone') {
      const phone = link.value.length <= 40 ? readPhone(link.value) : null;
      if (phone === null) continue;
      const known = ourPhones.has(phone.key);
      if (faxes.has(phone.key) && !known) continue;
      const others = notPhones.has(phone.key) || isOther(phone.key) || place === 'elsewhere';
      if (others && !known) continue;
      phones.add(phone.key, phone.value, place === 'both' && !known ? 1 : 3);
    } else {
      for (const address of link.value.slice(0, 600).split(',').slice(0, 3)) {
        const mail = mailOf(address, host);
        if (mail === null) continue;
        const known = ourMails.has(mail.value);
        if ((notMails.has(mail.value) || place === 'elsewhere') && !known) {
          if (!mail.role) continue;
          mails.add(mail.value, mail.value, 1);
          continue;
        }
        const guessed = place === 'both' && !known && !(mail.ours && mail.role);
        linked.push(guessed ? { ...mail, sure: 1 } : mail);
      }
    }
  }
  // The own domain's role address first.
  linked.sort((a, b) => Number(b.ours) - Number(a.ours) || Number(b.role) - Number(a.role));
  for (const mail of linked) mails.add(mail.value, mail.value, mail.sure);

  namesIn(page, host, lines, names);
  for (const name of legalNamesIn(lines)) {
    if (!looksLikeInstruction(name)) legal.add(comparable(name), name, 2);
  }

  const fields = {
    names: names.list(page.url),
    legalName: legal.oneOnly().list(page.url),
    registerNumber: registers.oneOnly().list(page.url),
    vatNumber: vats.oneOnly().list(page.url),
    address: addresses.list(page.url),
    phone: phones.without(isPrivate.phone).list(page.url),
    email: mails.without(isPrivate.mail).list(page.url),
    languages: languageOf(page),
  };
  return Object.fromEntries(
    Object.entries(fields).filter(([, list]) => list !== undefined),
  ) as ReturnType<typeof contactFrom>;
}
