// `access`: why a member can or cannot see a record (design part 12, 2.15, 4.3), and who can see one
// (`viewers`, built on the same engine). `access.explain`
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
  /**
   * Whether the action is allowed on the type at all (with or without a condition). `update` and
   * `delete` are answered by their own rule: that the store asks for `read` of the record as well is
   * not in it, so `true` may stand beside a `read` that allows nothing or less.
   */
  allow: z.boolean(),
  /**
   * `none`: the action has no condition and no link, or no role is meant to allow it. `lines`:
   * `conditions` and `branches` say all of it. `other`: the rule holds a condition they do not say
   * (an empty `and` or `or`, or one nobody can read), so `allow` is never a plain yes.
   */
  condition: z.enum(['none', 'lines', 'other']),
  /** The conditions; empty when the action has none, or is not allowed by any role. */
  conditions: z.array(conditionLineSchema),
  /**
   * Whether the member may do the action on the record, `read` of it included. `null` without
   * `recordId`, and when the answer depends on something the caller cannot see. Of `create` it says
   * whether they may read this record and the rule of `create` holds on it, never whether they may
   * create one: that is `allow`.
   */
  holds: z.boolean().nullable(),
  /**
   * The link rules: the reference field followed, and whether the record is allowed through it.
   * `action` `update`: the link counts only when the member may also change the linked record; it
   * is left out with a `field` of `null`.
   */
  branches: z.array(
    z.object({
      field: z.string().nullable(),
      holds: z.boolean().nullable(),
      action: z.literal('update').optional(),
    }),
  ),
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
  /**
   * The rights in the workspace the role gives (keys of `GRANT_KEYS`), sorted; `customize` counts as
   * its `config.*` keys too. The same whatever type or record is asked about.
   */
  grants: z.array(z.string()),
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

/** The most members one page of `access.viewers` holds, and the default. */
export const VIEWERS_LIMIT = 20;

export const viewerSchema = z.object({
  userId: z.string(),
  /** As `members.list` answers them. */
  name: z.string(),
  email: z.string(),
  /** `record.visible` of `access.explain`: `null` when it depends on what the caller cannot see. */
  visible: z.boolean().nullable(),
  /** The member's roles that give the record on their own, as far as the caller may know. */
  roleIds: z.array(z.string()),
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
  /**
   * Who can see a record: the members of the workspace by name, a page at a time, each with
   * whether they see it and which of their roles give it. `NOT_FOUND` for a type or record the
   * caller cannot see. `cursor` is the `nextCursor` of the page before, for the same record; one
   * that is not is `VALIDATION` (path `cursor`, code `invalid_cursor`). A page may hold fewer than
   * `limit` members, when somebody left meanwhile, and still have a `nextCursor`.
   */
  viewers: procedure({
    feature: 'access.explain',
    scope: 'tenant',
    grant: 'manageMembers',
    effect: 'read',
  })
    .input(
      z.object({
        typeId: z.string(),
        recordId: z.string(),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(VIEWERS_LIMIT).optional(),
      }),
    )
    .output(z.object({ members: z.array(viewerSchema), nextCursor: z.string().nullable() })),
};
