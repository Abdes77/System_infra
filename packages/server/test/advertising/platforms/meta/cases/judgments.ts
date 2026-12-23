// Four judgments on plain values: which place needs the two European names, what becomes of the names
// that stand in an account (Q41.1547), what limit of an account is asked for and how the answer is
// judged (Q41.1548), and which operation can raise spending (Q41.1508, 2). The files were written before
// that code, by somebody who does not write it; what builds a judgment runs every case and changes none.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export interface Country {
  /** ISO 3166-1, and XK. */
  code: string;
  name: string;
  /** One of the 34 places where Meta wants both names. */
  europe: boolean;
  /** Not one of them, with land at most 80 km from land of one: here a circle on the map needs both names. */
  near: boolean;
  /** To the nearest of the 34, rounded down; 0: a shared border, or one of them itself; null: over 300. */
  km: number | null;
}
export interface Countries {
  /** The day it was measured, and how. */
  checked: string;
  how: string;
  countries: Country[];
}

export interface NamesCase {
  id: string;
  origin: 'managed' | 'connected';
  /** The customer's; null: nobody told us. */
  legalName: string | null;
  /** Our own company's; null: staff did not enter it, or it does not matter (connected). */
  payerName: string | null;
  /** What Meta has in the account now. */
  stands: { payor: string | null; beneficiary: string | null };
  /** 'missing': neither stands there; 'half': one of them; 'same': both as we would set them; 'other': both, but not so. */
  state: 'same' | 'missing' | 'other' | 'half';
  then:
    | { keep: true }
    | { set: { payor: string; beneficiary: string } }
    | { refuse: 'dsa_name_missing' | 'our_name_missing' | 'dsa_name_too_long' | 'dsa_unclear' };
}

/** All amounts are our minor units. */
export interface Cap {
  amountMinor: number;
  spentMinor: number;
}
interface InCurrency {
  id: string;
  currency: string;
  /** Of our minor units. */
  digits: number;
}
/** What the wire writes for two amounts, and what that is worth. */
export interface AskCase extends InCurrency {
  spentMinor: number;
  moreMinor: number;
  /** `spend_cap` in the body. */
  writes: string;
  /** `writes` in our minor units. */
  askedMinor: number;
}
/** What is handed to the wire, or why no limit is changed. */
export interface RequestCase extends InCurrency {
  /** The limit read just before; null: none. */
  before: Cap | null;
  ownSpentMinor: number | null;
  /** What the change names. */
  moreMinor: number;
  shareLeftMinor: number | null;
  /** What the first request asked for, when this is the second; else null. */
  atMost: number | null;
  then:
    | { spentMinor: number; moreMinor: number }
    | { refuse: 'share_unknown' | 'share_used_up' | 'spent_unknown' };
}
/** What a look at the account says after a limit was set. */
export interface JudgeCase {
  id: string;
  askedMinor: number;
  wholeUnitMinor: number;
  /** The spent amount that the request was reckoned from. */
  usedSpentMinor: number;
  after: Cap | null;
  /** A look after the second request (`cap_check`). */
  second: boolean;
  /** The account had no limit before this change. */
  first: boolean;
  /** Our own figures at this look; null: a day is missing by now, which is never taken as 0. */
  ownSpentMinor: number | null;
  /** Since the limit was set that is looked for. */
  sinceSetMs: number;
  then:
    | 'done'
    | { lookAgainMs: number }
    | { again: { spentMinor: number } }
    | { refuse: 'not_confirmed' | 'cap_unclear' };
}
/** Whether a campaign may start under the limit that stands there. */
export interface StartCase {
  id: string;
  cap: Cap | null;
  shareLeftMinor: number | null;
  wholeUnitMinor: number;
  ok: boolean;
}
export interface CapCases {
  ask: AskCase[];
  request: RequestCase[];
  judge: JudgeCase[];
  start: StartCase[];
}

/** 'read' changes nothing; 'setup' changes something that spends nothing by itself. */
export type Raising = 'read' | 'setup' | 'lowers' | 'raises';

const id = z.string().regex(/^[a-z0-9]+(_[a-z0-9]+)*$/);
const minor = z.int().min(0);
const cap = z.strictObject({ amountMinor: minor.min(1), spentMinor: minor }).nullable();
const text = z.string().nullable();
const refuse = <const T extends readonly string[]>(codes: T) =>
  z.strictObject({ refuse: z.enum(codes) });
const inCurrency = {
  id,
  currency: z.string().regex(/^[A-Z]{3}$/),
  digits: z.int().min(0).max(4),
};

const country = z.strictObject({
  code: z.string().regex(/^[A-Z]{2}$/),
  name: z.string().min(1),
  europe: z.boolean(),
  near: z.boolean(),
  km: z.int().min(0).max(300).nullable(),
});
const countriesFile = z.strictObject({
  checked: z.iso.date(),
  how: z.string().min(1),
  countries: z.array(z.unknown()).min(1),
});
const namesCase = z.strictObject({
  id,
  origin: z.enum(['managed', 'connected']),
  legalName: text,
  payerName: text,
  stands: z.strictObject({ payor: text, beneficiary: text }),
  state: z.enum(['same', 'missing', 'other', 'half']),
  // biome-ignore lint/suspicious/noThenProperty: the name in the files, as in errors.json.
  then: z.union([
    z.strictObject({ keep: z.literal(true) }),
    z.strictObject({ set: z.strictObject({ payor: z.string(), beneficiary: z.string() }) }),
    refuse(['dsa_name_missing', 'our_name_missing', 'dsa_name_too_long', 'dsa_unclear']),
  ]),
});
const askCase = z.strictObject({
  ...inCurrency,
  spentMinor: minor,
  moreMinor: minor,
  writes: z.string(),
  askedMinor: minor,
});
const requestCase = z.strictObject({
  ...inCurrency,
  before: cap,
  ownSpentMinor: minor.nullable(),
  moreMinor: minor,
  shareLeftMinor: minor.nullable(),
  atMost: minor.nullable(),
  // biome-ignore lint/suspicious/noThenProperty: the name in the files, as in errors.json.
  then: z.union([
    z.strictObject({ spentMinor: minor, moreMinor: minor }),
    refuse(['share_unknown', 'share_used_up', 'spent_unknown']),
  ]),
});
const judgeCase = z.strictObject({
  id,
  askedMinor: minor,
  wholeUnitMinor: minor.min(1),
  usedSpentMinor: minor,
  after: cap,
  second: z.boolean(),
  first: z.boolean(),
  ownSpentMinor: minor.nullable(),
  sinceSetMs: minor,
  // biome-ignore lint/suspicious/noThenProperty: the name in the files, as in errors.json.
  then: z.union([
    z.literal('done'),
    z.strictObject({ lookAgainMs: minor.min(1) }),
    z.strictObject({ again: z.strictObject({ spentMinor: minor }) }),
    refuse(['not_confirmed', 'cap_unclear']),
  ]),
});
const startCase = z.strictObject({
  id,
  cap,
  shareLeftMinor: minor.nullable(),
  wholeUnitMinor: minor.min(1),
  ok: z.boolean(),
});
const rows = z.array(z.unknown()).min(1);
const capFile = z.strictObject({ ask: rows, request: rows, judge: rows, start: rows });

/** Each row alone, so that the error names the one that is wrong. */
function readRows<T>(where: string, schema: z.ZodType<T>, values: unknown[]): T[] {
  const seen = new Set<string>();
  return values.map((value, index) => {
    const named = value as { id?: unknown; code?: unknown } | null;
    const name = String(named?.id ?? named?.code ?? `number ${index}`);
    const read = schema.safeParse(value);
    if (!read.success) {
      const wrong = read.error.issues.map((i) => `${i.path.join('.') || 'case'}: ${i.message}`);
      throw new Error(`${where}, ${name}: ${wrong.join('; ')}`);
    }
    if (seen.has(name)) throw new Error(`${where}, ${name}: stands there twice`);
    seen.add(name);
    return read.data;
  });
}

export function readCountries(json: unknown): Countries {
  const file = countriesFile.parse(json);
  return { ...file, countries: readRows('countries.json', country, file.countries) };
}
export function readNamesCases(json: unknown): NamesCase[] {
  return readRows('names.json', namesCase, rows.parse(json));
}
export function readCapCases(json: unknown): CapCases {
  const file = capFile.parse(json);
  return {
    ask: readRows('cap.json, ask', askCase, file.ask),
    request: readRows('cap.json, request', requestCase, file.request),
    judge: readRows('cap.json, judge', judgeCase, file.judge),
    start: readRows('cap.json, start', startCase, file.start),
  };
}
export function readRaising(json: unknown): Record<string, Raising> {
  const name = z.string().regex(/^(manager\.)?[a-z][A-Za-z]+$/);
  return z.record(name, z.enum(['read', 'setup', 'lowers', 'raises'])).parse(json);
}

const load = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
export const countries = (): Countries => readCountries(load('countries.json'));
export const namesCases = (): NamesCase[] => readNamesCases(load('names.json'));
export const capCases = (): CapCases => readCapCases(load('cap.json'));
/** By the name of the operation, `manager.<name>` for the four of the manager. */
export const raising = (): Record<string, Raising> => readRaising(load('raising.json'));
