// The dry run of `records.importCsv` and fields with `autoNumber` (step T03S10, review): the dry
// run validates a row as the store does (records.md §6.8), so the value of a numbered field is
// dropped and never required of the caller on a create. No database: `dryCheck` writes nothing.
import { ForbiddenError, ValidationError } from '@erp/db';
import type { FieldDef, RecordTypeDef, TypePolicy } from '@erp/records';
import { sampleSchema } from '@erp/records/testing';
import { describe, expect, it } from 'vitest';
import { dryCheck } from '../../src/procedures/csv.ts';

const base = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const TEXT = (base.fields.find((f) => f.key === 'text') as FieldDef).id;
const NUMBER = (base.fields.find((f) => f.key === 'number') as FieldDef).id;
/** The sample type with `text` required and, when `numbered`, given by the store. */
const typeWith = (numbered: boolean): RecordTypeDef => ({
  ...base,
  fields: base.fields.map((f) =>
    f.id === TEXT
      ? { ...f, required: true, ...(numbered ? { autoNumber: { prefix: 'INV-' } } : {}) }
      : f,
  ),
});
const rule: TypePolicy = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
  readonly: [],
};
const issuesOf = (run: () => void): { path: string; code: string }[] => {
  try {
    run();
    return [];
  } catch (error) {
    if (error instanceof ValidationError) return error.issues as { path: string; code: string }[];
    throw error;
  }
};
const none = new Set<string>();

describe('the dry run of a CSV import and numbered fields', () => {
  it('does not ask a new row for the number, and drops one that is sent', () => {
    const type = typeWith(true);
    expect(issuesOf(() => dryCheck(type, rule, none, false, undefined, { [NUMBER]: 1 }))).toEqual(
      [],
    );
    // A sent number is not validated: the store drops it.
    expect(
      issuesOf(() => dryCheck(type, rule, none, false, undefined, { [TEXT]: 7 as never })),
    ).toEqual([]);
    expect(issuesOf(() => dryCheck(type, rule, none, true, undefined, { [TEXT]: null }))).toEqual(
      [],
    );
    // Every other value is still validated.
    expect(
      issuesOf(() => dryCheck(type, rule, none, false, undefined, { [NUMBER]: 'x' as never })),
    ).toEqual([{ path: NUMBER, code: 'invalid_type' }]);
  });

  it('still asks for a required field that is not numbered', () => {
    const type = typeWith(false);
    expect(issuesOf(() => dryCheck(type, rule, none, false, undefined, { [NUMBER]: 1 }))).toEqual([
      { path: TEXT, code: 'required' },
    ]);
    expect(issuesOf(() => dryCheck(type, rule, none, true, undefined, { [TEXT]: null }))).toEqual([
      { path: TEXT, code: 'required' },
    ]);
  });

  // T14FS05: as the store refuses it (permissions.md §4.2), so no answer names a hidden field.
  it('refuses a new row as forbidden when a required field is locked and not numbered', () => {
    const type = typeWith(false);
    const lockedText = new Set([TEXT]);
    for (const values of [{}, { [TEXT]: 'sent' }, { [NUMBER]: 'x' as never }]) {
      expect(() => dryCheck(type, rule, lockedText, false, undefined, values)).toThrow(
        ForbiddenError,
      );
    }
    // The controls: an update keeps the stored value, and the store gives a numbered one.
    expect(issuesOf(() => dryCheck(type, rule, lockedText, true, undefined, {}))).toEqual([]);
    expect(
      issuesOf(() => dryCheck(typeWith(true), rule, lockedText, false, undefined, {})),
    ).toEqual([]);
  });
});
