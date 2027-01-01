// `listView`: a list that a function of today returns whole, as a view with pages, filter and sort
// (autobuild/SPEC.md Q60.23). Everything happens in memory on at most `ROWS_MAX` rows. A page
// begins after a place in the order and never after a number of rows, so a row that comes or goes
// while somebody pages takes no other with it.
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
  type ViewColumn,
} from '@erp/module-registry';
import { FIELD_TYPES } from '@erp/records';
import { invalidCursor } from '@erp/records/query';
import { takeHourlySlot } from '../limits/hourly-slots.ts';
import type { TenantContext } from '../middleware/context.ts';
import {
  type PersonOptions,
  type RowsCall,
  type RowsPage,
  rowsHandlerFor,
  type Side,
  seenValues,
  TENANT_SIDE,
  type ViewHandler,
  type ViewRow,
} from './handler.ts';
import { rowFilter } from './pseudo-type.ts';
import { makeCursor, viewId } from './query.ts';
import { compareText } from './text-order.ts';

/** The rows of a list that are looked at, the first ones of `load`. */
const ROWS_MAX = 500;

/** One value of a view's own order: numbers by size, texts by code units. */
export interface OrderKey {
  value: number | string;
  dir: 'asc' | 'desc';
}

export interface ListViewOptions<S extends ModuleViewSpec, R extends ViewRow<S>, C = TenantContext>
  extends PersonOptions<S, C> {
  /**
   * For a view without `defaultSort`: the values that make its order, the same number and types for
   * every row; the id comes after them. Not for a twin whose database sorts by a text: that order is
   * the collation's, which no code here knows (`order` of `sqlView` leaves it to the database). The
   * row has only the values this person sees. The cursor carries these values and anybody can read
   * it: never one this person gets from neither the view nor its twin.
   */
  order?: (row: R) => readonly OrderKey[];
  /**
   * The rows of `load` are the whole answer, in its order: no pages, no sort and no filter. `load`
   * keeps to the limit that was asked for.
   */
  whole?: true;
}

/** Gives every row, in an order `load` keeps from one call to the next where there are over 500. */
export type LoadRows<S extends ModuleViewSpec, R extends ViewRow<S>, C = TenantContext> = (
  ctx: C,
  params: PartValues<S['params']>,
  /** The limit the caller named, for a view that is `whole`. */
  asked: { limit: number | undefined },
) => Promise<readonly R[]>;

const codeUnits = <T extends number | string | boolean>(a: T, b: T): number =>
  a < b ? -1 : a > b ? 1 : 0;

/** One key of the order. */
interface Key {
  dir: 'asc' | 'desc';
  /** Never asked about null, which stands last in both directions. */
  compare: (a: never, b: never) => number;
}
/** Where a row stands: a value or null for each key, then its id. */
interface Place {
  at: readonly unknown[];
  id: string;
}

function comparePlaces(keys: readonly Key[], a: Place, b: Place): number {
  for (const [i, { dir, compare }] of keys.entries()) {
    const [x, y] = [a.at[i] ?? null, b.at[i] ?? null];
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
      continue;
    }
    const by = compare(x as never, y as never);
    if (by !== 0) return dir === 'asc' ? by : -by;
  }
  return codeUnits(a.id, b.id);
}

/** How a column is sorted by. */
interface ColumnOrder extends Pick<Key, 'compare'> {
  /** What is compared, of a value as the row has it or a cursor carries it. */
  at: (value: unknown) => unknown;
  /** What a cursor carries of a value. */
  carried: (value: unknown) => unknown;
}

function columnOrder({ type, options = [] }: ViewColumn): ColumnOrder {
  const same = (value: unknown) => value;
  const plain = { at: same, carried: same };
  switch (FIELD_TYPES[type].class) {
    case 'text':
      return { ...plain, compare: compareText };
    case 'choice': {
      // The place of the option, as in a list of records; what is no option counts as no value.
      const places = new Map<unknown, number>(options.map(({ value }, i) => [value, i]));
      return { ...plain, at: (value) => places.get(value) ?? null, compare: codeUnits<number> };
    }
    case 'money': {
      type Money = { amount: number; currency: string };
      const compare = (a: Money, b: Money) =>
        codeUnits(a.currency, b.currency) || codeUnits(a.amount, b.amount);
      return { ...plain, compare };
    }
    case 'dateTime':
      return {
        // A cursor has six decimals (`exactTime`), a row three; both are UTC and of one length.
        at: (value) => (value === null ? null : `${String(value).slice(0, 23)}Z`),
        carried: (value) => (value === null ? null : `${String(value).slice(0, 23)}000Z`),
        compare: codeUnits<string>,
      };
    default:
      return { ...plain, compare: codeUnits<number | string | boolean> };
  }
}

/** Throws for what is wrong in the code of a view, when the server starts. */
function checkSpec(spec: ModuleViewSpec, { order, whole }: { order?: unknown; whole?: true }) {
  const fault = (what: string) => new Error(`view ${spec.fullName}: ${what}`);
  const ways = [spec.defaultSort, order, whole].filter((way) => way !== undefined);
  if (ways.length === 0) {
    throw fault('it has no order a page could go on from: no defaultSort, no order and no whole');
  }
  if (ways.length > 1) throw fault('it has more than one of defaultSort, order and whole');
  for (const [name, { type, sort, filter }] of Object.entries(spec.columns)) {
    if (whole && (sort || filter)) {
      throw fault(`it is whole, so nobody can sort or filter by "${name}"`);
    }
    if (sort && !FIELD_TYPES[type].sortable) throw fault(`"${name}" is a ${type}: it has no order`);
  }
}

/** Tells the log once an hour and process that a list has outgrown this maker; no name, no value. */
function tellTruncated(view: string, rows: number): void {
  if (takeHourlySlot(`view.truncated:${view}`, 0, 1)) {
    console.warn(JSON.stringify({ msg: 'view.truncated', view, rows }));
  }
}

/**
 * Makes the handler of a view over what `load` returns. A row may hold more than a `ViewRow`, for
 * `order` alone: it is never answered. More than 500 rows need `sqlView`; until then the answer
 * says `truncated`.
 */
export function listViewFor<S extends ModuleViewSpec, R extends ViewRow<S>, X, C>(
  side: Side<X, C>,
  spec: S,
  load: LoadRows<S, R, C>,
  { hidden: hiddenOf, can, order, whole }: ListViewOptions<S, R, C>,
  parts: readonly ModuleParts[],
): ViewHandler<S, X> {
  checkSpec(spec, { ...(order && { order }), ...(whole && { whole }) });
  const columns = new Map(
    Object.entries(spec.columns)
      .filter(([, { sort }]) => sort)
      .map(([name, column]) => [name, columnOrder(column)]),
  );

  /** The values of the view's own order, checked against those of the first row. */
  const ownKeys = (rows: readonly R[]): { keys: Key[]; of: OrderKey[][] } => {
    const of = rows.map((row) => [...(order as NonNullable<typeof order>)(row)]);
    const shape = (row: readonly OrderKey[]) =>
      row.map(({ value, dir }) => `${typeof value} ${dir}`).join();
    const [first = []] = of;
    if (of.some((row) => row.length === 0 || shape(row) !== shape(first))) {
      throw new Error(`view ${spec.fullName}: order gives its rows different kinds of values`);
    }
    return { of, keys: first.map(({ dir }) => ({ dir, compare: codeUnits<number | string> })) };
  };

  const page = async (call: RowsCall<S, C>): Promise<RowsPage<S>> => {
    const { ctx, query, asked, params, hidden, scope } = call;
    if (whole && asked.cursor !== undefined) throw invalidCursor();
    const loaded = await load(ctx, params, { limit: asked.limit });
    const more = loaded.length > ROWS_MAX && { truncated: true as const };
    if (more) tellTruncated(spec.fullName, loaded.length);
    const looked = loaded.slice(0, ROWS_MAX);
    const keeps = rowFilter(query.type, query.filter, scope);
    if (whole) {
      // No column can be named, but a filter may still say yes or no to every row (`or` of nothing).
      const rows = looked.filter(({ values }) => keeps(values));
      return { rows, nextCursor: null, ...more };
    }

    const rows = looked.map((row) => ({ ...row, values: seenValues(spec, hidden, row.values) }));
    let keys: Key[];
    /** The place of each row, with what a cursor carries of it. */
    let places: (Place & { row: R; carried: readonly unknown[] })[];
    let after: Place | null = query.after && { at: query.after.k, id: query.after.id };
    if (query.ownOrder) {
      const own = ownKeys(rows);
      keys = own.keys;
      places = rows.map((row, i) => {
        const at = (own.of[i] ?? []).map(({ value }) => value);
        return { row, id: row.id, at, carried: at };
      });
      const [first] = places;
      const kinds = (at: readonly unknown[]) => at.map((value) => typeof value).join();
      if (first && after && kinds(after.at) !== kinds(first.at)) throw invalidCursor();
    } else {
      const sorted = query.sort.map(({ column, dir }) => ({
        column,
        dir,
        // `readQuery` let only columns with `sort` pass.
        ...(columns.get(column) as ColumnOrder),
      }));
      keys = sorted;
      places = rows.map((row) => {
        const values = sorted.map(({ column }) => (row.values as Record<string, unknown>)[column]);
        return {
          row,
          id: row.id,
          at: sorted.map(({ at }, i) => at(values[i])),
          carried: sorted.map(({ carried }, i) => carried(values[i])),
        };
      });
      const { at = [] } = after ?? {};
      after = after && { id: after.id, at: sorted.map((key, i) => key.at(at[i])) };
    }

    const found = places
      .filter((place) => after === null || comparePlaces(keys, place, after) > 0)
      .filter(({ row }) => keeps(row.values))
      .sort((a, b) => comparePlaces(keys, a, b));
    const shown = found.slice(0, query.limit);
    const last = shown.at(-1);
    return {
      rows: shown.map(({ row }) => row),
      nextCursor:
        last && found.length > shown.length ? makeCursor(query, last.carried, last.id) : null,
      ...more,
    };
  };

  return rowsHandlerFor(
    side,
    spec,
    // The order by a hidden column would tell of its values: then it is the order of the ids.
    { hidden: hiddenOf, can, hiddenDefault: 'id', id: viewId, ownOrder: order !== undefined },
    page,
    parts,
  );
}

/** `listViewFor` the members of a tenant. */
export const listView = <const S extends ModuleViewSpec, R extends ViewRow<S> = ViewRow<S>>(
  spec: S,
  load: LoadRows<S, R>,
  options: ListViewOptions<S, R> = {},
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> => listViewFor(TENANT_SIDE, spec, load, options, parts);
