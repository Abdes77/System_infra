// The reference model of what a preview and a load do for a role (docs/design/part-40-core.md C4, C18,
// 5.2 to 5.4 and section 6; autobuild/archive/TIMPS/steps/TIMPSS02.md), written from the design and
// docs/contracts/permissions.md, before the code and never from it:
//
//   a new row is written as `records.create` would (permissions.md 4.2), whatever the role may read;
//   a linked row is written as `records.update` would: to a role that may not read the record it is as
//   unknown as one that is gone (4.3), so it is `record_gone`, and never a new record;
//   a plan is refused for a type the role may neither create nor read and update (5.2), and when it
//   names a field that is hidden from the role or read-only for it (4.1);
//   a field the plan does not name keeps what it holds.
//
// `part-40-load.test.ts` holds this model against `records.create` and `records.update` themselves.

export const READS = ['every record', 'own records', 'none'] as const;
export const UPDATES = ['every record', 'own records', 'none'] as const;
/** The field `x_note` is hidden from the role, or `x_salary` is read-only for it. */
export const MARKS = ['no field marked', 'a hidden field', 'a read-only field'] as const;

export interface LoadCase {
  read: (typeof READS)[number];
  create: boolean;
  update: (typeof UPDATES)[number];
  marks: (typeof MARKS)[number];
}
export const loadCases: readonly LoadCase[] = READS.flatMap((read) =>
  [true, false].flatMap((create) =>
    UPDATES.flatMap((update) => MARKS.map((marks) => ({ read, create, update, marks }))),
  ),
);

/** The rows of the file: a new one, and one for a record of the person, of a colleague, a deleted one. */
export const ROWS = ['new', 'mine', 'theirs', 'gone'] as const;
export type RowName = (typeof ROWS)[number];
/** What becomes of a row: it is written, or skipped with a reason. */
export type Fate = 'create' | 'update' | 'forbidden' | 'record_gone';

/** The fields of the plan, and the one of them the role may not fill. */
export const FIELDS = ['x_name', 'x_note', 'x_salary'] as const;
export type FieldKey = (typeof FIELDS)[number];
export const markedOf = ({ marks }: LoadCase): FieldKey | null => {
  if (marks === 'a hidden field') return 'x_note';
  return marks === 'a read-only field' ? 'x_salary' : null;
};

const holds = (right: LoadCase['read'], row: RowName): boolean =>
  right === 'every record' || (right === 'own records' && row === 'mine');

/** What `records.create` (the new row) and `records.update` (the others) give the role. */
export function fateOf(c: LoadCase, row: RowName): Fate {
  if (row === 'new') return c.create ? 'create' : 'forbidden';
  if (row === 'gone' || !holds(c.read, row)) return 'record_gone';
  return holds(c.update, row) ? 'update' : 'forbidden';
}

/** Whether a plan for the type is accepted from the role at all, one that names no marked field. */
export const mayPlan = (c: LoadCase): boolean =>
  c.create || (c.read !== 'none' && c.update !== 'none');

/**
 * What a preview may say of the row. It judges the rights that do not depend on a record; whether an
 * update of "own records" holds for a readable record of a colleague only the store finds, at the load
 * (C8 and 5.3: `mayStillRefuse`). A preview that knows it already is not wrong either.
 */
export function foretold(c: LoadCase, row: RowName): Fate[] {
  const fate = fateOf(c, row);
  const byRecord = row === 'theirs' && fate === 'forbidden' && c.update === 'own records';
  return byRecord ? ['forbidden', 'update'] : [fate];
}
