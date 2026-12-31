// What a view takes and answers (design part 60, 4.2; autobuild/SPEC.md Q60.20), made from its spec
// (`defineView` of `@erp/module-registry`). The views of the tenant's API and those of the staff app
// use this one shape. It checks forms only: which column may be filtered or sorted by whom, and what
// a cursor is worth, the server says.
import type { ModuleViewSpec, PartFields, PartValues } from '@erp/module-registry';
import { PART_NAME_PATTERN } from '@erp/module-registry/names';
import type { Expr } from '@erp/records/expr';
import { z } from 'zod';
import { exprSchema } from './records.ts';

/** The rows of a page when the caller names no `limit`, unless the view's twin has another number. */
export const VIEW_LIMIT_DEFAULT = 25;
export const VIEW_LIMIT_MAX = 100;
export const VIEW_SORT_MAX = 2;
/** The largest `params`, 128 kB: UTF-8 bytes of its JSON as it was sent. */
export const VIEW_PARAMS_MAX_BYTES = 131_072;
/**
 * How deep a filter may be nested to be read at all: the schema calls itself per level, and a few
 * thousand levels end the stack. The server allows far fewer (`filter_too_complex` too).
 */
const FILTER_READ_DEPTH = 100;

/** One row: the values by column. A column this person may not see is absent, never null. */
export const moduleViewRowSchema = z.object({
  id: z.string(),
  version: z.number().int().optional(),
  values: z.record(z.string(), z.unknown()),
  /** The operations of the module this person may run on this row now; absent: the row does not decide. */
  can: z.array(z.string()).optional(),
});
/** What `ModuleRow` of `@erp/blocks` holds, as the server answers it. */
export type ModuleViewRow = z.output<typeof moduleViewRowSchema>;

export const viewRowsSchema = z.object({
  rows: z.array(moduleViewRowSchema),
  nextCursor: z.string().nullable(),
  /** The columns this person may not see. */
  hidden: z.array(z.string()),
  /** The view looked at its first rows only; there are more. */
  truncated: z.literal(true).optional(),
});
export const viewOneSchema = z.object({
  /** Null for what does not exist and for what this person may not read. */
  row: moduleViewRowSchema.nullable(),
  hidden: z.array(z.string()),
});

export interface ViewSort {
  column: string;
  dir: 'asc' | 'desc';
}
/** What a view of kind `rows` takes beside its params. */
export interface ViewQueryInput {
  filter?: Expr | undefined;
  sort?: ViewSort[] | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
}

type OptionalParam<P extends PartFields> = {
  [K in keyof P]: null extends PartValues<P>[K] ? K : never;
}[keyof P];
/** The params as a caller gives them: one built with `f.nullable` may be left out. */
export type ViewParamsInput<P extends PartFields> = [keyof P] extends [never]
  ? Record<string, never>
  : { [K in Exclude<keyof P, OptionalParam<P>>]: PartValues<P>[K] } & {
      [K in OptionalParam<P>]?: PartValues<P>[K] | undefined;
    };

/** Whether everything in `T` may be left out. */
type AllOptional<T> = Partial<T> extends T ? true : false;
type QueryOf<S extends ModuleViewSpec> = S['kind'] extends 'one' ? unknown : ViewQueryInput;

/** What a caller sends; nothing at all where the view needs no param. */
export type ViewInput<S extends ModuleViewSpec> =
  AllOptional<ViewParamsInput<S['params']>> extends true
    ? ({ params?: ViewParamsInput<S['params']> | undefined } & QueryOf<S>) | undefined
    : { params: ViewParamsInput<S['params']> } & QueryOf<S>;
/** What a handler gets: every param is there, and one that was left out is null. */
export type ViewCall<S extends ModuleViewSpec> = { params: PartValues<S['params']> } & QueryOf<S>;
export type ViewOutput<S extends ModuleViewSpec> = S['kind'] extends 'one'
  ? z.output<typeof viewOneSchema>
  : z.output<typeof viewRowsSchema>;

const encoder = new TextEncoder();

/**
 * Whether a value is an object as JSON has it. The rpc protocol can also send a map, a set, a date
 * or a file, which a schema takes for an object without members, whatever it holds.
 */
function isJsonObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Refuses a whole input that is no object of JSON; a missing one is the schema's to refuse. */
function checkInput(value: unknown, ctx: z.RefinementCtx): unknown {
  if (value !== undefined && !isJsonObject(value)) {
    ctx.addIssue({ code: 'invalid_type', expected: 'object', input: value });
  }
  return value;
}

/**
 * What the params are before their fields are looked at: an object of JSON of at most
 * `VIEW_PARAMS_MAX_BYTES`.
 */
function checkParams(value: unknown, ctx: z.RefinementCtx): unknown {
  // A missing one is the schema's to refuse.
  if (value === undefined) return value;
  let json: string | undefined;
  try {
    if (isJsonObject(value)) json = JSON.stringify(value);
  } catch {
    // A big integer, a cycle, or nested deeper than the stack.
  }
  if (json === undefined) {
    ctx.addIssue({ code: 'invalid_type', expected: 'object', input: value });
  } else if (
    json.length > VIEW_PARAMS_MAX_BYTES ||
    encoder.encode(json).length > VIEW_PARAMS_MAX_BYTES
  ) {
    ctx.addIssue({ code: 'custom', message: 'too_large', input: value });
  }
  return value;
}

/** Refuses a filter too deep for its schema, whatever it holds; it does not call itself. */
function checkFilter(value: unknown, ctx: z.RefinementCtx): unknown {
  const open: [node: unknown, depth: number][] = [[(value as { root?: unknown } | null)?.root, 1]];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const [node, depth] = next;
    if (typeof node !== 'object' || node === null) continue;
    if (depth > FILTER_READ_DEPTH) {
      ctx.addIssue({ code: 'custom', message: 'filter_too_complex', input: value });
      break;
    }
    const { arg, args } = node as { arg?: unknown; args?: unknown };
    open.push([arg, depth + 1]);
    if (Array.isArray(args)) for (const each of args) open.push([each, depth + 1]);
  }
  return value;
}

/** The params of a view by the fields of its spec, and whether a call may leave them all out. */
function paramsSchema(fields: PartFields): { schema: z.ZodType; optional: boolean } {
  let optional = true;
  const members: Record<string, z.ZodType> = {};
  for (const [name, { field }] of Object.entries(fields)) {
    if (field.description.kind === 'nullable') {
      members[name] = field.schema.default(null);
    } else {
      members[name] = field.schema;
      optional = false;
    }
  }
  const schema = z.preprocess(checkParams, z.strictObject(members));
  return { schema: optional ? schema.prefault({}) : schema, optional };
}

/**
 * The input and the output of a view. Throws when the spec names no procedure
 * `views.<module>.<name>`, which `defineView` always makes.
 */
export function viewSchemas<const S extends ModuleViewSpec>(
  spec: S,
): {
  input: z.ZodType<ViewCall<S>, ViewInput<S>>;
  output: z.ZodType<ViewOutput<S>, ViewOutput<S>>;
} {
  const name = `${spec.module}.${spec.name}`;
  if (!PART_NAME_PATTERN.test(name) || spec.procedure !== `views.${name}`) {
    throw new Error(
      `a view is served by views.<module>.<name>, not by "${spec.procedure}" (${name})`,
    );
  }
  const { schema: params, optional } = paramsSchema(spec.params);
  const members: z.ZodObject =
    spec.kind === 'one'
      ? z.strictObject({ params })
      : z.strictObject({
          params,
          filter: z.preprocess(checkFilter, exprSchema).optional(),
          sort: z
            .array(z.strictObject({ column: z.string(), dir: z.enum(['asc', 'desc']) }))
            .max(VIEW_SORT_MAX)
            .optional(),
          // No default here: a handler has to know that none was named (`VIEW_LIMIT_DEFAULT`).
          limit: z.number().int().min(1).max(VIEW_LIMIT_MAX).optional(),
          cursor: z.string().optional(),
        });
  const checked = z.preprocess(checkInput, members);
  const input: z.ZodType = optional ? checked.prefault({}) : checked;
  const output: z.ZodType = spec.kind === 'one' ? viewOneSchema : viewRowsSchema;
  // The types are read from the spec; test/views.test.ts holds them against the schemas.
  return { input, output } as unknown as ReturnType<typeof viewSchemas<S>>;
}
