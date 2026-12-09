// `emailDomains`: the sending domains of a workspace (design part 9, 2.26 to 2.28 and 4.4). A
// tenant admin adds a domain, creates the DNS records the email provider asks for, and checks
// it; once verified, the workspace's mail can go from its own addresses. Needs the feature
// `email.domains` and the grant `customize` (design 2.47: the grant `domains.*` uses).
//
// `emailSenders` (the addresses on verified domains, one the default) and `emailSettings` (the
// reply and alert addresses, today's count, the test message) are the same feature and grant
// (design 4.4).
//
// Errors (the existing codes only; T09CS08 uses the same mapping): `VALIDATION` with one issue
// on the path of the input member refused (`domain`, `localPart`, `displayName`, `replyTo`,
// `alertEmail`, `senderId`, `id`) and the code `invalid_domain`, `reserved_domain`,
// `too_many_domains`, `trial_no_domain`, `provider_error`, `rate_limited`, `domain_not_verified`,
// `invalid_local_part`, `invalid_display_name`, `invalid_address`, `invalid_id` or `id_taken`; `CONFLICT` with
// the reason `domain_taken`, `address_taken` or `stale_version`; `NOT_FOUND` for a domain or
// sender the tenant does not hold.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'email.domains', scope: 'tenant', grant: 'customize' } as const;

/** A DNS record the provider asks for, with the provider's status of it. */
export const emailDomainRecordSchema = z.object({
  type: z.string(),
  /** The full host name the record is created at. */
  name: z.string(),
  value: z.string(),
  priority: z.number().optional(),
  /** The provider's status of this record (`pending`, `verified`, ...). */
  status: z.string(),
});

/** The DMARC verdict of `_dmarc.<domain>`; null before the first check. */
export const dmarcVerdictSchema = z.enum(['missing', 'none', 'quarantine', 'reject', 'invalid']);

export const emailDomainSchema = z.object({
  domain: z.string(),
  /** `pending` until the provider verifies its records; only a `verified` domain sends mail. */
  status: z.enum(['pending', 'verified', 'failed']),
  records: z.array(emailDomainRecordSchema),
  dmarc: dmarcVerdictSchema.nullable(),
  verifiedAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  failedSince: z.string().nullable(),
});

const domainInput = z.object({ domain: z.string() });

export const emailDomains = {
  /** The tenant's sending domains by name, and how many it may hold (`email.domains_max`). */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(emailDomainSchema), limit: z.number().int() }),
  ),
  /**
   * Adds a pending domain and registers it with the email provider. `VALIDATION` (path `domain`):
   * `invalid_domain`, `reserved_domain`, `too_many_domains`, `trial_no_domain`, `provider_error`
   * (nothing is kept); `CONFLICT` (reason `domain_taken`) when any workspace holds it.
   */
  add: procedure({ ...manage, effect: 'change' })
    .input(domainInput)
    .output(emailDomainSchema),
  /**
   * Asks the provider to verify the domain, reads its status and records, and checks DMARC. At
   * most 20 checks an hour per domain (`VALIDATION` `rate_limited`); `provider_error` when the
   * provider could not be asked; `NOT_FOUND` for a domain the tenant does not hold.
   */
  check: procedure({ ...manage, effect: 'change' })
    .input(domainInput)
    .output(emailDomainSchema),
  /** Removes the domain and its senders; `NOT_FOUND` for a domain the tenant does not hold. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(domainInput)
    .output(z.object({ ok: z.literal(true) })),
};

/** A sender address of the workspace, on one of its sending domains. */
export const emailSenderSchema = z.object({
  id: z.string(),
  /** `<localPart>@<domain>`. */
  address: z.string(),
  displayName: z.string(),
  replyTo: z.string().nullable(),
  isDefault: z.boolean(),
  /** The status of the sender's domain; only a `verified` domain sends. */
  domainStatus: z.enum(['pending', 'verified', 'failed', 'missing']),
});

const senderId = z.object({ id: z.string() });
const okOutput = z.object({ ok: z.literal(true) });

export const emailSenders = {
  /** The tenant's senders by address, each with the status of its domain. */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ items: z.array(emailSenderSchema) }),
  ),
  /**
   * Adds a sender under a client-made `id` (a repeat of the same id and address answers the same
   * `{ id }`). `VALIDATION`: `domain_not_verified` (path `domain`: no domain of the workspace, or
   * not verified), `invalid_local_part`, `invalid_display_name`, `invalid_address` (path
   * `replyTo`), `invalid_id` or `id_taken` (path `id`); `CONFLICT` `address_taken`. `isDefault` makes it the one
   * default in the same change.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string(),
        localPart: z.string(),
        domain: z.string(),
        displayName: z.string(),
        replyTo: z.string().nullable().optional(),
        isDefault: z.boolean().optional(),
      }),
    )
    .output(senderId),
  /** Changes the name, reply address (null clears it) or default flag; `NOT_FOUND` for no sender. */
  update: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        id: z.string(),
        displayName: z.string().optional(),
        replyTo: z.string().nullable().optional(),
        isDefault: z.boolean().optional(),
      }),
    )
    .output(okOutput),
  /** Removes the sender; `NOT_FOUND` for a sender the tenant does not hold. */
  remove: procedure({ ...manage, effect: 'change' })
    .input(senderId)
    .output(okOutput),
};

/** What `sendEmail` answers (design 4.4): `EmailResult`. */
export const emailResultSchema = z.union([
  z.object({
    status: z.literal('sent'),
    messageId: z.string().nullable(),
    providerId: z.string().nullable(),
  }),
  z.object({
    status: z.enum(['held', 'suppressed', 'limited', 'paused', 'invalid']),
    messageId: z.string(),
  }),
]);

export const emailSettingsSchema = z.object({
  replyTo: z.string().nullable(),
  alertEmail: z.string().nullable(),
  /** Why and since when external mail is paused; null when it is not. */
  paused: z
    .object({ at: z.string(), reason: z.enum(['bounce_rate', 'complaint_rate', 'staff']) })
    .nullable(),
  /** External messages counted today (UTC) against `email.perDay`. */
  today: z.object({ external: z.number().int(), limit: z.number().int() }),
  /** Messages held (the trial rule) in the last 30 days. */
  held30d: z.number().int(),
  /** Messages refused as `limited` (the daily limit) in the last 30 days. */
  limited30d: z.number().int(),
  /** 0 before the first `set`; the `expectedVersion` of the next one. */
  version: z.number().int(),
});

export const emailSettings = {
  get: procedure({ ...manage, effect: 'read' }).output(emailSettingsSchema),
  /**
   * Sets the reply and/or alert address (null clears; a member left out stays). `expectedVersion`
   * is 0 while no row exists, else the row's version (`CONFLICT` `stale_version`). `VALIDATION`
   * `invalid_address` on path `replyTo` or `alertEmail`.
   */
  set: procedure({ ...manage, effect: 'change' })
    .input(
      z.object({
        replyTo: z.string().nullable().optional(),
        alertEmail: z.string().nullable().optional(),
        expectedVersion: z.number().int(),
      }),
    )
    .output(z.object({ version: z.number().int() })),
  /**
   * Sends a test message to the caller's own address as tenant mail (kind `email.test`, audience
   * `member`), from the sender `senderId` names (`NOT_FOUND` when the tenant holds none) or the
   * usual choice. At most 10 an hour per caller (`VALIDATION` path `senderId`, `rate_limited`).
   */
  sendTest: procedure({ ...manage, effect: 'change' })
    .input(z.object({ senderId: z.string().optional() }))
    .output(emailResultSchema),
};

/** The statuses a row of the message log can hold (design 3.3). */
export const emailMessageStatusSchema = z.enum([
  'sent',
  'delayed',
  'delivered',
  'bounced',
  'complained',
  'failed',
  'held',
  'suppressed',
  'limited',
  'paused',
  'invalid',
]);

/** One row of the workspace's message log: never a subject or a body (design 2.33). */
export const emailLogItemSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  kind: z.string(),
  audience: z.enum(['member', 'external']),
  recipient: z.string(),
  /** The from address used; null when the message was not sent. */
  sender: z.string().nullable(),
  via: z.enum(['own', 'fallback']).nullable(),
  status: emailMessageStatusSchema,
  statusAt: z.string(),
  errorCode: z.string().nullable(),
  /** What the message is about; null when it names nothing. */
  ref: z.object({ kind: z.string().nullable(), id: z.string().nullable() }).nullable(),
});

export const emailLog = {
  /**
   * The workspace's messages of the last 90 days, newest first by `(createdAt desc, id)`.
   * `recipient` is an exact address (matched through its fingerprint, case and outer spaces
   * ignored). `cursor` is the `nextCursor` of the page before; one that is not is `VALIDATION`
   * (path `cursor`, code `invalid_cursor`). `limit` defaults to 50.
   */
  list: procedure({ ...manage, effect: 'read' })
    .input(
      z.object({
        status: emailMessageStatusSchema.optional(),
        kind: z.string().max(40).optional(),
        recipient: z.string().max(254).optional(),
        cursor: z.string().max(400).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
    )
    .output(z.object({ items: z.array(emailLogItemSchema), nextCursor: z.string().nullable() })),
};

const addressInput = z.object({ address: z.string() });

export const emailSuppressions = {
  /**
   * Whether the workspace suppresses mail to the address (by its fingerprint, design 2.32), why
   * and since when. `VALIDATION` (path `address`, code `invalid_address`) for a text that is no
   * single address.
   */
  check: procedure({ ...manage, effect: 'read' })
    .input(addressInput)
    .output(
      z.object({
        suppressed: z.boolean(),
        reason: z.enum(['bounce', 'complaint', 'manual']).nullable(),
        at: z.string().nullable(),
      }),
    ),
  /**
   * Lifts the suppression (audit action `email_suppression.remove`, the fingerprint as object id);
   * `ok` is false when the address was not suppressed. Same `VALIDATION` as `check`.
   */
  remove: procedure({ ...manage, effect: 'change' })
    .input(addressInput)
    .output(z.object({ ok: z.boolean() })),
};
