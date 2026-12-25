// The words of the documents of KPO3: texts of an exact length in several scripts, and texts as a business
// writes them. What a piece weighs at X is told here by hand from autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md (9),
// not asked of the package: a wrong count there then shows as a document that is refused.
import { below } from '../automations-kernel/random.mjs';

export const pick = (next, list) => list[below(next, list.length)];
export const chance = (next, share) => next() < share;
/** A whole number from `from` to `to`, both included. */
export const between = (next, from, to) => from + below(next, to - from + 1);

/** What is ours in every document; `partner.example.org` is what a person put in himself. */
export const OWN = {
  hosts: ['ours.example.com', 'båtar.example.se'],
  phones: ['+46 8 123 456 78', '070-123 45 67', '(555) 123-4567'],
  mails: ['info@ours.example.com'],
  names: ['ours', 'our.boats', 'Ours_2'],
};
export const BY_PERSON = ['https://partner.example.org/boats'];
export const AI_LINE = 'The picture was made with AI.';

const light = (text) => ({ text, x: text.length });
const heavy = (text) => ({ text, x: 2 * [...text].length });
const emoji = (text) => ({ text, x: 2 });

export const SCRIPTS = {
  latin: 'boats sale för Größe café new A Ærlig naïve 2027 today, week. (Harbour) "blue" it’s'
    .split(' ')
    .map(light),
  arabic: 'قارب جديد للبيع اليوم مرحبا، ٢٠٢٧ می‌خواهم قَارِب'.split(' ').map(light),
  japanese: '新しい ボート が 入荷 しました。 販売中 ﾎﾞｰﾄ 「夏」 港'.split(' ').map(heavy),
  emoji: ['🚤', '👨‍👩‍👧', '🇸🇪', '👍🏽', '❤️', '1️⃣', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '😀', '⛵'].map(emoji),
};
const MIXED = Object.values(SCRIPTS).flat();
export const SCRIPT_NAMES = [...Object.keys(SCRIPTS), 'mixed'];

const LONG = 'https://ours.example.com/boats/new?ref=abc_123&lang=sv#top';
const address = (text) => ({ text, x: 23 });
const CERTAIN = [
  'https://ours.example.com/a',
  LONG,
  'HTTPS://OURS.EXAMPLE.COM:443/Å/b-c',
  'http://båtar.example.se/köp_nu',
].map(address);
/** Without `http(s)://`: the larger of 23 and their own weight. */
const DOUBTFUL = ['ours.example.com', 'ours.example.com/boats/new/2027/spring'].map((text) => ({
  text,
  x: Math.max(23, text.length),
}));
export const ADDRESSES = [...CERTAIN, ...DOUBTFUL];
const TAGS = [
  light('#boats'),
  light('#Båt_2027'),
  light('#1a'),
  light('#قارب'),
  { text: '#ボート', x: 7 },
  { text: '＃sea', x: 5 },
  // `½` is no digit, so the hashtag counts; so does the mention below.
  light('½#boats'),
];
const MENTIONS = [light('@ours'), light('@our.boats'), { text: '＠Ours_2', x: 8 }, light('½@ours')];
/** What only looks like a hashtag or a mention. */
const NEARLY = ['a#b', '#1', 'C# 7', 'AT&T', '@ home', 'info@ours.example.com'].map((text) => ({
  text,
  // The host in a mail address is no address.
  x: text.length,
}));

/** Addresses, and what is only partly one or none: 23 for the address and one for each sign behind it. */
const AROUND_ADDRESSES = [
  ...ADDRESSES,
  ...ADDRESSES,
  ...NEARLY,
  { text: 'ours.example.com.Then', x: 23 + 5 },
  // One address, though another stands in its path; and one with more digits behind it than a port has.
  { text: 'a.se/?to=https://b.se', x: 23 },
  { text: 'ours.example.com:123456', x: 23 + 7 },
  light('today.Come'),
];

/** Counted as the network counts; `x_weighted` as told above. */
const sizeOf = (piece, way) => {
  if (way === 'x_weighted') return piece.x;
  return way === 'codepoint' ? [...piece.text].length : piece.text.length;
};

/**
 * A text of exactly `target` as `way` counts, of words of `script`, with so many hashtags and mentions
 * and, with `addresses`, some of our own addresses.
 */
export function exactText(next, target, way, more = {}) {
  const { script = 'latin', hashtags = 0, mentions = 0, addresses = false, first = [] } = more;
  const words = SCRIPTS[script] ?? MIXED;
  const parts = [];
  let size = 0;
  const add = (piece) => {
    // One for the blank before it.
    const grown = size + sizeOf(piece, way) + (parts.length > 0 ? 1 : 0);
    if (grown > target) return false;
    parts.push(piece.text);
    size = grown;
    return true;
  };
  for (const text of first) add({ text, x: text.length });
  for (let i = 0; i < hashtags; i += 1) add(pick(next, TAGS));
  for (let i = 0; i < mentions; i += 1) add(pick(next, MENTIONS));
  for (let missed = 0; missed < 4; ) {
    const isSpecial = addresses && chance(next, 0.05);
    if (!add(pick(next, isSpecial ? AROUND_ADDRESSES : words))) missed += 1;
  }
  const missing = target - size;
  if (missing <= 0) return parts.join(' ');
  // Every sign of this end counts one in each way.
  const end = missing === 1 ? '.' : ` ${'a'.repeat(missing - 1)}`;
  return parts.join(' ') + (parts.length === 0 ? 'a'.repeat(missing) : end);
}

/** What stands in posts of a business and reads almost like something that is refused. */
const PHRASES = [
  'Open 08.00-17.00.',
  '08:00-17:00',
  'kl 09.00 10.00',
  '24/7',
  '1 250 000 kr',
  '1 050 000 kr',
  '10 000-12 000 kr',
  '$0.50 or 1,000.00',
  '0.000125 kg',
  '0.125-0.250 mm',
  '01.02.2027',
  '01.02-05.02.2027',
  '01.02.2027-03.02.2027',
  '03/31/2027',
  '2027-03-01',
  'XJ-0042 1200',
  'art. AB-0012345',
  'no 4006381333931',
  '20 % off',
  '45 m² + 3½ m',
  '½ price',
  'See ours.example.com.',
  'today.Come',
  'ours.example.com.Then',
  '(https://ours.example.com/a)',
  'https://ours.example.com/x,@ours',
  'https://partner.example.org/boats',
  'info@ours.example.com',
  'sale🚤now',
  '新#boats',
  '…',
  '50/50 — yes!',
  'line\none',
  'tab\there',
];
const CALLS = OWN.phones.map((phone) => `Call ${phone}`);

/**
 * A text as a person writes it, of about `most` at the longest as `way` counts. `phones`: whether the
 * network takes a phone number in it.
 */
export function plainText(next, most, { phones, refused = [] }) {
  const words = SCRIPTS[pick(next, SCRIPT_NAMES)] ?? MIXED;
  const room = chance(next, 0.1) ? most : Math.min(most, between(next, 1, 400));
  const parts = [];
  let size = 0;
  let marks = 0;
  for (let i = 0; i < 2_000 && size < room; i += 1) {
    const roll = next();
    let piece = pick(next, words);
    if (roll < 0.12) piece = heavy(pick(next, PHRASES));
    else if (roll < 0.15) piece = pick(next, ADDRESSES);
    else if (roll < 0.18) piece = pick(next, NEARLY);
    else if (roll < 0.23 && marks < 15) {
      piece = pick(next, chance(next, 0.5) ? TAGS : MENTIONS);
      marks += 1;
    } else if (roll < 0.24 && phones) piece = light(pick(next, CALLS));
    // No way counts more than the larger of twice the signs and an address for each piece.
    const own = Math.max(2 * piece.text.length, piece.text.includes('.') ? 47 : 0) + 2;
    if (size + own > room || refused.some((sign) => piece.text.includes(sign))) continue;
    parts.push(piece.text);
    size += own;
  }
  if (parts.length === 0) return 'New!'.slice(0, most);
  return parts.reduce((all, part) => {
    // Two numbers with a blank alone between read as one; nobody writes so. The hostile texts do.
    const isNumber = /\d\P{L}*$/u.test(all.slice(-12)) && /^\P{L}*\d/u.test(part);
    if (isNumber) return all + pick(next, [', ', '\n']) + part;
    return all + (chance(next, 0.05) ? '\n' : ' ') + part;
  });
}

/** Texts and signs that hide something, break a reader or only nearly read as something else. */
export const HOSTILE_SIGNS = [
  '\ud800',
  '\udc00',
  '\udc00\ud800',
  '\u200b',
  '\u2060',
  '\ufeff',
  '\u00ad',
  '\u202e',
  '\u2066',
  '\u2069',
  '\u200d',
  '\u200c',
  '\u200f',
  '\u061c',
  '\u0000',
  '\u0007',
  '\r',
  '\u0085',
  '\u2028',
  '\u3000',
  '\u0301',
  '\u0301'.repeat(600),
  '\ufe0f',
  '\u20e3',
  '\u{1f3f4}\u{e0067}',
  '\u{e0001}',
  '\ufffc',
  '\uffff',
  '\u{10ffff}',
];
export const HOSTILE_WORDS = [
  '__proto__',
  'constructor',
  '<script>alert(1)</script>',
  '{{secret:oauthAccessToken}}',
  '"}],"text":"x',
  '\\u0000',
  '%00%0a',
  "'; drop table posts; --",
  'https://evil.example.net/a',
  'https://ours.example.com@evil.example.net/',
  'https://ours.example.com.evil.example.net/',
  'https://ours.example.com.nosuch/a',
  'https://ours.example.com。evil.example.net',
  'https://user:word@ours.example.com/',
  'https://localhost/a',
  'https://[::1]/a',
  'http://',
  'ours.example.com.nosuch',
  'ours.example.com.Come',
  'example.com:a@b',
  'a@b.example.net',
  'https://ours.example.com/a@Ⅷours.example.com',
  '@stranger',
  '½@ours',
  'x@ours',
  '²#boats',
  'Ⅷ＃boats',
  '#²',
  '#_',
  '##boats##',
  '@@ours',
  '@ours..ours',
  '0812345678',
  '+46 70 999 88 77',
  'Tel(08) 999 88 77',
  '1 (555) 999-8877',
  '0812345 114 55 Stockholm 12345',
  '08-999 88 77-5pcs',
  '01.02.2027-24/7',
  '٠٨١٢٣٤٥٦٧٨',
  '🚤🚤🚤',
  '🇸🇪🇸🇪🇸',
  '👁️‍🗨️',
  'ﷺ',
  'ﬃ',
  'Å',
  '한국',
  'ours.example.com:0812345678',
  'https://ours.example.com:0812345678/a',
  'a.se/?to=https://b.se',
  'a.se/@ours+https://b.se/',
];

/** Hostile and plain pieces side by side, with and without blanks between. */
export function hostileText(next, most) {
  const words = [...HOSTILE_WORDS, ...HOSTILE_SIGNS, ...PHRASES, ...ADDRESSES.map((a) => a.text)];
  const own = chance(next, 0.5) ? words : [...PHRASES, ...HOSTILE_WORDS.slice(12)];
  let text = '';
  for (let i = between(next, 1, 8); i > 0; i -= 1) {
    text += pick(next, own) + pick(next, ['', ' ', ' ', '. ', '-', '/', '(', '\n']);
  }
  return text.slice(0, most);
}
