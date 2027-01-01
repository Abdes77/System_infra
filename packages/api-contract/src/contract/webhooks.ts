// `webhooks`: the addresses a workspace sends its events to (docs/design/part-09.md 2.16 to 2.22,
// 4.3). An administrator lists, adds, changes, tests and removes endpoints, reads their deliveries
// and sends one again. A call holds what the endpoint's role may see, so adding an endpoint, or
// changing what it sends or where to, or renewing its secret, needs all rights of that role (`run_as_exceeds`), and a
// support session may do none of it (`FORBIDDEN`). The signing secret is shown exactly once, by
// `create` and by `rotateSecret`; no other answer holds it. Needs the feature `webhooks.core` and
// the grant `manageMembers`.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';

const manage = { feature: 'webhooks.core', scope: 'tenant', grant: 'manageMembers' } as const;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
/** 1 to 100 characters, none of them a control character or half of a pair. */
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}\p{Cs}]*$/u);
const urlSchema = z.string().max(2000);
const eventsSchema = z.array(z.string().max(100)).min(1).max(20);
/** The record types whose events are sent; null: every type. */
const typeIdsSchema = z.array(idSchema).min(1).max(100).nullable();

export const webhookEndpointStatusSchema = z.enum(['active', 'paused', 'disabled']);
export const webhookDeliveryStatusSchema = z.enum([
  'queued',
  'held',
  'delivered',
  'failed',
  'skipped',
  'expired',
]);

/** One endpoint as `list` shows it: never its secret. */
export const webhookEndpointSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  events: z.array(z.string()),
  typeIds: z.array(z.string()).nullable(),
  /** The role whose rights a call uses; `name` is null once the role is gone. */
  role: z.object({ id: z.string(), name: localizedTextSchema.nullable() }),
  status: webhookEndpointStatusSchema,
  /** Why the platform paused it: `failing` or `role_gone`; else null. */
  pausedReason: z.string().nullable(),
  /** Deliveries in a row that failed for good. */
  consecutiveFailures: z.number().int(),
  /** Counts the changes of `update`, which takes it as `expectedVersion`. */
  version: z.number().int(),
  deliveries7d: z.object({ delivered: z.number().int(), failed: z.number().int() }),
});
export type WebhookEndpointItem = z.infer<typeof webhookEndpointSchema>;

export const webhookDeliverySchema = z.object({
  id: z.string(),
  topic: z.string(),
  /** Only when the caller may read the record now; else null. */
  recordId: z.string().nullable(),
  status: webhookDeliveryStatusSchema,
  attempts: z.number().int(),
  /** The status of the last answer. */
  lastStatus: z.number().int().nullable(),
  /** Why the last call failed, or why none was made. */
  lastCode: z.string().nullable(),
  lastMs: z.number().int().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  nextAt: z.string().nullable(),
});
export type WebhookDeliveryItem = z.infer<typeof webhookDeliverySchema>;

export const webhooks = {
  /** The events an endpoint can ask for: those whose feature the workspace has. */
  events: procedure({ ...manage, effect: 'read' }).output(
    z.object({ events: z.array(z.object({ topic: z.string(), label: z.string() })) }),
  ),
  /** The endpoints, oldest first; `limit` is how many may be active or paused at once. */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(webhookEndpointSchema), limit: z.number().int() }),
  ),
  /**
   * Adds an endpoint and answers its secret. Needs a fresh sign-in and all rights of the role
   * `roleId`. `VALIDATION` codes: `invalid_url` (the gate's code or `self_host` in `message`),
   * `unknown_event`, `unknown_type`, `role_not_found`, `run_as_exceeds` (`message`: the JSON of
   * what the role holds beyond the caller), `id_taken`, `too_many_endpoints`,
   * `secrets_unavailable`.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: idSchema,
        name: nameSchema,
        url: urlSchema,
        events: eventsSchema,
        typeIds: typeIdsSchema.optional(),
        roleId: idSchema,
      }),
    )
    .output(z.object({ id: z.string(), secret: z.string() })),
  /**
   * Changes what is given; `CONFLICT` reason `version` for an outdated `expectedVersion`. `url`
   * and `status` need a fresh sign-in; `url`, `events`, `typeIds` and `status: 'active'` need all
   * rights of the endpoint's role. The codes of `create`; a paused endpoint is started with
   * `resume` (`status` `paused`). `status: 'disabled'` ends what was held for it.
   */
  update: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: idSchema,
        expectedVersion: z.number().int(),
        name: nameSchema.optional(),
        url: urlSchema.optional(),
        events: eventsSchema.optional(),
        typeIds: typeIdsSchema.optional(),
        status: z.enum(['active', 'disabled']).optional(),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /**
   * A new secret, answered here only; the old one signs too for 24 hours. Needs a fresh sign-in and
   * all rights of the endpoint's role (`run_as_exceeds`, `role_not_found`).
   */
  rotateSecret: procedure({ ...manage, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ secret: z.string() })),
  /** Removes the endpoint; its deliveries are cleaned up later. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
  /**
   * Sends one `webhook.test` event at once and answers what came of it; never sent again. At most
   * 10 an hour per endpoint (`rate_limited`).
   */
  test: procedure({ ...manage, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(
      z.object({
        ok: z.boolean(),
        status: z.number().int().optional(),
        code: z.string().optional(),
        ms: z.number().int(),
      }),
    ),
  /** The deliveries of an endpoint, newest first. */
  deliveries: procedure({ ...manage, effect: 'read' })
    .input(
      z.object({
        endpointId: idSchema,
        status: webhookDeliveryStatusSchema.optional(),
        cursor: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    )
    .output(z.object({ items: z.array(webhookDeliverySchema), nextCursor: z.string().nullable() })),
  /**
   * Sends a `failed`, `expired`, `delivered` or `held` delivery of an active endpoint again, from
   * its first attempt; anything else is `not_redeliverable`.
   */
  redeliver: procedure({ ...manage, effect: 'change' })
    .input(z.object({ deliveryId: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
  /**
   * Starts a paused endpoint again (`not_paused` for any other). Held deliveries of the last 24
   * hours are sent, older ones expire; answers how many of each. Fresh sign-in, and all rights of
   * the endpoint's role.
   */
  resume: procedure({ ...manage, effect: 'change' })
    .input(z.object({ id: idSchema }))
    .output(z.object({ queued: z.number().int(), expired: z.number().int() })),
};
