// `views.inbox.*`: the leads of `inbox.leads.list` as a view. The rows, the filter and the hidden
// fields are those of the caller's record store; the state of the inbox is read for the leads it
// returned alone (../../inbox/leads.ts).
import { inboxLeads } from '@erp/module-registry';
import type { InboxBindings } from '../../inbox/binding.ts';
import { mergedStatusOf } from '../../inbox/leads/binding.ts';
import { boundInbox, hidesText, leadStates } from '../../inbox/leads.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { recordView } from '../../module-views/index.ts';
import { impl } from '../base.ts';
import { asMember } from '../inbox.ts';

/** The company's binding, read once for a call: its type, its fields and the join go by one. */
const bindings = new WeakMap<TenantContext, Promise<InboxBindings>>();
function bindingOf(ctx: TenantContext): Promise<InboxBindings> {
  const known = bindings.get(ctx) ?? boundInbox(ctx.db);
  bindings.set(ctx, known);
  return known;
}

/** Which of these leads a finished merge moved into another one, as `inbox.leads.list` has it. */
const mergedAmong = async (
  { db }: TenantContext,
  ids: readonly string[],
): Promise<ReadonlySet<string>> => {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select l.id from unnest($2::uuid[]) as l (id)
        where exists (select 1 from tenant.inbox_merge_suggestions m
                       where m.tenant_id = $1::uuid and m.state = 'merged'
                         and (m.lead_id = l.id or m.other_lead_id = l.id)
                         and m.keep_lead_id <> l.id)`,
      [tx.tenantId, [...ids]],
    ),
  );
  return new Set(rows.map(({ id }) => id));
};

const leads = recordView(inboxLeads, {
  type: async (ctx) => (await bindingOf(ctx)).lead.typeId,
  fields: async (ctx) => {
    const { fields } = (await bindingOf(ctx)).lead;
    return {
      name: fields.name,
      channels: fields.channels,
      lastChannel: fields.last_channel,
      lastMessagePreview: fields.last_message_preview,
      lastMessageAt: fields.last_message_at,
      assignee: fields.assignee,
    };
  },
  // A lead merged into another one is in no list of leads.
  except: async (ctx) => {
    const merged = await mergedStatusOf(ctx.db, (await bindingOf(ctx)).lead.typeId);
    return merged && { ...merged, among: (ids) => mergedAmong(ctx, ids) };
  },
  join: {
    columns: ['unreadCount', 'lastInboundAt'],
    read: async (ctx, rows) => {
      const { typeId } = (await bindingOf(ctx)).lead;
      const ids = rows.map(({ id }) => id);
      const states = await leadStates(ctx.db, typeId, ids);
      // A lead nobody wrote through a channel has no state, and nothing unread.
      const none = { unreadCount: 0, lastInboundAt: null };
      return new Map(ids.map((id) => [id, states.get(id) ?? none]));
    },
    // Where the customer wrote last, the two are the same time. Who does not see the time of the last
    // message gets no list from `inbox.leads.list`, the one procedure that tells the unread count.
    hiddenWith: { unreadCount: 'lastMessageAt', lastInboundAt: 'lastMessageAt' },
    // It is the time of a message: who may read none, or not their text, is not told it.
    hiddenIf: { lastInboundAt: async (ctx) => hidesText(ctx.store, await bindingOf(ctx)) },
  },
});

export const inbox = {
  // An inbox that is not set up is refused in the words of `inbox.leads.list`.
  leads: impl.views.inbox.leads.handler((call) => asMember(call.errors, () => leads(call))),
};
