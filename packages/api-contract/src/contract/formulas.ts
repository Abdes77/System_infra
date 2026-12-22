// `formulas`: what the formula editor, the builder forms and the runtime need (docs/design/
// part-07.md 2.13, 2.28, 4.7 "Procedures", 4.8). `check` checks a formula against the caller's
// draft, with the types and fields hidden from the caller answered exactly like ones that do not
// exist; `functions` lists the functions of the language; `plans` gives the published plans the
// caller may see (a plan is data the browser walks, never text to parse); `status` and `retry`
// show and restart the recalculation of stored computed fields. `check`, `status` and `retry`
// need the feature `records.formulas` and the grant `config.edit.data` (`customize` implies it);
// `functions` needs the feature only; `plans` needs `core`, so a tenant whose plan lost
// `records.formulas` still sees its published fields. The contract does not import
// `@erp/formula`: a plan, a result type and a condition are `unknown` here.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const FEATURE = 'records.formulas';
const edit = { feature: FEATURE, scope: 'tenant', grant: 'config.edit.data' } as const;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** What a formula is written for (docs/FORMULAS.md "Purposes"). */
export const FORMULA_CHECK_PURPOSES = ['computed', 'default', 'showWhen', 'rule'] as const;

/** Where a computed value lives (design 2.21). */
export const formulaModeSchema = z.enum(['save', 'read', 'job']);

/** One problem of a formula: its code and the characters it covers (`to` exclusive). */
export const formulaIssueSchema = z.object({
  code: z.string(),
  from: z.number().int(),
  to: z.number().int(),
  name: z.string().optional(),
});

/** A plan of `@erp/formula` (JSON the interpreter walks); null for a rule the caller cannot
 * check in the browser. */
const planSchema = z.unknown();

/** The plans of one record type the caller may see. */
export const typePlansSchema = z.object({
  computed: z.record(z.string(), z.object({ plan: planSchema, mode: formulaModeSchema })),
  defaults: z.record(z.string(), planSchema),
  showWhen: z.record(z.string(), planSchema),
  rules: z.array(
    z.object({
      id: z.string(),
      plan: planSchema,
      fieldId: z.string().optional(),
      message: z.record(z.string(), z.string()),
    }),
  ),
});

export const formulas = {
  /**
   * `formula` (1 to 4,000 characters) checked for `purpose` on record type `typeId` of the
   * caller's draft (the published configuration when no draft is open): `ok` without issues, the
   * result type, for `computed` the mode it would have (`stored` asks for a stored value; where
   * that is refused the issue `invalid_setting`), and for `showWhen` the version 1 condition of a
   * formula of the simple subset (`expr`). `fieldType` is the type of the field the formula is
   * for (`computed`, `default`). A type hidden from the caller is `NOT_FOUND`, a hidden field an
   * unknown name.
   */
  check: procedure({ ...edit, effect: 'read' })
    .input(
      z.object({
        typeId: idSchema,
        formula: z.string().min(1).max(4000),
        purpose: z.enum(FORMULA_CHECK_PURPOSES),
        fieldType: z
          .string()
          .regex(/^[A-Za-z]{1,32}$/)
          .optional(),
        stored: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        ok: z.boolean(),
        resultType: z.unknown().optional(),
        mode: formulaModeSchema.optional(),
        issues: z.array(formulaIssueSchema),
        expr: z.unknown().optional(),
      }),
    ),
  /** The functions of the formula language, by name: parameters, result and whether volatile. */
  functions: procedure({ feature: FEATURE, scope: 'tenant', effect: 'read' }).output(
    z.object({
      functions: z.array(
        z.object({
          name: z.string(),
          params: z.array(z.string()),
          returns: z.string(),
          volatile: z.boolean(),
        }),
      ),
    }),
  ),
  /**
   * The published plans per record type the caller may read: computed fields (with their mode),
   * defaults, show-when conditions and rules, each only when every input it reads is visible to
   * the caller. A rule of a readable type that reads something hidden keeps its id and message
   * with `plan: null` (it is checked on the server only); a rule's `fieldId` hidden from the
   * caller is left out. Loaded once per configuration version by the runtime.
   */
  plans: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(
    z.object({ types: z.record(z.string(), typePlansSchema) }),
  ),
  /** The recalculation state of the stored computed fields, all or those of `typeId`. */
  status: procedure({ ...edit, effect: 'read' })
    .input(z.object({ typeId: idSchema.optional() }))
    .output(
      z.object({
        fields: z.array(
          z.object({
            fieldId: z.string(),
            typeId: z.string(),
            state: z.enum(['filling', 'ready', 'failed']),
            done: z.number().int(),
            total: z.number().int().nullable(),
            error: z.string().nullable(),
          }),
        ),
      }),
    ),
  /**
   * Starts the recalculation of a `failed` field again: `filling` from the start, and
   * `formula.recalc` queued for its type in the same change. A field that is not `failed` is
   * `VALIDATION` `{ path: 'fieldId', code: 'not_failed' }`; one without a state is `NOT_FOUND`.
   */
  retry: procedure({ ...edit, effect: 'change' })
    .input(z.object({ fieldId: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
};
