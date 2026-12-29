// What is wrong with a profile of a known system, held against the record types of the template it
// is for (design part 40, M15; rules B3, B6, B7 and D of the track). `profileSchema` has checked
// its shape; the fields, the options and the order are the matter of `planIssues`, asked here with
// plans made of the profile alone: the alias groups stand for the columns.
import {
  type PlanField,
  type PlanObject,
  type Profile,
  type ProfileTable,
  planIssues,
  type TargetType,
} from '../../packages/intake/src/index.ts';
import { NEW_FIELDS, NEW_REFERENCES } from './crm-new-fields.ts';

type RecordTable = Extract<ProfileTable, { object: PlanObject }>;

/** Any currency and zone that exist: which one it is only the workspace knows. */
const CURRENCY = 'USD';
const ZONE = 'UTC';

const isRecordTable = (table: ProfileTable): table is RecordTable => 'object' in table;

/** The key of a field in the values of a row. */
export function valueKey(to: PlanField['to']): string {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : 'ownerId';
}

const typeOf = ({ target }: PlanObject) =>
  'typeKey' in target ? target.typeKey : target.newType.key;

/** The member of a table's own entry, never one every object has. */
const entry = <T>(record: Record<string, T> | undefined, key: string): T | undefined =>
  record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;

/** The ids of the alias groups of a table, in its order. */
export const groupIds = ({ required, optional = [] }: ProfileTable['recognise']): string[] =>
  [...required, ...optional].flatMap(([id]) => id ?? []);

/** A field with its open values filled. */
function filled(field: PlanField): PlanField {
  const { transform } = field;
  if (transform.kind === 'dateTime' && transform.zone === '') {
    return { ...field, transform: { ...transform, zone: ZONE } };
  }
  if (transform.kind !== 'money') return field;
  const { currency } = transform;
  if (!('fixed' in currency) || currency.fixed !== '') return field;
  return { ...field, transform: { ...transform, currency: { fixed: CURRENCY } } };
}

/** The fields of a table by what they fill: of several with one `to` each is an alternative. */
function alternatives({ object }: RecordTable): Map<string, PlanField[]> {
  const byKey = new Map<string, PlanField[]>();
  for (const field of object.fields) {
    const key = valueKey(field.to);
    byKey.set(key, [...(byKey.get(key) ?? []), filled(field)]);
  }
  return byKey;
}

/** The words of an override as the choice they make, so that its field and options are checked. */
function decided(
  field: PlanField,
  { by, map }: NonNullable<RecordTable['override']>[number],
): PlanField {
  const words = Object.entries(map).map(([word, optionId]) => [word, { optionId }]);
  return {
    ...field,
    from: { column: by },
    transform: { kind: 'choice', map: Object.fromEntries(words), other: 'new' },
  };
}

/** The errors of `planIssues` for one plan of all tables; `fieldsOf` says what each one fills. */
function errorsOf(
  tables: readonly RecordTable[],
  targets: readonly TargetType[],
  fieldsOf: (table: RecordTable) => PlanField[],
): string[] {
  const objects = tables.map((table) => ({ ...table.object, fields: fieldsOf(table) }));
  const issues = planIssues(
    { version: 1, objects },
    {
      tables: tables.map(({ id, recognise }) => ({ name: id, columns: groupIds(recognise) })),
      targets,
    },
  );
  return issues.flatMap(({ path, code, level }) => {
    if (level !== 'error') return [];
    const [, o, member, f, ...rest] = path.split('.');
    const object = objects[Number(o)];
    if (!object) return [`${path}: ${code}`];
    const field = member === 'fields' && f !== undefined ? object.fields[Number(f)] : undefined;
    const at = field
      ? [valueKey(field.to), ...rest]
      : [member, f, ...rest].filter((part) => part !== undefined);
    return [`${object.source}: ${at.join('.')}: ${code}`];
  });
}

/** The new fields that are not those every profile shares. */
function newFieldIssues(table: RecordTable, tables: readonly RecordTable[]): string[] {
  const type = typeOf(table.object);
  return table.object.fields.flatMap(({ to, transform }) => {
    if (!('newField' in to)) return [];
    const { key, type: made } = to.newField;
    const at = `${table.id}: ${key}`;
    const listed = entry(entry(NEW_FIELDS, type), key);
    if (listed === undefined) return [`${at}: no new field of ${type}`];
    if (listed !== made) return [`${at}: a new field of type ${listed}, not ${made}`];
    if (transform.kind !== 'reference') return [];
    const there = tables.find(({ id }) => id === transform.object);
    const wanted = entry(entry(NEW_REFERENCES, type), key);
    if (there === undefined || typeOf(there.object) === wanted) return []; // the schema has the first
    return [`${at}: refers to ${wanted ?? 'no type'}, not ${typeOf(there.object)}`];
  });
}

/**
 * What a person who changes a profile must repair, a line for each fault with its table and field;
 * empty for a good one. Every alternative and every override stands in one of the plans asked.
 */
export function profileIssues(profile: Profile, targets: readonly TargetType[]): string[] {
  const tables = profile.tables.filter(isRecordTable);
  const fields = new Map(tables.map((table) => [table, alternatives(table)]));
  const fieldsOf = (table: RecordTable, n: number) =>
    [...(fields.get(table)?.values() ?? [])].flatMap(
      (list) => list[Math.min(n, list.length - 1)] ?? [],
    );
  const issues: string[] = [];

  const most = Math.max(
    1,
    ...[...fields.values()].flatMap((byKey) => [...byKey.values()].map((list) => list.length)),
  );
  for (let n = 0; n < most; n++) {
    issues.push(...errorsOf(tables, targets, (table) => fieldsOf(table, n)));
  }
  const overrides = Math.max(0, ...tables.map(({ override }) => override?.length ?? 0));
  for (let n = 0; n < overrides; n++) {
    const plan = (table: RecordTable) => {
      const override = table.override?.[n];
      return fieldsOf(table, 0).map((field) =>
        override && valueKey(field.to) === override.to ? decided(field, override) : field,
      );
    };
    issues.push(...errorsOf(tables, targets, plan));
  }
  for (const table of tables) issues.push(...newFieldIssues(table, tables));
  return [...new Set(issues)];
}
