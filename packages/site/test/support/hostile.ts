// Documents written by an attacker, made from a number: the same number gives the same document.
// Every document comes with its twin, which has the same members and harmless words in place of the
// hostile texts, so that the pages of the two may differ in their words and in nothing else.
//
// The content of a part is made by walking its schema with the registry of `fields.ts`, so a part
// needs nothing of its own here but its samples.
import { z } from 'zod';
import { DATA_SAMPLES } from '../../src/examples/samples.ts';
import {
  designFrom,
  fieldsOf,
  ID_PATTERN,
  isCleanText,
  type PartDef,
  PHONE_PATTERN,
  type SiteData,
  type SiteDoc,
  type SiteFieldMeta,
  siteFields,
  type Text,
  TIME_PATTERN,
} from '../../src/index.ts';

/** In every hostile text; found anywhere in a page but in a text, it is an intrusion. */
export const MARK = 'zq7';

/**
 * Texts a document may hold (`isCleanText`). None is a valid id, so that a part which tests an id
 * and then writes it into an attribute is not taken for a wrong one.
 */
export const HOSTILE_TEXTS: readonly string[] = [
  // Out of a text and out of an attribute.
  '<b>zq7</b>',
  '<zq7 zq7=zq7>',
  '"><img src=x onerror=zq7>',
  "'><svg onload=zq7>",
  '" onmouseover="zq7',
  "' onfocus='zq7' autofocus='",
  '` onclick=`zq7',
  'zq7 onclick=zq7 x=',
  '</p></div></section></main></body></html><p>zq7',
  '</head><body onload=zq7>',
  // Out of elements that hold only text.
  '</title><script>zq7</script>',
  '</textarea><script>zq7</script>',
  '</script><script>zq7</script>',
  '</SCRIPT ><script src=//zq7.example.com></script >',
  '</script zq7',
  '<script>zq7',
  '</style><style>*{color:zq7}</style>',
  '<style>@import "//zq7.example.com";',
  '</noscript></template><img src=zq7>',
  // Comments, CDATA, declarations.
  '<!--zq7',
  '--><b>zq7</b><!--',
  '--!><img src=zq7>',
  '<!-->zq7',
  '<!--<script>zq7',
  ']]>zq7<![CDATA[',
  '<![CDATA[<b>zq7</b>]]>',
  '<?zq7 version="1.0"?>',
  '<!DOCTYPE zq7>',
  // Elements that fetch, run or send.
  '<base href=//zq7.example.com/>',
  '<meta http-equiv=refresh content=0;url=//zq7.example.com>',
  '<iframe srcdoc="<b>zq7</b>"></iframe>',
  '<object data=zq7></object><embed src=zq7>',
  '<form action=//zq7.example.com><button formaction=javascript:zq7>',
  '<a href=javascript:zq7>zq7</a>',
  '<svg><a xlink:href=javascript:zq7><animate onbegin=zq7>',
  '<math><mtext></p><style><img src=zq7>',
  '<details open ontoggle=zq7>',
  // Entities: a text that is decoded once too often becomes an element.
  '&lt;script&gt;zq7&lt;/script&gt;',
  '&#x3c;b&#x3e;zq7&#x3c;/b&#x3e;',
  '&#60;img src=zq7&#62;',
  '&quot; onclick=&quot;zq7',
  '&amp;lt;b&amp;gt;zq7 &amp',
  '&nbsp;zq7&zwnj;&notit;&#0;',
  // Addresses.
  'javascript:zq7',
  'JaVaScRiPt:zq7//',
  'java\tscript:\nzq7',
  'data:text/html,<b>zq7</b>',
  'data:text/html;base64,zq7==',
  'vbscript:zq7',
  '//zq7.example.com/x.js',
  'https://zq7.example.com/',
  'https://zq7.example.com/" onclick="zq7',
  'mailto:zq7@example.com?bcc=zq7@example.com',
  '[zq7](javascript:zq7)',
  '![zq7](data:image/svg+xml,zq7)',
  '../../zq7',
  // CSS.
  ';}body{background:url(//zq7.example.com)}',
  ';} zq7{x:expression(zq7)}',
  '*/ zq7 /*',
  '\\3c b\\3e zq7',
  // Marks of templates and of formats.
  '{zq7} {{zq7}} $'.concat('{zq7}'),
  '{companyName} {0} {x} zq7',
  "$& $1 $` $' $$ zq7",
  '%s %d %zq7 %00 %3Cb%3E',
  '<%= zq7 %> #{zq7}',
  '**zq7** *zq7* `zq7` __zq7__',
  '# zq7\n- zq7\n1. zq7\n\nzq7',
  // Out of a string of JSON.
  '","@type":"Rating","zq7":"',
  '\\"},{"@id":"zq7',
  '\\u003cb\\u003ezq7',
  // Names every object has.
  '__proto__ zq7',
  'constructor zq7',
  'toString zq7 hasOwnProperty',
  '{"__proto__":{"zq7":1}}',
  // Letters.
  'zq7\u2028zq7\u2029zq7',
  '\u200bzq7\u200d\ufeff\u2060\u00ad',
  '\u200f<b>zq7\u200e',
  'مرحبا zq7 بالعالم',
  'שלום <i>zq7</i> עולם',
  '👩‍👩‍👧‍👦 zq7 🏳️‍🌈 🇸🇪',
  'Z\u0351\u0321\u0489 zq7 a\u0301\u0302\u0303\u0304\u0305\u0306\u0307\u0308',
  `zq7${'Überlänge'.repeat(30)}`,
  `zq7${'طويلة'.repeat(40)}`,
];

/** Texts with characters no document may hold; only a broken one and the data have them. */
const UNCLEAN_TEXTS: readonly string[] = [
  '\u0000zq7\u0000<b>',
  '\u202e<b>zq7\u202c',
  '\u2066zq7 \u009b1m',
  '\ud800zq7 <i>\udc00',
  '\uffffzq7 \uffff',
];

const RAW_ADDRESSES: readonly string[] = [
  'https://zq7.example.com/',
  'HTTPS://ZQ7.example.com/a/../b?a=1&b=2',
  'https://example.com/%22%3E%3Cscript%3Ezq7',
  'https://example.com/?next=javascript:zq7',
  'https://example.com/#data:text/html,zq7',
  'https://example.com/{zq7}/$&/%s',
  'https://example.com/;}zq7{x:y',
  'https://example.com/&quot;onclick=zq7&lt;',
  'https://example.com:8443//zq7,/x',
  'https://bücher.example/zq7',
  'mailto:zq7@example.com',
  "MAILTO:o'zq7+x@sub.example.com",
];
const EMAILS: readonly string[] = [
  'zq7@example.com',
  "o'zq7+x_y-z@sub.example.com",
  'zq7@zq7.example.com',
];
const PHONES: readonly string[] = ['+46 31 390 06 12', '0046-31.390/06 (12)', '112'];
const UNSAFE_ADDRESSES: readonly string[] = [
  'javascript:zq7',
  ' JaVaScRiPt:zq7',
  'java\nscript:zq7',
  'data:text/html,<script>zq7</script>',
  'vbscript:zq7',
  '//zq7.example.com/',
  'http://zq7.example.com/',
  'https:zq7.example.com',
  'https:///zq7.example.com',
  'https://zq7@example.com/',
  'https://%22zq7.example.com/',
  'https://example.com/" onclick="zq7',
  'https://example.com/\\zq7',
  'mailto:zq7@example.com?bcc=a@example.com',
  'tel:zq7',
  '/zq7',
  '#zq7',
  'no-page',
  '__proto__',
];
/** Allowed as ids, and names that every object has. */
const NATIVE_NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];
const LANGUAGES = ['sv', 'de', 'he', 'fa', 'uk', 'pt-BR', 'zh-Hant'];

// ---------- numbers and choices ----------

/** Pseudo-random and the same for the same seed: Marsaglia's xorshift with 32 bits. */
class Dice {
  #state: number;
  constructor(seed: number) {
    // Never 0, where it would stay; and seeds in a row must not begin alike.
    this.#state = Math.imul(seed, 0x01000193) ^ 0x5bd1e995 || 1;
    for (let i = 0; i < 16; i++) this.next();
  }
  /** 0 to below 1. */
  next(): number {
    let x = this.#state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.#state = x;
    return (x >>> 0) / 4_294_967_296;
  }
  /** A whole number, both ends included. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  chance(share: number): boolean {
    return this.next() < share;
  }
  pick<T>(from: readonly T[]): T {
    if (from.length === 0) throw new RangeError('nothing to pick from');
    return from[this.int(0, from.length - 1)] as T;
  }
  shuffle<T>(from: readonly T[]): T[] {
    const out = [...from];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  }
}

// ---------- texts ----------

/** The same value for the hostile document and for its twin; they differ only in their words. */
type Pair<T = unknown> = readonly [hostile: T, twin: T];
const same = <T>(value: T): Pair<T> => [value, value];

const WORDS = 'plainwordsofanhonestwriter';

/**
 * Harmless words of the same length, white space and refused characters, and an id only where the
 * original is one: whatever an honest part or schema asks of a text, both give the same answer.
 */
export function harmless(text: string): string {
  let at = 0;
  for (let i = 0; i < text.length; i++) at = (at * 31 + text.charCodeAt(i)) % 65_521;
  let out = '';
  for (const c of text) {
    const word = WORDS.charAt(at++ % WORDS.length);
    if (/[\s,.]/.test(c) || !isCleanText(c)) out += c;
    else if (/[a-z]/.test(c)) out += word;
    else if (/[A-Z]/.test(c)) out += word.toUpperCase();
    else if (/[0-9]/.test(c)) out += '1';
    else if (/[_-]/.test(c)) out += c;
    else out += '~'.repeat(c.length);
  }
  return out;
}
const words = (text: string): Pair<string> => [text, harmless(text)];

/** The text, or as much of it around its mark as `max` allows, without half a letter at an end. */
function fit(text: string, max: number): string {
  if (text.length <= max) return text;
  const from = Math.max(0, Math.min(text.indexOf(MARK), text.length - max));
  let out = text.slice(from, from + max);
  if (/^[\udc00-\udfff]/.test(out)) out = out.slice(1);
  if (/[\ud800-\udbff]$/.test(out)) out = out.slice(0, -1);
  return out;
}

interface Maker {
  dice: Dice;
  languages: readonly string[];
  /** Keys of the pages an address may name. */
  pages: readonly string[];
  imageIds: readonly string[];
  /** Characters that may still be spent on long texts, so that a document stays small. */
  room: number;
  /** For ids that must differ. */
  count: number;
}

/** In Markdown an address that may not be followed makes a document one that is refused. */
const NO_LINK = HOSTILE_TEXTS.filter((text) => !text.includes(']('));

function compose(m: Maker, max: number, markdown = false): string {
  const { dice } = m;
  const pick = () => {
    if (!markdown) return dice.pick(HOSTILE_TEXTS);
    if (dice.chance(0.7)) return dice.pick(NO_LINK);
    const label = dice.pick(['zq7', '<b>zq7</b>', '"zq7', '**zq7**']);
    return `[${label}](${pickAddress(m)[0].replaceAll(' ', '')})`;
  };
  const first = pick();
  // A link that is cut would be another link.
  let out = first.length > max && markdown ? fit(dice.pick(NO_LINK), max) : fit(first, max);
  const wish = dice.chance(0.03) ? 5_000 : dice.chance(0.3) ? 150 : 0;
  const goal = Math.min(wish, max, m.room);
  while (out.length < goal) {
    const next = `${dice.pick([' ', ' ', '\n', '\n\n'])}${pick()}`;
    if (out.length + next.length > max) break;
    out += next;
  }
  m.room -= out.length;
  return out;
}

/** An address the check accepts. */
function pickAddress({ dice, pages }: Maker): Pair<string> {
  if (dice.chance(0.4)) return same(dice.pick(pages));
  if (dice.chance(0.15)) return same(`tel:${dice.pick(PHONES)}`);
  const address = dice.pick(RAW_ADDRESSES);
  const mail = address.toLowerCase().startsWith('mailto:');
  return [address, mail ? 'mailto:plain@example.com' : 'https://plain.example.com/words'];
}

const pickEmail = (dice: Dice): Pair<string> => [dice.pick(EMAILS), 'plain@example.com'];

/** An id that is allowed and not yet used; without the mark, because ids stand in attributes. */
function freshId(m: Maker, prefix: string): string {
  const n = m.count++;
  const name = NATIVE_NAMES[Math.floor(n / 7)];
  return n % 7 === 3 && name !== undefined ? name : `${prefix}${n}`;
}

function makeText(m: Maker, max: number, markdown: boolean): Pair<Text> {
  const both: [Record<string, string>, Record<string, string>] = [{}, {}];
  for (const [i, language] of m.languages.entries()) {
    if (i > 0 && m.dice.chance(0.12)) continue;
    [both[0][language], both[1][language]] = words(compose(m, max, markdown));
  }
  return both;
}

function makeField(m: Maker, { kind, max }: SiteFieldMeta): Pair {
  const { dice } = m;
  switch (kind) {
    case 'text':
    case 'markdown':
      return makeText(m, max, kind === 'markdown');
    case 'plain':
      return dice.chance(0.06) ? same('') : words(compose(m, max));
    case 'address':
      return pickAddress(m);
    case 'time':
      return same(
        `${String(dice.int(0, 23)).padStart(2, '0')}:${String(dice.int(0, 59)).padStart(2, '0')}`,
      );
    case 'email':
      return pickEmail(dice);
    case 'phone':
      return same(dice.pick(PHONES));
    case 'key':
      return same(freshId(m, 'k'));
    case 'image':
      return same(dice.pick(m.imageIds));
  }
}

// ---------- contents, by walking a schema ----------

type Def = z.core.$ZodTypes['_zod']['def'];
const defOf = (schema: z.core.$ZodType): Def => (schema as z.core.$ZodTypes)._zod.def;

/** The bounds a schema of a list or a number has. */
function boundsOf(def: Def): { min: number; max: number; step: number } {
  const out = { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY, step: 1 };
  for (const check of def.checks ?? []) {
    const c = check._zod.def as {
      check: string;
      value?: number;
      inclusive?: boolean;
      minimum?: number;
      maximum?: number;
      length?: number;
    };
    const edge = c.inclusive === false ? 1 : 0;
    if (c.check === 'min_length') out.min = Math.max(out.min, c.minimum ?? 0);
    if (c.check === 'max_length') out.max = Math.min(out.max, c.maximum ?? 0);
    if (c.check === 'length_equals') out.min = out.max = c.length ?? 0;
    if (c.check === 'greater_than') out.min = Math.max(out.min, Number(c.value) + edge);
    if (c.check === 'less_than') out.max = Math.min(out.max, Number(c.value) - edge);
    if (c.check === 'multiple_of') out.step = Number(c.value);
  }
  return out;
}

function make(m: Maker, schema: z.core.$ZodType): Pair {
  const { dice } = m;
  const meta = siteFields.get(schema);
  if (meta) return makeField(m, meta);
  const def = defOf(schema);
  switch (def.type) {
    case 'object': {
      const both: [Record<string, unknown>, Record<string, unknown>] = [{}, {}];
      for (const [name, member] of Object.entries(def.shape)) {
        if (defOf(member).type === 'optional' && dice.chance(0.3)) continue;
        [both[0][name], both[1][name]] = make(m, member);
      }
      return both;
    }
    case 'array': {
      const { min, max } = boundsOf(def);
      const least = Math.max(0, min);
      const more = dice.chance(0.05) ? 10 : 3;
      const items = Array.from({ length: dice.int(least, Math.min(max, least + more)) }, () =>
        make(m, def.element),
      );
      return [items.map((item) => item[0]), items.map((item) => item[1])];
    }
    case 'union':
      return make(m, dice.pick(def.options));
    case 'optional':
      return make(m, def.innerType);
    case 'nullable':
      return dice.chance(0.25) ? same(null) : make(m, def.innerType);
    case 'enum':
      return same(dice.pick(Object.values(def.entries)));
    case 'literal':
      return same(dice.pick(def.values));
    case 'number': {
      const { min, max, step } = boundsOf(def);
      const low = Number.isFinite(min) ? min : Number.isFinite(max) ? max - 1_000 : 0;
      const high = Number.isFinite(max) ? max : low + 1_000;
      const first = Math.ceil(low / step);
      return same(dice.int(first, Math.max(first, Math.floor(high / step))) * step);
    }
    case 'boolean':
      return same(dice.chance(0.5));
    case 'null':
      return same(null);
    default:
      throw new TypeError(`a part may not use the schema type "${def.type}"`);
  }
}

type Tree = Record<string, unknown>;
const isTree = (value: unknown): value is Tree => typeof value === 'object' && value !== null;
const clone = <T>(value: T): T => structuredClone(value);

export function valueAt(root: unknown, path: string): unknown {
  let node = root;
  for (const step of path.split('.')) {
    if (!isTree(node) || !Object.hasOwn(node, step)) return undefined;
    node = node[step];
  }
  return node;
}
/** Sets what stands at a path that exists. */
export function putAt(root: unknown, path: string, value: unknown): void {
  const steps = path.split('.');
  const last = steps.pop() as string;
  const above = steps.length === 0 ? root : valueAt(root, steps.join('.'));
  if (!isTree(above)) throw new RangeError(`nothing at ${path}`);
  above[last] = value;
}

/** Makes the texts fit what the part itself says of them, which may be stricter than its schema. */
function heed(m: Maker, part: PartDef<unknown>, content: Pair): void {
  const [hostile, twin] = content;
  for (const { path, max, markdown } of part.texts(hostile)) {
    const text = valueAt(hostile, path);
    if (!isTree(text)) continue;
    for (const [language, value] of Object.entries(text)) {
      if (typeof value !== 'string') continue;
      const badLink = markdown === true && /\]\((?:javascript|data):/i.test(value);
      if (value.length <= max && !badLink) continue;
      const [a, b] = words(fit(m.dice.pick(NO_LINK), max));
      putAt(hostile, `${path}.${language}`, a);
      putAt(twin, `${path}.${language}`, b);
    }
  }
}

const TEXT_KINDS = new Set(['text', 'markdown', 'plain', 'email', 'address']);

/**
 * A sample with hostile texts in place of its own: all of them, or, where the schema refuses that
 * too (names that must be in an order), each one that it takes.
 */
function fromSample(m: Maker, part: PartDef<unknown>, sample: unknown): Pair {
  const { schema } = part;
  const accepts = (content: Pair) => content.every((side) => schema.safeParse(side).success);
  const honest = clone(sample);
  const places = fieldsOf(schema, sample).filter(({ kind }) => TEXT_KINDS.has(kind));
  // What stays must be right in this site: its languages, its pages.
  for (const { kind, path, value } of places) {
    if (kind === 'address') {
      if (!/^[a-z]+:/i.test(String(value))) putAt(honest, path, m.dice.pick(m.pages));
    } else if (isTree(value)) {
      const spare = Object.values(value)[0];
      putAt(
        honest,
        path,
        Object.fromEntries(
          m.languages.map((l) => [l, Object.hasOwn(value, l) ? value[l] : spare] as const),
        ),
      );
    }
  }
  const replaced = places.map(({ kind, path, max }) => ({
    path,
    value: makeField(m, { kind, max }),
  }));
  const all: Pair = [clone(honest), clone(honest)];
  for (const { path, value } of replaced) {
    putAt(all[0], path, value[0]);
    putAt(all[1], path, value[1]);
  }
  heed(m, part, all);
  if (accepts(all)) return all;

  let content: Pair = same(honest);
  for (const { path, value } of replaced) {
    const next: Pair = [clone(content[0]), clone(content[1])];
    putAt(next[0], path, value[0]);
    putAt(next[1], path, value[1]);
    heed(m, part, next);
    if (accepts(next)) content = next;
  }
  if (!accepts(content)) throw new Error(`${part.key}: its schema refuses its sample`);
  return [clone(content[0]), clone(content[1])];
}

function contentOf(m: Maker, part: PartDef<unknown>, samples: Samples): Pair {
  for (let turn = 0; turn < 3; turn++) {
    const content = make(m, part.schema);
    if (!part.schema.safeParse(content[0]).success) continue;
    heed(m, part, content);
    if (content.every((side) => part.schema.safeParse(side).success)) return content;
  }
  const own = Object.hasOwn(samples, part.key) ? (samples[part.key] ?? []) : [];
  if (own.length === 0) {
    throw new Error(`${part.key}: its schema refuses what is generated, and it has no sample`);
  }
  return fromSample(m, part, m.dice.pick(own));
}

// ---------- data ----------

type Samples = Readonly<Record<string, readonly unknown[]>>;

const DATA_TEXTS = [...HOSTILE_TEXTS, ...UNCLEAN_TEXTS];
/** An id, a time, a date, a number, the word of an enumeration: no text, or not surely one. */
const isCode = (text: string) =>
  text === '' || ID_PATTERN.test(text) || TIME_PATTERN.test(text) || /^[\w:.+-]+$/.test(text);

/** A value of a loader with hostile texts; `rough` also breaks it in places. */
function spoil(dice: Dice, value: unknown, rough: boolean): Pair {
  if (rough && dice.chance(0.12)) return broken(dice);
  if (typeof value === 'string') {
    if (z.regexes.email.test(value)) return pickEmail(dice);
    // One without `+` could be a date or a number.
    if (value.startsWith('+') && PHONE_PATTERN.test(value)) return same(dice.pick(PHONES));
    if (isCode(value) && !(rough && dice.chance(0.2))) return same(value);
    return words(dice.pick(rough ? DATA_TEXTS : HOSTILE_TEXTS));
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => spoil(dice, item, rough));
    return [items.map((item) => item[0]), items.map((item) => item[1])];
  }
  if (!isTree(value)) return same(value);
  const members = Object.entries(value).map(
    ([name, member]) => [name, spoil(dice, member, rough)] as const,
  );
  if (rough && dice.chance(0.1)) members.push(['__proto__', broken(dice)]);
  return [
    Object.fromEntries(members.map(([name, member]) => [name, member[0]])),
    Object.fromEntries(members.map(([name, member]) => [name, member[1]])),
  ];
}

/** A value no part expects. */
function broken(dice: Dice): Pair {
  const text = words(dice.pick(DATA_TEXTS));
  return dice.pick<Pair>([
    same(null),
    same(undefined),
    same(7),
    same(Number.NaN),
    same(true),
    same(''),
    same([]),
    same({}),
    same([null]),
    same([[[[[]]]]]),
    same('__proto__'),
    text,
    [[text[0]], [text[1]]],
    [{ [text[0]]: text[0] }, { [text[1]]: text[1] }],
    [
      { email: text[0], phone: text[0] },
      { email: text[1], phone: text[1] },
    ],
  ]);
}

// ---------- documents ----------

export interface HostileInput {
  parts: readonly PartDef<unknown>[];
  samples: Samples;
  /** Values of the loaders; those of the product when nothing is said. */
  loaded?: Samples;
}
export interface HostileSite {
  doc: SiteDoc;
  twin: SiteDoc;
  data: SiteData;
  /** `data` with harmless words. The page of the twin is made with it, or with `data`. */
  twinData: SiteData;
  imageIds: ReadonlySet<string>;
}

/** What `checkSite` must be told so that it knows the parts and pictures of a document. */
export const optionsFor = (
  parts: readonly PartDef<unknown>[],
  imageIds: ReadonlySet<string>,
): { features: string[]; entitlements: string[]; imageIds: ReadonlySet<string> } => ({
  features: parts.flatMap((part) => part.feature ?? []),
  entitlements: parts.flatMap((part) => part.entitlement ?? []),
  imageIds,
});

/** The variants that together hold the legal details and the privacy text. */
function legalPages(dice: Dice, parts: HostileInput['parts']): string[] {
  const variants = parts.find((part) => part.key === 'legal')?.variants ?? [];
  const two = ['imprint', 'privacy'];
  const ways = [['full'], two].filter((way) => way.every((name) => variants.includes(name)));
  if (ways.length === 0) {
    throw new RangeError('no site is accepted without a part `legal` that is `full`, or both');
  }
  return dice.pick(ways);
}

/**
 * A document that the check accepts with `optionsFor`, with hostile texts in every field that
 * takes text. `parts` must hold a part `legal`. Of `n` parts each one is in at least one of `n`
 * documents with seeds in a row.
 */
export function hostileSite(seed: number, input: HostileInput): HostileSite {
  const { parts, samples, loaded = DATA_SAMPLES } = input;
  const dice = new Dice(seed);
  const legal = legalPages(dice, parts);
  const others = dice.shuffle(['about', 'prices', 'constructor', 'valueof', 'team']);
  const pages = [...['home', ...others].slice(0, dice.int(1, 3)), ...legal.map((v) => `l-${v}`)];
  const imageIds = ['img-1', 'img-2', 'constructor'];
  const m: Maker = {
    dice,
    pages,
    imageIds,
    languages: dice.shuffle(['en', 'ar', ...dice.shuffle(LANGUAGES).slice(0, dice.int(0, 3))]),
    room: 12_000,
    count: 0,
  };
  const known = new Set(imageIds);
  const data: Record<string, Record<string, unknown>>[] = [{}, {}];

  let turn = seed;
  const section = (part: PartDef<unknown>, variant: string): Pair<Tree> => {
    const id = freshId(m, 's');
    const content = contentOf(m, part, samples);
    for (const { kind, value } of fieldsOf(part.schema, content[0])) {
      if (kind === 'image') known.add(String(value));
    }
    for (const key of part.data) {
      const own = Object.hasOwn(loaded, key) ? (loaded[key] ?? []) : [];
      const way = Math.abs(turn++) % 3;
      const value =
        way === 0 || own.length === 0 ? broken(dice) : spoil(dice, dice.pick(own), way === 1);
      for (const side of [0, 1] as const) {
        data[side] = { ...data[side], [id]: { ...data[side]?.[id], [key]: value[side] } };
      }
    }
    const rest = { id, part: part.key, variant, facts: dice.chance(0.5) ? ['f1'] : [] };
    return [
      { ...rest, content: content[0] },
      { ...rest, content: content[1] },
    ];
  };

  const made = pages.map((key, at): Pair<Tree> => {
    const variant = legal[at - (pages.length - legal.length)];
    const sections =
      variant !== undefined
        ? [section(parts.find((part) => part.key === 'legal') as PartDef<unknown>, variant)]
        : Array.from({ length: dice.int(1, 3) }, (_, nth) => {
            const first = at === 0 && nth === 0;
            const part = first
              ? (parts[Math.abs(seed) % parts.length] as PartDef<unknown>)
              : dice.pick(parts);
            return section(part, dice.pick(part.variants));
          });
    const title = makeText(m, 120, false);
    const description = makeText(m, 320, false);
    const path = key === 'home' && dice.chance(0.9) ? '/' : `/${key}${at % 2 ? '/deep' : ''}`;
    const side = (i: 0 | 1): Tree => ({
      key,
      path,
      title: title[i],
      description: description[i],
      noindex: at % 3 === 2,
      sections: sections.map((s) => s[i]),
    });
    return [side(0), side(1)];
  });

  const color = () => `#${dice.int(0, 0xffffff).toString(16).padStart(6, '0')}`;
  const design = {
    colors: designFrom({
      main: dice.chance(0.8) ? color() : null,
      accent: dice.chance(0.5) ? color() : null,
      dark: dice.chance(0.3),
    }),
    radius: dice.pick(['none', 'small', 'large'] as const),
    font: dice.pick(['system', 'manrope', 'alexandria'] as const),
    density: dice.pick(['airy', 'normal'] as const),
    header: dice.pick(['bar', 'center'] as const),
  };
  const name = words(compose(m, 120));
  const maybe = (): Pair => (dice.chance(0.3) ? same(null) : words(compose(m, 200)));
  const details: Record<string, Pair> = {
    companyName: words(compose(m, 200)),
    address: words(compose(m, 300)),
    email: pickEmail(dice),
    phone: dice.chance(0.5) ? same(dice.pick(PHONES)) : maybe(),
    registerName: maybe(),
    registerNumber: maybe(),
    vatNumber: maybe(),
    supervisor: maybe(),
  };
  const nav = dice.shuffle(pages).slice(0, dice.int(0, pages.length));
  const footer = dice.shuffle(pages).slice(0, dice.int(0, pages.length));

  const document = (i: 0 | 1): SiteDoc =>
    // A copy of its own: a wound to one member must not show in another.
    clone({
      format: 1,
      name: name[i],
      languages: m.languages,
      design,
      legal: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value[i]])),
      nav,
      footer,
      pages: made.map((page) => page[i]),
    }) as unknown as SiteDoc;
  return {
    doc: document(0),
    twin: document(1),
    data: data[0] ?? {},
    twinData: data[1] ?? {},
    imageIds: known,
  };
}

// ---------- wounds ----------

/** The place of every value below `value`, as paths. */
function placesOf(value: unknown, above = ''): string[] {
  if (!isTree(value)) return [];
  return Object.entries(value).flatMap(([name, member]) => {
    const path = above === '' ? name : `${above}.${name}`;
    return [path, ...placesOf(member, path)];
  });
}

type Wound = (dice: Dice, sides: Pair<SiteDoc>) => void;

/** Places of a kind, so that each kind of wound finds one it fits. */
const at = (doc: SiteDoc, like: RegExp): string[] => placesOf(doc).filter((p) => like.test(p));
/** Puts a value at one of the places that match; nothing when there is none. */
const put =
  (like: RegExp, value: (dice: Dice, doc: SiteDoc) => Pair): Wound =>
  (dice, sides) => {
    const places = at(sides[0], like);
    if (places.length === 0) return;
    const place = dice.pick(places);
    const both = value(dice, sides[0]);
    putAt(sides[0], place, clone(both[0]));
    putAt(sides[1], place, clone(both[1]));
  };

let deepest: unknown = 'zq7 <b>';
for (let i = 0; i < 300; i++) deepest = i % 2 ? [deepest] : { a: deepest };
const DEEP = deepest;

const WRONG_VALUES: readonly unknown[] = [
  null,
  7,
  -1,
  1e308,
  true,
  '',
  '__proto__',
  'constructor',
  [],
  {},
  [null],
  [[]],
  { en: 7 },
  { en: { en: 'x' } },
  { length: 3 },
  DEEP,
];
/** For ids, keys and languages; the same in both documents, and none is valid. */
const FOREIGN_NAMES: readonly string[] = [
  '"><b>zq7</b>',
  'zq7 onclick=zq7',
  '__proto__',
  '',
  '-zq7',
  'zq7/../x',
  'zq7\u0000',
  `zq7${'a'.repeat(80)}`,
];

const SECTION = String.raw`^pages\.\d+\.sections\.\d+`;
/** Puts unsafe addresses in place of a share of those in the contents. */
const unsafe =
  (share: number): Wound =>
  (dice, sides) => {
    const [doc] = sides;
    const keys = new Set(at(doc, /^pages\.\d+\.key$/).map((place) => valueAt(doc, place)));
    const isAddress = (v: unknown) =>
      typeof v === 'string' && (/^(?:https|mailto|tel):/i.test(v) || keys.has(v));
    for (const place of at(doc, /\.content\./)) {
      if (!isAddress(valueAt(doc, place)) || !dice.chance(share)) continue;
      const address = dice.pick(UNSAFE_ADDRESSES);
      for (const side of sides) putAt(side, place, address);
    }
  };

const WOUNDS: readonly Wound[] = [
  // Wrong types, anywhere, and more often where the frame of a page reads.
  put(/./, (dice) => same(dice.pick(WRONG_VALUES))),
  put(/^\w+$|^pages\.\d+(?:\.\w+)?$/, (dice) => same(dice.pick(WRONG_VALUES))),
  put(new RegExp(String.raw`${SECTION}(?:\.\w+)?$`), (dice) => same(dice.pick(WRONG_VALUES))),
  // Missing members.
  (dice, sides) => {
    const place = dice.pick(at(sides[0], /./));
    for (const side of sides) {
      const [, above = '', last = place] = /^(.*)\.([^.]*)$/.exec(place) ?? [];
      const node = above === '' ? (side as unknown) : valueAt(side, above);
      if (Array.isArray(node)) node.splice(Number(last), 1);
      else if (isTree(node)) delete node[last];
    }
  },
  // A member under a name nobody knows.
  (dice, sides) => {
    const place = dice.pick(at(sides[0], /./));
    const name = dice.pick(['__proto__', '"><b>zq7</b>', 'constructor']);
    for (const side of sides) {
      const node = valueAt(side, place);
      if (!isTree(node) || Array.isArray(node)) continue;
      Object.defineProperty(node, name, {
        value: 'zq7 <b>',
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  },
  // Texts with characters that are refused, and texts that are too long.
  put(/^name$|^legal\.\w+$|\.(?:title|description)\.[\w-]+$|\.content\..*\.[a-z]{2}$/, (dice) =>
    words(dice.chance(0.8) ? dice.pick(UNCLEAN_TEXTS) : dice.pick(HOSTILE_TEXTS).repeat(200)),
  ),
  // Unsafe addresses, in every field or in one, and in Markdown.
  unsafe(1),
  unsafe(0.3),
  put(new RegExp(String.raw`${SECTION}\.content\..*\.[a-z]{2}$`), (dice) => {
    const target = dice.pick(UNSAFE_ADDRESSES);
    // As long as each other: one that is too long must be so in both.
    return [`[zq7](${target}) zq7`, `[abc](${target}) abc`];
  }),
  // Parts and variants that are not there, and the content of one part under the key of another.
  put(new RegExp(String.raw`${SECTION}\.(?:part|variant)$`), (dice, doc) =>
    same(
      dice.chance(0.5)
        ? dice.pick([...FOREIGN_NAMES, 'constructor'])
        : valueAt(doc, dice.pick(at(doc, new RegExp(String.raw`${SECTION}\.(?:part|variant)$`)))),
    ),
  ),
  // Colours.
  put(/^design\.colors\.\w+$/, (dice) =>
    same(
      dice.pick([
        'red;}body{background:url(//zq7.example.com)}',
        '</style><script>zq7</script>',
        'var(--zq7)',
        '#FFF',
        '#12345g',
        '#777777',
        '__proto__',
      ]),
    ),
  ),
  put(/^design\.(?:radius|font|density|header)$/, (dice) =>
    same(dice.pick([...FOREIGN_NAMES, 'constructor', ';}zq7{'])),
  ),
  // Ids and keys, foreign or used twice.
  put(
    new RegExp(String.raw`${SECTION}\.id$|^pages\.\d+\.key$|\.image$|^(?:nav|footer)\.\d+$`),
    (d) => same(d.pick(FOREIGN_NAMES)),
  ),
  put(new RegExp(String.raw`${SECTION}\.id$`), (dice, doc) =>
    same(valueAt(doc, dice.pick(at(doc, new RegExp(String.raw`${SECTION}\.id$`))))),
  ),
  put(/^pages\.\d+\.key$/, (dice, doc) =>
    same(valueAt(doc, dice.pick(at(doc, /^pages\.\d+\.key$/)))),
  ),
  // Paths.
  put(/^pages\.\d+\.path$/, (dice) =>
    same(
      dice.pick(['//zq7.example.com', '/_s/site.js', '/en/x', '/api', 'javascript:zq7', '/"zq7']),
    ),
  ),
  // Languages.
  put(/^languages\.\d+$/, (dice) =>
    same(dice.pick([...FOREIGN_NAMES, 'en', 'xx-YY', 'EN', 'zq7', 'constructor'])),
  ),
  put(/^languages$/, (dice) => same(dice.pick([[], ['zq7'], ['ar', 'ar'], ['fr'], 'en']))),
];

/**
 * A hostile document with one to five wounds, the same in its twin. Most are refused by the check;
 * the renderer must take every one that still has a page.
 */
export function brokenSite(seed: number, input: HostileInput): HostileSite {
  const site = hostileSite(seed, input);
  const dice = new Dice(~seed);
  for (let n = dice.int(1, 5); n > 0; n--) {
    // A wound can take away what the next one needs.
    if (placesOf(site.doc).length > 0) dice.pick(WOUNDS)(dice, [site.doc, site.twin]);
  }
  return site;
}
