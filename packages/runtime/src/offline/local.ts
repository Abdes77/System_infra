// Local answers (docs/design/part-21.md 2.13 step 3, 4.1; Q21.10): a list, a record and labels
// answered without the server from the stored rows of one type. The filter is the `evaluate` the
// browser already uses; the order is the record store's (list.ts): no value last in both
// directions, ties by id, a choice by the position of its option, money by currency code then
// amount. One difference is on purpose: text is compared with `localeCompare` and base
// sensitivity (Q21.10), so texts that differ only in case or accents tie and fall to the id
// order, where the store's ICU collation separates them. None of the functions changes its input.
import type { RecordSort, RecordsQuery } from '@erp/blocks';
import { ExprError, evaluate, fieldValue, order, type Scope } from '@erp/records/expr';
import {
  FIELD_TYPES,
  type FieldClass,
  type FieldTypeKey,
  LIST_LIMIT_DEFAULT,
  type Money,
  type RecordRow,
  type RecordTypeDef,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '@erp/records/model';
import type { ListPage } from '../data/optimistic.ts';

/** A sort key resolved against the type: what to read and how to order it. */
interface Key {
  ref: string;
  desc: boolean;
  fieldType: FieldTypeKey;
  cls: FieldClass;
  /** `choice`: the 1-based position of each option. */
  position: ReadonlyMap<string, number>;
}

const NO_POSITIONS: ReadonlyMap<string, number> = new Map();

function resolve(sort: RecordSort, type: RecordTypeDef): Key | null {
  let fieldType: FieldTypeKey;
  let position = NO_POSITIONS;
  if (Object.hasOwn(SYSTEM_FIELDS, sort.field)) {
    fieldType = SYSTEM_FIELDS[sort.field as SystemFieldName].type;
  } else {
    const field = type.fields.find((f) => f.id === sort.field);
    // A field the type does not have, or one that cannot be sorted, is skipped.
    if (!field || !FIELD_TYPES[field.type].sortable) return null;
    fieldType = field.type;
    if (field.type === 'choice') {
      const positions = new Map<string, number>();
      for (const [i, option] of (field.options ?? []).entries()) {
        if (!positions.has(option.id)) positions.set(option.id, i + 1);
      }
      position = positions;
    }
  }
  return {
    ref: sort.field,
    desc: sort.dir === 'desc',
    fieldType,
    cls: FIELD_TYPES[fieldType].class,
    position,
  };
}

/** The value a key orders by: a number for a choice, `null` for no value. */
function keyValue(row: RecordRow, key: Key, type: RecordTypeDef): unknown {
  const value = fieldValue({ type, row }, key.ref, key.fieldType);
  if (key.cls !== 'choice') return value;
  return typeof value === 'string' ? (key.position.get(value) ?? null) : null;
}

/** Ascending order of two values that both exist. */
function compareValues(cls: FieldClass, a: unknown, b: unknown): number {
  switch (cls) {
    case 'text':
      return (a as string).localeCompare(b as string, undefined, { sensitivity: 'base' });
    case 'choice':
      return (a as number) - (b as number);
    case 'money': {
      const x = a as Money;
      const y = b as Money;
      // The currency code in code-unit order (the store's `collate "C"`), then the amount.
      if (x.currency !== y.currency) return x.currency < y.currency ? -1 : 1;
      return Math.sign(x.amount - y.amount);
    }
    case 'id':
      return a === b ? 0 : (a as string) < (b as string) ? -1 : 1;
    case 'number':
    case 'date':
    case 'dateTime':
    case 'boolean':
      return order(cls, a as never, b as never) ?? 0;
    default:
      return 0;
  }
}

/**
 * The order of the record store over rows of `type`: per key of `sort` the value of the field,
 * no value last whichever the direction, `desc` reversing the rest; then `id` ascending. A key
 * that names no sortable field of the type is skipped. Text is the one difference (see above).
 */
export function compareRows(
  sort: readonly RecordSort[],
  type: RecordTypeDef,
): (a: RecordRow, b: RecordRow) => number {
  const keys = sort.map((s) => resolve(s, type)).filter((k): k is Key => k !== null);
  return (a, b) => {
    for (const key of keys) {
      const x = keyValue(a, key, type);
      const y = keyValue(b, key, type);
      if (x === null || y === null) {
        if (x === y) continue;
        return x === null ? 1 : -1;
      }
      const c = compareValues(key.cls, x, y);
      if (c !== 0) return key.desc ? -c : c;
    }
    return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
  };
}

/**
 * True when `filter` holds for the row (no filter: always); an `ExprError` counts as not holding,
 * any other error is thrown. The one place the engine evaluates a list's filter on a row (the
 * overlay uses it too).
 */
export function filterHolds(
  filter: RecordsQuery['filter'],
  row: RecordRow,
  scope: Scope,
  type: RecordTypeDef,
): boolean {
  if (!filter) return true;
  try {
    return evaluate(filter, { type, row }, scope);
  } catch (e) {
    if (e instanceof ExprError) return false;
    throw e;
  }
}

/**
 * `records.list` answered from stored rows: the rows of `query.typeId` that pass the filter (an
 * `ExprError` counts as not passing), in the order of `compareRows`, cut to `query.limit` (50
 * when absent). One page: `nextCursor` is `null`.
 */
export function answerList(
  rows: readonly RecordRow[],
  query: RecordsQuery,
  scope: Scope,
  type: RecordTypeDef,
): ListPage {
  const passes = (row: RecordRow): boolean =>
    row.typeId === query.typeId && filterHolds(query.filter, row, scope, type);
  const sorted = rows.filter(passes).sort(compareRows(query.sort ?? [], type));
  return { rows: sorted.slice(0, query.limit ?? LIST_LIMIT_DEFAULT), nextCursor: null };
}

/** `records.get` answered from stored rows: the row, or `null` when there is none. */
export function answerRecord(rows: readonly RecordRow[], id: string): RecordRow | null {
  return rows.find((r) => r.id === id) ?? null;
}

/**
 * `records.labels` answered from stored rows: the text of the label field of each asked id. An id
 * with no row, no label field or no text in it is left out.
 */
export function answerLabels(
  rows: readonly RecordRow[],
  ids: readonly string[],
  labelFieldId?: string,
): Record<string, string> {
  if (labelFieldId === undefined) return {};
  const asked = new Set(ids);
  const entries: [string, string][] = [];
  for (const row of rows) {
    const text = row.values[labelFieldId];
    if (asked.has(row.id) && typeof text === 'string') entries.push([row.id, text]);
  }
  return Object.fromEntries(entries);
}
