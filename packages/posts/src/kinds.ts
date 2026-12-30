// The kinds of post: the eight built in, and the check that a kind of an industry pack passes before
// anybody uses it. The check never runs code of its input (a getter is refused, not read) and lists
// every fault at once. The built-in kinds hold the same rules but for the form of their key.
import { z } from 'zod';
import { freeze } from './rules/index.ts';
import { type KindIssue, NETWORKS, type PostAsk, type PostKind } from './rules.ts';

/** The categories of the knowledge base a kind may name; test/kinds.test.ts holds it equal to theirs. */
const FACT_CATEGORIES: readonly string[] = [
  'services',
  'service_area',
  'hours',
  'licenses',
  'warranties',
  'financing',
  'team',
  'brands',
  'reviews',
  'differentiators',
  'pricing',
  'policies',
  'faq',
  'other',
];

const ask = (key: string, type: PostAsk['type'], required: boolean, name: string): PostAsk => ({
  key,
  type,
  required,
  names: { en: name },
  from: null,
});

type Builtin = Pick<PostKind, 'key' | 'about' | 'asks' | 'facts'> &
  Partial<Pick<PostKind, 'aiPictures' | 'endsWith' | 'automatic'>> & {
    name: string;
    guide: readonly string[];
  };

const builtin = ({ name, guide, ...kind }: Builtin): PostKind => ({
  v: 1,
  names: { en: name },
  aiPictures: false,
  endsWith: null,
  notOn: [],
  automatic: true,
  ...kind,
  guide: { en: guide.join(' ') },
});

export const POST_KINDS: readonly PostKind[] = freeze([
  builtin({
    key: 'arrival',
    name: 'New arrival',
    about: 'unit',
    asks: [ask('unit', 'unit', true, 'Item')],
    facts: ['differentiators', 'warranties'],
    guide: [
      'Say that this item has just arrived and name it exactly as its record does.',
      'Pick the two or three things about it that a buyer would care about most.',
      'Mention what sets this seller apart, or a warranty, only when a fact says so.',
      'Leave out guesses about condition, history, price or availability, and praise that fits any item.',
      'When a detail is missing, do not mention it; write a shorter post about what is known.',
    ],
  }),
  builtin({
    key: 'offer',
    name: 'Offer',
    about: 'business',
    asks: [
      ask('what', 'text', true, 'What is on offer'),
      ask('price', 'money', false, 'Price'),
      ask('off', 'percent', false, 'Discount'),
      ask('until', 'date', true, 'Last day'),
    ],
    facts: ['services', 'pricing', 'financing'],
    endsWith: 'until',
    guide: [
      'Say what is offered, who it helps and the last day it holds.',
      'Give a price or a discount only as it was entered, with its currency, and name conditions that are known.',
      'Mention financing only when a fact describes it.',
      'Leave out pressure, made-up scarcity, former prices and savings nobody stated.',
      'When there is no price or discount, describe the offer without one.',
    ],
  }),
  builtin({
    key: 'news',
    name: 'News',
    about: 'business',
    asks: [ask('what', 'text', false, 'What happened')],
    facts: ['services', 'brands', 'differentiators'],
    aiPictures: true,
    guide: [
      'Tell one piece of news about the business and why it matters to a customer.',
      'Lead with the news itself, in plain words, and keep to what was entered or what the facts say.',
      'Leave out announcements of things that are not decided, claims of being first or best, and filler.',
      'When nothing was entered, take one real thing from the facts, such as a service or a brand, and do not call it new.',
    ],
  }),
  builtin({
    key: 'tip',
    name: 'Tip',
    about: 'business',
    asks: [ask('topic', 'text', false, 'Topic')],
    facts: ['services', 'faq'],
    aiPictures: true,
    guide: [
      'Give one practical tip the reader can use today, close to what the business does.',
      'Explain briefly why it helps. A question customers often ask makes a good start.',
      'Leave out sales talk, advice on health, law or money, and anything that could be unsafe to try.',
      'When no topic is given, choose one from the services or the common questions.',
      'When the facts do not support a tip, keep to general care that no reader could be harmed by.',
    ],
  }),
  builtin({
    key: 'review',
    name: 'Customer review',
    about: 'review',
    asks: [],
    facts: ['reviews'],
    guide: [
      'Share what a customer said, faithfully, and thank them.',
      'Quote only words that stand in the review, without improving or joining them.',
      'Leave out the full name and other personal details of the writer, and claims the review does not make.',
      'When there are no exact words to quote, say in general what was appreciated, without quotation marks.',
      'Never invent a review, a rating or a customer.',
    ],
  }),
  builtin({
    key: 'event',
    name: 'Event',
    about: 'business',
    asks: [
      ask('what', 'text', true, 'Event'),
      ask('on', 'date', true, 'Day'),
      ask('where', 'text', false, 'Place'),
    ],
    facts: ['services', 'service_area'],
    aiPictures: true,
    endsWith: 'on',
    guide: [
      'Say what happens, on which day and where, and why it is worth coming.',
      'Put the day early so that it is not missed, and tell what a visitor can expect.',
      'Leave out times, prices, guests or gifts that were not entered.',
      'When no place is given, do not name one and do not assume it is at the business.',
    ],
  }),
  builtin({
    key: 'hours',
    name: 'Opening hours',
    about: 'business',
    asks: [
      ask('what', 'text', true, 'What changes'),
      ask('from', 'date', true, 'From'),
      ask('until', 'date', false, 'Until'),
    ],
    facts: ['hours'],
    aiPictures: true,
    guide: [
      'Say clearly what changes about the opening hours and from which day, and until which day when given.',
      'Keep it short and friendly; the reader wants to know when to come.',
      'Leave out reasons that were not entered and any hours that neither the entry nor the facts state.',
      'When the usual hours are not known, give only the change. When no last day is given, do not guess one.',
    ],
  }),
  builtin({
    key: 'team',
    name: 'Our team',
    about: 'business',
    asks: [ask('what', 'text', false, 'What to tell')],
    facts: ['team'],
    automatic: false,
    guide: [
      'Introduce a person or the people who do the work, warmly and in a few lines.',
      'Say what they help customers with, from what was entered or what the facts say.',
      'Leave out age, health, family, home, pay and anything else private.',
      'Name a person only when the entry or a fact does.',
      'When little is known, write about the work of the team and invent no story or quote.',
    ],
  }),
]);

const names = z.record(z.string(), z.string());
const form = z.strictObject({
  key: z.string(),
  v: z.literal(1),
  names,
  about: z.enum(['business', 'unit', 'review']),
  asks: z.array(
    z.strictObject({
      key: z.string(),
      type: z.enum(['text', 'money', 'percent', 'date', 'unit']),
      required: z.boolean(),
      names,
      from: z.nullable(z.string()),
    }),
  ),
  facts: z.array(z.string()),
  guide: names,
  aiPictures: z.boolean(),
  endsWith: z.nullable(z.string()),
  notOn: z.array(z.string()),
  automatic: z.boolean(),
});

const PART = '[a-z][a-z0-9_]{0,39}';
const PACK_KEY = new RegExp(`^pack\\.${PART}\\.${PART}$`);
const ASK_KEY = new RegExp(`^${PART}$`);
/** A well-formed BCP 47 tag, without the old irregular ones. */
const LANGUAGE_TAG =
  /^(?:(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z0-9]{5,8}|\d[a-z0-9]{3}))*(?:-[0-9a-wyz](?:-[a-z0-9]{2,8})+)*(?:-x(?:-[a-z0-9]{1,8})+)?|x(?:-[a-z0-9]{1,8})+)$/i;

const MOST = { name: 60, guide: 1500, askName: 80, asks: 12, facts: 14, bytes: 32_768 };
/** How far a value is copied before it counts as too long or wrong: far beyond any kind that passes. */
const COPY = { depth: 8, values: 40_000, signs: 1_000_000 };

type Bag = Readonly<Record<string, unknown>>;
type Report = (path: string, code: string) => void;

const isBag = (x: unknown): x is Bag => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The most characters of a member's name that a path repeats: thousands of faults may stand under one. */
const STEP = 80;
const join = (path: string, key: PropertyKey) => {
  const step = String(key).slice(0, STEP);
  return path === '' ? step : `${path}.${step}`;
};
const isPrototypeKey = (key: string) => key === 'prototype' || key in Object.prototype;
/** Half of a surrogate pair standing alone. */
const isBroken = (text: string) => /\p{Surrogate}/u.test(text);

/**
 * `input` as plain data: only what JSON could hold, read from descriptors. What is anything else is
 * reported and stands as null. `tooBig`: the copy stopped, so nothing more can be said.
 */
function plainCopy(input: unknown, report: Report): { value: unknown; tooBig: boolean } {
  let values = 0;
  let signs = 0;
  let tooBig = false;
  const refuse = (path: string) => {
    report(path, 'form');
    return null;
  };
  const copy = (value: unknown, path: string, depth: number): unknown => {
    values += 1;
    if (typeof value === 'string') signs += value.length;
    if (values > COPY.values || signs > COPY.signs) tooBig = true;
    if (tooBig) return null;
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : refuse(path);
    if (typeof value === 'string') return isBroken(value) ? refuse(path) : value;
    if (typeof value !== 'object' || depth >= COPY.depth) return refuse(path);
    try {
      return Array.isArray(value) ? list(value, path, depth) : object(value, path, depth);
    } catch {
      // A proxy whose traps throw.
      return refuse(path);
    }
  };
  const member = (from: object, key: PropertyKey, path: string, depth: number): unknown => {
    const own = Object.getOwnPropertyDescriptor(from, key);
    return own?.enumerable && 'value' in own ? copy(own.value, path, depth + 1) : refuse(path);
  };
  const list = (from: readonly unknown[], path: string, depth: number): unknown => {
    const { length } = from;
    if (length > COPY.values) {
      tooBig = true;
      return null;
    }
    // Its indexes and `length`, and no member besides.
    if (Reflect.ownKeys(from).length > length + 1) report(path, 'form');
    const out: unknown[] = [];
    for (let i = 0; i < length && !tooBig; i += 1) {
      out.push(member(from, String(i), join(path, i), depth));
    }
    return out;
  };
  const object = (from: object, path: string, depth: number): unknown => {
    const prototype = Object.getPrototypeOf(from);
    if (prototype !== Object.prototype && prototype !== null) return refuse(path);
    const out: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(from)) {
      if (tooBig) break;
      if (typeof key !== 'string' || isPrototypeKey(key)) {
        report(join(path, key), 'form');
        continue;
      }
      signs += key.length;
      out[key] = member(from, key, join(path, key), depth);
    }
    return out;
  };
  const value = copy(input, '', 0);
  return { value, tooBig };
}

/** The length of `text` in bytes of UTF-8. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const sign of text) {
    const code = sign.codePointAt(0) as number;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function languageFaults(map: unknown, path: string, most: number, report: Report): void {
  if (!isBag(map)) return;
  if (!Object.hasOwn(map, 'en')) report(path, 'language');
  for (const [tag, text] of Object.entries(map)) {
    if (!LANGUAGE_TAG.test(tag)) report(join(path, tag), 'language');
    if (typeof text !== 'string') continue;
    if (text.trim() === '') report(join(path, tag), 'language');
    if ([...text].length > most) report(join(path, tag), 'too_long');
  }
}

function askFaults(asks: readonly unknown[], report: Report): void {
  if (asks.length > MOST.asks) report('asks', 'too_long');
  const seen = new Set<string>();
  for (const [i, one] of asks.entries()) {
    if (!isBag(one)) continue;
    const { key } = one;
    if (typeof key === 'string') {
      // A name that every object has would answer for a member nobody gave.
      if (isPrototypeKey(key)) report(`asks.${i}.key`, 'form');
      else if (!ASK_KEY.test(key) || seen.has(key)) report(`asks.${i}.key`, 'key');
      seen.add(key);
    }
    languageFaults(one.names, `asks.${i}.names`, MOST.askName, report);
  }
}

/** The names of a list that are none of `known`. */
function unknownNames(
  list: unknown,
  known: readonly string[],
  path: string,
  code: string,
  report: Report,
): void {
  if (!Array.isArray(list)) return;
  for (const [i, name] of list.entries()) {
    if (typeof name === 'string' && !known.includes(name)) report(`${path}.${i}`, code);
  }
}

/** The rules beyond the form; each looks only at members of the type it needs. */
function ruleFaults(kind: Bag, report: Report): void {
  const { key, about, endsWith } = kind;
  const asks: readonly unknown[] = Array.isArray(kind.asks) ? kind.asks : [];
  const facts: readonly unknown[] = Array.isArray(kind.facts) ? kind.facts : [];
  const typed = asks.filter(isBag);

  if (typeof key === 'string' && !PACK_KEY.test(key)) report('key', 'key');
  languageFaults(kind.names, 'names', MOST.name, report);
  languageFaults(kind.guide, 'guide', MOST.guide, report);
  askFaults(asks, report);
  if (facts.length > MOST.facts) report('facts', 'too_long');
  unknownNames(facts, FACT_CATEGORIES, 'facts', 'facts', report);
  unknownNames(kind.notOn, NETWORKS, 'notOn', 'network', report);

  // A made picture could show what is not there, or a number nobody gave.
  const real = typed.some((a) => a.type === 'unit' || a.type === 'money' || a.type === 'percent');
  if (kind.aiPictures === true && (about === 'unit' || about === 'review' || real)) {
    report('aiPictures', 'ai_pictures');
  }
  if (typeof endsWith === 'string' && !typed.some((a) => a.key === endsWith && a.type === 'date')) {
    report('endsWith', 'ends_with');
  }
  // A post about people waits for a person.
  if (kind.automatic === true && typeof key === 'string' && key.endsWith('.team')) {
    report('automatic', 'automatic');
  }
  if (about === 'unit' && !typed.some((a) => a.type === 'unit' && a.required === true)) {
    report('about', 'about');
  }
}

/** Every fault of a kind of a pack; none: it may be used. */
export function checkPostKind(input: unknown): KindIssue[] {
  const found = new Map<string, KindIssue>();
  const report: Report = (path, code) => {
    found.set(JSON.stringify([path, code]), { path, code });
  };
  const { value, tooBig } = plainCopy(input, report);
  if (tooBig) {
    report('', 'too_long');
  } else {
    if (utf8Length(JSON.stringify(value)) > MOST.bytes) report('', 'too_long');
    for (const issue of form.safeParse(value).error?.issues ?? []) {
      const path = issue.path.reduce<string>(join, '');
      if (issue.code !== 'unrecognized_keys') report(path, 'form');
      else for (const key of issue.keys) report(join(path, key), 'form');
    }
    if (isBag(value)) ruleFaults(value, report);
  }
  return [...found.values()];
}
