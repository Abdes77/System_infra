// `toUbl` under a seeded fuzz (T15XS10): every text member the writer emits comes out as XML that
// the strict `readXml` reads, and reads back to exactly the same text; a text of white space only
// leaves no element; no raw control character but line feeds is printed; every character XML 1.0
// forbids is refused with a RangeError naming its code point. The documents are built from the six
// samples. `MEMBERS` lists every string member of the model with how it is treated here, and the
// first test fails when a sample holds a string member that is neither fuzzed nor excluded.
import { describe, expect, it } from 'vitest';
import type { EInvoice } from '../src/index.ts';
import { toUbl } from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';
import { type ReadNode, readXml } from './xml-read.ts';

const SEED = 20261209;
const COUNT = 2400;

/** mulberry32: a small seeded PRNG, numbers in [0, 1). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pieces of the random texts: markup, references, white space, diacritics, right to left, astral. */
const ALPHABET: readonly string[] = [
  '&',
  '<',
  '>',
  '"',
  "'",
  '\t',
  '\n',
  '\r',
  ']]>',
  '--',
  '<!--',
  '&amp;',
  'é',
  'Å',
  'ø',
  'ü',
  'ש',
  'ל',
  'م',
  'ع',
  '\u{1F600}',
  'a',
  'b',
  'Z',
  '7',
  ' ',
  '.',
];

/** The code points of each piece, taken apart once. */
const LETTERS = ALPHABET.map((piece) => Array.from(piece));

/** A text of 0 to 40 characters (code points) from `ALPHABET`. */
function randomText(rnd: () => number): string {
  const target = Math.floor(rnd() * 41);
  const out: string[] = [];
  while (out.length < target) {
    out.push(...(LETTERS[Math.floor(rnd() * LETTERS.length)] as string[]));
  }
  return out.slice(0, target).join('');
}

type Kind = 'fuzzed' | 'enumerated' | 'decimal';

/**
 * Every string member of the model, as a path with `[]` for a list entry. `fuzzed` members get
 * random texts. The others are excluded from the random texts, with the reason: `decimal` members
 * are validated by `toUbl` as decimal text; `enumerated` members (codes, dates) instead get the one
 * fixed text `FIXED`, which must come out escaped and read back unchanged.
 */
const MEMBERS: Record<string, { kind: Kind; reason?: string }> = {
  number: { kind: 'fuzzed' },
  buyerReference: { kind: 'fuzzed' },
  orderReference: { kind: 'fuzzed' },
  note: { kind: 'fuzzed' },
  paymentTerms: { kind: 'fuzzed' },
  'preceding.number': { kind: 'fuzzed' },
  'paymentMeans.accountId': { kind: 'fuzzed' },
  'paymentMeans.bic': { kind: 'fuzzed' },
  'paymentMeans.paymentId': { kind: 'fuzzed' },
  'lines[].id': { kind: 'fuzzed' },
  'lines[].unitCode': { kind: 'fuzzed' },
  'lines[].itemName': { kind: 'fuzzed' },
  'lines[].description': { kind: 'fuzzed' },
  'taxRows[].exemptionCode': { kind: 'fuzzed' },
  'taxRows[].exemptionText': { kind: 'fuzzed' },
  'lines[].quantity': { kind: 'decimal', reason: 'toUbl validates it as decimal text' },
  'lines[].rate': { kind: 'decimal', reason: 'toUbl validates it as decimal text' },
  'taxRows[].rate': { kind: 'decimal', reason: 'toUbl validates it as decimal text' },
  issueDate: { kind: 'enumerated', reason: 'a date' },
  dueDate: { kind: 'enumerated', reason: 'a date' },
  deliveryDate: { kind: 'enumerated', reason: 'a date' },
  'preceding.issueDate': { kind: 'enumerated', reason: 'a date' },
  currency: { kind: 'enumerated', reason: 'an ISO 4217 code' },
  taxCurrency: { kind: 'enumerated', reason: 'an ISO 4217 code' },
  deliveryCountry: { kind: 'enumerated', reason: 'an ISO 3166 code' },
  'paymentMeans.code': { kind: 'enumerated', reason: 'a UNCL4461 code' },
  'paymentMeans.accountScheme': { kind: 'enumerated', reason: 'chooses the branch; not written' },
  'lines[].category': { kind: 'enumerated', reason: 'a UNCL5305 code' },
  'taxRows[].category': { kind: 'enumerated', reason: 'a UNCL5305 code' },
};
for (const p of ['seller', 'buyer']) {
  for (const m of [
    'name',
    'vatId',
    'legalId',
    'legalIdScheme',
    'taxRegistrationId',
    'addressLines[]',
    'city',
    'postalCode',
    'endpointId',
    'endpointScheme',
    'email',
  ]) {
    MEMBERS[`${p}.${m}`] = { kind: 'fuzzed' };
  }
  MEMBERS[`${p}.country`] = { kind: 'enumerated', reason: 'an ISO 3166 code' };
}

/** The one text the enumerated members get: the five characters `escapeXml` turns into entities. */
const FIXED = `X&<>"'Y`;
const FIXED_ESCAPED = 'X&amp;&lt;&gt;&quot;&apos;Y';

/** Characters XML 1.0 forbids: C0 controls but tab, line feed, carriage return; lone surrogates; U+FFFE, U+FFFF. */
const FORBIDDEN: readonly number[] = [
  ...Array.from({ length: 0x20 }, (_, i) => i).filter((c) => c !== 9 && c !== 10 && c !== 13),
  0xd800,
  0xdc00,
  0xfffe,
  0xffff,
];

type Path = (string | number)[];

const BLANK = /^[ \t\n\r]*$/;
const given = (v: unknown): v is string => typeof v === 'string' && !BLANK.test(v);

function pattern(path: Path): string {
  return path
    .map((s) => (typeof s === 'number' ? '[]' : `.${s}`))
    .join('')
    .replace(/^\./, '')
    .replace(/\.\[\]/g, '[]');
}

function get(doc: unknown, path: Path): unknown {
  let o: unknown = doc;
  for (const s of path)
    o = o === null || o === undefined ? undefined : (o as Record<string, unknown>)[s];
  return o;
}

function set(doc: unknown, path: Path, value: unknown): void {
  const parent = get(doc, path.slice(0, -1)) as Record<string | number, unknown>;
  parent[path[path.length - 1] as string | number] = value;
}

/** The members with their paths taken apart, once and not for each document. */
const STEPS = Object.entries(MEMBERS).map(([p, { kind }]) => ({
  kind,
  parts: p.split('.').flatMap((s) => (s.endsWith('[]') ? [s.slice(0, -2), '[]'] : [s])),
}));

/** The concrete paths of the members of `kinds` in `doc`, where their aggregate exists. */
function targets(doc: EInvoice, kinds: readonly Kind[]): Path[] {
  const out: Path[] = [];
  for (const { kind, parts } of STEPS) {
    if (!kinds.includes(kind)) continue;
    let paths: Path[] = [[]];
    for (const part of parts) {
      const next: Path[] = [];
      for (const base of paths) {
        if (part === '[]') {
          const list = get(doc, base);
          if (Array.isArray(list)) for (let i = 0; i < list.length; i++) next.push([...base, i]);
        } else {
          const parent = get(doc, base);
          if (parent !== null && typeof parent === 'object') next.push([...base, part]);
        }
      }
      paths = next;
    }
    out.push(...paths);
  }
  return out;
}

/**
 * The string members `toUbl` writes for `doc`, by model path, with the writer's conditions: no
 * member of an absent aggregate; BG-3 only with a number; a scheme only with its id; BT-32 for the
 * seller only; the BIC only with the scheme `iban` and an account id; a credit note's due date
 * only with payment means; `Percent` (the rate) not for category `O`.
 */
function emitted(doc: EInvoice): [string, string][] {
  const out: [string, string][] = [];
  const add = (path: string, v: unknown) => {
    if (typeof v === 'string') out.push([path, v]);
  };
  const credit = doc.typeCode === 381;
  add('number', doc.number);
  add('issueDate', doc.issueDate);
  if (!credit || doc.paymentMeans) add('dueDate', doc.dueDate);
  add('note', doc.note);
  add('paymentTerms', doc.paymentTerms);
  add('currency', doc.currency);
  add('taxCurrency', doc.taxCurrency);
  add('buyerReference', doc.buyerReference);
  add('orderReference', doc.orderReference);
  if (doc.preceding && given(doc.preceding.number)) {
    add('preceding.number', doc.preceding.number);
    add('preceding.issueDate', doc.preceding.issueDate);
  }
  for (const key of ['seller', 'buyer'] as const) {
    const p = doc[key];
    add(`${key}.name`, p.name);
    add(`${key}.vatId`, p.vatId);
    add(`${key}.legalId`, p.legalId);
    if (given(p.legalId)) add(`${key}.legalIdScheme`, p.legalIdScheme);
    if (key === 'seller') add(`${key}.taxRegistrationId`, p.taxRegistrationId);
    p.addressLines.forEach((l, i) => {
      add(`${key}.addressLines[${i}]`, l);
    });
    add(`${key}.city`, p.city);
    add(`${key}.postalCode`, p.postalCode);
    add(`${key}.country`, p.country);
    add(`${key}.endpointId`, p.endpointId);
    if (given(p.endpointId)) add(`${key}.endpointScheme`, p.endpointScheme);
    add(`${key}.email`, p.email);
  }
  add('deliveryDate', doc.deliveryDate);
  add('deliveryCountry', doc.deliveryCountry);
  const pm = doc.paymentMeans;
  if (pm) {
    add('paymentMeans.code', pm.code);
    add('paymentMeans.paymentId', pm.paymentId);
    add('paymentMeans.accountId', pm.accountId);
    if (given(pm.accountId) && pm.accountScheme === 'iban') add('paymentMeans.bic', pm.bic);
  }
  doc.taxRows.forEach((r, i) => {
    add(`taxRows[${i}].category`, r.category);
    if (r.category !== 'O') add(`taxRows[${i}].rate`, r.rate);
    add(`taxRows[${i}].exemptionCode`, r.exemptionCode);
    add(`taxRows[${i}].exemptionText`, r.exemptionText);
  });
  doc.lines.forEach((l, i) => {
    add(`lines[${i}].id`, l.id);
    add(`lines[${i}].quantity`, l.quantity);
    add(`lines[${i}].unitCode`, l.unitCode);
    add(`lines[${i}].description`, l.description);
    add(`lines[${i}].itemName`, l.itemName);
    add(`lines[${i}].category`, l.category);
    if (l.category !== 'O') add(`lines[${i}].rate`, l.rate);
  });
  return out;
}

function dotted(path: Path): string {
  return path
    .map((s) => (typeof s === 'number' ? `[${s}]` : `.${s}`))
    .join('')
    .replace(/^\./, '');
}

/** Every text and attribute value of the read tree. */
function readValues(node: ReadNode, out: string[] = []): string[] {
  for (const [, v] of node.attrs) out.push(v);
  if (node.text !== null) out.push(node.text);
  for (const c of node.children) readValues(c, out);
  return out;
}

/** True when `xml` holds a raw C0 control character other than a line feed (tab and carriage return included). */
function rawControl(xml: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
  return /[\x00-\x09\x0b-\x1f]/.test(xml);
}

/** Writes `doc`, reads it back and checks every emitted text; returns how many texts were checked. */
function roundTrip(doc: EInvoice, texts = emitted(doc)): number {
  const xml = toUbl(doc);
  expect(rawControl(xml)).toBe(false);
  const values = readValues(readXml(xml).root);
  const found = new Set(values);
  // A text of white space only leaves no element and no attribute.
  expect(values.filter((v) => BLANK.test(v))).toEqual([]);
  let checked = 0;
  for (const [path, text] of texts) {
    if (!given(text)) continue;
    if (!found.has(text)) throw new Error(`${path} ${JSON.stringify(text)} not read back`);
    checked += 1;
  }
  return checked;
}

function sample(name: string): EInvoice {
  return structuredClone(SAMPLES[name] as EInvoice);
}

/** Document `n` of the fuzz: a sample with random texts, now and then without payment means or with BG-3. */
function fuzzed(n: number, rnd: () => number): EInvoice {
  const doc = sample(SAMPLE_NAMES[n % SAMPLE_NAMES.length] as string);
  if (rnd() < 0.15) doc.paymentMeans = null;
  if (!doc.preceding && rnd() < 0.2) doc.preceding = { number: '', issueDate: '2026-11-01' };
  for (const party of [doc.seller, doc.buyer]) {
    party.addressLines = Array.from({ length: Math.floor(rnd() * 4) }, () => '');
  }
  for (const path of targets(doc, ['fuzzed'])) {
    const r = rnd();
    if (r < 0.05) set(doc, path, null);
    else if (r >= 0.15) set(doc, path, randomText(rnd));
  }
  return doc;
}

describe('toUbl fuzz: escaping', () => {
  it('classifies every string member of every sample', () => {
    const unknown: string[] = [];
    const walk = (v: unknown, path: Path, name: string) => {
      if (typeof v === 'string') {
        if (!MEMBERS[pattern(path)]) unknown.push(`${name}: ${dotted(path)}`);
      } else if (Array.isArray(v)) {
        v.forEach((x, i) => {
          walk(x, [...path, i], name);
        });
      } else if (v !== null && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) walk(x, [...path, k], name);
      }
    };
    for (const name of SAMPLE_NAMES) walk(SAMPLES[name], [], name);
    expect(unknown).toEqual([]);
    for (const [p, m] of Object.entries(MEMBERS)) {
      if (m.kind !== 'fuzzed') expect(m.reason, p).toBeTruthy();
    }
  });

  it(`seed ${SEED}: ${COUNT} documents with random texts read back unchanged`, () => {
    const rnd = prng(SEED);
    let checked = 0;
    let blanks = 0;
    for (let n = 0; n < COUNT; n++) {
      const doc = fuzzed(n, rnd);
      const texts = emitted(doc);
      const read = roundTrip(doc, texts);
      blanks += texts.length - read;
      checked += read;
    }
    // Every document has dozens of texts; white-space-only and empty texts occur too.
    expect(checked).toBeGreaterThan(COUNT * 20);
    expect(blanks).toBeGreaterThan(COUNT);
    console.info(
      `fuzz: seed ${SEED}, ${COUNT} documents, ${checked} texts checked, ${blanks} blank`,
    );
  });

  it('writes the fixed text of every enumerated member escaped and reads it back', () => {
    for (const name of SAMPLE_NAMES) {
      const doc = sample(name);
      const paths = targets(doc, ['enumerated']).filter((p) => typeof get(doc, p) === 'string');
      for (const p of paths) set(doc, p, FIXED);
      const xml = toUbl(doc);
      const written = emitted(doc).filter(
        ([path]) => MEMBERS[pattern(parse(path))]?.kind === 'enumerated',
      );
      expect(written.length).toBeGreaterThan(5);
      for (const [, text] of written) expect(text).toBe(FIXED);
      expect(xml).toContain(`>${FIXED_ESCAPED}<`);
      expect(xml).toContain(`currencyID="${FIXED_ESCAPED}"`);
      expect(xml.includes(FIXED)).toBe(false);
      roundTrip(doc);
    }
  });

  it('refuses each character XML 1.0 forbids in each member it writes, naming the code point', () => {
    let refused = 0;
    let unwritten = 0;
    for (const name of SAMPLE_NAMES) {
      const base = sample(name);
      // BG-3 and the buyer's BT-32 exist so that their members are tried too.
      if (!base.preceding) base.preceding = { number: 'P-1', issueDate: '2026-11-01' };
      base.buyer.taxRegistrationId = 'T';
      for (const path of targets(base, ['fuzzed', 'enumerated', 'decimal'])) {
        // An enumerated member the sample leaves null stays null (a tax currency needs its digits).
        if (MEMBERS[pattern(path)]?.kind === 'enumerated' && get(base, path) === null) continue;
        for (const code of FORBIDDEN) {
          const doc = structuredClone(base);
          set(doc, path, `a${String.fromCharCode(code)}b`);
          const where = dotted(path);
          const written = emitted(doc).some(([p]) => p === where);
          if (!written) {
            expect(() => toUbl(doc), where).not.toThrow();
            unwritten += 1;
            continue;
          }
          const hex = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
          let error: unknown = null;
          try {
            toUbl(doc);
          } catch (e) {
            error = e;
          }
          expect(error, `${where} ${hex}`).toBeInstanceOf(RangeError);
          if (MEMBERS[pattern(path)]?.kind !== 'decimal') {
            expect((error as RangeError).message, where).toContain(hex);
          }
          refused += 1;
        }
      }
    }
    expect(refused).toBeGreaterThan(5000);
    // The buyer's BT-32, the BIC of a giro account and the account scheme: not written, not refused.
    expect(unwritten).toBeGreaterThan(0);
  });
});

/** `taxRows[0].rate` to a path. */
function parse(dottedPath: string): Path {
  const out: Path = [];
  for (const m of dottedPath.matchAll(/([A-Za-z]+)|\[(\d+)\]/g)) {
    out.push(m[1] !== undefined ? m[1] : Number(m[2]));
  }
  return out;
}
