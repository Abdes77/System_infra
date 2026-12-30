// What an import from a connected platform must fill (TIMPVWS05; autobuild/SPEC.md Q40.342, KIMP1):
// `expected/<source>.json` names for every standard column of every object of a source the field of
// the CRM template it belongs into, or the reason it belongs nowhere. The lists were written by hand
// from the source and the note on the vendor before any profile existed, and whoever writes a profile
// does not change them. A row becomes one record: a place is a field of that record.
import { readFileSync } from 'node:fs';
import type { IntakePlan, PlanField, PlanObject } from '@erp/intake';

/**
 * How a column reaches its field, where the field alone does not say it:
 * - `reference to <object> by id`: the id of a row of that object; `reference by name`: a name;
 * - `person by id`: the vendor's id of a colleague;
 * - `money`: the amount; `currency`: the currency of the amount in that field.
 */
export type As =
  | `reference to ${string} by id`
  | 'reference by name'
  | 'person by id'
  | 'money'
  | 'currency';
/** `field` is `<type>.<field>`. */
export type Entry = { field: string; as?: As } | { none: string };
/** Object -> column -> its place. */
export type Expected = Readonly<Record<string, Readonly<Record<string, Entry>>>>;

export const LISTED = ['pipedrive', 'jobber', 'google_contacts', 'microsoft_contacts'] as const;

export const expectedOf = (source: (typeof LISTED)[number]): Expected =>
  JSON.parse(readFileSync(new URL(`./expected/${source}.json`, import.meta.url), 'utf8'));

export interface Wrong {
  object: string;
  column: string;
  expected: string;
  got: string;
}
export interface Compared {
  /** The columns of the list. */
  standard: number;
  /** Those that have a place. */
  withPlace: number;
  /** Those that reach exactly their place. One that reaches nothing is neither here nor in `wrong`. */
  mapped: number;
  /** Those that reach something else, or anything at all where the list says `none`. */
  wrong: Wrong[];
}

interface Reached {
  /** `<type>.<field>`, `new <type>.<field>` for a field the plan makes, or `ownerId`. */
  field: string;
  as: string | undefined;
}

const OWNER = 'ownerId';

function fieldOf({ target }: PlanObject, { to }: PlanField): string {
  if ('system' in to) return OWNER;
  const isNew = 'newType' in target || 'newField' in to;
  const type = 'newType' in target ? target.newType.key : target.typeKey;
  const key = 'newField' in to ? to.newField.key : to.fieldKey;
  return `${isNew ? 'new ' : ''}${type}.${key}`;
}

function asOf({ transform }: PlanField): string | undefined {
  switch (transform.kind) {
    case 'reference':
      return transform.by === 'sourceId'
        ? `reference to ${transform.object} by id`
        : 'reference by name';
    case 'user':
      return transform.by === 'sourceId' ? 'person by id' : 'person by e-mail';
    case 'money':
      return 'money';
    default:
      return undefined;
  }
}

/** What the columns of an object reach by the plan. The column of the row's own id fills no field. */
function reachedBy(object: PlanObject): Map<string, Reached[]> {
  const reached = new Map<string, Reached[]>();
  const add = (column: string, one: Reached) =>
    reached.set(column, [...(reached.get(column) ?? []), one]);
  for (const planned of object.fields) {
    const { from, transform } = planned;
    const field = fieldOf(object, planned);
    const columns = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    const as = field === OWNER ? undefined : asOf(planned);
    for (const column of columns) add(column, { field, as });
    if (transform.kind === 'money' && 'column' in transform.currency) {
      add(transform.currency.column, { field, as: 'currency' });
    }
  }
  return reached;
}

const shown = ({ field, as }: { field: string; as?: string | undefined }): string =>
  as === undefined ? field : `${field} (${as})`;

/** Holds a plan of the tables of a source, each named by its object, against the list. */
export function compare(expected: Expected, plan: IntakePlan): Compared {
  const result: Compared = { standard: 0, withPlace: 0, mapped: 0, wrong: [] };
  const objects = new Map(plan.objects.map((object) => [object.source, reachedBy(object)]));
  for (const [object, columns] of Object.entries(expected)) {
    for (const [column, entry] of Object.entries(columns)) {
      result.standard += 1;
      const isPlace = 'field' in entry;
      if (isPlace) result.withPlace += 1;
      const all = objects.get(object)?.get(column) ?? [];
      // The person in charge is the owner of the record too: that is no second place.
      const reached = all.filter(
        ({ field }) =>
          field !== OWNER || !(isPlace && entry.as === 'person by id' && all.length > 1),
      );
      if (reached.length === 0) continue;
      const isRight =
        isPlace &&
        reached.every(
          ({ field, as }) => field === entry.field && (entry.as === undefined || as === entry.as),
        );
      if (isRight) result.mapped += 1;
      else {
        const wanted = isPlace ? shown(entry) : 'none';
        result.wrong.push({
          object,
          column,
          expected: wanted,
          got: reached.map(shown).join(' and '),
        });
      }
    }
  }
  return result;
}
