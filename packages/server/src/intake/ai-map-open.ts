// What a stored project does not hold, read again for the next call (SPEC Q40.64): what is open is
// read off the plan, and the list of what is still to ask is checked, for it comes from a store.
//
// - `openOf` says of a plan of the rules what the rules said (`openColumns` of `@erp/intake`), and of
//   a plan somebody changed what is left of it.
// - A plan cannot show everything. Three things look open again: a first date pattern that somebody
//   confirmed (one the model confirmed is in `done.dates`), a new field kept as the rules made it,
//   and a column that somebody left out on purpose. They may be asked; what changes is in `taken`.
// - Both are pure, and neither throws for what a store holds.
import {
  type ColumnProfile,
  type Dictionary,
  type IntakePlan,
  matchHeaders,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type SourceTable,
  type TargetType,
} from '@erp/intake';
import { z } from 'zod';
import type { Taken } from './ai-map-answer.ts';
import { MAX_NAME_CHARS, type MapTable, type ToAsk } from './ai-map-request.ts';

/** The most date questions `done.dates` holds; one past it is asked of a person again. */
export const MAX_DATES_DONE = 500;

type Done = NonNullable<ToAsk['done']>;

/** The first item of each key. */
export function firstBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) if (!out.has(keyOf(item))) out.set(keyOf(item), item);
  return out;
}

// ---- what an object of the plan reads

interface Reads {
  /** The fields that read a column, alone or with others. */
  fields: ReadonlyMap<string, readonly PlanField[]>;
  /** The columns that are the source's own id or give a currency. */
  serving: ReadonlySet<string>;
}

function readsOf({ sourceId, fields }: PlanObject): Reads {
  const byColumn = new Map<string, PlanField[]>();
  const serving = new Set<string>(sourceId === undefined ? [] : [sourceId]);
  for (const field of fields) {
    const { from, transform } = field;
    const columns = 'column' in from ? [from.column] : 'columns' in from ? from.columns : [];
    for (const column of columns) {
      const readers = byColumn.get(column);
      if (readers === undefined) byColumn.set(column, [field]);
      else readers.push(field);
    }
    if (transform.kind === 'money' && 'column' in transform.currency) {
      serving.add(transform.currency.column);
    }
  }
  return { fields: byColumn, serving };
}

/** Whether a field has the first of several patterns that read the column's dates. */
function hasFirstPattern(fields: readonly PlanField[], { format }: ColumnProfile): boolean {
  const [first, second] = format?.dateAlternatives ?? [];
  if (second === undefined) return false;
  return fields.some(
    ({ transform }) =>
      (transform.kind === 'date' || transform.kind === 'dateTime') && transform.format === first,
  );
}

/** The place of each name; a repeated one means its first column, and an empty one none. */
function positionsOf({ columns }: SourceTable): Map<string, number> {
  const out = new Map<string, number>();
  columns.forEach((name, position) => {
    if (name !== '' && !out.has(name)) out.set(name, position);
  });
  return out;
}

// ---- what is open

/** The columns, by place among the profiles, that name a record by a field nothing fills. */
function unresolvedReferences(
  { profiles }: MapTable,
  { fields }: PlanObject,
  target: TargetType | undefined,
  dictionary: Dictionary,
): ReadonlySet<number> {
  if (target === undefined) return new Set();
  const filled = new Set(fields.flatMap(({ to }) => ('fieldKey' in to ? [to.fieldKey] : [])));
  const free = new Set(
    target.fields.flatMap(({ key, type, writable }) =>
      type === 'reference' && writable && !filled.has(key) ? [key] : [],
    ),
  );
  if (free.size === 0) return new Set();
  const matches = matchHeaders(profiles, target, dictionary);
  return new Set(
    matches.flatMap(({ fieldKey }, at) => (fieldKey !== null && free.has(fieldKey) ? [at] : [])),
  );
}

/**
 * What is open in a plan, in the order of the tables and their columns: on the rules' own plan the
 * same as `proposePlan` says. `done.dates` are the date questions that were answered with the
 * pattern that stood.
 */
export function openOf(input: {
  tables: readonly MapTable[];
  targets: readonly TargetType[];
  plan: IntakePlan;
  dictionary: Dictionary;
  done?: ToAsk['done'];
}): OpenItem[] {
  const { tables, plan, dictionary, done } = input;
  const objects = firstBy(plan.objects, ({ source }) => source);
  const targets = new Map(
    [...firstBy(input.targets, ({ key }) => key)].map(([key, target]) => [
      key,
      { ...target, fields: [...firstBy(target.fields, (field) => field.key).values()] },
    ]),
  );
  const ordered = new Set(
    (done?.dates ?? []).flatMap(({ table, columns }) =>
      columns.map((column) => JSON.stringify([table, column])),
    ),
  );
  const seen = new Set<string>();

  return tables.flatMap((one): OpenItem[] => {
    const { table, profiles } = one;
    const object = seen.has(table.name) ? undefined : objects.get(table.name);
    seen.add(table.name);
    if (object === undefined) return [{ kind: 'type_unknown', table: table.name }];

    const { target } = object;
    const reads = readsOf(object);
    const positions = positionsOf(table);
    let references: ReadonlySet<number> | undefined; // a match costs time, so only when needed
    return profiles.flatMap((profile, at): OpenItem[] => {
      const { name, index, kind } = profile;
      if (kind === 'empty') return [];
      const item = (of: Exclude<OpenItem['kind'], 'type_unknown'>): OpenItem[] => [
        { kind: of, table: table.name, column: name },
      ];
      if (positions.get(name) !== index) return item('column_unmatched');
      const fields = reads.fields.get(name);
      if (fields !== undefined) {
        const isOpen =
          hasFirstPattern(fields, profile) && !ordered.has(JSON.stringify([table.name, index]));
        return isOpen ? item('date_order') : [];
      }
      if (reads.serving.has(name)) return [];
      const type = 'typeKey' in target ? targets.get(target.typeKey) : undefined;
      references ??= unresolvedReferences(one, object, type, dictionary);
      return item(references.has(at) ? 'reference_unresolved' : 'column_unmatched');
    });
  });
}

/**
 * `done.dates` after a call: those of before and the date questions this call answered with the
 * pattern that stood, which the plan cannot show. A column without a proven order is still open.
 */
export function datesDone(
  before: Done['dates'],
  {
    tables,
    plan,
    open,
    taken,
  }: {
    tables: readonly MapTable[];
    plan: IntakePlan;
    open: readonly OpenItem[];
    taken: readonly Taken[];
  },
): NonNullable<Done['dates']> {
  const byTable = new Map<string, Set<number>>();
  const add = (table: string, position: number) =>
    byTable.set(table, (byTable.get(table) ?? new Set<number>()).add(position));
  for (const { table, columns } of before ?? []) for (const column of columns) add(table, column);

  const stillOpen = new Set(
    open.flatMap((item) =>
      item.kind === 'date_order' ? [JSON.stringify([item.table, item.column])] : [],
    ),
  );
  const objects = firstBy(plan.objects, ({ source }) => source);
  const answered = new Map<string, Set<string>>();
  for (const { table, column } of taken) {
    if (column === null || stillOpen.has(JSON.stringify([table, column]))) continue;
    answered.set(table, (answered.get(table) ?? new Set<string>()).add(column));
  }
  for (const [name, { table, profiles }] of firstBy(tables, ({ table }) => table.name)) {
    const columns = answered.get(name);
    const object = objects.get(name);
    if (columns === undefined || object === undefined) continue;
    const { fields } = readsOf(object);
    const positions = positionsOf(table);
    for (const profile of profiles) {
      if (!columns.has(profile.name) || positions.get(profile.name) !== profile.index) continue;
      if (hasFirstPattern(fields.get(profile.name) ?? [], profile)) add(name, profile.index);
    }
  }

  let room = MAX_DATES_DONE;
  return [...byTable].flatMap(([table, positions]) => {
    const columns = [...positions].slice(0, room);
    room -= columns.length;
    return columns.length > 0 ? [{ table, columns }] : [];
  });
}

// ---- the list as it comes back from a store

const tableName = z.string().max(MAX_NAME_CHARS);
const position = z.int().min(0);
/** Unknown members fall away. */
const entrySchema = z.object({
  table: tableName,
  from: position,
  type: z.literal(true).optional(),
});
const doneSchema = z.object({
  ai: z.literal(true).optional(),
  dates: z
    .array(z.object({ table: tableName, columns: z.array(position).max(MAX_DATES_DONE) }))
    .max(MAX_DATES_DONE)
    .optional(),
});

/** The notes of the calls before when all of them fit the file, else none. */
function readDone(
  stored: unknown,
  lengths: ReadonlyMap<string, number>,
): ToAsk['done'] | undefined {
  const read = z.object({ done: doneSchema }).safeParse(stored);
  if (!read.success) return undefined;
  const { ai, dates = [] } = read.data.done;
  const count = dates.reduce((sum, { columns }) => sum + columns.length, 0);
  const fits = dates.every(({ table, columns }) =>
    columns.every((column) => column < (lengths.get(table) ?? 0)),
  );
  if (!fits || count > MAX_DATES_DONE) return undefined;
  if (ai === undefined && count === 0) return undefined;
  return { ...(ai && { ai }), ...(count > 0 && { dates }) };
}

/**
 * The stored list, checked entry by entry against the file. What does not fit is left out, and what
 * is no list is an empty one: nothing is left to ask. The notes of the calls before stand on the
 * first entry; they are read by themselves and stay when that entry goes.
 */
export function readToAsk(stored: unknown, tables: readonly MapTable[]): ToAsk[] {
  if (!Array.isArray(stored)) return [];
  const lengths = new Map<string, number>();
  const repeated = new Set<string>();
  for (const { table } of tables) {
    if (lengths.has(table.name)) repeated.add(table.name);
    lengths.set(table.name, table.columns.length);
  }
  // A name that means two tables of the file means neither.
  for (const name of repeated) lengths.delete(name);

  const entries = new Map<string, ToAsk>();
  for (const one of stored as unknown[]) {
    const read = entrySchema.safeParse(one);
    if (!read.success) continue;
    const { table, from, type } = read.data;
    if (entries.has(table) || from >= (lengths.get(table) ?? 0)) continue;
    entries.set(table, { table, from, ...(type && { type }) });
  }
  const [first, ...others] = entries.values();
  if (first === undefined) return [];
  const done = readDone(stored[0], lengths);
  return [{ ...first, ...(done !== undefined && { done }) }, ...others];
}
