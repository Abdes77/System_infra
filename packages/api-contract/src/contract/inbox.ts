// `inbox`: the unified inbox (docs/design/part-36.md section 5; autobuild/SPEC.md QINB.13 and
// QINB.15). This file holds the administrator procedures (TINBS11): the binding of the inbox to
// its record types (`inbox.settings.*`), the channels (`inbox.channels.*`: mailboxes and test
// channels) and a test channel's console (`inbox.test.receive`). Each needs the grant
// `customize`. A procedure names one feature key: `inbox.core` for the settings and channels (the
// handler also refuses a channel kind whose own key, `inbox.email` or `inbox.test`, the tenant
// lacks, `VALIDATION` code `feature_off`), `inbox.test` for the console. Secrets are write-only:
// no answer holds a value, a channel only says which names are set (`secretNames`).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema } from '../schemas/config.ts';

const admin = { feature: 'inbox.core', scope: 'tenant', grant: 'customize' } as const;

/** Every channel kind a row can have; `create` takes `email` and `test` today. */
export const inboxChannelKindSchema = z.enum([
  'email',
  'whatsapp',
  'messenger',
  'instagram',
  'widget',
  'test',
]);
export const inboxChannelStatusSchema = z.enum(['active', 'paused', 'error', 'disabled']);
/** The statuses an administrator sets; `error` is set by the poll. */
export const inboxChannelSetStatusSchema = z.enum(['active', 'paused', 'disabled']);

/** One stored binding of an inbox type: its id and, per field key, the field id. */
export const inboxTypeBindingSchema = z.object({
  typeId: z.string(),
  fields: z.record(z.string(), z.string()),
});

/** A problem of the binding, by key (`lead`, `inbox_message.conversation`). */
export const inboxBindingIssueSchema = z.object({ code: z.string(), key: z.string() });

/** A channel as the administrator sees it: never a secret value nor the sealed box. */
export const inboxChannelSchema = z.object({
  id: z.string(),
  kind: inboxChannelKindSchema,
  name: z.string(),
  status: inboxChannelStatusSchema,
  /** The provider's account id: an email channel's mailbox address, a test channel's account. */
  externalId: z.string(),
  /** The non-secret settings (an email channel's IMAP and SMTP host, port and user). */
  settings: jsonObjectSchema,
  /** The names of the secrets that are set; never a value. */
  secretNames: z.array(z.string()),
  lastOkAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const idVersion = z.object({ id: z.string(), expectedVersion: z.number().int() });

export const inbox = {
  settings: {
    /**
     * Whether the inbox is bound and still fits the published record types: `bound`, the stored
     * `bindings` (null when none), and the `issues` by key: `inbox_binding_stale` for a stored
     * binding that no longer fits, or what `bind` would refuse when none is stored.
     */
    get: procedure({ ...admin, effect: 'read' }).output(
      z.object({
        bound: z.boolean(),
        bindings: z.record(z.string(), inboxTypeBindingSchema).nullable(),
        issues: z.array(inboxBindingIssueSchema),
      }),
    ),
    /**
     * Binds the inbox to the types `inbox_conversation`, `inbox_message` and `lead` of the
     * published configuration. `VALIDATION` with one issue per key (the key in `path`):
     * `inbox_type_missing`, `inbox_field_missing`, `inbox_field_type`.
     */
    bind: procedure({ ...admin, effect: 'change' }).output(
      z.object({ bindings: z.record(z.string(), inboxTypeBindingSchema) }),
    ),
  },
  channels: {
    list: procedure({ ...admin, effect: 'read' }).output(
      z.object({ items: z.array(inboxChannelSchema) }),
    ),
    /**
     * Adds a channel. The route of its account is claimed before the row is written and released
     * if the write fails. `VALIDATION` codes: `unknown_kind`, `feature_off`, `inbox_not_bound`,
     * `inbox_route_taken`, `inbox_channel_limit`, `invalid_name`, `invalid_external_id`,
     * `invalid_setting`, `host` (the gate's code in `message`), `unknown_secret`,
     * `secret_required`, `secret_invalid`, `secrets_unavailable`. An email channel's
     * `externalId` is its mailbox address (stored in lower case); its secrets are `imapPassword`
     * and `smtpPassword`. A test channel has no settings and the signing secret `secret` (16
     * characters or more).
     */
    create: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          kind: inboxChannelKindSchema,
          name: z.string(),
          externalId: z.string(),
          settings: jsonObjectSchema.optional(),
          secrets: z.record(z.string(), z.string()).optional(),
        }),
      )
      .output(inboxChannelSchema),
    /**
     * Changes a channel at `expectedVersion` (`CONFLICT` when stale). `settings` replaces the
     * settings; each secret given is set, one left out is kept (sealed again for the new
     * settings). A changed IMAP or SMTP host is checked again, and its password must be given
     * again (`secret_required`): a kept password never follows a mailbox to another server.
     */
    update: procedure({ ...admin, effect: 'change' })
      .input(
        idVersion.extend({
          name: z.string().optional(),
          status: inboxChannelSetStatusSchema.optional(),
          settings: jsonObjectSchema.optional(),
          secrets: z.record(z.string(), z.string()).optional(),
        }),
      )
      .output(inboxChannelSchema),
    /** Deletes the channel at `expectedVersion`, then releases its route. */
    remove: procedure({ ...admin, effect: 'change' })
      .input(idVersion)
      .output(z.object({})),
    /**
     * Tries the channel: an email channel logs in over IMAP and greets its SMTP server; a test
     * channel opens its signing secret. `code` names the failure (`auth_failed`, `tls`,
     * `timeout`, `connect_failed`, a gate code, `secrets_unavailable`, ...). At most 10 tests of
     * one channel an hour: then `VALIDATION` `rate_limited`.
     */
    test: procedure({ ...admin, effect: 'change' })
      .input(z.object({ id: z.string() }))
      .output(z.object({ ok: z.boolean(), code: z.string().nullable() })),
  },
  test: {
    /**
     * Stages an inbound message from `from` on a test channel, as its webhook would: how a
     * tenant tries the inbox without a provider. `VALIDATION` codes: `not_test_channel`,
     * `channel_inactive`, `feature_off`, `inbox_not_bound`.
     */
    receive: procedure({
      feature: 'inbox.test',
      scope: 'tenant',
      grant: 'customize',
      effect: 'change',
    })
      .input(z.object({ channelId: z.string(), from: z.string(), text: z.string() }))
      .output(z.object({ messageId: z.string() })),
  },
};
