// What every wire must hold about money, judged by behaviour alone: only what it sends and what it reads
// count, never the table it keeps. It imports no wire. Wires take digits from the caller, so a wrong
// pair of currency and digits is an amount that is wrong by a factor (docs/DECISIONS.md, chain E,
// 25 December 2026).
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import type { CountrySpend, DaySpend } from '../../../../src/advertising/platforms/by-country.ts';
import type {
  WireContext,
  WireResponse,
} from '../../../../src/advertising/transport/wire-types.ts';
import type { AnyOperation, SpeakerKit } from './kit.ts';

/** In a text of an input, or in a response body: the code under test stands there. */
export const CURRENCY_MARK = '{currency}';

export interface CurrencyProbe {
  /** An operation that sends an amount, and one input for it; one that reads an amount, with an answer that holds one. */
  sends: readonly { operation: string; ctx: WireContext; input: unknown }[];
  reads: readonly {
    operation: string;
    ctx: WireContext;
    input: unknown;
    response: WireResponse;
    amountOf(value: unknown): number | null;
  }[];
}

/** Codes nobody knows; the last one is a member of every object. */
export const UNKNOWN_CODES = ['XXX', 'ABC', 'usd', '', 'constructor'] as const;
/** Every wire takes these, so a wire that refuses everything is found. */
const ALWAYS_TAKEN: readonly string[] = ['USD', 'EUR', 'JPY'];
const DIGITS = [0, 1, 2, 3, 4] as const;
/** Codes a sentence names before it only counts. */
const NAMED = 8;

function withCode(value: unknown, code: string): unknown {
  if (typeof value === 'string') return value.replaceAll(CURRENCY_MARK, code);
  if (Array.isArray(value)) return value.map((item) => withCode(item, code));
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, withCode(item, code)]),
  );
}

/** A body without the mark, a packed file for one, stays byte for byte. */
function responseWithCode(response: WireResponse, code: string): WireResponse {
  const text = new TextDecoder().decode(response.body);
  if (!text.includes(CURRENCY_MARK)) return response;
  const body = new TextEncoder().encode(text.replaceAll(CURRENCY_MARK, code));
  return { ...response, body };
}

/** The faults found, one sentence for each operation and fault, with its codes and digits. */
class Found {
  readonly #pairs = new Map<string, { code: string; digits: number }[]>();

  add(operation: string, fault: string, code: string, digits: number): void {
    const key = `${operation} ${fault}`;
    const pairs = this.#pairs.get(key) ?? [];
    pairs.push({ code, digits });
    this.#pairs.set(key, pairs);
  }

  sentences(): string[] {
    return [...this.#pairs].map(([key, pairs]) => {
      const codes = [...new Set(pairs.map(({ code }) => code))];
      const named = codes.slice(0, NAMED).map((code) => (code === '' ? "''" : code));
      const more = codes.length > NAMED ? ` and ${codes.length - NAMED} more` : '';
      const digits = [...new Set(pairs.map((pair) => pair.digits))].sort();
      const count = `${pairs.length} ${pairs.length === 1 ? 'pair' : 'pairs'}`;
      return `${key}: ${named.join(', ')}${more} with ${digits.join('/')} digits (${count})`;
    });
  }
}

function operationOf(operations: SpeakerKit['operations'], name: string): AnyOperation {
  const operation = operations.get(name);
  if (operation === undefined) throw new Error(`the probe names no operation of the wire: ${name}`);
  return operation;
}

/** Every pair of a code and 0 to 4 digits, over every probe. */
export function currencyProblems(
  operations: SpeakerKit['operations'],
  probe: CurrencyProbe,
): string[] {
  if (probe.sends.length === 0) return ['the probe sends no amount'];
  if (probe.reads.length === 0) return ['the probe reads no amount'];
  const sends = probe.sends.map((one) => ({
    ...one,
    wire: operationOf(operations, one.operation),
  }));
  const reads = probe.reads.map((one) => ({
    ...one,
    wire: operationOf(operations, one.operation),
  }));
  const found = new Found();
  const known = new Set<string>(CURRENCY_CODES);

  for (const code of [...CURRENCY_CODES, ...UNKNOWN_CODES]) {
    for (const digits of DIGITS) {
      const isRight = known.has(code) && digits === currencyDigits(code);
      const isKnown = known.has(code);
      // How many sends take the pair.
      let taken = 0;

      for (const { operation, ctx, input, wire } of sends) {
        let thrown: unknown;
        let built = false;
        try {
          wire.build(
            { ...ctx, currency: code, currencyDigits: digits },
            withCode(input, code) as never,
          );
          built = true;
        } catch (error) {
          thrown = error;
        }
        if (!built && !(thrown instanceof TypeError)) {
          found.add(operation, 'throws something else than a TypeError', code, digits);
        }
        if (built && !isRight)
          found.add(
            operation,
            `builds ${isKnown ? 'with wrong digits' : 'an unknown currency'}`,
            code,
            digits,
          );
        if (built) taken += 1;
        if (!built && isRight && ALWAYS_TAKEN.includes(code)) {
          found.add(operation, 'refuses a currency every wire takes', code, digits);
        }
      }

      // Where one send takes a currency and another refuses it (the value of a result beside a
      // budget), the platform's own tables differ and a read is asked neither way.
      for (const { operation, ctx, input, response, amountOf, wire } of reads) {
        let amount: number | null = null;
        try {
          const answer = wire.parse(
            { ...ctx, currency: code, currencyDigits: digits },
            withCode(input, code) as never,
            responseWithCode(response, code),
          );
          if (answer.ok) amount = amountOf(answer.value);
        } catch {
          found.add(operation, 'throws while it reads', code, digits);
          continue;
        }
        if (amount !== null && !isRight) {
          const what = isKnown ? 'with wrong digits' : 'of an unknown currency';
          found.add(operation, `reads an amount ${what}`, code, digits);
        } else if (amount !== null && taken === 0) {
          found.add(operation, 'reads an amount of a currency no send takes', code, digits);
        } else if (amount === null && isRight && taken === sends.length) {
          found.add(operation, 'reads no amount of a currency the wire sends', code, digits);
        }
      }
    }
  }
  return found.sentences();
}

/** Rows, the account's own figure of each day, and what the platform's split made of them. */
export function countryProblems(
  rows: readonly CountrySpend[],
  account: readonly { day: string; spendMinor: number }[],
  split: readonly DaySpend[],
): string[] {
  const problems: string[] = [];
  const days = new Set([...rows, ...account].map(({ day }) => day));
  for (const { day } of split) {
    if (!days.has(day))
      problems.push(`${day}: a day in neither the rows nor the account's figures`);
  }

  for (const day of [...days].sort()) {
    const [one, ...others] = split.filter((entry) => entry.day === day);
    if (one === undefined || others.length > 0) {
      problems.push(`${day}: the day is not there once`);
      continue;
    }
    const ofDay = rows.filter((row) => row.day === day);
    const expected = new Map<string, number>();
    let unknownMinor = 0;
    let rowsMinor = 0;
    for (const { country, spendMinor, known } of ofDay) {
      rowsMinor += spendMinor;
      if (known && country !== null) {
        expected.set(country, (expected.get(country) ?? 0) + spendMinor);
      } else unknownMinor += spendMinor;
    }

    const given = new Map<string, number>();
    for (const { country, spendMinor } of one.countries) {
      if (given.has(country)) problems.push(`${day}: ${country} is there twice`);
      if (spendMinor < 0) problems.push(`${day}: ${country} is below 0`);
      given.set(country, (given.get(country) ?? 0) + spendMinor);
    }
    for (const country of new Set([...expected.keys(), ...given.keys()])) {
      const want = expected.get(country) ?? 0;
      const has = given.get(country) ?? 0;
      if (want !== has) problems.push(`${day}: ${country} has ${has}, its rows have ${want}`);
    }

    // What the platform itself names as of no country is among the rows, so it is counted there
    // and is no part of the difference.
    const figure = account.find((entry) => entry.day === day)?.spendMinor ?? rowsMinor;
    const unassigned = unknownMinor + Math.max(0, figure - rowsMinor);
    if (one.unassignedMinor < 0) problems.push(`${day}: unassigned is below 0`);
    if (one.unassignedMinor !== unassigned) {
      problems.push(`${day}: unassigned is ${one.unassignedMinor}, it must be ${unassigned}`);
    }
    const differs = rowsMinor - figure > ofDay.length;
    if (one.differs !== differs) problems.push(`${day}: differs must be ${differs}`);
  }
  return problems;
}
