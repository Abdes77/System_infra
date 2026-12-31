// A message record of the lead's timeline as an AI turn sees it (`TurnHistoryItem`): shared by the
// reply (`reply/generate.ts`, where it was written: TINB3S06) and the fact extraction of the lead
// assessment (`../leads/fields.ts`, TINB4S06), so both read the same conversation.
import type { InboxBindings } from '../binding.ts';
import type { ChannelKind } from '../channels/contract.ts';
import type { MessageItem } from '../leads.ts';
import { TURN_AUTHORS, type TurnAuthor, type TurnHistoryItem } from './contract.ts';

/** The delivery states of an outbound message a turn is shown (no draft, skipped or failed). */
const KEPT_OUT_STATES: ReadonlySet<string> = new Set([
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
]);

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/**
 * One message of the timeline: its body, side, author, time and platform, nothing else. Null when
 * it cannot be shown or never went out. `fallback`: the platform when the message's channel is gone.
 */
export function historyItem(
  b: InboxBindings,
  entry: Pick<MessageItem, 'row' | 'channel' | 'deliveryState'>,
  fallback: ChannelKind,
): TurnHistoryItem | null {
  const f = b.inbox_message.fields;
  const { row } = entry;
  const direction = row.values[f.direction];
  if (direction !== 'in' && direction !== 'out') return null;
  if (direction === 'out' && !KEPT_OUT_STATES.has(entry.deliveryState?.state ?? '')) return null;
  const authorValue = row.values[f.author];
  const author: TurnAuthor = (TURN_AUTHORS as readonly unknown[]).includes(authorValue)
    ? (authorValue as TurnAuthor)
    : direction === 'in'
      ? 'customer'
      : 'system';
  const at = str(row.values[f.sent_at]) ?? row.createdAt;
  return {
    direction,
    author,
    channel: entry.channel ?? fallback,
    at: new Date(at).toISOString(),
    text: str(row.values[f.body]) ?? '',
  };
}
