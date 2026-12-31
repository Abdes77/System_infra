// `inbox`: the unified inbox (docs/design/part-36.md sections 5 and 13; autobuild/SPEC.md QINB.13,
// QINB.15 and QINB.94). This file holds the administrator procedures (TINBS11): the binding of the
// inbox to its record types (`inbox.settings.*`), the channels (`inbox.channels.*`: mailboxes and
// test channels) and a test channel's console (`inbox.test.receive`). Each needs the grant
// `customize`. And the member procedures (TINBS17): `inbox.conversations.*`, `inbox.messages.*`
// and the lead-centred `inbox.leads.*`, feature `inbox.core` and no grant: every record is read and
// written through the caller's own record store, so a member who may not read a record gets
// `NOT_FOUND` and one who may not create or update one gets `FORBIDDEN`; operational state
// (channel kind, thread state, delivery state, unread count) is returned only for the ids the
// store returned in the same call. Every member procedure answers `VALIDATION` code
// `inbox_not_bound` or `inbox_binding_stale` (path `inbox`) when the inbox is not bound or its
// binding no longer fits. A procedure names one feature key: `inbox.core` for the settings and channels (the
// handler also refuses a channel kind whose own key, `inbox.email` or `inbox.test`, the tenant
// lacks, `VALIDATION` code `feature_off`), `inbox.test` for the console. Secrets are write-only:
// no answer holds a value, a channel only says which names are set (`secretNames`).
//
// TINB2S10 adds the kinds `whatsapp` (key `inbox.whatsapp`), `messenger` and `instagram`
// (`inbox.meta`) and `widget` (`inbox.widget`) to `inbox.channels.*`; a WhatsApp channel's
// templates (`inbox.whatsapp.templates.*`, feature `inbox.whatsapp`) and a widget's key rotation
// (`inbox.widget.rotateKey`, feature `inbox.widget`), each with the grant `customize`.
//
// TINB3S08 (QINB.49, QINB.50) adds the AI's procedures, feature `inbox.ai.reply`: the tenant's AI
// settings (`inbox.ai.settings.*`, grant `customize`), a channel's `aiMode`, and the member
// procedures `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft` and
// `.discardDraft` (no grant: the caller must read the conversation through their store, else
// `NOT_FOUND`, and hold the update right on it as `setStatus` decides it, else `FORBIDDEN`).
//
// TINB4S08 (QINB.69) adds the leads' qualification and merging: the binding of the assessment
// (`inbox.settings.bindLeads`, feature `inbox.core`) and the qualification settings
// (`inbox.leads.settings.*`, feature `inbox.ai.leads`), each with the grant `customize`; and the member
// procedures `inbox.leads.assessment.get`, `inbox.leads.assessNow` (feature `inbox.ai.leads`),
// `inbox.leads.suggestions.*` and `inbox.leads.merge` (feature `inbox.core`), without a grant: the
// caller must read each lead concerned through their store (`NOT_FOUND`) and, to change something,
// hold the update right on it (`FORBIDDEN`). A merge also needs the rights to the lead's status and its
// reference to the kept lead, to every conversation that moves, to read every conversation of the kept
// lead and to the text of messages (`FORBIDDEN`, for each reason alike).
//
// TUI17S01 (QU17.1) adds the member read `inbox.conversations.replyOptions`, feature `inbox.core`:
// what the caller can answer with in one conversation.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema, jsonSchema } from '../schemas/config.ts';
import {
  exprSchema,
  fieldValueSchema,
  queryScopeSchema,
  recordRowSchema,
  sortSchema,
} from '../schemas/records.ts';

const admin = { feature: 'inbox.core', scope: 'tenant', grant: 'customize' } as const;
/** The AI's settings (TINB3S08): an administrator's. */
const aiAdmin = { feature: 'inbox.ai.reply', scope: 'tenant', grant: 'customize' } as const;
/** The AI's member procedures (TINB3S08): no grant; the caller's record rights decide. */
const aiMember = { feature: 'inbox.ai.reply', scope: 'tenant' } as const;
/** The qualification settings of the leads (TINB4S08): an administrator's. */
const leadsAdmin = { feature: 'inbox.ai.leads', scope: 'tenant', grant: 'customize' } as const;
/** The assessment of a lead (TINB4S08): no grant; the caller's record rights decide. */
const leadsMember = { feature: 'inbox.ai.leads', scope: 'tenant' } as const;
/** The member procedures: no grant; the record rights of the caller's store decide. */
const member = { feature: 'inbox.core', scope: 'tenant' } as const;
/** The WhatsApp template procedures (TINB2S10). */
const whatsappAdmin = { feature: 'inbox.whatsapp', scope: 'tenant', grant: 'customize' } as const;

/** Every channel kind a row can have; `create` takes each (TINB2S10). */
export const inboxChannelKindSchema = z.enum([
  'email',
  'whatsapp',
  'messenger',
  'instagram',
  'widget',
  'test',
]);
/**
 * A channel's status. `unverified`: a mailbox whose ownership is not proven yet (TINB2S16): it holds
 * no route and nothing of it is read until its own poll finds the verification message sent to
 * its address.
 */
export const inboxChannelStatusSchema = z.enum([
  'active',
  'paused',
  'error',
  'disabled',
  'unverified',
]);
/** The statuses an administrator sets; `error` is set by the poll, `unverified` by the proof. */
export const inboxChannelSetStatusSchema = z.enum(['active', 'paused', 'disabled']);
/** What the AI does on a channel: nothing, a draft a member approves, or its reply (TINB3). */
export const inboxChannelAiModeSchema = z.enum(['off', 'draft', 'auto']);
/** The AI's state of a conversation: on, paused by a hold on its lead, or off. */
export const inboxAiStateSchema = z.enum(['on', 'paused', 'off']);

/** A problem of a value, by its dotted path (as in `VALIDATION`). */
export const inboxAiSettingsIssueSchema = z.object({
  path: z.string(),
  code: z.string(),
  message: z.string().optional(),
});

/**
 * A WhatsApp template to send (TINB2S07): its name and language as Meta holds them, and its
 * parameters: a list for a positional template (`{{1}}`), an object by name for a named one.
 */
export const inboxTemplateSendSchema = z.object({
  name: z.string().min(1).max(512),
  language: z.string().min(2).max(15),
  params: z
    .union([
      z.array(z.string().max(1024)).max(50),
      z.record(z.string().max(512), z.string().max(1024)),
    ])
    .optional(),
});

/** A WhatsApp template as mirrored from Meta (TINB2S07's sync). */
export const inboxWaTemplateSchema = z.object({
  name: z.string(),
  language: z.string(),
  /** `draft`, `pending`, `approved`, `rejected`, `paused` or `disabled`. */
  status: z.string(),
  category: z.string().nullable(),
  components: z.array(jsonSchema),
  /** Meta's id of the template; null for a draft never submitted. */
  externalId: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  syncedAt: z.string(),
});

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
  /**
   * The provider's account id: an email channel's mailbox address, a test channel's account, a
   * WhatsApp number's id, a Page id, an Instagram account id, a widget's public key.
   */
  externalId: z.string(),
  /** The connection a WhatsApp, Messenger or Instagram channel sends through; null otherwise. */
  connectionId: z.string().nullable(),
  /** The non-secret settings (an email channel's IMAP and SMTP host, port and user). */
  settings: jsonObjectSchema,
  /** The names of the secrets that are set; never a value. */
  secretNames: z.array(z.string()),
  lastOkAt: z.string().nullable(),
  lastErrorCode: z.string().nullable(),
  /** What the AI does on the channel (TINB3S08); `off` until an administrator sets it. */
  aiMode: inboxChannelAiModeSchema,
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const idVersion = z.object({ id: z.string(), expectedVersion: z.number().int() });

/** The statuses of a conversation record (`inbox_conversation.status`). */
export const inboxConversationStatusSchema = z.enum(['open', 'pending', 'closed']);

/** A conversation record with its thread's channel kind and state (null when it has no thread). */
export const inboxConversationItemSchema = z.object({
  row: recordRowSchema,
  channelKind: inboxChannelKindSchema.nullable(),
  /** The thread's state: `open` takes the customer's next message, `closed` does not. */
  state: z.enum(['open', 'closed']).nullable(),
});

/**
 * An approved WhatsApp template a member can send, as `replyOptions` answers it. One that needs a
 * value outside its body is not among them: `messages.send` carries body values alone.
 */
export const inboxReplyTemplateSchema = z.object({
  name: z.string(),
  language: z.string(),
  /** The body with its placeholders; null for a template without a body text. */
  body: z.string().nullable(),
  /** Whether `messages.send` takes `params` as a list (`{{1}}`), else as an object by name. */
  positional: z.boolean(),
  /** The body's placeholders: positions `1` to n in order, or names as they first appear. */
  params: z.array(z.object({ key: z.string() })),
  /** What the customer sees around the body; each absent where the template has none. */
  header: z.string().optional(),
  footer: z.string().optional(),
  /** The words on its buttons, in their order. */
  buttons: z.array(z.string()).optional(),
});

/** What the caller can answer with in one conversation (TUI17S01). */
export const inboxReplyOptionsSchema = z.object({
  /**
   * The caller's create right on messages, and no locked field that a message cannot do without; a
   * condition on the right is decided by `messages.send`.
   */
  maySend: z.boolean(),
  window: z.object({
    /** For a member's free text now; `none` where the channel has no messaging window. */
    state: z.enum(['none', 'open', 'closed']),
    /**
     * The end of the open window (ISO, UTC); null for a caller who may not read the customer's
     * last message, which it is counted from.
     */
    closesAt: z.string().nullable(),
  }),
  /** Null without the feature `inbox.ai.reply`, or without a thread. */
  ai: z
    .object({
      state: inboxAiStateSchema,
      /**
       * When `paused`: the end of the hold (ISO, UTC), null until a member gives it back. Absent
       * then for a caller who does not read every message with its author and time: it tells when
       * a colleague last answered.
       */
      pausedUntil: z.string().nullable().optional(),
      /**
       * When `on`: the AI answers by itself on the conversation's channel (`auto`) or writes
       * drafts for a member (`draft`). Absent for a caller who does not read every message
       * with its author.
       */
      mode: z.enum(['draft', 'auto']).optional(),
    })
    .nullable(),
  /** At most 200. */
  templates: z.array(inboxReplyTemplateSchema),
  /** The channel has more approved templates than were read. */
  templatesCut: z.boolean(),
  /** The inbox's binding lacks the message's template fields: no template can be sent. */
  templatesUnbound: z.boolean(),
});

/** Where an outbound message is on its way, or how an inbound one was stored. */
export const inboxDeliveryStateSchema = z.object({
  direction: z.enum(['in', 'out']),
  /** `stored` (inbound), `draft`, `queued`, `sending`, `sent`, `delivered`, `read`, `failed`. */
  state: z.string(),
  /** The code of the last failure (`failed`, or a passing failure before a retry). */
  errorCode: z.string().nullable(),
  sentAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  readAt: z.string().nullable(),
  failedAt: z.string().nullable(),
});

/**
 * A message record with its conversation, the channel kind and its delivery state. `senderProven` is of
 * a stored incoming email: true when its sender is proven to be the person of the conversation; false
 * when that could not be confirmed, which does not say that the mail is forged; null when nothing can be
 * known: the provider of the mailbox gives no proof that is believed, or the message is from before
 * this was kept. Null too for every other message.
 */
export const inboxMessageItemSchema = z.object({
  row: recordRowSchema,
  conversationId: z.string(),
  channel: inboxChannelKindSchema.nullable(),
  deliveryState: inboxDeliveryStateSchema.nullable(),
  /**
   * Null too for a caller from whom the text of messages is hidden. The server always answers it;
   * optional, so that a client also reads the answer of a server from before it was added.
   */
  senderProven: z.boolean().nullable().optional(),
});

/**
 * A lead record with what the inbox list shows: the record fields `channels`,
 * `last_message_preview`, `last_channel`, `last_message_at` as the caller may read them (empty or
 * null when hidden or without a value) and, from the lead's inbox state, `unreadCount` and
 * `lastInboundAt` (null, too, for a caller from whom `last_message_at` or the messages are hidden).
 */
export const inboxLeadItemSchema = z.object({
  row: recordRowSchema,
  channels: z.array(z.string()),
  lastMessagePreview: z.string().nullable(),
  lastChannel: z.string().nullable(),
  lastMessageAt: z.string().nullable(),
  unreadCount: z.number().int(),
  lastInboundAt: z.string().nullable(),
});

/**
 * Where an assessment goes on the bound lead type (TINB4S08): the field id per assessment key, the
 * status field and its option ids.
 */
export const inboxLeadBindingSchema = z.object({
  typeId: z.string(),
  fields: z.record(z.string(), z.string()),
  statusFieldId: z.string(),
  values: z.object({
    qualified: z.string(),
    notAFit: z.string(),
    merged: z.string(),
    closed: z.array(z.string()),
  }),
});

/** Two leads that may be one person (TINB4S08), as the caller may see them. */
export const inboxLeadSuggestionSchema = z.object({
  /** Of this pair: another id once one of the two was merged into a third lead. */
  id: z.string(),
  /**
   * `shared_channel_key`: channels proved one address or number on both sides;
   * `unverified_channel_key`: a website visitor only typed it, so the two may be strangers;
   * `conversation_key`: it was found in what one of them wrote; `member`: a member asked.
   */
  reason: z.enum(['shared_channel_key', 'unverified_channel_key', 'conversation_key', 'member']),
  /** The kind of what they share, never its value; null for `member`. */
  keyKind: z.enum(['email', 'phone']).nullable(),
  state: z.literal('open'),
  createdAt: z.string(),
  /**
   * Both are known people, and no address or number that channels proved on both sides links them:
   * merging needs `strangersConfirmed`, with `peopleKey`. Said of who is on the two leads now, so it is
   * the same for every suggestion of the pair, whatever its `reason`.
   */
  betweenStrangers: z.boolean(),
  /**
   * Who is on the two leads, as a hash that names nobody: another one once a person joined or left
   * either lead, the same after a new message of the same people. Sent back with a confirmation.
   */
  peopleKey: z.string(),
  leads: z.tuple([recordRowSchema, recordRowSchema]),
});

/** The largest page of `inbox.leads.list`, `inbox.leads.suggestions.list` and of `inbox.leads.timeline`. */
export const INBOX_LEADS_LIMIT_MAX = 50;
export const INBOX_TIMELINE_LIMIT_MAX = 100;

export const inbox = {
  ai: {
    settings: {
      /**
       * The tenant's AI settings (TINB3S08, QINB.41), every key filled with its default, and the
       * `version` a `set` names (0 before anything was stored). A stored value that no longer
       * parses answers the defaults with the AI off and its `issues`.
       */
      get: procedure({ ...aiAdmin, effect: 'read' }).output(
        z.object({
          settings: jsonObjectSchema,
          version: z.number().int(),
          issues: z.array(inboxAiSettingsIssueSchema),
        }),
      ),
      /**
       * Replaces the AI settings at `expectedVersion` (`CONFLICT` when stale); keys left out take
       * their defaults. `VALIDATION` with one issue per problem, its path under `settings`
       * (`settings.conversation.replyWaitSeconds`), `too_large` (path `settings`) above 16,384
       * bytes. The version is the inbox settings row's, which `inbox.settings.bind` also moves.
       */
      set: procedure({ ...aiAdmin, effect: 'change' })
        .input(z.object({ expectedVersion: z.number().int(), settings: jsonObjectSchema }))
        .output(z.object({ settings: jsonObjectSchema, version: z.number().int() })),
    },
  },
  settings: {
    /**
     * Whether the inbox is bound and still fits the published record types: `bound`, the stored
     * `bindings` (null when none), and the `issues` by key: `inbox_binding_stale` for a stored
     * binding that no longer fits, or what `bind` would refuse when none is stored. `origin` is
     * the caller's own workspace at its registered platform address (`https://<name>.<domain>`,
     * never the host of the request): where a website loads the chat's script from (TUI18S07).
     */
    get: procedure({ ...admin, effect: 'read' }).output(
      z.object({
        bound: z.boolean(),
        bindings: z.record(z.string(), inboxTypeBindingSchema).nullable(),
        issues: z.array(inboxBindingIssueSchema),
        origin: z.string(),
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
    /**
     * Binds the assessment of leads to fields of the inbox's bound lead type (TINB4S08): `map` is the
     * JSON of the template's `inbox/lead-map.json`, which names the field of each assessment key, the
     * status field and which of its options mean qualified, not a fit, merged and closed. Merges that
     * waited for a binding are queued. `VALIDATION` with one issue per key (the key in `path`:
     * `score`, `statusField`, `closedValues.0`, `lead`): `inbox_leads_map_invalid`,
     * `inbox_not_bound`, `inbox_leads_field_missing`, `inbox_leads_field_type`,
     * `inbox_leads_value_missing`.
     */
    bindLeads: procedure({ ...admin, effect: 'change' })
      .input(z.object({ map: jsonObjectSchema }))
      .output(z.object({ leadBinding: inboxLeadBindingSchema })),
  },
  channels: {
    list: procedure({ ...admin, effect: 'read' }).output(
      z.object({ items: z.array(inboxChannelSchema) }),
    ),
    /**
     * Adds a channel. A test channel's route is claimed before the row is written and released
     * if the write fails. An email channel is answered `unverified` and claims no route: a
     * verification message goes to its address, and the route is claimed when the mailbox's own
     * poll (or `verify`) finds it there (TINB2S16). `VALIDATION` codes: `unknown_kind`,
     * `feature_off`, `inbox_not_bound`, `inbox_route_taken`, `inbox_channel_limit`,
     * `invalid_name`, `invalid_external_id`, `invalid_setting`, `host` (the gate's code in
     * `message`), `unknown_secret`, `secret_required`, `secret_invalid`, `secrets_unavailable`,
     * `rate_limited` (a daily limit of verification messages). An email channel's `externalId`
     * is its mailbox address (stored in lower case); its secrets are `imapPassword` and
     * `smtpPassword`. A test channel has no settings and the signing secret `secret` (16
     * characters or more).
     *
     * A WhatsApp, Messenger or Instagram channel (TINB2S10) names `connectionId`, a connection of
     * this workspace of the connector `whatsapp_cloud` (WhatsApp) or `meta_messaging`, active,
     * whose settings name `externalId` as their `phoneNumberId`, `pageId` or
     * `instagramAccountId` (`inbox_connection_invalid` otherwise); no settings and no secrets
     * (the token is the connection's). The account is proven with the connection's token before
     * anything is claimed (`inbox_account_unproven`); a Page and its Instagram account stay with
     * one workspace, and a WhatsApp channel also holds its business account
     * (`inbox_route_taken`) and queues its template sync. A widget channel takes no `externalId`
     * and no secrets (its public key and signing secret are made by the server) and the settings
     * `allowedOrigins` (exact `https://` origins, at most 10) and `greeting` (at most 500
     * characters).
     */
    create: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          kind: inboxChannelKindSchema,
          name: z.string(),
          externalId: z.string().optional(),
          connectionId: z.string().optional(),
          settings: jsonObjectSchema.optional(),
          secrets: z.record(z.string(), z.string()).optional(),
        }),
      )
      .output(inboxChannelSchema),
    /**
     * Changes a channel at `expectedVersion` (`CONFLICT` when stale). `settings` replaces the
     * settings; each secret given is set, one left out is kept (sealed again for the new
     * settings). A changed IMAP or SMTP host is checked again, and its password must be given
     * again (`secret_required`): a kept password never follows a mailbox to another server. An
     * `unverified` channel takes no `status` (`inbox_unverified`); a verified mailbox whose IMAP
     * host or user changes goes back to `unverified` (its route released, a new verification
     * message sent; a `status` in the same call: `inbox_unverified`). A Meta channel's new
     * `connectionId` is checked and its account proven again as on create (TINB2S10).
     * `aiMode` (TINB3S08) needs the tenant's feature `inbox.ai.reply`, else `VALIDATION`
     * `feature_off` (path `aiMode`).
     */
    update: procedure({ ...admin, effect: 'change' })
      .input(
        idVersion.extend({
          name: z.string().optional(),
          status: inboxChannelSetStatusSchema.optional(),
          settings: jsonObjectSchema.optional(),
          secrets: z.record(z.string(), z.string()).optional(),
          connectionId: z.string().optional(),
          aiMode: inboxChannelAiModeSchema.optional(),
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
    /**
     * The mailbox proof now (TINB2S16): `verified` when the channel needs none (a test channel)
     * or is proven, or when its mailbox holds the verification message now (the route is claimed
     * and the channel `active`); `taken` when it does but another workspace holds the address;
     * `pending` while a valid token waits to be found; otherwise a new verification message is
     * sent (`sent`), unless the tenant's suppression list holds the address (`suppressed`).
     * `VALIDATION` `rate_limited` (5 messages a day per channel, 5 per address, 20 per tenant),
     * `send_failed`.
     */
    verify: procedure({ ...admin, effect: 'change' })
      .input(z.object({ id: z.string() }))
      .output(z.object({ state: z.enum(['verified', 'sent', 'pending', 'taken', 'suppressed']) })),
  },
  conversations: {
    /**
     * A list query on the bound conversation type (as `records.list` without `typeId`), through
     * the caller's store: the rows they may read, each with its thread's channel kind and state.
     * `VALIDATION` for a filter, sort or cursor the store refuses.
     */
    list: procedure({ ...member, effect: 'read' })
      .input(
        z.object({
          filter: exprSchema.optional(),
          sort: z.array(sortSchema).optional(),
          cursor: z.string().optional(),
          limit: z.number().int().optional(),
          scope: queryScopeSchema.optional(),
        }),
      )
      .output(
        z.object({
          items: z.array(inboxConversationItemSchema),
          nextCursor: z.string().nullable(),
        }),
      ),
    /** One conversation with its thread; `NOT_FOUND` when the caller's store does not return it. */
    get: procedure({ ...member, effect: 'read' })
      .input(z.object({ id: z.string() }))
      .output(inboxConversationItemSchema),
    /**
     * What the caller can answer with in the conversation (TUI17S01, QU17.1): whether they may
     * send, the messaging window for a member's text, the AI's state and, for a WhatsApp
     * conversation of a workspace with `inbox.whatsapp`, the approved templates of its channel by
     * name and language (only when they may send). `NOT_FOUND` when the conversation is not
     * readable. A conversation without a thread, or whose channel is gone, cannot be answered:
     * `maySend` false, window `none`, `ai` null, no templates.
     */
    replyOptions: procedure({ ...member, effect: 'read' })
      .input(z.object({ id: z.string() }))
      .output(inboxReplyOptionsSchema),
    /**
     * Sets the conversation's status through the caller's store at `expectedVersion`:
     * `NOT_FOUND` (not readable), `FORBIDDEN` (no update right), `CONFLICT` (stale version).
     */
    setStatus: procedure({ ...member, effect: 'change' })
      .input(idVersion.extend({ status: inboxConversationStatusSchema }))
      .output(inboxConversationItemSchema),
    /** Sets or clears (`null`) the conversation's assignee; the errors of `setStatus`. */
    assign: procedure({ ...member, effect: 'change' })
      .input(idVersion.extend({ userId: z.string().nullable() }))
      .output(inboxConversationItemSchema),
    /**
     * Takes the conversation over (TINB3S08): the AI sends nothing to its lead until the hold ends
     * (`handoff.autoReleaseMinutes` of the AI settings, 24 hours by default) or, with `until:
     * 'released'`, until a member releases it. Every open thread of the lead is held.
     * `pausedUntil` is the hold's end (ISO, UTC), null when it holds until released. `NOT_FOUND`
     * (not readable), `FORBIDDEN` (no update right).
     */
    takeOver: procedure({ ...aiMember, effect: 'change' })
      .input(z.object({ id: z.string(), until: z.literal('released').optional() }))
      .output(
        z.object({
          id: z.string(),
          aiState: inboxAiStateSchema,
          pausedUntil: z.string().nullable(),
        }),
      ),
    /**
     * Gives the conversation back to the AI (TINB3S08): clears the holds on the lead's threads the
     * caller may read and update, the named one included. A hold the caller cannot reach stays,
     * and with it the AI for the whole lead (`aiState` `paused`); otherwise a turn starts where a
     * customer message is unanswered. The errors of `takeOver`.
     */
    release: procedure({ ...aiMember, effect: 'change' })
      .input(z.object({ id: z.string() }))
      .output(z.object({ id: z.string(), aiState: inboxAiStateSchema })),
  },
  messages: {
    /**
     * The messages of a conversation the caller may read, newest first (`sent_at`, then id), at
     * most 100 a page, each with its delivery state. `NOT_FOUND` when the conversation is not
     * readable.
     */
    list: procedure({ ...member, effect: 'read' })
      .input(
        z.object({
          conversationId: z.string(),
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(INBOX_TIMELINE_LIMIT_MAX).optional(),
        }),
      )
      .output(
        z.object({ items: z.array(inboxMessageItemSchema), nextCursor: z.string().nullable() }),
      ),
    /**
     * A member's reply to a lead (design 13 L4), recorded with the caller's own store and queued
     * for its channel. Without `conversationId` it goes to the conversation of the lead's latest
     * inbound message, or with `channel` to the lead's latest conversation on that channel; never
     * to a website chat (`widget`) of a lead someone else is on too: its visitor only typed the
     * person's address, so a reply there names the conversation (else `inbox_no_channel`).
     * `NOT_FOUND` when the lead or the conversation is not readable or the conversation is not
     * the lead's; `FORBIDDEN` without the create right on messages; `VALIDATION` codes
     * `inbox_no_channel` (the lead has no readable conversation there), `required`, `too_long`
     * (path `text`), `inbox_send_limit` (path `channel`). The same `commandId` again answers the
     * first message and queues nothing; a `commandId` of another user's message is `VALIDATION`
     * code `key_reused` (path `commandId`).
     *
     * The messaging window (TINB2S07, QINB.25, QINB.26): outside it the answer is `VALIDATION`
     * `inbox_window_closed` (path `text`, or `template`) with the catalog's hint. On WhatsApp a
     * free text is refused 24 hours after the customer's last message, and `template` (instead of
     * `text`: an approved template of the conversation's channel, its parameters positional for
     * `{{1}}` or by name for `{{first_name}}`) is sent then; on Messenger a member's text is sent
     * up to 7 days with the human-agent tag; on Instagram nothing after 24 hours. A template is
     * refused (path `template`) with `inbox_template_not_approved`, `inbox_template_params`,
     * `inbox_template_channel` (not a WhatsApp conversation) or `inbox_template_unbound` (the
     * inbox's binding has no template fields); `text` and `template` together is
     * `inbox_text_with_template`.
     */
    send: procedure({ ...member, effect: 'change' })
      .input(
        z.object({
          leadId: z.string(),
          conversationId: z.string().optional(),
          channel: inboxChannelKindSchema.optional(),
          text: z.string().optional(),
          template: inboxTemplateSendSchema.optional(),
          commandId: z.string().uuid(),
        }),
      )
      .output(inboxMessageItemSchema),
    /**
     * Queues a `failed` outbound message again, with the rights of `send` (TINB4S08e). `NOT_FOUND`
     * when the caller cannot read it, its conversation or its lead; `FORBIDDEN` without the update
     * right on the conversation or the right to send such a message; `VALIDATION` codes (path
     * `messageId`) `inbox_not_failed` when it is no failed outbound message, `inbox_send_limit` when
     * the channel sent all it may today (each retry counts), `member_required`.
     */
    retry: procedure({ ...member, effect: 'change' })
      .input(z.object({ messageId: z.string() }))
      .output(z.object({ state: z.string() })),
    /**
     * Queues an AI draft for its channel (TINB3S08). An edited `text` replaces the draft and makes
     * the caller its author; an unedited draft stays the AI's, approved by the caller; the same
     * `text` is no edit. Does not pause the AI. `NOT_FOUND` (message or conversation not readable),
     * `FORBIDDEN` (no update right on the conversation; with an edited `text`, no right to send it as
     * a message of the caller's, TINB4S08e), `CONFLICT` (the draft changed meanwhile), `VALIDATION` codes
     * `inbox_not_draft`, `inbox_send_limit` (path `messageId`), `required`, `too_long` (path
     * `text`).
     */
    approveDraft: procedure({ ...aiMember, effect: 'change' })
      .input(z.object({ messageId: z.string(), text: z.string().optional() }))
      .output(z.object({ messageId: z.string(), state: z.literal('queued') })),
    /** Discards an AI draft (TINB3S08); the errors of `approveDraft` but `CONFLICT`. */
    discardDraft: procedure({ ...aiMember, effect: 'change' })
      .input(z.object({ messageId: z.string() }))
      .output(z.object({})),
  },
  leads: {
    /**
     * The leads the caller may read, newest message first (`last_message_at` desc), at most 50 a
     * page. `channel` keeps leads that used the channel, `assignee` those of a user (`null`:
     * nobody's). With `unreadOnly` the page is read from the leads' inbox state (unread first by
     * time), and leads the caller cannot read are left out, so a page may be short while
     * `nextCursor` is set. `VALIDATION` `invalid_cursor` for a cursor of another query.
     */
    list: procedure({ ...member, effect: 'read' })
      .input(
        z.object({
          filter: z
            .object({
              channel: inboxChannelKindSchema.optional(),
              assignee: z.string().nullable().optional(),
              unreadOnly: z.boolean().optional(),
            })
            .optional(),
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(INBOX_LEADS_LIMIT_MAX).optional(),
        }),
      )
      .output(z.object({ items: z.array(inboxLeadItemSchema), nextCursor: z.string().nullable() })),
    /**
     * One lead's messages across its conversations, newest first (`sent_at`, then id), at most
     * 100 a page. `NOT_FOUND` when the lead is not readable; conversations the caller cannot read
     * are left out without a sign. The cursor belongs to the set of conversations it was made
     * for: a new conversation of the lead makes it `invalid_cursor`, and the list starts again.
     */
    timeline: procedure({ ...member, effect: 'read' })
      .input(
        z.object({
          leadId: z.string(),
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(INBOX_TIMELINE_LIMIT_MAX).optional(),
        }),
      )
      .output(
        z.object({ items: z.array(inboxMessageItemSchema), nextCursor: z.string().nullable() }),
      ),
    /** Marks the lead read for everyone (unread is per lead); `NOT_FOUND` when not readable. */
    markRead: procedure({ ...member, effect: 'change' })
      .input(z.object({ leadId: z.string() }))
      .output(z.object({})),
    settings: {
      /**
       * What qualifies a lead (TINB4S08, QINB.64), every key filled with its default, and the
       * `version` a `set` names (0 before anything was stored). A stored value that no longer parses
       * answers the defaults and its `issues`.
       */
      get: procedure({ ...leadsAdmin, effect: 'read' }).output(
        z.object({
          settings: jsonObjectSchema,
          version: z.number().int(),
          issues: z.array(inboxAiSettingsIssueSchema),
        }),
      ),
      /**
       * Replaces the qualification settings at `expectedVersion` (`CONFLICT` when stale); keys left
       * out take their defaults. `VALIDATION` with one issue per problem, its path under `settings`
       * (`settings.serviceArea.postalCodes`), `too_large` (path `settings`) above 16,384 bytes. The
       * version is the inbox settings row's, which every bind and `inbox.ai.settings.set` also move.
       */
      set: procedure({ ...leadsAdmin, effect: 'change' })
        .input(z.object({ expectedVersion: z.number().int(), settings: jsonObjectSchema }))
        .output(z.object({ settings: jsonObjectSchema, version: z.number().int() })),
    },
    assessment: {
      /**
       * The last assessment of a lead (TINB4S08): `values` by assessment key (`score`, `qualified`,
       * `reasons`, `missing`, the facts), read from the lead record as the caller sees it: a field
       * hidden from them, and one without a value, is absent; empty without a lead binding.
       * `unconfirmed` names the keys of `values` whose fact comes from an email whose sender is not
       * confirmed: nobody proven, and no member, has said it since. Null is "not told": the caller may
       * read no message of the inbox, or their text is hidden (as `senderProven` of a message).
       * `assessedAt` is the exact time of the last assessment (`values.assessedAt` can be up to an
       * hour older), null when there is none or its field is hidden. `state` is `pending` from when
       * the job took the request up until the assessment is on the record. `NOT_FOUND` when the lead
       * is not readable.
       */
      get: procedure({ ...leadsMember, effect: 'read' })
        .input(z.object({ leadId: z.string() }))
        .output(
          z.object({
            leadId: z.string(),
            values: z.record(z.string(), fieldValueSchema),
            unconfirmed: z.array(z.string()).nullable(),
            assessedAt: z.string().nullable(),
            state: z.enum(['idle', 'pending']),
          }),
        ),
    },
    /**
     * Queues an assessment of the lead (TINB4S08), which runs at most once a minute per lead.
     * `NOT_FOUND` (not readable), `FORBIDDEN` (no update right on the lead), `VALIDATION` codes
     * `inbox_leads_not_bound` (path `inbox`), `inbox_assess_limit` (path `leadId`; 10 per lead and
     * UTC day). A tenant whose AI tokens of the month reached its quota `ai.tokens_month` gets
     * `QUOTA_EXCEEDED` (when limits are enforced).
     */
    assessNow: procedure({ ...leadsMember, effect: 'spend', quota: 'ai.tokens_month' })
      .input(z.object({ leadId: z.string() }))
      .output(z.object({ queued: z.literal(true) })),
    suggestions: {
      /**
       * The open suggestions that two leads are one person (TINB4S08), newest first, at most 50 a
       * page. Only those whose two leads the caller may read; the others are left out without a sign:
       * `nextCursor` is set when another one the caller may read follows, or after 1,000 rows read,
       * where a page may be short. `VALIDATION` `invalid_cursor` for a cursor
       * of another list.
       */
      list: procedure({ ...member, effect: 'read' })
        .input(
          z.object({
            state: z.literal('open').optional(),
            cursor: z.string().optional(),
            limit: z.number().int().min(1).max(INBOX_LEADS_LIMIT_MAX).optional(),
          }),
        )
        .output(
          z.object({
            items: z.array(inboxLeadSuggestionSchema),
            nextCursor: z.string().nullable(),
          }),
        ),
      /**
       * Merges the two leads of a suggestion into `keepId`, one of them (TINB4S08): the merge runs as
       * a job, and nothing of either lead is lost. The caller says that the two are one person, so the
       * AI may use what both wrote. A dismissed suggestion can still be accepted. `NOT_FOUND` (no such
       * suggestion, or a lead of it is not readable), `FORBIDDEN` (no update right on one of them,
       * on a conversation of the one that is merged, or on a field the merge has to write; a
       * conversation of the kept one, or the text of messages, they may not read),
       * `VALIDATION` codes `inbox_leads_keep` (path `keepId`), `inbox_leads_strangers` (path
       * `strangersConfirmed`: `betweenStrangers`, and not confirmed), `inbox_leads_changed` (path
       * `peopleKey`: the key is not that of the people on the two leads now, or a pair between
       * strangers is confirmed without one), `inbox_leads_merged`, `inbox_leads_merging` (path `id`),
       * `inbox_leads_not_bound` (path `inbox`). The issues `inbox_leads_strangers` and
       * `inbox_leads_changed` carry the current `peopleKey`.
       */
      accept: procedure({ ...member, effect: 'change' })
        .input(
          z.object({
            id: z.string(),
            keepId: z.string(),
            strangersConfirmed: z.boolean().optional(),
            /** The `peopleKey` of the suggestion the member decided on. */
            peopleKey: z.string().optional(),
          }),
        )
        .output(z.object({ id: z.string(), state: z.literal('merging') })),
      /**
       * Dismisses a suggestion (TINB4S08): the pair is never merged without a member from then on.
       * `NOT_FOUND` as `accept`, `FORBIDDEN` without the update right on both leads; `VALIDATION` `inbox_leads_merged`, `inbox_leads_merging` (path `id`).
       */
      dismiss: procedure({ ...member, effect: 'change' })
        .input(z.object({ id: z.string() }))
        .output(z.object({ id: z.string(), state: z.literal('dismissed') })),
    },
    /**
     * Merges `mergeId` into `keepId` (TINB4S08), also a pair nobody suggested; answers the suggestion
     * that records it. The rights and codes of `accept` (`inbox_leads_merged` and
     * `inbox_leads_merging` at `mergeId` or `keepId`), and `inbox_leads_same` (path `mergeId`) for
     * one lead twice. Two known people nothing proven links are strangers here too: the `peopleKey` of a
     * pair without an open suggestion is in the refusal `inbox_leads_strangers`.
     */
    merge: procedure({ ...member, effect: 'change' })
      .input(
        z.object({
          keepId: z.string(),
          mergeId: z.string(),
          strangersConfirmed: z.boolean().optional(),
          peopleKey: z.string().optional(),
        }),
      )
      .output(z.object({ suggestionId: z.string(), state: z.literal('merging') })),
  },
  whatsapp: {
    templates: {
      /**
       * The mirrored templates of a WhatsApp channel (`tenant.inbox_wa_templates`), by name and
       * language. `NOT_FOUND` for an id that is no WhatsApp channel of this workspace.
       */
      list: procedure({ ...whatsappAdmin, effect: 'read' })
        .input(z.object({ channelId: z.string() }))
        .output(z.object({ items: z.array(inboxWaTemplateSchema) })),
      /**
       * Queues the channel's template sync (the job `inbox.whatsapp.templates.sync`). At most 10
       * an hour per channel: then `VALIDATION` `rate_limited`. `NOT_FOUND` as `list`.
       */
      sync: procedure({ ...whatsappAdmin, effect: 'change' })
        .input(z.object({ channelId: z.string() }))
        .output(z.object({ queued: z.literal(true) })),
    },
  },
  widget: {
    /**
     * Gives a widget channel a new signing secret and revokes every session of it; the public key
     * stays. `CONFLICT` at another `expectedVersion`, `NOT_FOUND` for an id that is no widget
     * channel of this workspace. Answers the channel (never the secret).
     */
    rotateKey: procedure({
      feature: 'inbox.widget',
      scope: 'tenant',
      grant: 'customize',
      effect: 'change',
    })
      .input(idVersion)
      .output(inboxChannelSchema),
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
