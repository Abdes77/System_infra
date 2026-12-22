// What a run does with one field of a record that was found: the table of design D5
// (docs/design/part-40-changes.md), judged from the top. What a person typed here is overwritten
// only when the plan or a person said so, or when the value here is still the one that came from
// the source. The base tells that: a hash of the source's value both sides last agreed on (D8).
import { hash } from 'node:crypto';
import { sameValue } from '@erp/settings-registry';
import { canonicalJson } from '@erp/workflow/canonical';
import type { FieldAnswer, FieldFacts, RecordAnswer, Stored } from './types.ts';

/**
 * The base of a value: it tells "changed" from "not changed" without keeping a copy of the
 * customer's data. It is bound to the project and the field, so that equal values of two of them
 * cannot be told to be equal. No value (`null`) has a hash of its own.
 */
export function fieldHash(projectId: string, fieldId: string, value: Stored): string {
  const text = `${projectId}\n${fieldId}\n${canonicalJson(value)}`;
  return hash('sha256', text, 'hex').slice(0, 16);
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
  // Hashed only in the lines that need it: a run has hundreds of thousands of fields.
  const hashOf = (value: Stored) => fieldHash(projectId, f.fieldId, value);
  // D5 line 2
  if (there === here || sameValue(there, here)) return answer(f, 'same', hashOf(there));
  // D5 line 3
  if (there === null && f.required) {
    return { ...answer(f, 'keep', hashOf(there)), issue: 'required_empty' };
  }

  if (base !== null) {
    const src = hashOf(there);
    // D5 line 4
    if (src === base) return answer(f, 'keep', base);
    // D5 line 5
    if (hashOf(here) === base) return take(f, there, src);
    // D5 line 6
    if (wins === 'source') return take(f, there, src);
    if (wins === 'here') return answer(f, 'keep', src);
    return answer(f, 'ask', base);
  }

  // D5 line 7
  if (there === null) return answer(f, 'keep', hashOf(there));
  // D5 line 8
  if (here === null) return take(f, there, hashOf(there));
  // D5 line 9
  if (wins === 'source') return take(f, there, hashOf(there));
  if (wins === 'ask') return answer(f, 'ask', base);
  return { ...answer(f, 'keep', hashOf(there)), differs: true };
}

/**
 * What happens to one record: its fields' answers in the order they were given. A field that asks
 * does not hold back the others, so one field that takes makes the record an `update`.
 */
export function decideRecord(projectId: string, fields: readonly FieldFacts[]): RecordAnswer {
  const answers = fields.map((f) => decideField(projectId, f));
  const some = (does: FieldAnswer['does']) => answers.some((a) => a.does === does);
  return { outcome: some('take') ? 'update' : some('ask') ? 'conflict' : 'same', answers };
}

function answer(f: FieldFacts, does: FieldAnswer['does'], base: string | null): FieldAnswer {
  const { fieldId } = f;
  return { fieldId, does, base, differs: false, cleared: false, filled: false, issue: null };
}

/** The source's value is written here. The two sides differ, so at most one of them is empty. */
function take(f: FieldFacts, there: Stored, base: string): FieldAnswer {
  return { ...answer(f, 'take', base), cleared: there === null, filled: f.here === null };
}
