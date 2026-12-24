// `apiKeys`: the workspace's API keys, managed by a member with `manageMembers`
// (docs/design/part-09.md 2.10, 4.2). Through `/api/rpc` only: a key can never reach these.
// `create` answers the key once; no other answer, audit entry or event ever holds it. `list` and
// `revoke` need no `api.keys` and answer in a read-only or shut workspace: a leaked key must be
// found and stopped there too. They name the feature `core`, because the features of lock-exempt
// procedures stay on in a read-only plan, and `api.keys` there would keep the keys alive.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';

const manage = { feature: 'api.keys', scope: 'tenant', grant: 'manageMembers' } as const;
const always = { ...manage, feature: 'core', lockExempt: true } as const;

/** The longest name of a key, in characters (the table's check). */
export const API_KEY_NAME_MAX = 100;
/** The longest life `create` gives a key, in days. */
export const API_KEY_DAYS_MAX = 730;
/** The most keys `list` answers. */
export const API_KEYS_LIST_MAX = 200;
/** The days `list` counts calls over, and the most `usage` looks back. */
export const API_KEY_USAGE_DAYS = 30;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** One key as `list` shows it: never the key nor its hash. */
export const apiKeyItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The role it acts as; `name` is null when the published configuration has no such role. */
  role: z.object({ id: z.string(), name: localizedTextSchema.nullable() }),
  /** The last four characters of the key. */
  last4: z.string(),
  status: z.enum(['active', 'revoked']),
  /** Null: no end. A key past its end is refused, though its `status` stays `active`. */
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** The start of the last hour (UTC) with a call, within `API_KEY_USAGE_DAYS`. */
  lastUsedAt: z.string().nullable(),
  calls30d: z.number().int(),
  /** What `rename` takes as `expectedVersion`. */
  version: z.number().int(),
});
export type ApiKeyItem = z.infer<typeof apiKeyItemSchema>;

export const apiKeys = {
  /**
   * The keys that still work first, then those past their end, then the revoked ones, each newest
   * first; `limit` is how many working keys the workspace may have.
   */
  list: procedure({ ...always, effect: 'read' }).output(
    z.object({ items: z.array(apiKeyItemSchema), limit: z.number().int() }),
  ),
  /**
   * Makes a key that acts as the role `roleId` and answers it: the one time it is shown. Needs a
   * sign-in no older than 15 minutes (`SIGNIN_REQUIRED`, `reason: 'fresh'`); `FORBIDDEN` in a
   * support session and in a preview. `VALIDATION`: `name` `required`, `too_long` or `invalid`;
   * `roleId` `role_not_found`, or `run_as_exceeds` when the caller does not hold all of the role
   * (`message`: the kinds, actions and grants, as JSON); `too_many_keys` (path empty); `id`
   * `key_taken`. `CONFLICT` (`reason: 'config'`) when the configuration was published meanwhile,
   * twice.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: idSchema,
        name: z.string().max(1000),
        roleId: z.string().max(100),
        expiresInDays: z.number().int().min(1).max(API_KEY_DAYS_MAX).optional(),
      }),
    )
    .output(z.object({ id: z.string(), key: z.string() })),
  /**
   * Refused as `create` for an old sign-in, a support session, a preview and the name. `NOT_FOUND`
   * for an unknown or revoked key, `CONFLICT` (`reason: 'version'`) for a stale `expectedVersion`.
   */
  rename: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: idSchema,
        name: z.string().max(1000),
        expectedVersion: z.number().int().min(1),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /** Stops the key with its next request; a second call answers the same. `NOT_FOUND` when unknown. */
  revoke: procedure({ ...always, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
  /** The hours (UTC) with calls of one key over the last `days`, newest first. */
  usage: procedure({ ...manage, effect: 'read' })
    .input(z.object({ id: idSchema, days: z.number().int().min(1).max(API_KEY_USAGE_DAYS) }))
    .output(
      z.object({
        hours: z.array(
          z.object({
            hour: z.string(),
            calls: z.number().int(),
            /** Calls answered with a status of 500 or above. */
            errors: z.number().int(),
            /** At most five caller addresses, in the order first seen. */
            addresses: z.array(z.string()),
          }),
        ),
      }),
    ),
};
