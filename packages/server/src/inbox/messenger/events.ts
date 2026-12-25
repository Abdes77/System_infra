// The account-level events of Messenger and Instagram as channel signals (docs/design/part-36.md
// D7; QINB.27; TINB2S05). Ported from the owner's repository (the `policy_enforcement` case of
// `packages/channels/messenger-instagram/src/webhook.ts`'s `readEvent`, see THIRD_PARTY.md). Only
// the mapping is here: what the inbox does with the signal (marking the connection blocked, and
// clearing it again on `unblock`) is TINB2S06's work; the source's event handler
// (`server/events.ts`), which wrote to its own connection store, is not ported.
//
// The event names the Page or the Instagram account (the entry's id), so the signal carries that
// account id. A `provider_event` holds classifications only, never a customer's content or a
// credential.
import { z } from 'zod';
import type { ChannelSignal } from '../channels/contract.ts';
import { compact } from '../whatsapp/events.ts';

/** The channels of the Messenger Platform. */
export type MetaMessagingChannel = 'messenger' | 'instagram';

const PolicyEnforcement = z
  .object({ action: z.string().min(1), reason: z.string().optional() })
  .passthrough();

/** The most characters of the action and of the reason Meta gives. */
const MAX_ACTION = 50;
const MAX_REASON = 500;

/**
 * The signal of a `messaging_policy_enforcement` event (`warning`, `block`, `unblock`; read
 * 2026-11-12 by the source) on `accountId`: a `provider_event` `policy_enforcement` with the
 * action and Meta's reason. Null for a value that cannot be read.
 */
export function policyEnforcementSignal(
  channel: MetaMessagingChannel,
  accountId: string,
  value: unknown,
  occurredAt: string,
): ChannelSignal | null {
  const parsed = PolicyEnforcement.safeParse(value);
  if (!parsed.success) return null;
  return {
    type: 'provider_event',
    channel,
    externalAccountId: accountId,
    event: 'policy_enforcement',
    data: compact({
      action: parsed.data.action.slice(0, MAX_ACTION),
      reason: parsed.data.reason?.slice(0, MAX_REASON),
    }),
    occurredAt,
  };
}
