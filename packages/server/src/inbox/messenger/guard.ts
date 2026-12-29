// When the bot stays quiet on Messenger and Instagram (docs/design/part-36.md D7; QINB.27;
// TINB2S05). Ported from the owner's repository
// (`packages/channels/messenger-instagram/src/server/guard.ts`, see THIRD_PARTY.md) as a pure
// function: the source read the conversation's unhandled inbound messages from its own tables
// inside the turn's transaction; here the caller passes the staged messages' kind and `metadata`
// and the tenant's story-reply setting, and the decision is made without a database. The caller is
// the ingest's last step (`../ingest.ts`), where the metadata is still known; no setting for story
// replies exists yet, so it passes `ignoreStoryReplies: false`. No AI code is here.
import type { ChannelKind } from '../channels/contract.ts';

/** Why the bot leaves the turn alone. */
export type MetaGuardReason = 'another_app_in_control' | 'story_reply_ignored';

/** What the guard reads of one inbound message waiting for an answer. */
export interface MetaGuardMessage {
  /** The message's kind (`NormalizedInbound.kind`). */
  readonly kind: string;
  /** The message's `metadata` as the adapter gave it. */
  readonly metadata: Readonly<Record<string, unknown>> | null;
}

export interface MetaGuardInput {
  readonly channel: ChannelKind;
  /** The inbound messages the conversation has not handled yet. */
  readonly pending: readonly MetaGuardMessage[];
  /** Instagram: story replies and mentions are the team's (the source's setting "ignore"). */
  readonly ignoreStoryReplies: boolean;
}

/** Whether Meta delivered the message on the `standby` channel. */
export function isStandby(message: MetaGuardMessage): boolean {
  return message.metadata !== null && message.metadata.standby === true;
}

/**
 * The reason to keep the bot quiet, or null to let the turn run:
 *
 * - `another_app_in_control`: every message waiting is one Meta delivered on the `standby`
 *   channel, because another app (or Meta's own assistant) controls the conversation and ours may
 *   not send;
 * - `story_reply_ignored`: on Instagram, when story replies are the team's, every message waiting
 *   is a reply to or a mention of a story (or a `standby` one).
 *
 * A message among them that asks for an answer in its own right lets the turn run. Reactions are
 * not considered; nothing waiting, nothing to keep quiet about. Other channels are never held.
 */
export function metaChannelGuard(input: MetaGuardInput): MetaGuardReason | null {
  if (input.channel !== 'instagram' && input.channel !== 'messenger') return null;
  const pending = input.pending.filter((message) => message.kind !== 'reaction');
  if (pending.length === 0) return null;
  if (pending.every(isStandby)) return 'another_app_in_control';
  if (
    input.channel === 'instagram' &&
    input.ignoreStoryReplies &&
    pending.every((message) => message.kind === 'story_reply' || isStandby(message))
  ) {
    return 'story_reply_ignored';
  }
  return null;
}
