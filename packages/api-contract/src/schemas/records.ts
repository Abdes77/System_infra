// Zod forms of the record and expression types of `@erp/records/model` and `@erp/records/expr`
// (docs/contracts/records.md §2 to §4, §6). They check shapes only: ranges, ids, fields and
// operators are judged by the record store, which answers with its own `VALIDATION` issues.
// `test/types.ts` proves at compile time that each one matches its TypeScript type.
import type { CompareOp, Expr, ExprNode, ListOp, Operand } from '@erp/records/expr';
import { BRANCH_ACTIONS, FIELD_TYPE_KEYS } from '@erp/records/model';
import { z } from 'zod';

export const COMPARE_OPS = [
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'startsWith',
] as const satisfies readonly CompareOp[];
export const LIST_OPS = ['in', 'hasAny', 'hasAll'] as const satisfies readonly ListOp[];
export const PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;

export const fieldTypeKeySchema = z.enum(FIELD_TYPE_KEYS);
export const storageKindSchema = z.enum(['json', 'table']);

/** Whole minor units and an ISO 4217 code. */
export const moneySchema = z.object({ amount: z.number(), currency: z.string() });
export const fieldValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  moneySchema,
  z.array(z.string()),
]);
/** Keyed by field id. */
export const valuesSchema = z.record(z.string(), fieldValueSchema);
/** Keyed by field id; `null` clears the field. */
export const valuesPatchSchema = z.record(z.string(), fieldValueSchema.nullable());

export const recordRowSchema = z.object({
  id: z.string(),
  typeId: z.string(),
  ownerId: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  version: z.number().int(),
  values: valuesSchema,
});

/** One version of a record as the reader may see it now (records.md §6.13). */
export const historyEntrySchema = z.object({
  version: z.number().int(),
  at: z.string(),
  action: z.enum(['create', 'update', 'delete']),
  actor: z.object({ userId: z.string().nullable(), staff: z.boolean(), system: z.boolean() }),
  changes: z.record(
    z.string(),
    z.tuple([fieldValueSchema.nullable(), fieldValueSchema.nullable()]),
  ),
  cause: z
    .object({
      kind: z.enum(['link', 'number']),
      typeId: z.string().optional(),
      recordId: z.string().optional(),
    })
    .optional(),
});
export const historyPageSchema = z.object({
  entries: z.array(historyEntrySchema),
  nextCursor: z.string().optional(),
});

// ---------- expressions (records.md §4) ----------

export const literalSchema = z.union([z.string(), z.number(), z.boolean(), moneySchema]);
export const varNameSchema = z.union([
  z.enum(['user.id', 'now', 'today']),
  z.templateLiteral(['page.', z.string()]),
  z.templateLiteral(['vars.', z.string()]),
]);
export const operandSchema = z.union([
  z.object({ field: z.string() }),
  z.object({ value: literalSchema }),
  z.object({ var: varNameSchema }),
]) satisfies z.ZodType<Operand, Operand>;

export const exprNodeSchema: z.ZodType<ExprNode, ExprNode> = z.lazy(() =>
  z.union([
    z.object({ op: z.enum(['and', 'or']), args: z.array(exprNodeSchema) }),
    z.object({ op: z.literal('not'), arg: exprNodeSchema }),
    z.object({ op: z.enum(COMPARE_OPS), left: operandSchema, right: operandSchema }),
    z.object({ op: z.enum(LIST_OPS), left: operandSchema, right: z.array(operandSchema) }),
    z.object({ op: z.literal('empty'), arg: operandSchema }),
  ]),
);
export const exprSchema = z.object({
  v: z.literal(1),
  root: exprNodeSchema,
}) satisfies z.ZodType<Expr, Expr>;

/**
 * A link-rule branch of a policy rule (records.md §3.4): the field it goes through, its own
 * condition, and what it asks of the linked record when that is more than reading it.
 */
export const accessBranchSchema = z.object({
  field: z.string(),
  when: exprSchema.optional(),
  action: z.enum(BRANCH_ACTIONS).optional(),
});
/** A rule of a policy (records.md §3.4): with `via`, the records where `when` or a branch holds. */
export const accessRuleSchema = z.object({
  allow: z.boolean(),
  when: exprSchema.optional(),
  via: z.array(accessBranchSchema).optional(),
});

// ---------- store queries and results (records.md §6) ----------

export const scopeValueSchema = literalSchema.nullable();
/** What a query may add to the scope of its filter. */
export const queryScopeSchema = z.object({
  today: z.string().optional(),
  page: z.record(z.string(), scopeValueSchema).optional(),
  vars: z.record(z.string(), scopeValueSchema).optional(),
});
export const sortSchema = z.object({ field: z.string(), dir: z.enum(['asc', 'desc']) });
export const groupBySchema = z.object({ field: z.string(), period: z.enum(PERIODS).optional() });
export const measureSchema = z.union([
  z.object({ fn: z.literal('count') }),
  z.object({ fn: z.enum(['sum', 'avg']), field: z.string() }),
]);

export const listQuerySchema = z.object({
  typeId: z.string(),
  filter: exprSchema.optional(),
  sort: z.array(sortSchema).optional(),
  cursor: z.string().optional(),
  limit: z.number().int().optional(),
  scope: queryScopeSchema.optional(),
});
/** records.md §6.13: on a guarded list that finished, the fields whose index would help. */
export const listNoticeSchema = z.object({
  code: z.literal('INDEX_SUGGESTED'),
  fields: z.array(z.string()),
});
export const listResultSchema = z.object({
  rows: z.array(recordRowSchema),
  nextCursor: z.string().nullable(),
  notice: listNoticeSchema.optional(),
});

export const totalsQuerySchema = z.object({
  typeId: z.string(),
  filter: exprSchema.optional(),
  groupBy: groupBySchema.optional(),
  thenBy: groupBySchema.optional(),
  measures: z.array(measureSchema),
  scope: queryScopeSchema.optional(),
  /**
   * Money measures answered as one amount in `currency` (design part 14, D9 and 4.2): the sums per
   * currency converted with one rate per currency on `day` of `rateType`. Needs the feature
   * `money.currencies`. Defaults: the default entity's base currency (`USD` without one), today in
   * UTC, `spot`.
   */
  convert: z
    .strictObject({
      currency: z.string().optional(),
      day: z.string().optional(),
      rateType: z.string().optional(),
    })
    .optional(),
});
/** One rate a converted total used: from the currency to the target of `convert`. */
export const conversionRateSchema = z.object({
  rate: z.string(),
  day: z.string(),
  source: z.enum(['manual', 'ecb']),
  stale: z.boolean(),
});
/**
 * How a total with `convert` was converted: the target, the day and rate type asked, the rate of
 * each converted currency other than the target, and the currencies without a rate (their amounts
 * stay in the answer unconverted).
 */
export const conversionSchema = z.object({
  currency: z.string(),
  day: z.string(),
  rateType: z.string(),
  rates: z.record(z.string(), conversionRateSchema),
  missing: z.array(z.string()),
});
export const moneyTotalSchema = z.object({ currency: z.string(), amount: z.number() });
export const measureValueSchema = z.union([z.number(), z.null(), z.array(moneyTotalSchema)]);
/** Why stored totals cannot answer a query (`Advice` of `@erp/records`). */
export const totalsAdviceSchema = z.enum([
  'preparing',
  'behind',
  'scope',
  'filter',
  'group',
  'measure',
  'none',
]);
export const totalsResultSchema = z.object({
  groups: z.array(
    z.object({
      key: z.union([z.string(), z.number(), z.boolean(), z.null()]),
      key2: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
      values: z.array(measureValueSchema),
    }),
  ),
  truncated: z.boolean(),
  capped: z.literal(true).optional(),
  /** Only on an answer from stored totals: the ISO instant up to which they are complete. */
  computedAt: z.iso.datetime().optional(),
  /** Only in the builder's preview: why stored totals did not answer. */
  advice: z.object({ reason: totalsAdviceSchema }).optional(),
  /** Only for a query with `convert`. */
  conversion: conversionSchema.optional(),
});

// ---------- the reads of `records.*`, one definition for the member API and the portal API ----------

export const recordGetInputSchema = z.object({ typeId: z.string(), id: z.string() });
export const recordGetResultSchema = recordRowSchema.nullable();
export const recordTotalsInputSchema = totalsQuerySchema.extend({ fresh: z.boolean().optional() });
export const recordLabelsInputSchema = z.object({ typeId: z.string(), ids: z.array(z.string()) });
/** Record id to label. */
export const recordLabelsSchema = z.record(z.string(), z.string());
export const recordComputedInputSchema = z.object({
  typeId: z.string(),
  ids: z.array(z.string()).min(1).max(200),
  fieldIds: z.array(z.string()).max(100).optional(),
});
/**
 * `commandId`: a UUID the client makes per user action (records.md §6.14). `legalEntityId`: the legal
 * entity the save is made for, which the server may take values of system fields from (§6.8): a ledger
 * account gets the country pack of this entity. A type without such a field ignores it.
 */
export const recordCreateInputSchema = z.object({
  typeId: z.string(),
  id: z.string().optional(),
  legalEntityId: z.string().uuid().optional(),
  values: valuesPatchSchema,
  commandId: z.string().uuid().optional(),
});
export const recordUpdateInputSchema = z.object({
  typeId: z.string(),
  id: z.string(),
  expectedVersion: z.number().int(),
  values: valuesPatchSchema,
  commandId: z.string().uuid().optional(),
});
export const recordRemoveInputSchema = z.object({
  typeId: z.string(),
  id: z.string(),
  expectedVersion: z.number().int(),
  commandId: z.string().uuid().optional(),
});
export const recordRemoveResultSchema = z.object({ id: z.string() });
/** Record id to field id to its value (`ComputedValues` of `@erp/records`). */
export const recordComputedSchema = z.record(
  z.string(),
  z.record(
    z.string(),
    z.object({
      value: fieldValueSchema.nullable(),
      partial: z.boolean(),
      error: z.string().optional(),
      stale: z.boolean().optional(),
    }),
  ),
);
