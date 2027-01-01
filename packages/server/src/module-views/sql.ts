// `sqlView`: a table of a module as a view (autobuild/SPEC.md Q60.22). The statement is put together
// from fragments written in code; every value is a parameter. Its order is exactly the order of the
// index that serves it, and where no sort column can be null the page starts in that index at the
// row after the cursor, so the thousandth page costs what the first one does.
import { type SqlRunner, type TenantReadTx, ValidationError } from '@erp/db';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
  type ViewColumn,
} from '@erp/module-registry';
import { FIELD_TYPES, type FieldClass, type FieldDef, type FieldTypeKey } from '@erp/records';
import type { Expr, ExprNode } from '@erp/records/expr';
import { type Atom, afterSql, compileExpr, invalidCursor, utcText } from '@erp/records/query';
import type { TenantContext } from '../middleware/context.ts';
import { unstorableText } from '../storable-text.ts';
import {
  type CanRun,
  type HiddenColumns,
  type RowsCall,
  type RowsPage,
  rowsHandlerFor,
  type Side,
  TENANT_SIDE,
  type ViewHandler,
  type ViewRow,
} from './handler.ts';
import { makeCursor, viewId } from './query.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- fragments ----------

/** SQL written in code. Not a string, so nothing of a request can stand in its place. */
class Fragment {
  readonly #text: string;
  constructor(text: string) {
    this.#text = text;
  }
  static text(given: unknown): string {
    if (typeof given !== 'object' || given === null || !(#text in given)) {
      throw new TypeError('a view takes SQL only as a fragment made with `sql`');
    }
    return given.#text;
  }
}
/** Made by `sql`, by `codeSql` and by the `bind` of a view's `where`, and by nothing else. */
export type SqlFragment = Fragment;
const textOf = Fragment.text;

/** SQL as a template: sql`lower(${name})`. What is put into it is a fragment too. */
export function sql(strings: TemplateStringsArray, ...parts: SqlFragment[]): SqlFragment {
  if (!Array.isArray(strings?.raw)) throw new TypeError('sql is the tag of a template');
  return new Fragment(strings.reduce((text, piece, i) => `${text}${textOf(parts[i - 1])}${piece}`));
}

/**
 * How many functions of views run that were given something of a request (`givenRequest`). Each ends
 * without a wait, so neither another request nor a module that is loaded meanwhile runs inside one:
 * the count is of this very call and no other.
 */
let givenRequests = 0;

/** `run` as a view answers with it: `codeSql` refuses inside. */
const givenRequest =
  <A extends unknown[], R>(run: (...given: A) => R) =>
  (...given: A): R => {
    givenRequests += 1;
    try {
      return run(...given);
    } finally {
      givenRequests -= 1;
    }
  };

/**
 * A constant text of SQL that another package exports (`AUDIT_VIEW` of @erp/db); never a value. It
 * is made beside the view, when the module loads. In what a view calls up to its statement (`hidden`,
 * `where`) it throws, a fault of the code: a value of the request goes through `bind`.
 */
export function codeSql(constant: string): SqlFragment {
  if (givenRequests > 0) {
    // Never the text itself: the message goes to the log.
    throw new Error('codeSql is for constants, made when the module loads; a value takes `bind`');
  }
  return new Fragment(constant);
}

const BIND_TYPES = ['text', 'uuid', 'boolean', 'int', 'bigint', 'numeric', 'date', 'timestamptz'];
type BindType =
  | 'text'
  | 'uuid'
  | 'boolean'
  | 'int'
  | 'bigint'
  | 'numeric'
  | 'date'
  | 'timestamptz'
  | 'text[]'
  | 'uuid[]';
/** Gives a value as a parameter of the type. */
export type Bind = (value: unknown, type: BindType) => SqlFragment;

// ---------- what a view is made of ----------

export interface SqlColumn {
  /** The value, of the column type of the field (`FIELD_TYPES`); `money`: the amount. */
  sql: SqlFragment;
  /** `money` only, and needed there: the currency code. */
  currency?: SqlFragment;
  /**
   * The database allows no null here: name its `not null` in a comment. Only then can an index
   * serve the order downwards, and the place where a page starts.
   */
  notNull?: true;
  /**
   * What is sorted by, compared and carried by the cursor in place of `sql`, a value of the same
   * kind, with the collation it brings: the expression of the index (sql`lower(t.name)`). Anybody
   * who sees the column can read it in a cursor.
   */
  order?: SqlFragment;
}

/** One value of a view's own order: a whole number (`int`) the database allows no null for. */
export interface SqlOrderKey {
  sql: SqlFragment;
  dir: 'asc' | 'desc';
}

/** Where the value of a column that `finish` adds stands, for a filter. */
export interface SqlLookup {
  value: SqlFragment;
  /** The table with its alias; it has at most one row for a row of the view. */
  from: SqlFragment;
  /** Which row that is, and when it counts; for a table of tenants it names the tenant too. */
  where: SqlFragment;
}

export interface SqlViewOptions<
  S extends ModuleViewSpec,
  C = TenantContext,
  T extends SqlRunner = TenantReadTx,
> {
  /** What stands after `from`, with its aliases. */
  from: SqlFragment;
  /** The column that holds the tenant, where `tenant_id` alone names more than one. */
  tenantId?: SqlFragment;
  /** Every column of the spec but those `finish` adds. */
  columns: { readonly [K in keyof S['columns']]?: SqlColumn };
  /**
   * The columns of `finish` that have `filter`, and no other. A value that does not count for a
   * filter may still be shown.
   */
  lookups?: { readonly [K in keyof S['columns']]?: SqlLookup };
  id: SqlFragment;
  /** The type of `id`; by default `uuid`. */
  idType?: 'uuid' | 'text';
  /** The version a change of the row names. */
  version?: SqlFragment;
  /**
   * For a view without `defaultSort`: what makes its order where nobody names a sort; the id comes
   * after it, in the direction of the last. The cursor carries these values and anybody can read it.
   */
  order?: readonly SqlOrderKey[];
  /** Narrows the rows for this person and these params; null: not at all. */
  where?: (ctx: C, params: PartValues<S['params']>, bind: Bind) => SqlFragment | null;
  hidden?: HiddenColumns<S, C>;
  can?: CanRun<S, C>;
  /**
   * The columns that are not in `columns`, read by the ids of the page in its transaction: by id,
   * then by column. One without a value may be missing.
   */
  finish?: (
    tx: T,
    rows: readonly ViewRow<S>[],
  ) => Promise<ReadonlyMap<string, ViewRow<S>['values']>>;
}

/** A column ready for a statement. */
interface Column {
  name: string;
  type: FieldTypeKey;
  field: FieldDef;
  value: string;
  currency: string | undefined;
  notNull: boolean;
  order: string | undefined;
}

const CAST: Readonly<Partial<Record<FieldClass, string>>> = {
  text: 'text',
  choice: 'text',
  number: 'numeric',
  date: 'date',
  dateTime: 'timestamptz',
  boolean: 'boolean',
};

const fieldOf = (name: string, { type, options }: ViewColumn): FieldDef => ({
  id: name,
  key: name,
  type,
  ...(options && { options: options.map((option) => ({ id: option.value })) }),
});

/** Checks what is written in code, when the server starts, and gives the columns the table has. */
function columnsOf<S extends ModuleViewSpec, C, T extends SqlRunner>(
  spec: S,
  { columns, lookups = {}, finish }: SqlViewOptions<S, C, T>,
): Map<string, Column> {
  const fault = (name: string, what: string) =>
    new Error(`view ${spec.fullName}: column "${name}" ${what}`);
  for (const name of Object.keys(columns)) {
    if (!Object.hasOwn(spec.columns, name)) throw fault(name, 'is not in the spec');
  }
  for (const name of Object.keys(lookups)) {
    const column = Object.hasOwn(spec.columns, name) ? spec.columns[name] : undefined;
    if (column?.filter !== true || Object.hasOwn(columns, name)) {
      throw fault(name, 'has a lookup, but it is no column of finish with filter');
    }
    if (FIELD_TYPES[column.type].class === 'money') throw fault(name, 'is money: no lookup');
  }
  const made = new Map<string, Column>();
  for (const [name, { type, sort, filter }] of Object.entries(spec.columns)) {
    const column = columns[name];
    if (!column) {
      if (!finish) throw fault(name, 'has no SQL, and there is no finish to add it');
      if (sort || (filter && !lookups[name])) {
        throw fault(name, 'is added by finish, so it can be neither sorted nor filtered by');
      }
      continue;
    }
    const money = FIELD_TYPES[type].class === 'money';
    if (money !== (column.currency !== undefined)) {
      throw fault(name, money ? 'is money and needs its currency' : 'is no money: no currency');
    }
    if (money && column.order) throw fault(name, 'is money, which has the order of its type');
    if (sort && !FIELD_TYPES[type].sortable) throw fault(name, `is a ${type}: it has no order`);
    let value = `(${textOf(column.sql)})`;
    let currency = column.currency && `(${textOf(column.currency)})`;
    if (currency && !column.notNull) {
      // Half an amount is no value, in every place alike.
      [value, currency] = [
        `(case when ${currency} is not null then ${value} end)`,
        `(case when ${value} is not null then ${currency} end)`,
      ];
    }
    made.set(name, {
      name,
      type,
      field: fieldOf(name, spec.columns[name] as ViewColumn),
      value,
      currency,
      notNull: column.notNull === true,
      order: column.order && `(${textOf(column.order)})`,
    });
  }
  return made;
}

/** SQL of a value as JSON, in the form of the record store; a time with six decimals for a cursor. */
function jsonSql({ type, currency }: Column, value: string, precision: 'MS' | 'US'): string {
  if (currency !== undefined) {
    return `case when ${value} is not null then jsonb_build_object('amount', ${value}, 'currency', ${currency}) end`;
  }
  if (FIELD_TYPES[type].class === 'dateTime') return `to_jsonb(${utcText(value, precision)})`;
  return `to_jsonb(${value})`;
}

// ---------- the order ----------

/** One sort column in a statement, or one value of the view's own order. */
interface SortKey {
  /** What an error calls it. */
  name: string;
  notNull: boolean;
  atoms: Atom[];
  /** What the cursor carries, as JSON. */
  key: string;
  /** The value of each atom at what a cursor carries. */
  at: (carried: unknown) => unknown[];
  /** Whether the key is one this order can have, where the type of a column does not say it. */
  fits?: (key: unknown) => boolean;
}

function sortKey(column: Column, dir: 'asc' | 'desc', bind: Bind): SortKey {
  const { name, type, value, currency, notNull, order, field } = column;
  const { class: cls } = FIELD_TYPES[type];
  const atom = (text: string, cast = CAST[cls] as string): Atom => ({
    sql: text,
    cast,
    dir,
    ...(notNull && { notNull }),
  });
  const plain = (sorted: string, carried = value): SortKey => ({
    name,
    notNull,
    atoms: [atom(sorted)],
    key: jsonSql(column, carried, 'US'),
    at: (k) => [k],
  });
  if (order !== undefined) return { ...plain(order, order) };
  switch (cls) {
    case 'text':
      return plain(`${value} collate "und-x-icu"`);
    case 'number':
      return {
        ...plain(value),
        // A number of more digits than JSON keeps would lose rows between two pages: as a text it is
        // no key of a number, and `makeCursor` throws.
        key: `case when ${value}::float8::text::numeric = ${value} then to_jsonb(${value}) else to_jsonb(${value}::text) end`,
      };
    case 'choice': {
      // The place of the option, as in a list of records; what is no option counts as no value.
      const places = Object.fromEntries((field.options ?? []).map(({ id }, i) => [id, i + 1]));
      const place = textOf(bind(JSON.stringify(places), 'text'));
      return {
        ...plain(value),
        atoms: [atom(`((${place}::jsonb ->> ${value})::int)`, 'int')],
        at: (k) => [typeof k === 'string' && Object.hasOwn(places, k) ? places[k] : null],
      };
    }
    case 'money':
      return {
        ...plain(value),
        atoms: [atom(`${currency} collate "C"`, 'text'), atom(value, 'bigint')],
        at: (k) => {
          const money = k as { amount: number; currency: string } | null;
          return [money?.currency ?? null, money?.amount ?? null];
        },
      };
    default:
      return plain(value);
  }
}

const isInt = (k: unknown): boolean =>
  Number.isInteger(k) && (k as number) >= -(2 ** 31) && (k as number) < 2 ** 31;

/** A value of the view's own order. */
function ownKey({ sql: given, dir }: SqlOrderKey): SortKey {
  const text = `(${textOf(given)})`;
  return {
    name: 'order',
    notNull: true,
    atoms: [{ sql: text, cast: 'int', dir, notNull: true }],
    key: `to_jsonb(${text})`,
    at: (k) => [k],
    fits: isInt,
  };
}

// ---------- the filter ----------

const COMPARISONS: readonly string[] = ['eq', 'lt', 'lte', 'gt', 'gte'];

/** The conditions that must all hold, each by itself. */
const conjuncts = (node: ExprNode): ExprNode[] =>
  node.op === 'and' ? node.args.flatMap(conjuncts) : [node];

/**
 * One condition of a `where`. `compileExpr` writes a comparison as `((…) is true)`, which no index
 * serves. A `where` keeps a row only for true, so for a condition that stands by itself the bare
 * comparison means the same, and `at >= …` starts in the index at its time.
 */
function conditionSql(node: ExprNode, compiled: string): string {
  const bare = COMPARISONS.includes(node.op) ? /^\((\(.*\)) is true\)$/s.exec(compiled) : null;
  return bare?.[1] ?? compiled;
}

/**
 * The column of a condition that holds one column against constants. Every such condition is false
 * for a column without a value, so on a lookup it means the same inside an `exists`. Not so a
 * constant in a list that has the column beside another constant: that one may equal it by itself.
 */
function columnAlone(node: ExprNode): string | null {
  if (!('left' in node) || !(node.op === 'in' || COMPARISONS.includes(node.op))) return null;
  const right = [node.right].flat();
  if (!('field' in node.left) && right.length > 1) return null;
  const named = [node.left, ...right].flatMap((each) => ('field' in each ? [each.field] : []));
  return named.length === 1 ? (named[0] as string) : null;
}

// ---------- the page ----------

/** Whose rows a statement may read: those of one tenant, or all of a table of the platform. */
export type Reach = { tenantId: string } | 'platform';

/**
 * Opens a database for a call and reads the page in one transaction of it. It names whose rows are
 * read; `sqlView` of this package knows only a tenant.
 */
export type OpenRows<S extends ModuleViewSpec, C, T extends SqlRunner> = (
  call: RowsCall<S, C>,
  read: (tx: T, reach: Reach) => Promise<RowsPage<S>>,
) => Promise<RowsPage<S>>;

/**
 * Makes the handler of a view over a table. It throws for what is wrong in the code: a column
 * without SQL, one of `finish` that is sorted or filtered by, a name in `can` that is no operation
 * of the module. A view over a table that grows without end has a `defaultSort` on a `notNull`
 * column with an index over the tenant, that column (or its `order`) and the id.
 */
export function sqlViewFor<S extends ModuleViewSpec, X, C, T extends SqlRunner>(
  side: Side<X, C>,
  spec: S,
  options: SqlViewOptions<S, C, T>,
  open: OpenRows<S, C, T>,
  parts: readonly ModuleParts[],
): ViewHandler<S, X> {
  const columns = columnsOf(spec, options);
  const from = textOf(options.from);
  const tenantId = textOf(options.tenantId ?? sql`tenant_id`);
  const idSql = `(${textOf(options.id)})`;
  const idCast = options.idType ?? 'uuid';
  const version = options.version && textOf(options.version);
  const { finish, order: own } = options;
  const where = options.where && givenRequest(options.where);
  if (own && (own.length === 0 || spec.defaultSort)) {
    throw new Error(`view ${spec.fullName}: an order of its own has a value and no defaultSort`);
  }
  const ownKeys = own?.map(ownKey) ?? [];
  const lookups = new Map(
    Object.entries(options.lookups ?? {}).map(([name, lookup]) => {
      const { value, from: table, where: which } = lookup as SqlLookup;
      const [one, rest] = [textOf(value), `from ${textOf(table)} where (${textOf(which)})`];
      return [name, { value: `(${one})`, rest }];
    }),
  );

  const read = async (tx: T, reach: Reach, call: RowsCall<S, C>): Promise<RowsPage<S>> => {
    const { ctx, query, params, hidden, scope } = call;
    const values: unknown[] = [];
    const bind: Bind = (value, type) => {
      if (!BIND_TYPES.includes(type.replace(/\[\]$/, ''))) {
        throw new TypeError(`view ${spec.fullName}: "${type}" is no type of a parameter`);
      }
      for (const each of Array.isArray(value) ? value : [value]) {
        // PostgreSQL ends the statement for these two; they are faults of the caller's.
        if (typeof each !== 'string') continue;
        if (unstorableText(each) || (type.startsWith('uuid') && !UUID.test(each))) {
          throw new ValidationError([{ path: 'params', code: 'invalid_value' }]);
        }
      }
      values.push(value);
      return new Fragment(`$${values.length}::${type}`);
    };

    const conditions: string[] = [];
    if (reach !== 'platform') {
      if (!UUID.test(reach.tenantId)) throw new Error(`view ${spec.fullName}: read of no tenant`);
      // The tenant of the request, whatever the params say.
      conditions.push(`${tenantId} = ${textOf(bind(reach.tenantId, 'uuid'))}`);
    }
    const narrowed = where?.(ctx, params, bind) ?? null;
    if (narrowed) conditions.push(`(${textOf(narrowed)})`);
    for (const node of query.filter ? conjuncts(query.filter.root) : []) {
      const filter: Expr = { ...(query.filter as Expr), root: node };
      const inside = lookups.get(columnAlone(node) ?? '');
      const compiled = compileExpr(
        filter,
        (name) => {
          const lookup = lookups.get(name);
          if (lookup) {
            const column = spec.columns[name] as ViewColumn;
            const value = inside ? lookup.value : `(select ${lookup.value} ${lookup.rest})`;
            return { type: column.type, sql: value, field: fieldOf(name, column) };
          }
          // `readQuery` let only columns with `filter` pass, and those have SQL.
          const { type, value, currency, field } = columns.get(name) as Column;
          return { type, sql: value, field, ...(currency && { currencySql: currency }) };
        },
        scope,
        { firstParam: values.length + 1 },
      );
      values.push(...compiled.params);
      const condition = conditionSql(node, compiled.sql);
      conditions.push(inside ? `exists (select 1 ${inside.rest} and ${condition})` : condition);
    }

    const keys = query.ownOrder
      ? ownKeys
      : query.sort.map(({ column, dir }) => sortKey(columns.get(column) as Column, dir, bind));
    const atoms = keys.flatMap((key) => key.atoms);
    const idDir = atoms.at(-1)?.dir ?? 'asc';
    if (query.after) {
      const { k, id } = query.after;
      // A key that does not fit was changed by who sent it.
      if (k.length !== keys.length || keys.some(({ fits }, i) => fits?.(k[i]) === false)) {
        throw invalidCursor();
      }
      const at = keys.flatMap((key, i) => key.at(k[i]));
      conditions.push(afterSql(atoms, at, id, values, { idSql, idCast, idDir }));
    }
    const shown = [...columns.values()].filter(({ name }) => !hidden.has(name));
    // No name of an output column is one of a table: `order by` would take it for the output.
    const selected = [
      `${idSql}::text as view_id`,
      ...(version ? [`${version} as view_version`] : []),
      ...shown.map((column, i) => `${jsonSql(column, column.value, 'MS')} as view_value_${i}`),
      ...keys.map(({ key }, i) => `${key} as view_key_${i}`),
    ];
    // An index ends with its nulls going up and begins with them going down, so `nulls last` is
    // written only where there can be one: with it no index serves the way down.
    const order = [
      ...atoms.map((a) => `${a.sql} ${a.dir}${a.notNull ? '' : ' nulls last'}`),
      `${idSql} ${idDir}`,
    ];
    const kept = conditions.length > 0 ? `where ${conditions.join(' and ')} ` : '';
    const text =
      `select ${selected.join(', ')} from ${from} ${kept}` +
      `order by ${order.join(', ')} limit ${textOf(bind(query.limit + 1, 'int'))}`;
    const found = await tx.query(text, values);

    const raw = found.slice(0, query.limit);
    const missing = (name: string) =>
      new Error(`view ${spec.fullName}: "${name}" is notNull and has a row without a value`);
    const rows = raw.map((row): ViewRow<S> => {
      for (const [i, { name, notNull, at, fits }] of keys.entries()) {
        const key = row[`view_key_${i}`] ?? null;
        if (notNull && at(key).includes(null)) throw missing(name);
        // Of a row it is the view's own fault, never the caller's cursor.
        if (fits?.(key) === false) {
          throw new Error(`view ${spec.fullName}: "${name}" has a row whose value is no int`);
        }
      }
      const own = shown.map(({ name, notNull }, i) => {
        const value = row[`view_value_${i}`] ?? null;
        if (notNull && value === null) throw missing(name);
        return [name, value];
      });
      return {
        id: String(row.view_id),
        ...(version && { version: Number(row.view_version) }),
        values: Object.fromEntries(own),
      };
    });
    const last = raw.at(-1);
    const nextCursor =
      last && found.length > query.limit
        ? makeCursor(
            query,
            keys.map((_, i) => last[`view_key_${i}`] ?? null),
            String(last.view_id),
          )
        : null;
    if (!finish || rows.length === 0) return { rows, nextCursor };

    const added = await finish(tx, rows);
    return {
      nextCursor,
      rows: rows.map((row) => {
        const more: Record<string, unknown> = added.get(row.id) ?? {};
        for (const name of Object.keys(more)) {
          if (columns.has(name) || !Object.hasOwn(spec.columns, name)) {
            throw new Error(`view ${spec.fullName}: finish may not give "${name}"`);
          }
        }
        return { ...row, values: { ...row.values, ...more } };
      }),
    };
  };

  return rowsHandlerFor(
    side,
    spec,
    {
      hidden: options.hidden && givenRequest(options.hidden),
      can: options.can,
      // The order by a hidden column would tell of its values.
      hiddenDefault: 'id',
      ownOrder: own !== undefined,
      ...(idCast === 'text' && { id: viewId }),
    },
    (call) => open(call, (tx, reach) => read(tx, reach, call)),
    parts,
  );
}

/** `sqlViewFor` the members of a tenant: always the rows of the tenant of the request. */
export const sqlView = <const S extends ModuleViewSpec>(
  spec: S,
  options: SqlViewOptions<S>,
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> =>
  sqlViewFor(
    TENANT_SIDE,
    spec,
    options,
    ({ ctx }, read) => ctx.db.read((tx) => read(tx, { tenantId: tx.tenantId })),
    parts,
  );
