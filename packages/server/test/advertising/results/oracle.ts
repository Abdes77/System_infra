/**
 * The second opinion on a result: may it leave, to which place, and may a doubt be sent again.
 *
 * The answers stand in oracle/*.json, written by hand from the requirements before the code. This file looks them up and
 * knows no rule. It imports nothing of the code it judges, and is never changed to fit that code.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Platform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin';

export interface LeaveFacts {
  consent: 'granted' | 'denied' | 'unknown';
  no: 'none' | 'same_lead' | 'other_lead' | 'person' | 'sale' | 'kept';
  country: 'none' | 'protected' | 'not_protected';
  otherCountries: 'none' | 'protected' | 'not_protected';
  phone: 'none' | 'protected' | 'not_protected' | 'without_plus' | 'with_00' | 'several';
  firm: 'none' | 'protected' | 'not_protected';
  places: 'unknown' | 'none' | 'protected' | 'elsewhere';
  platform: Platform;
}
export interface LeaveAnswer {
  leaves: boolean;
  hashes: boolean;
  consent: 'granted' | 'unknown' | null;
  reason: 'denied' | 'consent_missing' | null;
}

export interface PlaceFacts {
  result:
    | 'qualified'
    | 'qualified_after_won'
    | 'won_alone'
    | 'won_open'
    | 'won_open_in_question'
    | 'won_people_before_24h'
    | 'won_people_after_24h'
    | 'won_after_unsent'
    | 'won_after_sent'
    | 'won_after_erased'
    | 'in_question';
  account: 'none' | 'active' | 'unusable' | 'closed' | 'again' | 'other_tenant';
  hold: 'before' | 'after' | 'none';
  target:
    | 'own_kind'
    | 'both_kinds'
    | 'gone_own_kind'
    | 'gone_both_kinds'
    | 'other_tenant'
    | 'choose'
    | 'not_ready';
}
export type PlaceAnswer =
  | {
      /** The account row of the click, or the active one with the same `external_id`. */
      account: 'active' | 'again';
      target: 'own_kind' | 'both_kinds';
      /** Whose platform and account it must be: of its `qualified` row, or of its own first send. */
      same_as: 'qualified' | 'first_send' | null;
    }
  | { waits: 'account' | 'target' | 'order' }
  | {
      end: 'skipped' | 'unsure';
      reason:
        | 'no_account'
        | 'account_moved'
        | 'account_gone'
        | 'target_gone'
        | 'after_won'
        | 'erased';
    };

export interface DoubtFacts {
  platform: Platform;
  held: 'click_id' | 'lead_id' | 'hashes';
  since: 'within_40h' | 'at_40h' | 'after_40h';
  ended: 'lost' | 'kill' | 'transient' | 'billing';
  attempts: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  changed:
    | 'nothing'
    | 'account_again'
    | 'other_account'
    | 'other_target'
    | 'account_gone'
    | 'target_gone'
    | 'consent'
    | 'too_old'
    | 'erased'
    | 'not_won'
    | 'holds_less';
}
/** `again: false` is the end `unsure`, with its cause. */
export type DoubtAnswer =
  | { again: true; cause: null }
  | {
      again: false;
      cause:
        | 'lost_answer'
        | 'killed'
        | 'unknown_answer'
        | 'after_40_hours'
        | 'attempts'
        | 'other_account'
        | 'other_target'
        | 'account_gone'
        | 'target_gone'
        | 'consent'
        | 'too_old'
        | 'erased'
        | 'not_won'
        | 'holds_less';
    };

export interface OracleTables {
  consent: { facts: LeaveFacts; answer: LeaveAnswer };
  place: { facts: PlaceFacts; answer: PlaceAnswer };
  doubt: { facts: DoubtFacts; answer: DoubtAnswer };
}
export type OracleName = keyof OracleTables;

type Pattern = string | number | readonly (string | number)[];
export interface OracleRow<A> {
  id: string;
  /** Each fact by name: one value, a list, or `any`. */
  when: Readonly<Record<string, Pattern>>;
  answer: A;
  why: string;
  /** Only in doubt.json: the repeat rules (TADCS04) or the claim (TADCS12a). */
  decidedBy?: 'rules' | 'claim';
  /** Only in place.json: why no run made from records, origins, accounts and routes can hit the row. */
  unreachable?: string;
}
export interface OracleTable<A> {
  about: string;
  /** Fact, value, what it means, and in consent.json concrete values that stand for it. */
  facts: Readonly<
    Record<string, Readonly<Record<string, { means: string; examples?: unknown[] }>>>
  >;
  rows: readonly OracleRow<A>[];
}

const read = (name: OracleName) =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'oracle', `${name}.json`), 'utf8'));

const tables: { [N in OracleName]: OracleTable<OracleTables[N]['answer']> } = {
  consent: read('consent'),
  place: read('place'),
  doubt: read('doubt'),
};

const fits = (pattern: Pattern | undefined, value: string) =>
  pattern === 'any' ||
  (Array.isArray(pattern) ? pattern.some((p) => String(p) === value) : String(pattern) === value);

/** The one row the facts hit. A fact missing, unknown or too many, no row and two rows throw. */
export function rowIn<A>(table: OracleTable<A>, facts: object): OracleRow<A> {
  const given = new Map(Object.entries(facts).map(([name, value]) => [name, String(value)]));
  const said = JSON.stringify(facts);
  for (const name of given.keys()) {
    if (!Object.hasOwn(table.facts, name)) throw new Error(`oracle: no fact "${name}" in ${said}`);
  }
  for (const [name, values] of Object.entries(table.facts)) {
    const value = given.get(name);
    if (value === undefined || !Object.hasOwn(values, value)) {
      throw new Error(`oracle: "${name}" is ${value} in ${said}`);
    }
  }
  const hits = table.rows.filter((row) =>
    [...given].every(([name, value]) => fits(row.when[name], value)),
  );
  const [row] = hits;
  if (row === undefined || hits.length > 1) {
    throw new Error(
      `oracle: ${hits.length} rows (${hits.map((r) => r.id).join(', ')}) for ${said}`,
    );
  }
  return row;
}

export const oracleTable = <N extends OracleName>(name: N) => tables[name];

/** The row itself, for whoever counts which rows were hit or who decides them. */
export function oracleRow<N extends OracleName>(
  name: N,
  facts: OracleTables[N]['facts'],
): OracleRow<OracleTables[N]['answer']> {
  return rowIn<OracleTables[N]['answer']>(tables[name], facts);
}

/** Every combination of the facts of a table, each once. */
export function* oracleCombinations<N extends OracleName>(
  name: N,
): Generator<OracleTables[N]['facts']> {
  const facts = Object.entries(tables[name].facts);
  function* from(at: number, chosen: Record<string, unknown>): Generator<Record<string, unknown>> {
    const fact = facts[at];
    if (fact === undefined) {
      yield { ...chosen };
      return;
    }
    for (const value of Object.keys(fact[1])) {
      yield* from(at + 1, { ...chosen, [fact[0]]: fact[0] === 'attempts' ? Number(value) : value });
    }
  }
  yield* from(0, {}) as Generator<OracleTables[N]['facts']>;
}

/** May it leave, and with what (Q41.1710). */
export const oracleLeaves = (facts: LeaveFacts): LeaveAnswer => oracleRow('consent', facts).answer;

/** To which account and target, what it waits for, or how it ends (Q41.1709, Q41.1714, Q41.1715). */
export const oraclePlace = (facts: PlaceFacts): PlaceAnswer => oracleRow('place', facts).answer;

/** May a result in question be sent again, or why it ends `unsure` (Q41.1717). */
export const oracleDoubt = (facts: DoubtFacts): DoubtAnswer => oracleRow('doubt', facts).answer;
