// The reference model of what a role may import into (docs/design/part-40-core.md 5.2, C18 and
// section 6; autobuild/SPEC.md Q40.107, Q40.112), written from the design and docs/contracts/
// permissions.md and not from `targetsFor`:
//
//   a type is a target when the role may create it, or may read it and update it, on its own records
//   alone too: to a role that may not read a type every record is as unknown as a missing one
//   (permissions.md 4.3), so the right to update alone writes nothing;
//   its fields are all the role may see: none that is hidden, and of a type it may not read only
//   those it may write;
//   a field can be filled unless it is hidden, read-only, computed or numbered: then the store drops
//   the value it is given (permissions.md 4.1, records.md 6.8).

export const READS = ['every record', 'own records', 'none'] as const;
export const UPDATES = ['every record', 'own records', 'none'] as const;
/** What the role says of the field `email` (hidden) and of `phone` (read-only). */
export const MARKS = ['no field', 'a hidden field', 'a read-only field', 'both'] as const;

export interface TargetCase {
  read: (typeof READS)[number];
  create: boolean;
  update: (typeof UPDATES)[number];
  marks: (typeof MARKS)[number];
}

export const HIDDEN = 'email';
export const READONLY = 'phone';
/** The fields nobody fills: their value is a formula's or the store's. */
export const COMPUTED = 'computed';
export const NUMBERED = 'numbered';

export const targetCases: readonly TargetCase[] = READS.flatMap((read) =>
  [true, false].flatMap((create) =>
    UPDATES.flatMap((update) => MARKS.map((marks) => ({ read, create, update, marks }))),
  ),
);

export interface ExpectedTarget {
  /** By the key of each field the role is told of: whether a plan may fill it. */
  fields: Record<string, boolean>;
}

/** Whether the store takes an update of the role: the right to it, on a record the role may read. */
export const canUpdate = (c: TargetCase): boolean => c.read !== 'none' && c.update !== 'none';

/** What the role of a case may import into the type with the fields `keys`; null: not a target. */
export function expectedTarget(c: TargetCase, keys: readonly string[]): ExpectedTarget | null {
  if (!c.create && !canUpdate(c)) return null;
  const hidden = c.marks === 'a hidden field' || c.marks === 'both' ? [HIDDEN] : [];
  const readonly = c.marks === 'a read-only field' || c.marks === 'both' ? [READONLY] : [];
  // A computed field is read-only for everyone (permissions.md 3.10).
  const unseen = c.read === 'none' ? [...hidden, ...readonly, COMPUTED] : hidden;
  const filled = (key: string) => ![...hidden, ...readonly, COMPUTED, NUMBERED].includes(key);
  return {
    fields: Object.fromEntries(
      keys.filter((key) => !unseen.includes(key)).map((key) => [key, filled(key)]),
    ),
  };
}
