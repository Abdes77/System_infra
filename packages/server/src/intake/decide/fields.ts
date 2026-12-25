// What a run does with one field of a record that was found: the table of design D5
// (docs/design/part-40-changes.md), judged from the top. What a person typed here is overwritten
// only when the plan or a person said so, or when the value here is still the one that came from
// the source. The base tells that: a hash of the source's value both sides last agreed on (D8).
import { hash } from 'node:crypto';
import type { Money } from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import type { FieldAnswer, FieldFacts, RecordAnswer, Stored } from './types.ts';

/**
 * The base of a value: it tells "changed" from "not changed" without keeping a copy of the
 * customer's data. It is bound to the project and the field, so that equal values of two of them
 * cannot be told to be equal. No value (`null`) has a hash of its own.
 */
export function fieldHash(projectId: string, fieldId: string, value: Stored): string {
  return hashWritten(projectId, fieldId, written(value));
}

/** `fieldHash` of a value that is written as canonical JSON already. */
function hashWritten(projectId: string, fieldId: string, json: string): string {
  return hash('sha256', `${projectId}\n${fieldId}\n${json}`, 'hex').slice(0, 16);
}

/** Two of these are the same value only when they are identical, and nothing of them is sorted. */
const isScalar = (value: Stored) =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value));
/** `canonicalJson`, which for a scalar and a flat value is what `JSON.stringify` writes. */
function written(value: Stored): string {
  if (isScalar(value) || isFlat(value)) return JSON.stringify(value);
  if (isTurnedMoney(value)) {
    return JSON.stringify({ amount: value.amount, currency: value.currency });
  }
  return canonicalJson(value);
}

/**
 * A plain list of scalars, or a plain object of scalars whose names stand in order: most amounts,
 * choices and links. `JSON.stringify` writes such a value as `canonicalJson` does, several times
 * faster. Whatever is unusual is not flat, so that `canonicalJson` judges it.
 */
function isFlat(value: Stored): boolean {
  if (typeof value !== 'object' || value === null || 'toJSON' in value) return false;
  if (Array.isArray(value)) {
    // By index: `every` passes over the holes of a list.
    for (let i = 0; i < value.length; i++) if (!isScalar(value[i] as Stored)) return false;
    return true;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return false;
  const names = Object.keys(value);
  for (let i = 0; i < names.length; i++) {
    const name = names[i] as string;
    if (i > 0 && name < (names[i - 1] as string)) return false;
    if (!isScalar((value as unknown as Record<string, Stored>)[name] as Stored)) return false;
  }
  return true;
}

/** An amount whose members come the other way round, as some readers give them. */
function isTurnedMoney(value: Stored): value is Money {
  if (typeof value !== 'object' || value === null || 'toJSON' in value) return false;
  if (Object.getPrototypeOf(value) !== Object.prototype) return false;
  const names = Object.keys(value);
  if (names.length !== 2 || names[0] !== 'currency' || names[1] !== 'amount') return false;
  const { amount, currency } = value as Money;
  return isScalar(amount) && isScalar(currency);
}

/**
 * What happens to one field, and the base its link keeps from now on. Never throws for stored
 * values and changes nothing it was given. `wins` is asked only where both sides have a claim:
 * lines 6 and 9.
 *
 * Line 8 fills an empty field also when a person emptied it: without a base nobody can tell that
 * from a field that was always empty.
 */
export function decideField(projectId: string, f: FieldFacts): FieldAnswer {
  const { source, here, base, wins } = f;
  // D5 line 1
  if (!source.read) return answer(f, 'keep', base);

  const there = source.value;
  // Each side is written once at most and hashed only in the lines that need it: a run has
  // hundreds of thousands of fields.
  const thereJson = written(there);
  let hereJson: string | null = null;
  // A scalar is never the same value as a list or an object.
  if (there !== here && !isScalar(there) && !isScalar(here)) hereJson = written(here);
  const hashOf = (json: string) => hashWritten(projectId, f.fieldId, json);
  // D5 line 2
  if (there === here || thereJson === hereJson) return answer(f, 'same', hashOf(thereJson));
  // D5 line 3
  if (there === null && f.required) {
    return { ...answer(f, 'keep', hashOf(thereJson)), issue: 'required_empty' };
  }

  if (base !== null) {
    const src = hashOf(thereJson);
    // D5 line 4
    if (src === base) return answer(f, 'keep', base);
    // D5 line 6, the source: it takes as line 5 does, so the value here needs no hash.
    if (wins === 'source') return take(f, there, src);
    // D5 line 5
    if (hashOf(hereJson ?? written(here)) === base) return take(f, there, src);
    // D5 line 6
    if (wins === 'here') return answer(f, 'keep', src);
    return answer(f, 'ask', base);
  }

  // D5 line 7
  if (there === null) return answer(f, 'keep', hashOf(thereJson));
  // D5 line 8
  if (here === null) return take(f, there, hashOf(thereJson));
  // D5 line 9
  if (wins === 'source') return take(f, there, hashOf(thereJson));
  if (wins === 'ask') return answer(f, 'ask', base);
  return { ...answer(f, 'keep', hashOf(thereJson)), differs: true };
}

/**
 * What happens to one record: its fields' answers in the order they were given. A field that asks
 * does not hold back the others, so one field that takes makes the record an `update`.
 */
export function decideRecord(projectId: string, fields: readonly FieldFacts[]): RecordAnswer {
  const answers: FieldAnswer[] = [];
  let outcome: RecordAnswer['outcome'] = 'same';
  for (const f of fields) {
    const one = decideField(projectId, f);
    if (one.does === 'take') outcome = 'update';
    else if (one.does === 'ask' && outcome === 'same') outcome = 'conflict';
    answers.push(one);
  }
  return { outcome, answers };
}

function answer(f: FieldFacts, does: FieldAnswer['does'], base: string | null): FieldAnswer {
  const { fieldId } = f;
  return { fieldId, does, base, differs: false, cleared: false, filled: false, issue: null };
}

/** The source's value is written here. The two sides differ, so at most one of them is empty. */
function take(f: FieldFacts, there: Stored, base: string): FieldAnswer {
  const taken = answer(f, 'take', base);
  taken.cleared = there === null;
  taken.filled = f.here === null;
  return taken;
}
