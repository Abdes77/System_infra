// What a person may filter and sort a view by, and where a page ends (autobuild/SPEC.md Q60.21).
// Everything is refused here, before a query runs. A column that is hidden from this person, one the
// view does not have and one it does not mark get the same answer, and get it before anything else
// about the question is looked at: no later refusal can tell the three apart.
import {
  VIEW_LIMIT_DEFAULT,
  VIEW_SORT_MAX,
  type ViewQueryInput,
  type ViewSort,
} from '@erp/api-contract';
import type { ModuleViewSpec } from '@erp/module-registry';
import {
  ExprError,
  FIELD_TYPES,
  type FieldTypeKey,
  type RecordTypeDef,
  ValidationError,
} from '@erp/records';
import { type Expr, parseExpr, type Scope } from '@erp/records/expr';
import {
  type CursorPosition,
  compileExpr,
  decodeCursor,
  encodeCursor,
  exactTime,
  fits,
  invalidCursor,
  queryFingerprint,
} from '@erp/records/query';
import { unstorableText } from '../storable-text.ts';
import { pseudoType } from './pseudo-type.ts';

const CONDITIONS_MAX = 20;
/** The root has depth 1; each `and`, `or` and `not` adds one for what it holds (records.md §4.1). */
const DEPTH_MAX = 3;

export interface ViewQueryOptions {
  /** The columns this person may not see. */
  hidden: ReadonlySet<string>;
  /** What the variables of a filter stand for: the caller and the time, as in a list of records. */
  scope: Scope;
  /**
   * What happens when nobody names a sort and the view's own one is by a hidden column: `id` orders
   * by the id alone, `refuse` answers as if the caller had named that column.
   */
  hiddenDefault: 'id' | 'refuse';
  /** What an id of the view is, where it is no UUID (`viewId`). */
  id?: (text: string) => boolean;
  /**
   * The view has an order of its own where nobody names a sort: the keys of such a cursor are
   * numbers and texts, and the maker holds them against its rows.
   */
  ownOrder?: boolean;
  /** The one key of the view's cursor is the cursor of the list of records that gives its rows. */
  carriesCursor?: boolean;
}

/** A question that may be asked, in the form the makers of views run. */
export interface ViewQuery {
  filter: Expr | null;
  /** Empty: by the id alone. */
  sort: ViewSort[];
  limit: number;
  /** The fingerprint of the question, which its cursors carry. */
  q: string;
  /** The order is the view's own (`ViewQueryOptions.ownOrder`): nobody named a sort. */
  ownOrder?: true;
  /** `after` holds the cursor of a list of records (`ViewQueryOptions.carriesCursor`). */
  carriesCursor?: true;
  /** The last row of the page before, as `makeCursor` was given it. */
  after: CursorPosition | null;
  /** The columns this person sees, for `rowFilter` and `compileExpr`. */
  type: RecordTypeDef;
}

const refusal = (path: 'filter' | 'sort', code: string) => new ValidationError([{ path, code }]);
const unknownColumn = (path: 'filter' | 'sort') => refusal(path, 'unknown_column');

/** The check for a view whose ids are no UUIDs: 1 to 200 characters of printable text. */
export const viewId = (text: string): boolean => /^[^\p{C}\p{Zl}\p{Zp}]{1,200}$/u.test(text);

/**
 * Every value inside the filter as it was sent, whatever its shape and however deep: a column that
 * may not be named is found also where the filter is refused for something else.
 */
function* membersOf(filter: unknown): Generator<[member: string, value: unknown]> {
  const open = [filter];
  while (open.length > 0) {
    const next = open.pop();
    if (typeof next !== 'object' || next === null) continue;
    for (const entry of Object.entries(next)) {
      yield entry;
      open.push(entry[1]);
    }
  }
}

function checkComplexity(filter: unknown): void {
  let conditions = 0;
  const open: [node: unknown, depth: number][] = [[(filter as { root?: unknown } | null)?.root, 1]];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const [node, depth] = next;
    const { op, arg, args } = (node ?? {}) as { op?: unknown; arg?: unknown; args?: unknown };
    const inner =
      op === 'not' ? [arg] : (op === 'and' || op === 'or') && Array.isArray(args) ? args : [];
    // A group of nothing is a condition too: it is always true, or never.
    if (inner.length === 0) conditions += 1;
    if (depth > DEPTH_MAX || conditions > CONDITIONS_MAX) {
      throw refusal('filter', 'filter_too_complex');
    }
    for (const each of inner) open.push([each, depth + 1]);
  }
}

/** The filter, checked against the columns; the codes are those of a list of records. */
function readFilter(given: unknown, type: RecordTypeDef, scope: Scope): Expr {
  checkComplexity(given);
  const columns = new Map(type.fields.map((field) => [field.id, field]));
  try {
    const filter = parseExpr(given);
    // The SQL of this call is thrown away: it runs the check of the types and operators.
    compileExpr(
      filter,
      (name) => {
        const field = columns.get(name);
        if (!field) throw unknownColumn('filter');
        return { type: field.type, sql: 'null', field };
      },
      scope,
    );
    // No column holds such a text, and PostgreSQL ends the statement that asks for one.
    for (const [, value] of membersOf(filter)) {
      if (typeof value === 'string' && unstorableText(value)) {
        throw refusal('filter', 'invalid_shape');
      }
    }
    return filter;
  } catch (error) {
    if (error instanceof ExprError) throw refusal('filter', error.reason);
    throw error;
  }
}

function readSort(given: readonly ViewSort[]): ViewSort[] {
  const names = new Set(given.map((entry) => entry?.column));
  if (given.length > VIEW_SORT_MAX || names.size < given.length)
    throw refusal('sort', 'invalid_sort');
  return given.map((entry) => {
    const { column, dir } = entry ?? {};
    if (typeof column !== 'string' || (dir !== 'asc' && dir !== 'desc')) {
      throw refusal('sort', 'invalid_sort');
    }
    return { column, dir };
  });
}

/** Whether a cursor may hold `k` for a column of the type: null, or its whole value. */
function isKey(type: FieldTypeKey, k: unknown): boolean {
  if (k === null) return true;
  const { class: cls } = FIELD_TYPES[type];
  if (cls === 'dateTime') return exactTime(k);
  // `fits` reads the currency as text, so a list of one passes there.
  if (cls === 'money' && typeof (k as { currency?: unknown } | undefined)?.currency !== 'string')
    return false;
  return fits(cls, k) && !(typeof k === 'string' && unstorableText(k));
}

const isOwnKey = (k: unknown): boolean =>
  typeof k === 'string' ? !unstorableText(k) : typeof k === 'number' && Number.isFinite(k);

/**
 * Whether `k` may be the cursor of a list of records. The list checks the rest; it does not look for
 * a text the database ends the statement for.
 */
function isCarried(k: unknown): boolean {
  if (typeof k !== 'string') return false;
  try {
    const held = JSON.parse(Buffer.from(k, 'base64url').toString('utf8'));
    return ![...membersOf(held)].some(([, v]) => typeof v === 'string' && unstorableText(v));
  } catch {
    return false;
  }
}

const areKeys = (
  query: Pick<ViewQuery, 'sort' | 'type' | 'ownOrder' | 'carriesCursor'>,
  keys: readonly unknown[],
): boolean => {
  if (query.carriesCursor) return keys.length === 1 && isCarried(keys[0]);
  return query.ownOrder
    ? keys.length > 0 && keys.every(isOwnKey)
    : keys.length === query.sort.length &&
        query.sort.every(({ column }, i) => {
          const field = query.type.fields.find(({ id }) => id === column);
          return field !== undefined && isKey(field.type, keys[i]);
        });
};

/** How many keys a cursor holds, for an order the view makes itself; `decodeCursor` checks the rest. */
function keyCount(cursor: string): number {
  try {
    const { k } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { k?: unknown };
    return Array.isArray(k) ? k.length : 0;
  } catch {
    return 0;
  }
}

/** Reads what a caller asks of a view of kind `rows`. Every refusal is a `ValidationError`. */
export function readQuery(
  spec: ModuleViewSpec,
  input: ViewQueryInput & { params?: Readonly<Record<string, unknown>> },
  {
    hidden,
    scope,
    hiddenDefault,
    id,
    ownOrder: hasOwnOrder = false,
    carriesCursor = false,
  }: ViewQueryOptions,
): ViewQuery {
  const may = (name: string, what: 'filter' | 'sort'): boolean =>
    Object.hasOwn(spec.columns, name) && spec.columns[name]?.[what] === true && !hidden.has(name);

  // A sort of nothing names none. The view's own sort is asked for like one the caller names,
  // unless it is hidden and the order may be by the id alone.
  let asked: readonly ViewSort[] = input.sort ?? [];
  const own = spec.defaultSort;
  if (asked.length === 0 && own && (hiddenDefault === 'refuse' || may(own.column, 'sort'))) {
    asked = [own];
  }

  // First the names, of the filter and of the sort; then all the rest.
  for (const [member, value] of membersOf(input.filter)) {
    if (member === 'field' && typeof value === 'string' && !may(value, 'filter')) {
      throw unknownColumn('filter');
    }
  }
  for (const entry of asked) {
    if (typeof entry?.column === 'string' && !may(entry.column, 'sort')) {
      throw unknownColumn('sort');
    }
  }

  const type = pseudoType(spec, hidden);
  const filter = input.filter === undefined ? null : readFilter(input.filter, type, scope);
  const sort = readSort(asked);
  const q = queryFingerprint(
    spec.fullName,
    filter,
    sort.map(({ column, dir }) => ({ field: column, dir })),
    undefined,
    input.params ?? {},
  );

  const keyed = {
    ...(hasOwnOrder && sort.length === 0 && { ownOrder: true as const }),
    ...(carriesCursor && { carriesCursor: true as const }),
  };
  let after: CursorPosition | null = null;
  if (input.cursor !== undefined) {
    const count = carriesCursor ? 1 : keyed.ownOrder ? keyCount(input.cursor) : sort.length;
    after = decodeCursor(input.cursor, q, count, { id });
    // Written again it is the same text, or it is not one this server made.
    if (!areKeys({ sort, type, ...keyed }, after.k) || encodeCursor(q, after) !== input.cursor) {
      throw invalidCursor();
    }
  }
  return { filter, sort, limit: input.limit ?? VIEW_LIMIT_DEFAULT, q, after, type, ...keyed };
}

/**
 * The cursor after a row: `keys` are its values in the columns of `query.sort`, null for none and a
 * time with six decimals (`exactTime`), or the numbers and texts of the view's own order, or the one
 * cursor of a list of records. Anybody can read a cursor. It throws for a key it could not take back,
 * which is a fault of the view.
 */
export function makeCursor(query: ViewQuery, keys: readonly unknown[], id: string): string {
  if (!areKeys(query, keys) || !viewId(id)) {
    throw new Error(`view ${query.type.key}: a row has no place a cursor can hold`);
  }
  return encodeCursor(query.q, { k: [...keys], id });
}
