// What every maker of a view shares (autobuild/SPEC.md Q60.22 to Q60.25): it reads what is asked
// (`readQuery`), gives each refusal its error of the contract, and gives the values in the form the
// record store gives that field type. The makers beside this file only bring the rows.
import type { ModuleViewRow, ViewCall, ViewOutput, ViewQueryInput } from '@erp/api-contract';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
} from '@erp/module-registry';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records';
import type { Scope } from '@erp/records/expr';
import { fits } from '@erp/records/query';
import { mappedMember } from '../auth/refusals.ts';
import { type RequestContext, type TenantContext, tenantContext } from '../middleware/context.ts';
import { mapped } from '../store-errors.ts';
import { readQuery, type ViewQuery, type ViewQueryOptions } from './query.ts';

/** A row of a view as its maker read it, and as `can` gets it. */
export interface ViewRow<S extends ModuleViewSpec = ModuleViewSpec> {
  id: string;
  version?: number;
  /** By column. A column without a value may be missing; it is answered as null. */
  values: { [K in keyof S['columns']]?: unknown };
}

/**
 * Who asks a view: a member of a tenant in this package, a member of the staff in
 * packages/server-admin. All else a maker does is the same for both. `X` is what a handler is called
 * with, `C` what it may count on.
 */
export interface Side<X, C> {
  /** Throws for a call that is not of this side. */
  contextOf: (context: X) => C;
  /** Whom the caller's own id in a filter names. */
  userId: (ctx: C) => string;
}
export const TENANT_SIDE: Side<RequestContext, TenantContext> = {
  contextOf: tenantContext,
  userId: ({ user }) => user.id,
};

/** The columns this person may not see. */
export type HiddenColumns<S extends ModuleViewSpec, C = TenantContext> = (
  ctx: C,
) => readonly (keyof S['columns'] & string)[];

/**
 * By the full name of an operation of the view's module (`members.remove`), whether this person may
 * run it on the row now. The names stand here, and not in what a function returns, so that a wrong
 * one ends the start of the server.
 */
export type CanRun<S extends ModuleViewSpec, C = TenantContext> = Readonly<
  Record<string, (ctx: C, row: ViewRow<S>) => boolean>
>;

/** What depends on who asks. */
export interface PersonOptions<S extends ModuleViewSpec, C = TenantContext> {
  hidden?: HiddenColumns<S, C> | undefined;
  can?: CanRun<S, C> | undefined;
}

type QueryOptions = Pick<ViewQueryOptions, 'hiddenDefault' | 'id' | 'ownOrder' | 'carriesCursor'>;
export interface RowsHandlerOptions<S extends ModuleViewSpec, C = TenantContext>
  extends PersonOptions<S, C>,
    QueryOptions {}

/** What a maker is asked for. */
export interface RowsCall<S extends ModuleViewSpec, C = TenantContext> {
  ctx: C;
  query: ViewQuery;
  /** The page as the caller asked for it: no default stands in for a limit nobody named. */
  asked: Pick<ViewQueryInput, 'limit' | 'cursor'>;
  params: PartValues<S['params']>;
  hidden: ReadonlySet<string>;
  scope: Scope;
}

export interface RowsPage<S extends ModuleViewSpec> {
  rows: readonly ViewRow<S>[];
  nextCursor: string | null;
  truncated?: true;
}

type LoadPage<S extends ModuleViewSpec, C> = (call: RowsCall<S, C>) => Promise<RowsPage<S>>;
/** What a maker finds out about one call before the question is read. */
export interface PreparedRows<S extends ModuleViewSpec, C = TenantContext> {
  hidden: readonly (keyof S['columns'] & string)[];
  load: LoadPage<S, C>;
}

/** The handler of a view: `impl.views.<module>.<name>.handler(…)` takes it. */
export type ViewHandler<S extends ModuleViewSpec, X = RequestContext> = (call: {
  input: ViewCall<S>;
  context: X;
  errors: Record<string, unknown>;
}) => Promise<ViewOutput<S>>;

/** Throws for a name that is no operation in use of the view's module. */
export function checkCan(
  spec: ModuleViewSpec,
  can: CanRun<never, never> | undefined,
  parts: readonly ModuleParts[],
): void {
  const module = parts.find((each) => each.module === spec.module);
  const names = new Set(module?.operations.filter((o) => !o.retired).map((o) => o.fullName));
  for (const name of Object.keys(can ?? {})) {
    if (!names.has(name)) {
      throw new Error(`view ${spec.fullName}: "${name}" in can is no operation of ${spec.module}`);
    }
  }
}

/** A value in the form of the record store; it throws for another one, a fault of the view. */
function storedValue(
  spec: ModuleViewSpec,
  column: string,
  type: FieldTypeKey,
  given: unknown,
): unknown {
  if (given === null || given === undefined) return null;
  const { class: cls } = FIELD_TYPES[type];
  const value = given instanceof Date ? given.toISOString() : given;
  const whole =
    cls === 'multiChoice'
      ? Array.isArray(value) && value.every((entry) => typeof entry === 'string')
      : fits(cls, value);
  // Never the value itself: the message goes to the log.
  if (!whole) throw new Error(`view ${spec.fullName}: a value of "${column}" is no ${type}`);
  return value;
}

/** The values of a row by the columns this person sees, each in the form of the record store. */
export const seenValues = <S extends ModuleViewSpec>(
  spec: S,
  hidden: ReadonlySet<string>,
  values: ViewRow<S>['values'],
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(spec.columns)
      .filter(([name]) => !hidden.has(name))
      .map(([name, { type }]) => [name, storedValue(spec, name, type, values[name])]),
  );

/**
 * What a view of either kind does with a person and a row. It throws at once for a name in `can`
 * that is no operation of the module.
 */
export function rowAnswers<S extends ModuleViewSpec, C>(
  spec: S,
  can: CanRun<S, C> | undefined,
  parts: readonly ModuleParts[],
) {
  checkCan(spec, can, parts);
  const names = Object.keys(spec.columns);
  return {
    /** The columns this person may not see, as the maker names them, in the order of the spec. */
    hiddenOf(given: readonly string[] = []): ReadonlySet<string> {
      const named = new Set(given);
      const hidden = new Set(names.filter((name) => named.delete(name)));
      if (named.size > 0) {
        throw new Error(`view ${spec.fullName}: hidden names ${[...named]}, no columns of it`);
      }
      return hidden;
    },
    answer(ctx: C, hidden: ReadonlySet<string>, row: ViewRow<S>): ModuleViewRow {
      const { id, version } = row;
      const seen = {
        id,
        ...(version !== undefined && { version }),
        values: seenValues(spec, hidden, row.values),
      };
      if (!can) return seen;
      const now = Object.entries(can).filter(([, may]) => may(ctx, seen as ViewRow<S>));
      return { ...seen, can: now.map(([name]) => name) };
    },
  };
}

/** Runs a view: what the stores and the sign-in library refuse is answered as their procedures do. */
export const refusing = <T>(errors: Record<string, unknown>, run: () => Promise<T>): Promise<T> =>
  mapped(errors, () => mappedMember(errors, run));

/** Makes the handler of a view of kind `rows` from what loads one page of it. */
export function rowsHandlerFor<S extends ModuleViewSpec, X, C>(
  side: Side<X, C>,
  spec: S,
  { hidden, ...options }: RowsHandlerOptions<S, C>,
  load: LoadPage<S, C>,
  parts: readonly ModuleParts[],
): ViewHandler<S, X> {
  return preparedRowsHandlerFor(
    side,
    spec,
    options,
    async (ctx) => ({ hidden: hidden?.(ctx) ?? [], load }),
    parts,
  );
}

/** `rowsHandlerFor` the members of a tenant. */
export const rowsHandler = <const S extends ModuleViewSpec>(
  spec: S,
  options: RowsHandlerOptions<S>,
  load: LoadPage<S, TenantContext>,
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> => rowsHandlerFor(TENANT_SIDE, spec, options, load, parts);

/** `rowsHandlerFor` a maker that reads something to know what is hidden, and needs it to load. */
export function preparedRowsHandlerFor<S extends ModuleViewSpec, X, C>(
  side: Side<X, C>,
  spec: S,
  { can, ...options }: Omit<RowsHandlerOptions<S, C>, 'hidden'>,
  prepare: (ctx: C) => Promise<PreparedRows<S, C>>,
  parts: readonly ModuleParts[],
): ViewHandler<S, X> {
  if (spec.kind !== 'rows') throw new Error(`view ${spec.fullName} is no list of rows`);
  const { hiddenOf, answer } = rowAnswers(spec, can, parts);

  return ({ input, context, errors }) =>
    refusing(errors, async () => {
      const ctx = side.contextOf(context);
      const prepared = await prepare(ctx);
      const hidden = hiddenOf(prepared.hidden);
      const scope: Scope = { user: { id: side.userId(ctx) }, now: new Date().toISOString() };
      const query = readQuery(spec, input, { ...options, hidden, scope });
      const { limit, cursor } = input as ViewQueryInput;
      const asked = { limit, cursor };
      const page = await prepared.load({ ctx, query, asked, params: input.params, hidden, scope });
      return {
        rows: page.rows.map((row) => answer(ctx, hidden, row)),
        nextCursor: page.nextCursor,
        hidden: [...hidden],
        ...(page.truncated && { truncated: page.truncated }),
      } as ViewOutput<S>;
    });
}

/** `preparedRowsHandlerFor` the members of a tenant. */
export const preparedRowsHandler = <const S extends ModuleViewSpec>(
  spec: S,
  options: Omit<RowsHandlerOptions<S>, 'hidden'>,
  prepare: (ctx: TenantContext) => Promise<PreparedRows<S>>,
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> => preparedRowsHandlerFor(TENANT_SIDE, spec, options, prepare, parts);
