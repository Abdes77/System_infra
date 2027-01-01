// `inbox`: the unified inbox (docs/design/part-36.md sections 5 and 13; autobuild/SPEC.md QINB.13,
// QINB.15 and QINB.94). The administrator procedures (TINBS11): the request path has checked the
// procedure's feature key (`inbox.core`, or `inbox.test` for `inbox.test.receive`) and the grant
// `customize` before a handler runs. The member procedures (TINBS17: `inbox.conversations.*`,
// `inbox.messages.*`, `inbox.leads.*`) have no grant: they read and write records only through the
// caller's `ctx.store`, whose rights decide (`NOT_FOUND`, `FORBIDDEN`), and return operational
// state only for the ids that store returned (`../inbox/leads.ts`). A channel kind has its own key (`inbox.email`,
// `inbox.test`), which the handler asks for: without it the answer is `VALIDATION`
// `feature_off`. Channel rows and their routes go through `../inbox/channels/store.ts`; a test
// of a mailbox and its proof (`inbox.channels.verify`) talk to the mail servers with no
// transaction open. No answer holds a secret or a verification token.
//
// TINB2S10: the kinds `whatsapp`, `messenger`, `instagram` (a connection of the caller's tenant,
// the account proven with its token before any route is claimed: `../inbox/channels/store.ts`)
// and `widget` (its key and secret made by the server); `inbox.whatsapp.templates.list` and
// `.sync` (feature `inbox.whatsapp`) and `inbox.widget.rotateKey` (feature `inbox.widget`), each
// with the grant `customize` and `NOT_FOUND` for an id that is no channel of that kind of the
// caller's tenant.
//
// TINB3S08 (QINB.49, QINB.50): the AI's settings (`inbox.ai.settings.*`, grant `customize`), a
// channel's `aiMode` (the tenant needs `inbox.ai.reply`, else `VALIDATION` `feature_off`), and the
// member procedures `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`,
// `.discardDraft` of `../inbox/ai/drafts.ts`, which decide read and update with the caller's own
// store and policy before anything is written.
//
// TINB4S08 (QINB.69): the lead binding (`inbox.settings.bindLeads`) and the qualification settings
// (`inbox.leads.settings.*`), grant `customize`, and the member procedures of
// `../inbox/leads/api.ts`: a lead's assessment, a new one on request, the merge suggestions and a
// merge by hand, which decide read and update of every lead concerned before anything is written.
//
// TUI17S01 (QU17.1): `inbox.conversations.replyOptions` of `../inbox/reply-options.ts`, a read.
import { commitChange, ValidationError, type ValidationIssue } from '@erp/db';
import { newId } from '@erp/db/id';
import { tenantOrigin } from '../domain.ts';
import {
  approveDraft,
  discardDraft,
  InboxAiConflictError,
  releaseConversation,
  takeOver,
} from '../inbox/ai/drafts.ts';
import { parseAiSettings, readAiSettings } from '../inbox/ai/settings.ts';
import {
  bindInbox,
  type InboxBindings,
  publishedSchema,
  readBinding,
  resolveBinding,
} from '../inbox/binding.ts';
import type { NormalizedInbound } from '../inbox/channels/contract.ts';
import {
  ChannelConflictError,
  ChannelNotFoundError,
  type ChannelRow,
  channelSummary,
  createChannel,
  isMetaChannelKind,
  kindFeature,
  listChannels,
  listChannelTemplates,
  MAX_CHANNEL_TESTS_PER_HOUR,
  type ManagedKind,
  queueTemplatesSync,
  readChannel,
  readWhatsAppChannel,
  recentChannelTestCount,
  recordChannelTest,
  removeChannel,
  tryChannel,
  tryMetaChannel,
  updateChannel,
  verifyChannel,
} from '../inbox/channels/store.ts';
import {
  acceptSuggestion,
  assessNow,
  dismissSuggestion,
  leadAssessment,
  listSuggestions,
  mergeByMember,
} from '../inbox/leads/api.ts';
import { bindLeads } from '../inbox/leads/binding.ts';
import { parseLeadSettings, readLeadSettings } from '../inbox/leads/settings.ts';
import {
  boundInbox,
  conversationItems,
  conversationMessages,
  leadTimeline,
  listLeads,
  markLeadRead,
  messageItemOf,
  readableConversation,
  replyConversation,
  retryMessage,
} from '../inbox/leads.ts';
import { queueOutbound } from '../inbox/outbound.ts';
import { InboxBindingError } from '../inbox/records.ts';
import { replyOptions } from '../inbox/reply-options.ts';
import { assertReplyWindow } from '../inbox/send/window.ts';
import { stageInbound } from '../inbox/stage.ts';
import { rotateWidgetKey } from '../inbox/widget/connection.ts';
import { takeHourlySlot } from '../limits/hourly-slots.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { mapped as storeMapped } from './records.ts';

// The pages check the same (`apps/client/src/views/settings/inbox-setup/routes.ts`).
registerShellEntries(
  {
    key: 'channels',
    place: 'settings',
    labelKey: 'channels:menu.channels',
    icon: 'messages-square',
    opens: { route: '/settings/channels' },
    feature: 'inbox.core',
    right: 'customize',
    order: 92,
  },
  {
    key: 'ai-replies',
    place: 'settings',
    labelKey: 'channels:menu.ai',
    icon: 'bot',
    opens: { route: '/settings/ai-replies' },
    feature: 'inbox.ai.reply',
    right: 'customize',
    order: 94,
  },
);

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract's error for a refusal of the store; anything else is thrown as it is. */
function mapped(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof ValidationError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
  }
  if (error instanceof InboxBindingError) {
    return raise.VALIDATION?.({ data: { issues: [{ path: 'inbox', code: error.code }] } }) ?? error;
  }
  if (error instanceof ChannelConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  if (error instanceof ChannelNotFoundError) return raise.NOT_FOUND?.() ?? error;
  if (error instanceof InboxAiConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  return error;
}

/** Runs a store call and answers its refusals with the contract's errors. */
async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapped(errors, error);
  }
}

/** Refuses a kind whose own feature key the tenant lacks (or a kind nobody manages yet). */
function requireKind(t: TenantContext, kind: string): void {
  const feature = kindFeature(kind);
  if (feature === null) throw new ValidationError([{ path: 'kind', code: 'unknown_kind' }]);
  if (!t.features.includes(feature)) {
    throw new ValidationError([{ path: 'kind', code: 'feature_off' }]);
  }
}

/** The tenant's channel with the id whose kind the tenant may manage; NOT_FOUND otherwise. */
async function managedChannel(t: TenantContext, id: string): Promise<ChannelRow> {
  const row = await readChannel(t.db, id);
  if (row === null) throw new ChannelNotFoundError();
  requireKind(t, row.kind);
  return row;
}

/**
 * Runs a member procedure: the store's refusals become `NOT_FOUND`, `FORBIDDEN`, `CONFLICT` and
 * `VALIDATION` as in `records.*`, an unbound or stale inbox `VALIDATION` with path `inbox`.
 */
export function asMember<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  return storeMapped(errors as Record<string, unknown>, async () => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof InboxBindingError || error instanceof InboxAiConflictError) {
        throw mapped(errors, error);
      }
      throw error;
    }
  });
}

/** A conversation's field update through the caller's store, answered with its thread. */
async function updateConversation(
  t: TenantContext,
  input: { id: string; expectedVersion: number },
  field: 'status' | 'assignee',
  value: string | null,
) {
  const b = await boundInbox(t.db);
  const typeId = b.inbox_conversation.typeId;
  // A conversation the caller cannot read is NOT_FOUND before any write is tried.
  const current = await readableConversation(t.store, b, input.id);
  const row = await t.store.update(typeId, current.id, {
    expectedVersion: input.expectedVersion,
    values: { [b.inbox_conversation.fields[field]]: value },
  });
  const [item] = await conversationItems(t.db, b, [row]);
  return item as NonNullable<typeof item>;
}

const toBindings = (
  b: InboxBindings,
): Record<string, { typeId: string; fields: Record<string, string> }> =>
  Object.fromEntries(
    Object.entries(b).map(([key, value]) => [
      key,
      { typeId: value.typeId, fields: { ...(value.fields as Record<string, string>) } },
    ]),
  );

// ---------- the AI's and the leads' settings (TINB3S08, TINB4S08) ----------

type SettingsValue = Record<string, unknown>;

/** The settings of one column of `tenant.inbox_settings`. */
interface SettingsPart {
  column: 'ai' | 'leads';
  /** The audit action and the event's topic. */
  action: string;
  parse(value: unknown): SettingsValue;
  read(db: TenantContext['db']): Promise<{ settings: SettingsValue; issues: ValidationIssue[] }>;
}
const AI_SETTINGS: SettingsPart = {
  column: 'ai',
  action: 'inbox.ai.settings.set',
  parse: (value) => parseAiSettings(value) as SettingsValue,
  read: (db) => readAiSettings(db) as ReturnType<SettingsPart['read']>,
};
const LEAD_SETTINGS: SettingsPart = {
  column: 'leads',
  action: 'inbox.leads.settings.set',
  parse: (value) => parseLeadSettings(value) as SettingsValue,
  read: (db) => readLeadSettings(db) as ReturnType<SettingsPart['read']>,
};

/**
 * The version of the tenant's inbox settings row (`tenant.inbox_settings.version`, which a bind
 * moves too); 0 when the tenant has no row yet.
 */
async function settingsVersion(t: TenantContext): Promise<number> {
  const [row] = await t.db.read((tx) =>
    tx.query<{ version: number }>(
      'select version from tenant.inbox_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  return row === undefined ? 0 : Number(row.version);
}

/** The stored settings with their version and issues, as `get` answers them. */
async function getSettings(t: TenantContext, part: SettingsPart) {
  // The version first: a set between the two reads makes this version stale (CONFLICT),
  // so an answer never pairs older settings with a newer version.
  const version = await settingsVersion(t);
  const state = await part.read(t.db);
  return {
    settings: state.settings as Record<string, never>,
    version,
    issues: state.issues.map((i) => ({
      path: i.path,
      code: i.code,
      ...(i.message !== undefined ? { message: i.message } : {}),
    })),
  };
}

/** The issues of a settings parser, their paths under the input's `settings`. */
const underSettings = (issues: readonly ValidationIssue[]): ValidationIssue[] =>
  issues.map((i) => ({ ...i, path: i.path === '' ? 'settings' : `settings.${i.path}` }));

/**
 * Stores the settings of `part` at `expectedVersion` in one `commitChange`: the row is locked, a
 * stale version is `InboxAiConflictError`. The audit row and the event name the sections that
 * changed and the version, never a value.
 */
async function setSettings(
  t: TenantContext,
  part: SettingsPart,
  input: { expectedVersion: number; settings: SettingsValue },
) {
  let settings: SettingsValue;
  try {
    settings = part.parse(input.settings);
  } catch (error) {
    if (error instanceof ValidationError) throw new ValidationError(underSettings(error.issues));
    throw error;
  }
  const before = (await part.read(t.db)).settings;
  const sections = Object.keys(settings)
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(settings[key]))
    .sort();
  const { column, action } = part;
  return commitChange(t.db, {
    actor: t.actor,
    action,
    object: { kind: 'inbox_settings', id: t.db.tenantId },
    authorize: async () => {},
    validate: async (tx) => {
      const [row] = await tx.query<{ version: number }>(
        'select version from tenant.inbox_settings where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      if ((row === undefined ? 0 : Number(row.version)) !== input.expectedVersion) {
        throw new InboxAiConflictError('version');
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<{ version: number }>(
        `insert into tenant.inbox_settings (tenant_id, ${column}, updated_by)
         values ($1::uuid, $2::jsonb, $3::uuid)
         on conflict (tenant_id) do update
           set ${column} = excluded.${column},
               version = tenant.inbox_settings.version + 1,
               updated_at = now(),
               updated_by = excluded.updated_by
         returning version`,
        [tx.tenantId, JSON.stringify(settings), t.actor.userId],
      );
      return { settings: settings as Record<string, never>, version: Number(row?.version) };
    },
    audit: (r) => ({ sections, version: r.version }),
    events: (r) => [{ topic: action, payload: { sections, version: r.version } }],
  });
}

/** The longest text and sender id `inbox.test.receive` takes (the test webhook's own limits). */
const MAX_RECEIVE_TEXT = 20_000;
const MAX_RECEIVE_FROM = 200;

export const inbox = {
  ai: {
    settings: {
      get: impl.inbox.ai.settings.get.handler(({ context }) =>
        getSettings(tenantContext(context), AI_SETTINGS),
      ),

      set: impl.inbox.ai.settings.set.handler(({ context, input, errors }) =>
        guarded(errors, () => setSettings(tenantContext(context), AI_SETTINGS, input)),
      ),
    },
  },

  settings: {
    get: impl.inbox.settings.get.handler(async ({ context }) => {
      const t = tenantContext(context);
      const schema = await publishedSchema(t.db.tenantId);
      const state = await readBinding(t.db, schema);
      const issues = state.stored === null ? resolveBinding(schema).issues : state.issues;
      return {
        bound: state.bindings !== null,
        bindings: state.stored === null ? null : toBindings(state.stored),
        issues: issues.map((i) => ({ code: i.code, key: i.key })),
        // The registered platform address, never the request's host (TUI18S07).
        origin: await tenantOrigin(t.db.tenantId),
      };
    }),

    bind: impl.inbox.settings.bind.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const bindings = await bindInbox(t.db, t.actor, await publishedSchema(t.db.tenantId));
        return { bindings: toBindings(bindings) };
      });
    }),

    bindLeads: impl.inbox.settings.bindLeads.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const { typeId, fields, statusFieldId, values } = await bindLeads(
          t.db,
          t.actor,
          await publishedSchema(t.db.tenantId),
          input.map,
        );
        return { leadBinding: { typeId, fields: { ...fields }, statusFieldId, values } };
      });
    }),
  },

  channels: {
    list: impl.inbox.channels.list.handler(async ({ context }) => {
      const t = tenantContext(context);
      return { items: await listChannels(t.db) };
    }),

    create: impl.inbox.channels.create.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        requireKind(t, input.kind);
        return createChannel(
          t.db,
          t.actor,
          {
            kind: input.kind as ManagedKind,
            name: input.name,
            externalId: input.externalId,
            connectionId: input.connectionId,
            settings: input.settings,
            secrets: input.secrets,
          },
          { features: t.features },
        );
      });
    }),

    update: impl.inbox.channels.update.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await managedChannel(t, input.id);
        // The AI's mode is the AI's feature (TINB3S08).
        if (input.aiMode !== undefined && !t.features.includes('inbox.ai.reply')) {
          throw new ValidationError([{ path: 'aiMode', code: 'feature_off' }]);
        }
        return updateChannel(t.db, t.actor, input, { features: t.features });
      });
    }),

    remove: impl.inbox.channels.remove.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await managedChannel(t, input.id);
        await removeChannel(t.db, t.actor, input);
        return {};
      });
    }),

    test: impl.inbox.channels.test.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const row = await managedChannel(t, input.id);
        const recorded = await recentChannelTestCount(t.db, row.id);
        // No await between the count and taking the slot.
        const slot = `${t.db.tenantId}:${row.id}`;
        if (!takeHourlySlot(slot, recorded, MAX_CHANNEL_TESTS_PER_HOUR)) {
          throw new ValidationError([{ path: 'id', code: 'rate_limited' }]);
        }
        // A Meta channel proves its account again through its connection (TINB2S10).
        const outcome = isMetaChannelKind(row.kind)
          ? await tryMetaChannel(t.db, t.actor, row, t.features)
          : await tryChannel(t.db.tenantId, row);
        await recordChannelTest(t.db, t.actor, row.id, outcome);
        return outcome;
      });
    }),

    // The mailbox proof now (TINB2S16): reads the mailbox with no transaction open, or sends a
    // new verification message when no token is valid.
    verify: impl.inbox.channels.verify.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const row = await managedChannel(t, input.id);
        return { state: await verifyChannel(t.db, t.actor, row) };
      });
    }),
  },

  conversations: {
    list: impl.inbox.conversations.list.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => {
        const b = await boundInbox(t.db);
        const page = await t.store.list({ ...input, typeId: b.inbox_conversation.typeId });
        return {
          items: await conversationItems(t.db, b, page.rows),
          nextCursor: page.nextCursor,
        };
      });
    }),

    get: impl.inbox.conversations.get.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => {
        const b = await boundInbox(t.db);
        const row = await readableConversation(t.store, b, input.id);
        const [item] = await conversationItems(t.db, b, [row]);
        return item as NonNullable<typeof item>;
      });
    }),

    replyOptions: impl.inbox.conversations.replyOptions.handler(
      async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return asMember(errors, async () => replyOptions(t, await boundInbox(t.db), input.id));
      },
    ),

    setStatus: impl.inbox.conversations.setStatus.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, () => updateConversation(t, input, 'status', input.status));
    }),

    assign: impl.inbox.conversations.assign.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, () => updateConversation(t, input, 'assignee', input.userId));
    }),

    takeOver: impl.inbox.conversations.takeOver.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => takeOver(t, await boundInbox(t.db), input));
    }),

    release: impl.inbox.conversations.release.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => releaseConversation(t, await boundInbox(t.db), input.id));
    }),
  },

  messages: {
    list: impl.inbox.messages.list.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () =>
        conversationMessages(t.db, t.store, await boundInbox(t.db), input),
      );
    }),

    send: impl.inbox.messages.send.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => {
        const b = await boundInbox(t.db);
        const conversationId = await replyConversation(t.db, t.store, b, input);
        // The messaging window first (QINB.25, QINB.26); the send job checks it again per part.
        await assertReplyWindow(
          t.db,
          conversationId,
          'member',
          input.template === undefined ? 'text' : 'template',
        );
        // The member's own store: their create right on messages decides (FORBIDDEN), checked
        // on the policy before the hold of step 1 is written (TINB3S09).
        const queued = await queueOutbound(
          t.db,
          t.actor,
          {
            conversationId,
            author: 'member',
            ...(input.text === undefined ? {} : { text: input.text }),
            ...(input.template === undefined ? {} : { template: input.template }),
            commandId: input.commandId,
          },
          t.store,
          { policy: t.policy },
        );
        return messageItemOf(t.db, t.store, b, queued.messageId);
      });
    }),

    retry: impl.inbox.messages.retry.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => retryMessage(t, await boundInbox(t.db), input.messageId));
    }),

    approveDraft: impl.inbox.messages.approveDraft.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => approveDraft(t, await boundInbox(t.db), input));
    }),

    discardDraft: impl.inbox.messages.discardDraft.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => {
        await discardDraft(t, await boundInbox(t.db), input.messageId);
        return {};
      });
    }),
  },

  leads: {
    list: impl.inbox.leads.list.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => listLeads(t.db, t.store, await boundInbox(t.db), input));
    }),

    timeline: impl.inbox.leads.timeline.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () =>
        leadTimeline(t.db, t.store, await boundInbox(t.db), input),
      );
    }),

    markRead: impl.inbox.leads.markRead.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => {
        await markLeadRead(t.db, t.actor, t.store, await boundInbox(t.db), input.leadId);
        return {};
      });
    }),

    settings: {
      get: impl.inbox.leads.settings.get.handler(({ context }) =>
        getSettings(tenantContext(context), LEAD_SETTINGS),
      ),

      set: impl.inbox.leads.settings.set.handler(({ context, input, errors }) =>
        guarded(errors, () => setSettings(tenantContext(context), LEAD_SETTINGS, input)),
      ),
    },

    assessment: {
      get: impl.inbox.leads.assessment.get.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return asMember(errors, async () => {
          const found = await leadAssessment(t, await boundInbox(t.db), input.leadId);
          return { ...found, values: found.values as Record<string, never> };
        });
      }),
    },

    assessNow: impl.inbox.leads.assessNow.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => assessNow(t, await boundInbox(t.db), input.leadId));
    }),

    suggestions: {
      list: impl.inbox.leads.suggestions.list.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return asMember(errors, async () => listSuggestions(t, await boundInbox(t.db), input));
      }),

      accept: impl.inbox.leads.suggestions.accept.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return asMember(errors, async () => acceptSuggestion(t, await boundInbox(t.db), input));
      }),

      dismiss: impl.inbox.leads.suggestions.dismiss.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return asMember(errors, async () => dismissSuggestion(t, await boundInbox(t.db), input.id));
      }),
    },

    merge: impl.inbox.leads.merge.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return asMember(errors, async () => mergeByMember(t, await boundInbox(t.db), input));
    }),
  },

  whatsapp: {
    templates: {
      list: impl.inbox.whatsapp.templates.list.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return guarded(errors, async () => {
          const row = await readWhatsAppChannel(t.db, input.channelId);
          if (row === null) throw new ChannelNotFoundError();
          return { items: await listChannelTemplates(t.db, row.id) };
        });
      }),

      sync: impl.inbox.whatsapp.templates.sync.handler(async ({ context, input, errors }) => {
        const t = tenantContext(context);
        return guarded(errors, async () => {
          const row = await readWhatsAppChannel(t.db, input.channelId);
          if (row === null) throw new ChannelNotFoundError();
          await queueTemplatesSync(t.db, t.actor, row.id);
          return { queued: true as const };
        });
      }),
    },
  },

  widget: {
    // A new signing secret and every session revoked (`rotateWidgetKey`, TINB2S09).
    rotateKey: impl.inbox.widget.rotateKey.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const row = await readChannel(t.db, input.id);
        if (row?.kind !== 'widget') throw new ChannelNotFoundError();
        if (row.version !== input.expectedVersion) throw new ChannelConflictError();
        await rotateWidgetKey(t.db, t.actor, row.id, { expectedVersion: input.expectedVersion });
        const rotated = await readChannel(t.db, row.id);
        if (rotated === null) throw new ChannelNotFoundError();
        return channelSummary(rotated);
      });
    }),
  },

  test: {
    receive: impl.inbox.test.receive.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const row = await readChannel(t.db, input.channelId);
        if (row === null) throw new ChannelNotFoundError();
        if (row.kind !== 'test') {
          throw new ValidationError([{ path: 'channelId', code: 'not_test_channel' }]);
        }
        // The ingest that turns the staged message into records runs under `inbox.core`.
        if (!t.features.includes('inbox.core')) {
          throw new ValidationError([{ path: 'channelId', code: 'feature_off' }]);
        }
        if (row.status !== 'active') {
          throw new ValidationError([{ path: 'channelId', code: 'channel_inactive' }]);
        }
        const from = input.from.trim();
        const issues = [
          ...(from.length === 0 || from.length > MAX_RECEIVE_FROM
            ? [{ path: 'from', code: 'invalid_from' }]
            : []),
          ...(input.text.trim().length === 0 || input.text.length > MAX_RECEIVE_TEXT
            ? [{ path: 'text', code: 'invalid_text' }]
            : []),
        ];
        if (issues.length > 0) throw new ValidationError(issues);
        const message: NormalizedInbound = {
          channel: 'test',
          externalAccountId: row.externalId,
          externalMessageId: `console-${newId()}`,
          externalThreadId: null,
          sender: { externalId: from, displayName: null, phone: null, email: null },
          sentAt: new Date().toISOString(),
          kind: 'text',
          text: input.text,
          attachments: [],
          location: null,
          interactiveReply: null,
          reaction: null,
          replyToExternalMessageId: null,
          email: null,
          metadata: {},
        };
        const staged = await stageInbound(t.db, { id: row.id, kind: 'test' }, message, {
          requestId: t.actor.requestId,
        });
        return { messageId: staged.messageId };
      });
    }),
  },
};
