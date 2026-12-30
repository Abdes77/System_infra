// What an import from a connected platform must fill (TIMPVWS05; autobuild/SPEC.md Q40.342, KIMP1):
// `expected/<source>.json` names for every standard column of every object of a source the field of
// the CRM template it belongs into, or the reason it belongs nowhere. The lists were written by hand
// from the source and the note on the vendor before any profile existed, and whoever writes a profile
// does not change them. A row becomes one record: a place is a field of that record. Where the template
// has no field for a column, but the import of the same vendor's file makes one, the place is that new
// field (`tools/seed/crm-new-fields.ts`): who connects an account gets no less than who uploads a file.
import { readFileSync } from 'node:fs';
import type { IntakePlan, PlanField, PlanObject, TargetField } from '@erp/intake';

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
/** `field` is `<type>.<field>`; `new` says that the import makes it, and of which type. */
export type Entry = { field: string; new?: TargetField['type']; as?: As } | { none: string };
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
  /** `<type>.<field>`, with `new type` before it where the plan makes the type, or `ownerId`. */
  field: string;
  /** The type of a field the plan makes. */
  made: string | undefined;
  as: string | undefined;
}

const OWNER = 'ownerId';

function fieldOf({ target }: PlanObject, { to }: PlanField): string {
  if ('system' in to) return OWNER;
  const type = 'newType' in target ? `new type ${target.newType.key}` : target.typeKey;
  return `${type}.${'newField' in to ? to.newField.key : to.fieldKey}`;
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
    const { to, from, transform } = planned;
    const field = fieldOf(object, planned);
    const columns = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    const made = 'newField' in to ? to.newField.type : undefined;
    const as = asOf(planned);
    for (const column of columns) add(column, { field, made, as });
    if (transform.kind === 'money' && 'column' in transform.currency) {
      add(transform.currency.column, { field, made, as: 'currency' });
    }
  }
  return reached;
}

function shown({ field, made, as }: Reached): string {
  const how = [made && `new ${made}`, as].filter((one) => one !== undefined).join(', ');
  return how === '' ? field : `${field} (${how})`;
}

/**
 * Whether a column reaches the place the list names. A new field may be there already, from an earlier
 * import; one of another type, or in place of a field the template has, is another place.
 */
const isAt = (entry: Extract<Entry, { field: string }>, { field, made, as }: Reached): boolean =>
  field === entry.field &&
  (made === undefined || made === entry.new) &&
  (entry.as === undefined || as === entry.as);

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
        ({ field, as }) =>
          field !== OWNER ||
          !(isPlace && entry.as === 'person by id' && as === entry.as && all.length > 1),
      );
      if (reached.length === 0) continue;
      if (isPlace && reached.every((one) => isAt(entry, one))) result.mapped += 1;
      else {
        const wanted = isPlace
          ? shown({ field: entry.field, made: entry.new, as: entry.as })
          : 'none';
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
