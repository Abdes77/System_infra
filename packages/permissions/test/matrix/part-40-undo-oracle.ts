// The reference model of an undone row (docs/design/part-40-core.md 5.6 and section 6, "K2";
// autobuild/SPEC.md Q40.164, Q40.167), written from the design and docs/contracts/permissions.md
// before the undo and not from any code:
//
//   the undo has the rights its person has now, no more: a record they may not read is as good as
//   not there (permissions.md 4.3), one they may not delete or not change stays;
//   an updated record gets its old values back only when every field of the plan can be written: the
//   store drops the value of a hidden or read-only field without a word (permissions.md 4.1), which
//   would leave half of the import in place;
//   of several reasons the first of this order counts: `gone`, `forbidden`, `rights_changed` (an
//   updated record only), `changed`, `in_use`, `cannot_restore`.

export const DELETES = ['every record', 'own records', 'none'] as const;
export const UPDATES = ['every record', 'own records', 'none'] as const;
export const READS = ['every record', 'own records'] as const;
/** What the role says of the one field the import wrote into. */
export const FIELDS = ['plain', 'hidden', 'read-only'] as const;

/** What the role of the person may do once the import is over. */
export interface UndoCase {
  delete: (typeof DELETES)[number];
  update: (typeof UPDATES)[number];
  read: (typeof READS)[number];
  field: (typeof FIELDS)[number];
}
export const undoCases: readonly UndoCase[] = DELETES.flatMap((del) =>
  UPDATES.flatMap((update) =>
    READS.flatMap((read) => FIELDS.map((field) => ({ delete: del, update, read, field }))),
  ),
);

/** A row the import wrote, and what became of its record since. */
export interface UndoRow {
  /** The import made the record, or changed one that was there. */
  action: 'create' | 'update';
  owner: 'own' | 'other';
  /** Somebody wrote the same field after the import. */
  changed?: true;
  /** A record the import did not write points at it. */
  pointedAt?: true;
  /** What the old value points at was deleted since. */
  targetGone?: true;
}
/** The rows of every case. */
export const ROWS = {
  created: { action: 'create', owner: 'own' },
  'created, of another person now': { action: 'create', owner: 'other' },
  'created, pointed at': { action: 'create', owner: 'own', pointedAt: true },
  'created, changed and pointed at': {
    action: 'create',
    owner: 'own',
    changed: true,
    pointedAt: true,
  },
  updated: { action: 'update', owner: 'own' },
  'updated, of another person': { action: 'update', owner: 'other' },
  'updated, its old target gone': { action: 'update', owner: 'own', targetGone: true },
  'updated, changed, its old target gone': {
    action: 'update',
    owner: 'own',
    changed: true,
    targetGone: true,
  },
} as const satisfies Record<string, UndoRow>;
export type RowName = keyof typeof ROWS;
export const ROW_NAMES = Object.keys(ROWS) as RowName[];

export const REASONS = [
  'gone',
  'forbidden',
  'rights_changed',
  'changed',
  'in_use',
  'cannot_restore',
] as const;
export type Reason = (typeof REASONS)[number];
/** `removed` and `restored`: undone. */
export type Outcome = 'removed' | 'restored' | Reason;

const covers = (right: UndoCase['delete'], owner: UndoRow['owner']): boolean =>
  right === 'every record' || (right === 'own records' && owner === 'own');

/** What the undo makes of a row when it runs with the rights of `c`. */
export function expectedOutcome(c: UndoCase, row: UndoRow): Outcome {
  const made = row.action === 'create';
  const holds: Record<Reason, boolean> = {
    gone: !covers(c.read, row.owner),
    forbidden: !covers(made ? c.delete : c.update, row.owner),
    rights_changed: !made && c.field !== 'plain',
    changed: row.changed === true,
    in_use: made && row.pointedAt === true,
    cannot_restore: !made && row.targetGone === true,
  };
  return REASONS.find((reason) => holds[reason]) ?? (made ? 'removed' : 'restored');
}
