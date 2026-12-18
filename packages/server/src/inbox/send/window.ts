// The messaging window of Meta's channels (docs/design/part-36.md D11; autobuild/SPEC.md QINB.25,
// QINB.26; KPI KINB5): no free text reaches a customer outside the window the provider allows.
// `messagingWindow` is ported from the owner's repository (`packages/pipeline/src/send/window.ts`,
// see THIRD_PARTY.md) over the channel contract's `capabilities.messagingWindow`. The rules on
// top of it are the spec's, and they are checked twice: by `inbox.messages.send` before
// `queueOutbound` (`assertReplyWindow`) and by the send job `inbox.send` before each part
// (`partWindow`), with the thread's `last_inbound_at` read again each time.
//   - WhatsApp: free text only within 24 hours of the customer's last message; after that only
//     an approved template (`template_only`).
//   - Messenger: within 24 hours anything; from 24 hours to 7 days only a member's message, sent
//     with the `HUMAN_AGENT` tag (`SendParts.sentByHuman`, `standardWindowOpen` false); a message
//     of the AI or the system is refused; after 7 days everything is refused.
//   - Instagram: nothing outside the 24 hours. The channel contract gives Instagram 168
//     human-agent hours as Messenger; the spec's rule wins (docs/DECISIONS.md, TINB2S07).
//   - Email, the website chat and the test channel have no window.
// The source's automatic fallback (a free text silently replaced by a template) is not ported:
// a refused message is refused with the catalog's hint (docs/DECISIONS.md, TINB2S07).
import { type TenantDb, ValidationError } from '@erp/db';
import {
  CHANNEL_CAPABILITIES,
  type ChannelCapabilities,
  type ChannelKind,
  type MessagingWindowState,
} from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import type { SendAuthor } from './prepare.ts';

const HOUR_MS = 3_600_000;

/** The code of a message refused or failed because the window is closed. */
export const WINDOW_CLOSED = 'inbox_window_closed';

/**
 * The kinds whose policy names a human-agent window the spec does not allow: their messages are
 * refused outside the standard window (QINB.26: Instagram).
 */
const NO_HUMAN_AGENT_WINDOW: ReadonlySet<ChannelKind> = new Set<ChannelKind>(['instagram']);

/**
 * Whether a free-form message may be sent now, from the channel's window policy and the time
 * the customer last wrote. A person's reply (`sentByHuman`) gets the extended human-agent
 * window where the platform has one (Messenger and Instagram: seven days with the tag).
 */
export function messagingWindow(
  capabilities: Pick<ChannelCapabilities, 'messagingWindow'>,
  lastInboundAt: Date | null,
  now: Date,
  sentByHuman = false,
): MessagingWindowState {
  const policy = capabilities.messagingWindow;
  if (policy.type === 'none') return { open: true, closesAt: null };
  if (lastInboundAt === null) return { open: false, closesAt: null };
  const hours =
    sentByHuman && policy.outside === 'human_agent_tag' && policy.humanAgentHours !== null
      ? policy.humanAgentHours
      : policy.hours;
  const closesAt = new Date(lastInboundAt.getTime() + hours * HOUR_MS);
  return { open: now.getTime() < closesAt.getTime(), closesAt: closesAt.toISOString() };
}

/** What a message is, as the window sees it: free text, or an approved template. */
export type WindowMessageKind = 'text' | 'template';

export type WindowVerdict =
  | {
      readonly ok: true;
      /** The window the part is sent in (`SendParts.window`). */
      readonly window: MessagingWindowState;
      /** Whether the standard window is open (`SendParts.standardWindowOpen`). */
      readonly standardWindowOpen: boolean;
    }
  | { readonly ok: false; readonly code: typeof WINDOW_CLOSED };

/**
 * The spec's rule for one message of `author` on a channel of `kind` (see the head of this file).
 * `capabilities` default to the contract's baseline of the kind.
 */
export function windowVerdict(input: {
  kind: ChannelKind;
  capabilities?: Pick<ChannelCapabilities, 'messagingWindow'>;
  lastInboundAt: Date | null;
  now: Date;
  author: SendAuthor;
  message: WindowMessageKind;
}): WindowVerdict {
  const capabilities = input.capabilities ?? CHANNEL_CAPABILITIES[input.kind];
  const policy = capabilities.messagingWindow;
  const standard = messagingWindow(capabilities, input.lastInboundAt, input.now, false);
  if (policy.type === 'none' || standard.open) {
    return { ok: true, window: standard, standardWindowOpen: true };
  }
  // Closed: a template where the channel takes templates only.
  if (policy.outside === 'template_only' && input.message === 'template') {
    return { ok: true, window: standard, standardWindowOpen: false };
  }
  // A member's free text within the human-agent window, with the tag.
  if (
    policy.outside === 'human_agent_tag' &&
    !NO_HUMAN_AGENT_WINDOW.has(input.kind) &&
    input.author === 'member' &&
    input.message === 'text'
  ) {
    const extended = messagingWindow(capabilities, input.lastInboundAt, input.now, true);
    if (extended.open) return { ok: true, window: extended, standardWindowOpen: false };
  }
  return { ok: false, code: WINDOW_CLOSED };
}

/** The catalog's hint for a closed window on a channel of `kind`. */
export function windowClosedHint(kind: ChannelKind): string {
  const policy = CHANNEL_CAPABILITIES[kind].messagingWindow;
  return policy.type === 'rolling' && policy.outside === 'template_only'
    ? inboxText('error.inbox_window_closed')
    : inboxText('error.inbox_window_closed_chat');
}

/** Whether a channel of `kind` has a messaging window at all. */
export function hasWindow(
  kind: ChannelKind,
  capabilities: Pick<ChannelCapabilities, 'messagingWindow'> = CHANNEL_CAPABILITIES[kind],
): boolean {
  return capabilities.messagingWindow.type !== 'none';
}

/** The conversation's channel kind and the time the customer last wrote, read now. */
export async function readWindowThread(
  db: TenantDb,
  conversationId: string,
): Promise<{ kind: ChannelKind; lastInboundAt: Date | null } | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ kind: ChannelKind; last_inbound_at: Date | null }>(
      `select c.kind, t.last_inbound_at
         from tenant.inbox_threads t
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  if (!row) return null;
  return {
    kind: row.kind,
    lastInboundAt: row.last_inbound_at ? new Date(row.last_inbound_at) : null,
  };
}

/**
 * The procedure's check, before `queueOutbound`: throws `ValidationError` `inbox_window_closed`
 * (path `text`, or `template` for a template) with the catalog's hint when the conversation's
 * window does not allow the message now. A conversation that does not exist passes here: the
 * queue answers it (`NOT_FOUND`).
 */
export async function assertReplyWindow(
  db: TenantDb,
  conversationId: string,
  author: SendAuthor,
  message: WindowMessageKind,
  now: Date = new Date(),
): Promise<void> {
  const thread = await readWindowThread(db, conversationId);
  if (!thread || !hasWindow(thread.kind)) return;
  const verdict = windowVerdict({
    kind: thread.kind,
    lastInboundAt: thread.lastInboundAt,
    now,
    author,
    message,
  });
  if (verdict.ok) return;
  throw new ValidationError([
    { path: message, code: WINDOW_CLOSED, message: windowClosedHint(thread.kind) },
  ]);
}

/**
 * The job's check before one part: the thread's `last_inbound_at` read again, so a window that
 * closed while earlier parts went out refuses this one. A channel without a window reads nothing.
 */
export async function partWindow(
  db: TenantDb,
  input: {
    conversationId: string;
    kind: ChannelKind;
    capabilities: Pick<ChannelCapabilities, 'messagingWindow'>;
    author: SendAuthor;
    message: WindowMessageKind;
  },
  now: () => Date = () => new Date(),
): Promise<WindowVerdict> {
  if (!hasWindow(input.kind, input.capabilities)) {
    return { ok: true, window: { open: true, closesAt: null }, standardWindowOpen: true };
  }
  const [row] = await db.read((tx) =>
    tx.query<{ last_inbound_at: Date | null }>(
      `select last_inbound_at from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, input.conversationId],
    ),
  );
  return windowVerdict({
    kind: input.kind,
    capabilities: input.capabilities,
    lastInboundAt: row?.last_inbound_at ? new Date(row.last_inbound_at) : null,
    now: now(),
    author: input.author,
    message: input.message,
  });
}
