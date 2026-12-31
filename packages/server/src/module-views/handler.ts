// What every maker of a view shares (autobuild/SPEC.md Q60.22 to Q60.25): it reads what is asked
// (`readQuery`), gives each refusal its error of the contract, and gives the values in the form the
// record store gives that field type. The makers beside this file only bring the rows.
import type { ViewCall, ViewOutput } from '@erp/api-contract';
import {
  MODULE_PARTS,
  type ModuleParts,
  type ModuleViewSpec,
  type PartValues,
} from '@erp/module-registry';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records';
import type { Scope } from '@erp/records/expr';
import { fits } from '@erp/records/query';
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

/** The columns this person may not see. */
export type HiddenColumns<S extends ModuleViewSpec> = (
  ctx: TenantContext,
) => readonly (keyof S['columns'] & string)[];

/**
 * By the full name of an operation of the view's module (`members.remove`), whether this person may
 * run it on the row now. The names stand here, and not in what a function returns, so that a wrong
 * one ends the start of the server.
 */
export type CanRun<S extends ModuleViewSpec> = Readonly<
  Record<string, (ctx: TenantContext, row: ViewRow<S>) => boolean>
>;

export interface RowsHandlerOptions<S extends ModuleViewSpec>
  extends Pick<ViewQueryOptions, 'hiddenDefault' | 'id'> {
  hidden?: HiddenColumns<S> | undefined;
  can?: CanRun<S> | undefined;
}

/** What a maker is asked for. */
export interface RowsCall<S extends ModuleViewSpec> {
  ctx: TenantContext;
  query: ViewQuery;
  params: PartValues<S['params']>;
  hidden: ReadonlySet<string>;
  scope: Scope;
}

export interface RowsPage<S extends ModuleViewSpec> {
  rows: readonly ViewRow<S>[];
  nextCursor: string | null;
  truncated?: true;
}

/** The handler of a view: `impl.views.<module>.<name>.handler(…)` takes it. */
export type ViewHandler<S extends ModuleViewSpec> = (call: {
  input: ViewCall<S>;
  context: RequestContext;
  errors: Record<string, unknown>;
}) => Promise<ViewOutput<S>>;

/** Throws for a name that is no operation in use of the view's module. */
export function checkCan(
  spec: ModuleViewSpec,
  can: CanRun<never> | undefined,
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

/** Makes the handler of a view of kind `rows` from what loads one page of it. */
export function rowsHandler<const S extends ModuleViewSpec>(
  spec: S,
  { hidden: hiddenOf, can, ...options }: RowsHandlerOptions<S>,
  load: (call: RowsCall<S>) => Promise<RowsPage<S>>,
  parts: readonly ModuleParts[] = MODULE_PARTS,
): ViewHandler<S> {
  if (spec.kind !== 'rows') throw new Error(`view ${spec.fullName} is no list of rows`);
  checkCan(spec, can, parts);
  const names = Object.keys(spec.columns);

  return ({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const named = new Set<string>(hiddenOf?.(ctx));
      const hidden = new Set(names.filter((name) => named.delete(name)));
      if (named.size > 0) {
        throw new Error(`view ${spec.fullName}: hidden names ${[...named]}, no columns of it`);
      }
      const scope: Scope = { user: { id: ctx.user.id }, now: new Date().toISOString() };
      const query = readQuery(spec, input, { ...options, hidden, scope });
      const page = await load({ ctx, query, params: input.params, hidden, scope });
      const shown = names.filter((name) => !hidden.has(name));
      const rows = page.rows.map(({ id, version, values }) => {
        const row = {
          id,
          ...(version !== undefined && { version }),
          values: Object.fromEntries(
            shown.map((name) => [
              name,
              storedValue(
                spec,
                name,
                (spec.columns[name] as { type: FieldTypeKey }).type,
                values[name],
              ),
            ]),
          ),
        };
        if (!can) return row;
        const now = Object.entries(can).filter(([, may]) => may(ctx, row as ViewRow<S>));
        return { ...row, can: now.map(([name]) => name) };
      });
      return {
        rows,
        nextCursor: page.nextCursor,
        hidden: [...hidden],
        ...(page.truncated && { truncated: page.truncated }),
      } as ViewOutput<S>;
    });
}
