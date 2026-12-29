// `access`: why a member can or cannot see a record (design part 12, 2.15, 4.3). `access.explain`
// answers per role the member holds, and for all of them together, from the published
// configuration and with the engine the member's own requests use. Whatever the asking member may
// not see is never named: a `field` of `null` stands for "a field you cannot see", and what would
// give away its value (`holds`, `visible`) is `null` too.
import { z } from 'zod';
import { procedure } from '../meta.ts';

/**
 * One operand of a condition: a literal (`null`: the id of a record the caller cannot see), a
 * variable by its name (`user.id`, `now`, a role variable such as `user.groups`, never its ids), or
 * another field of the record.
 */
const conditionValueSchema = z.union([
  z.strictObject({
    value: z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.object({ amount: z.number(), currency: z.string() }),
      z.null(),
    ]),
  }),
  z.strictObject({ var: z.string() }),
  z.strictObject({ field: z.string() }),
]);

/** One comparison of a condition. */
export const conditionLineSchema = z.object({
  /**
   * Where the comparison stands in the condition: the `and`, `or` and `not` around it from the
   * outside in, `and` and `or` with the position in their list, joined by dots (`or.1.not.and.0`);
   * empty for a condition that is this one comparison.
   */
  path: z.string(),
  /**
   * The field compared (its id, or the name of a system field). `null` with `values` `null`: the
   * comparison reads a field the caller cannot see. `null` with `values`: its left side is no
   * field, and is the first of `values`.
   */
  field: z.string().nullable(),
  /** The operator of the comparison (records.md §4.2), for example `eq` or `in`. */
  op: z.string(),
  values: z.array(conditionValueSchema).nullable(),
});

/** One action of a role, or of all roles together. */
export const actionExplainSchema = z.object({
  /** `read`, `create`, `update`, `delete`, or the key of a named action (`export` always). */
  action: z.string(),
  /** Whether the action is allowed on the type at all (with or without a condition). */
  allow: z.boolean(),
  /** The conditions; empty when the action has none, or is not allowed by any role. */
  conditions: z.array(conditionLineSchema),
  /**
   * Whether the member may do the action on the record. `null` without `recordId`, and when the
   * answer depends on something the caller cannot see.
   */
  holds: z.boolean().nullable(),
  /** The link rules: the reference field followed, and whether the record is allowed through it. */
  branches: z.array(z.object({ field: z.string().nullable(), holds: z.boolean().nullable() })),
});

/**
 * A field the role hides, and why: by its own entry, by a tag of the field, or because the field
 * is computed (or numbered) from something hidden. One entry `{ field: null }` without a reason
 * stands for every hidden field the caller cannot see either.
 */
export const hiddenFieldSchema = z.object({
  field: z.string().nullable(),
  reason: z.enum(['explicit', 'tag', 'formula']).optional(),
  /** With reason `tag`. */
  tag: z.string().optional(),
});

export const roleExplainSchema = z.object({
  /** `null` for all roles together. */
  roleId: z.string().nullable(),
  key: z.string().optional(),
  name: z.record(z.string(), z.string()).optional(),
  actions: z.array(actionExplainSchema),
  /**
   * How many ids each role variable of the conditions shown stands for, never the ids; 10,001 is
   * more than 10,000, the most one condition takes.
   */
  variables: z.array(z.object({ name: z.string(), size: z.number().int() })),
  /** The hidden fields of a type the role reads; empty for one it does not read. */
  hidden: z.array(hiddenFieldSchema),
  /**
   * Actions a role is meant to allow whose rule is refused, so it allows nothing: too many ids for
   * one condition, or a condition that does not fit the record type. A named action is listed only
   * when the type is read at all.
   */
  refusals: z.array(
    z.object({ action: z.string(), code: z.enum(['too_many_ids', 'condition_broken']) }),
  ),
});

export const access = {
  /**
   * `NOT_FOUND` for a user who is no member, and for a type, record or field the caller cannot
   * see. `fieldId` limits `hidden` and `record.fields` to that field.
   */
  explain: procedure({
    feature: 'access.explain',
    scope: 'tenant',
    grant: 'manageMembers',
    effect: 'read',
  })
    .input(
      z.object({
        userId: z.string(),
        typeId: z.string(),
        recordId: z.string().optional(),
        fieldId: z.string().optional(),
      }),
    )
    .output(
      z.object({
        /** One per live role the member holds, by role id. */
        roles: z.array(roleExplainSchema),
        /** All held roles together: what the member's own requests get. */
        total: roleExplainSchema,
        /** With `recordId` only. */
        record: z
          .object({
            /** `null` when the answer depends on something the caller cannot see. */
            visible: z.boolean().nullable(),
            /**
             * The fields the member sees and does not see on a record they may read; empty when
             * they may not read this one. An entry with `field: null` stands for every field the
             * caller cannot see with that verdict.
             */
            fields: z.array(z.object({ field: z.string().nullable(), visible: z.boolean() })),
          })
          .optional(),
      }),
    ),
};
