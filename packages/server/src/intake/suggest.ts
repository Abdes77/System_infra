// How one table, or one column of a table, is read when a person gives it another type or field
// (autobuild/SPEC.md Q40.729): the proposal by rules, asked for a part. The rules are `@erp/intake`'s:
// `proposePlan` for a table, `proposeField` for a column. This file says which rows they see, holds
// what a person names against their rights, and fits the answer into the plan as it is.
//
// It saves nothing, notes nothing and asks no model. What it reads are rows of one person's import:
// nothing of them goes into an error or a log.
import { INTAKE_PLAN_OBJECTS_MAX } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import { type TenantDb, ValidationError } from '@erp/db';
import {
  type FieldAnswers,
  type FieldAsk,
  type FieldCannot,
  type IntakePlan,
  loadDictionary,
  matchHeaders,
  newFieldKey,
  type OpenItem,
  type PlanField,
  type PlanObject,
  proposeField,
  proposePlan,
  type TargetType,
} from '@erp/intake';
import { isTimeZone } from '@erp/money';
import { TURN_BYTES_MAX, turnRowsOf } from './plan.ts';
import {
  hintsOf,
  languagesOf,
  type ProfiledTable,
  type ProposeRules,
  typedWork,
} from './propose.ts';
import {
  getTable,
  IntakeConflictError,
  ownPlan,
  type PlanState,
  type RowsRead,
  refusePlanChange,
  tablesToSuggest,
} from './store.ts';

/**
 * The most work of one call, in the unit of `CALL_WORK_MAX` (`propose.ts`), half of it: this is a
 * request, not a job, and a call at the cap is to take at most 5 s. Measured on 30 December 2026 by
 * `suggest.slow.test.ts`, with all the rows a call reads: less than 1 s, with the dearest labels.
 */
export const SUGGEST_WORK_MAX = 200_000_000;

/** What the person asks: a whole table as records of a type, or one column for a field. */
export type SuggestInput = { projectId: string; expectedVersion: number; table: string } & (
  | { typeKey: string }
  | { column: string; to: PlanField['to']; answers?: FieldAnswers | undefined }
);
export type SuggestAsk = FieldAsk;
export type SuggestCannot = FieldCannot;
export type SuggestAnswer = { planVersion: number; open: OpenItem[]; isWhole: boolean } & (
  | { object: PlanObject }
  | { field: PlanField }
  | { ask: SuggestAsk }
  | { cannot: SuggestCannot }
);

/** The person who asks: whose projects, and what they may import into. */
export interface SuggestAccess {
  db: TenantDb;
  userId: string;
  targets: TargetType[];
  config: Pick<ResolvedConfig, 'recordTypes'>;
}
type Rules = Pick<ProposeRules, 'dictionary' | 'hints'>;

const refusal = (path: string, code: string) => new ValidationError([{ path, code }]);

// ---------- the tables ----------

/**
 * The columns of the table, once the project may be changed. Refused in this order: a project or a
 * table that is not the person's; a plan that cannot be changed now; a table that cannot be imported.
 */
async function columnsOf(
  { db, userId }: SuggestAccess,
  state: PlanState,
  { table, expectedVersion }: SuggestInput,
): Promise<Pick<ProfiledTable, 'profiles'> & { columns: string[] }> {
  const found = await getTable(db, userId, state.project.id, table, 0).catch((error: unknown) => {
    if (error instanceof IntakeConflictError) return error;
    throw error;
  });
  refusePlanChange(state, expectedVersion);
  if (found instanceof IntakeConflictError) throw found;
  return found;
}

/** The tables of the plan that become records of one of `types`, those that can be imported now. */
function tablesOfTypes({ plan, ready }: PlanState, types: ReadonlySet<string>): PlanObject[] {
  const importable = new Set(ready.map(({ key }) => key));
  return (plan?.objects ?? []).filter(
    ({ source, target }) =>
      importable.has(source) && 'typeKey' in target && types.has(target.typeKey),
  );
}

/** The types these tables get, by their names; one that is new is none a reference can lead to. */
const typesOf = (objects: readonly PlanObject[]): Record<string, string> =>
  Object.fromEntries(
    objects.flatMap(({ source, target }) =>
      'typeKey' in target ? [[source, target.typeKey] as const] : [],
    ),
  );

/** From which table to which the plan refers, but for `table`: what it refers to is asked anew. */
const referencesBeside = (plan: IntakePlan | null, table: string) =>
  (plan?.objects ?? []).flatMap(({ source, fields }) =>
    fields.flatMap(({ transform }) =>
      source !== table && transform.kind === 'reference'
        ? [{ from: source, to: transform.object }]
        : [],
    ),
  );

/** `table` with its first rows, and those of `others` that are still there. */
export interface TablesRead {
  own: ProfiledTable;
  others: ProfiledTable[];
  /** Every row of all of them. */
  isWhole: boolean;
}
async function read(
  { db }: SuggestAccess,
  projectId: string,
  table: string,
  others: readonly PlanObject[],
  count: ((read: RowsRead) => void) | undefined,
): Promise<TablesRead> {
  const keys = [...new Set([table, ...others.map(({ source }) => source)])];
  const tables = await tablesToSuggest(db, projectId, keys, turnRowsOf, TURN_BYTES_MAX, count);
  const own = tables.find((one) => one.table.name === table);
  // Its file was removed since it was looked for.
  if (own === undefined) throw new IntakeConflictError('object_stale');
  return {
    own,
    others: tables.filter((one) => one !== own),
    isWhole: tables.every(({ isWhole }) => isWhole),
  };
}

// ---------- a whole table ----------

/** The column the plan has as the own id of a table; null: none. */
const sourceIdIn = (plan: IntakePlan | null, table: string): string | null =>
  plan?.objects.find(({ source }) => source === table)?.sourceId ?? null;

/** The new fields with keys that mean nothing else in the plan: the next free one where one does. */
function withFreeKeys(
  object: PlanObject,
  columns: readonly string[],
  target: TargetType,
  plan: IntakePlan | null,
): PlanObject {
  const { source } = object;
  const others = (plan?.objects ?? []).filter((one) => one.source !== source);
  const fields: PlanField[] = [];
  for (const field of object.fields) {
    const { to, from } = field;
    if (!('newField' in to) || !('column' in from)) {
      fields.push(field);
      continue;
    }
    const { type, label } = to.newField;
    const position = columns.indexOf(from.column);
    const beside: IntakePlan = { version: 1, objects: [...others, { ...object, fields }] };
    const key = newFieldKey({ label, type, position, target, plan: beside, table: source });
    fields.push({ ...field, to: { newField: { ...to.newField, key } } });
  }
  return { ...object, fields };
}

/**
 * The table as records of `target`: what `proposePlan` makes of it alone, beside the tables its
 * references may lead to. What it cannot know of the rest of the plan is put right here: a reference that
 * would close a circle, or that not all rows prove, stays open, and no new key means two things.
 */
export function suggestTable(
  { own, others, isWhole }: TablesRead,
  target: TargetType,
  { targets, plan }: { targets: readonly TargetType[]; plan: IntakePlan | null },
  rules: Rules,
): { object: PlanObject; open: OpenItem[] } | null {
  const { name, columns } = own.table;
  const names = new Set(others.map(({ table }) => table.name));
  const beside = (plan?.objects ?? []).filter(({ source }) => names.has(source));
  const types = { ...typesOf(beside), [name]: target.key };
  const ownIds = new Map(beside.map(({ source }) => [source, sourceIdIn(plan, source)]));
  // Further down an id may come a second time, and its row would be passed over.
  if (!isWhole) ownIds.set(name, sourceIdIn(plan, name));
  const used = new Set(Object.values(types));
  const made = proposePlan({
    tables: [own, ...others],
    targets: targets.filter(({ key }) => used.has(key)),
    types,
    sourceIds: Object.fromEntries(ownIds),
    references: referencesBeside(plan, name),
    ...rules,
  });
  const object = made.plan.objects.find(({ source }) => source === name);
  if (object === undefined) return null; // its names alone are larger than a plan
  const open = made.open.filter(({ table }) => table === name);
  if (isWhole) return { object: withFreeKeys(object, columns, target, plan), open };

  // Nor do some of the rows prove that a reference finds every value.
  const unproven = object.fields.flatMap(({ from, transform }) =>
    transform.kind === 'reference' && 'column' in from ? [from.column] : [],
  );
  const fields = object.fields.filter(({ transform }) => transform.kind !== 'reference');
  const more = unproven.map(
    (column): OpenItem => ({ kind: 'reference_unresolved', table: name, column }),
  );
  const placeOf = (item: OpenItem) => ('column' in item ? columns.indexOf(item.column) : -1);
  return {
    object: withFreeKeys({ ...object, fields }, columns, target, plan),
    open: [...open, ...more].sort((a, b) => placeOf(a) - placeOf(b)),
  };
}

// ---------- one column ----------

/** The type of a table of the plan as the person knows it; one that is new has no fields yet. */
function targetOf({ target }: PlanObject, targets: readonly TargetType[]): TargetType {
  if ('newType' in target) {
    const { key, label } = target.newType;
    return { key, labels: [label], fields: [] };
  }
  const known = targets.find(({ key }) => key === target.typeKey);
  if (known === undefined) throw refusal('table', 'unknown_type');
  return known;
}

/** The type of record the field `to` refers to; undefined when it is no reference to one they know. */
function referredBy(target: TargetType, to: PlanField['to']): string | undefined {
  if (!('fieldKey' in to)) return undefined;
  const field = target.fields.find(({ key }) => key === to.fieldKey);
  if (field === undefined) throw refusal('to.fieldKey', 'unknown_field');
  if (!field.writable) throw refusal('to.fieldKey', 'field_not_writable');
  return field.type === 'reference' ? field.referenceTo : undefined;
}

/** How the column is read for the field, or what is asked, and what of it stays open then. */
export function suggestColumn(
  { own, others, isWhole }: TablesRead,
  target: TargetType,
  {
    column,
    to,
    answers,
  }: { column: string; to: PlanField['to']; answers?: FieldAnswers | undefined },
  plan: IntakePlan | null,
  rules: Rules,
) {
  const table = own.table.name;
  const answer = proposeField({
    tables: [own, ...others].map((one) => ({
      ...one,
      sourceId: sourceIdIn(plan, one.table.name),
    })),
    table,
    column,
    target,
    to,
    types: typesOf(plan?.objects ?? []),
    references: referencesBeside(plan, table),
    isWhole,
    answers,
    ...rules,
  });
  const isReference = 'ask' in answer && answer.ask === 'reference';
  const kind = isReference ? ('reference_unresolved' as const) : ('column_unmatched' as const);
  const open: OpenItem[] = 'field' in answer ? [] : [{ kind, table, column }];
  return { ...answer, open };
}

// ---------- the call ----------

const tooWide = () => refusal('table', 'too_wide');

/**
 * Answers how the table or the column would be read. The last argument is for tests: another cap on the
 * work, and who is told what was read.
 */
export async function suggest(
  access: SuggestAccess,
  input: SuggestInput,
  {
    workMax = SUGGEST_WORK_MAX,
    count,
  }: { workMax?: number; count?: (read: RowsRead) => void } = {},
): Promise<SuggestAnswer> {
  const { targets, config } = access;
  const { table } = input;
  const state = await ownPlan(access.db, access.userId, input.projectId);
  const { columns, profiles } = await columnsOf(access, state, input);
  const { project, plan } = state;
  const { planVersion } = project;
  const headers = new Map(state.ready.map((one) => [one.key, one.columns]));
  headers.set(table, columns);
  const rules: Rules = {
    dictionary: loadDictionary(languagesOf(config)),
    hints: hintsOf(project.options),
  };

  if ('column' in input) {
    const { column, to, answers } = input;
    const object = plan?.objects.find(({ source }) => source === table);
    if (object === undefined) throw new IntakeConflictError('no_plan');
    if (!columns.includes(column)) throw refusal('column', 'unknown_column');
    const target = targetOf(object, targets);
    const referred = referredBy(target, to);
    if (answers?.zone !== undefined && !isTimeZone(answers.zone)) {
      throw refusal('answers.zone', 'invalid');
    }
    const others = referred === undefined ? [] : tablesOfTypes(state, new Set([referred]));
    // Each header is looked up once; none is held against the names of a type.
    const names = new Set([table, ...others.map(({ source }) => source)]);
    const work = [...names].reduce((sum, name) => sum + (headers.get(name)?.length ?? 0), 0);
    if (work > workMax) throw tooWide();
    const tables = await read(access, project.id, table, others, count);
    const answer = suggestColumn(tables, target, { column, to, answers }, plan, rules);
    return { planVersion, isWhole: tables.isWhole, ...answer };
  }

  const target = targets.find(({ key }) => key === input.typeKey);
  if (target === undefined) throw refusal('typeKey', 'unknown_type');
  /** What `proposePlan` costs for these tables, by their headers alone. */
  const workOf = (types: Record<string, string>) =>
    typedWork(
      Object.keys(types).map((name) => ({
        table: { name, columns: headers.get(name) ?? [], rows: [] },
        profiles: [],
      })),
      types,
      targets,
    );
  // Its headers are matched twice: here to know which references it has, and then with its rows.
  const own = workOf({ [table]: target.key });
  if (2 * own > workMax) throw tooWide();
  const matched = matchHeaders(profiles, target, rules.dictionary);
  const filled = new Set(matched.map(({ fieldKey }) => fieldKey));
  const referred = target.fields.flatMap(({ key, type, referenceTo }) =>
    type === 'reference' && filled.has(key) && referenceTo !== undefined ? [referenceTo] : [],
  );
  const others = tablesOfTypes(state, new Set(referred))
    .filter(({ source }) => source !== table)
    .slice(0, INTAKE_PLAN_OBJECTS_MAX - 1);
  if (2 * own + workOf(typesOf(others)) > workMax) throw tooWide();
  const tables = await read(access, project.id, table, others, count);
  const answer = suggestTable(tables, target, { targets, plan }, rules);
  if (answer === null) throw tooWide();
  return { planVersion, isWhole: tables.isWhole, ...answer };
}
