// `recordView`: data that is records as a view (autobuild/SPEC.md Q60.24). It is a way of asking the
// caller's own record store and no second one beside it: which rows, which fields and what may be
// filtered is what `ctx.store` says. The company binds the type and the fields itself, so both are
// asked for in every call.
import { ForbiddenError } from '@erp/db';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
} from '@erp/module-registry';
import {
  FIELD_TYPES,
  type FieldTypeKey,
  type ListQuery,
  type ListResult,
  NotFoundError,
  type RecordRow,
  ValidationError,
} from '@erp/records';
import type { Expr, ExprNode } from '@erp/records/expr';
import type { TenantContext } from '../middleware/context.ts';
import {
  type CanRun,
  type PreparedRows,
  preparedRowsHandler,
  type RowsCall,
  type RowsPage,
  type ViewHandler,
  type ViewRow,
} from './handler.ts';
import { makeCursor } from './query.ts';

type Column<S extends ModuleViewSpec> = keyof S['columns'] & string;

/** Columns that are no fields of the record, read from elsewhere for the rows of a page. */
export interface RecordJoin<S extends ModuleViewSpec, J extends Column<S>> {
  /** They have neither `sort` nor `filter`: the store cannot order or choose by them. */
  columns: readonly J[];
  /**
   * The values by the id of the row. It gets only rows the store returned, with the values this
   * person sees; what it gives for another id is dropped, and a row it leaves out has none.
   */
  read: (
    ctx: TenantContext,
    rows: readonly ViewRow<S>[],
  ) => Promise<ReadonlyMap<string, { [K in J]?: unknown }>>;
  /**
   * By joined column, the column of the record it tells something of: where that is hidden from this
   * person, or not bound, the joined one is hidden with it.
   */
  hiddenWith?: { readonly [K in J]?: Exclude<Column<S>, J> };
  /**
   * By joined column, whether it is hidden from this person for a reason no column of the record
   * tells. Asked once for a call, before any row is read, and not for a column hidden already.
   */
  hiddenIf?: { readonly [K in J]?: (ctx: TenantContext) => boolean | Promise<boolean> };
}

/** Records a view gives nobody: those that hold `value` in the field `fieldId`, column or not. */
export interface RecordExcept {
  fieldId: string;
  value: string;
  /**
   * Which of these ids are such records. The store takes no question about a field from a person who
   * does not see it, so for them the rows it returned are held against this: their page may be short.
   */
  among: (ids: readonly string[]) => Promise<ReadonlySet<string>>;
}

export interface RecordViewOptions<S extends ModuleViewSpec, J extends Column<S>> {
  /** The id of the record type. */
  type: (ctx: TenantContext) => string | Promise<string>;
  /**
   * The id of the field of each column. A column without one, and one whose field this person does
   * not see or that holds another kind of value, is hidden: in no row, in no filter and in no sort.
   */
  fields: (ctx: TenantContext) => FieldIds<S, J> | Promise<FieldIds<S, J>>;
  /**
   * A condition over columns, added to the caller's filter with `and`. One by a column that is
   * hidden from this person is refused as if they had asked for it.
   */
  where?: (ctx: TenantContext, params: PartValues<S['params']>) => ExprNode | null;
  /** Asked per call; null when there are none to leave out. */
  except?: (ctx: TenantContext) => Promise<RecordExcept | null>;
  join?: RecordJoin<S, J>;
  can?: CanRun<S>;
}
type FieldIds<S extends ModuleViewSpec, J extends Column<S>> = {
  readonly [K in Exclude<Column<S>, J>]: string | null | undefined;
};

/**
 * Whether a field holds the kind of value of a column. An id or a list of ids says nothing of what
 * it names, so there the types have to be the same: a record is no person.
 */
function sameKind(field: FieldTypeKey, column: FieldTypeKey): boolean {
  const { class: cls } = FIELD_TYPES[column];
  if (cls === 'id' || cls === 'multiChoice') return field === column;
  return FIELD_TYPES[field].class === cls;
}

/** Throws for what is wrong in the code of a view, when the server starts. */
function checkSpec(
  spec: ModuleViewSpec,
  joined: ReadonlySet<string>,
  hiddenWith: Readonly<Record<string, string | undefined>>,
  hiddenIf: Readonly<Record<string, unknown>>,
): void {
  const fault = (what: string) => new Error(`view ${spec.fullName}: ${what}`);
  for (const name of joined) {
    const column = Object.hasOwn(spec.columns, name) ? spec.columns[name] : undefined;
    if (!column) throw fault(`join names "${name}", no column of it`);
    if (column.sort || column.filter) {
      throw fault(`"${name}" is joined, so nobody can sort or filter by it`);
    }
  }
  for (const [name, other] of Object.entries(hiddenWith)) {
    const isStored =
      other !== undefined && Object.hasOwn(spec.columns, other) && !joined.has(other);
    if (!joined.has(name) || !isStored) {
      throw fault(`hiddenWith ties "${name}" to "${other}": a joined column to one of the record`);
    }
  }
  for (const [name, asks] of Object.entries(hiddenIf)) {
    if (!joined.has(name) || typeof asks !== 'function') {
      throw fault(`hiddenIf asks for "${name}": it takes a joined column and a function`);
    }
  }
  for (const [name, { type, sort }] of Object.entries(spec.columns)) {
    if (sort && !FIELD_TYPES[type].sortable) throw fault(`"${name}" is a ${type}: it has no order`);
  }
}

/** The condition with each column by the name `named` gives it. */
const renamed = (node: ExprNode, named: (column: string) => string): ExprNode =>
  // Only an operand has a member `field`.
  JSON.parse(JSON.stringify(node), (member, value) => (member === 'field' ? named(value) : value));

/**
 * What the store refused, in the words of a view: a field it does not take from this person is an
 * unknown column, and no text of the store, which names fields by id, is passed on.
 */
async function inViewWords(list: () => Promise<ListResult>): Promise<ListResult> {
  try {
    return await list();
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    throw new ValidationError(
      error.issues.map(({ path, code }) => ({
        path,
        code: code === 'unknown_field' ? 'unknown_column' : code,
      })),
    );
  }
}

/**
 * Makes the handler of a view over records of one type. Without a sort named it has the view's own;
 * where that is by a field hidden from this person the question is refused, never answered in another
 * order.
 */
export function recordView<const S extends ModuleViewSpec, const J extends Column<S> = never>(
  spec: S,
  { type, fields, where, except, join, can }: RecordViewOptions<S, J>,
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> {
  const joined = new Set<string>(join?.columns);
  const hiddenWith: Readonly<Record<string, string | undefined>> = join?.hiddenWith ?? {};
  const hiddenIf: Readonly<
    Record<string, ((ctx: TenantContext) => boolean | Promise<boolean>) | undefined>
  > = join?.hiddenIf ?? {};
  checkSpec(spec, joined, hiddenWith, hiddenIf);
  const stored = Object.keys(spec.columns).filter((name) => !joined.has(name)) as Column<S>[];

  /** The rows as the view has them, with what is joined. */
  async function rowsOf(
    ctx: TenantContext,
    records: readonly RecordRow[],
    fieldOf: ReadonlyMap<string, string>,
  ): Promise<ViewRow<S>[]> {
    const rows = records.map(({ id, version, values }) => ({
      id,
      version,
      values: Object.fromEntries([...fieldOf].map(([name, field]) => [name, values[field]])),
    })) as (ViewRow<S> & { version: number })[];
    if (!join || rows.length === 0) return rows;
    const found = await join.read(ctx, rows);
    return rows.map((row) => {
      const more = found.get(row.id) ?? {};
      for (const name of Object.keys(more)) {
        if (!joined.has(name)) {
          throw new Error(`view ${spec.fullName}: join may not give "${name}"`);
        }
      }
      return { ...row, values: { ...row.values, ...more } };
    });
  }

  async function prepare(ctx: TenantContext): Promise<PreparedRows<S>> {
    const typeId = await type(ctx);
    const ids: Readonly<Record<string, string | null | undefined>> = await fields(ctx);
    for (const name of Object.keys(ids)) {
      if (!(stored as string[]).includes(name)) {
        throw new Error(`view ${spec.fullName}: fields names "${name}", no column of the record`);
      }
    }
    // The schema and the policy the store of this request was made with, refused as it refuses, and
    // before anything about the question is said.
    const def = ctx.schema.types.find(({ id }) => id === typeId);
    if (!def) throw new NotFoundError('unknown record type');
    const rule = ctx.policy.types[typeId] ?? ctx.policy.all;
    if (rule?.read?.allow !== true) throw new ForbiddenError();
    const seen = new Map(
      def.fields.filter(({ id }) => !rule.hidden.includes(id)).map((field) => [field.id, field]),
    );
    const fieldOf = new Map<string, string>();
    for (const name of stored) {
      const field = seen.get(ids[name] ?? '');
      const { type: columnType } = spec.columns[name] as ModuleViewSpec['columns'][string];
      if (field && sameKind(field.type, columnType)) fieldOf.set(name, field.id);
    }

    /** The field of a column the filter or the sort names: `readQuery` let only those here pass. */
    const fieldIn = (name: string): string => {
      const field = fieldOf.get(name);
      if (field !== undefined) return field;
      if ((stored as string[]).includes(name)) {
        throw new ValidationError([{ path: 'filter', code: 'unknown_column' }]);
      }
      throw new Error(`view ${spec.fullName}: where names "${name}", no column of the record`);
    };

    const load = async ({ query, params }: RowsCall<S>): Promise<RowsPage<S>> => {
      const left = (await except?.(ctx)) ?? null;
      const asksStore = left !== null && seen.has(left.fieldId);
      const conditions = [query.filter?.root, where?.(ctx, params)]
        .filter((node) => node != null)
        .map((node) => renamed(node, fieldIn));
      if (asksStore) {
        // `ne` also holds for a record without a value.
        conditions.push({ op: 'ne', left: { field: left.fieldId }, right: { value: left.value } });
      }
      const [first, ...others] = conditions;
      const filter: Expr | undefined = first && {
        v: 1,
        root: others.length === 0 ? first : { op: 'and', args: [first, ...others] },
      };
      const question: ListQuery = {
        typeId,
        sort: query.sort.map(({ column, dir }) => ({ field: fieldIn(column), dir })),
        limit: query.limit,
        ...(filter && { filter }),
        // The store holds it against its own question; what it refuses reads like one of the view's.
        ...(query.after && { cursor: query.after.k[0] as string }),
      };
      const page = await inViewWords(() => ctx.store.list(question));
      const gone =
        left === null || asksStore || page.rows.length === 0
          ? new Set<string>()
          : await left.among(page.rows.map(({ id }) => id));
      const kept = page.rows.filter(({ id }) => !gone.has(id));
      const last = page.rows.at(-1);
      // The rows of a view do not say of which type they are. Of those left out only the one the
      // cursor names is in the answer.
      const named = page.nextCursor !== null && last && gone.has(last.id) ? [...kept, last] : kept;
      ctx.tellRecords?.(
        typeId,
        named.map(({ id }) => id),
      );
      return {
        rows: await rowsOf(ctx, kept, fieldOf),
        nextCursor:
          page.nextCursor !== null && last ? makeCursor(query, [page.nextCursor], last.id) : null,
      };
    };
    const told = new Set(
      Object.keys(hiddenWith).filter((name) => !fieldOf.has(hiddenWith[name] ?? '')),
    );
    for (const [name, isHidden] of Object.entries(hiddenIf)) {
      if (!told.has(name) && (await isHidden?.(ctx))) told.add(name);
    }
    const hidden = [...stored.filter((name) => !fieldOf.has(name)), ...([...told] as Column<S>[])];
    return { hidden, load };
  }

  return preparedRowsHandler(
    spec,
    { can, hiddenDefault: 'refuse', carriesCursor: true },
    prepare,
    parts,
  );
}
