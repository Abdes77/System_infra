// The contract of one AI turn of the inbox (TINB3S02, QINB.44). Ported slim from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/core/src/contracts/engine.ts`): the input of a turn, the closed lists of the kept
// tools and `TurnAction`, the union of what the three kept tools may ask for. Left out: the
// engine, its ports, model call records, reply drafts, traces and every action of a tool that is
// not kept (the source's `EngineAction` had eleven).
//
// No id of any record is part of what the model sees or returns: the turn knows its conversation
// from the reply job (TINB3S06), never from the model.

import { z } from 'zod';
import type { PromptFact } from '../../knowledge/index.ts';
import type { ChannelCapabilities, ChannelKind } from '../channels/contract.ts';
import type { InboxAiSettings } from './settings.ts';

/** Who wrote a message of the conversation (the authors of `inbox_messages`). */
export const TURN_AUTHORS = ['customer', 'member', 'ai', 'system'] as const;
export type TurnAuthor = (typeof TURN_AUTHORS)[number];

/** Why the turn runs: a new customer message, or a member handed the conversation back. */
export const TURN_TRIGGERS = ['inbound_message', 'takeover_released'] as const;
export type TurnTrigger = (typeof TURN_TRIGGERS)[number];

/** One message of the conversation as the turn sees it: no ids, no attachments' storage. */
export interface TurnHistoryItem {
  /** `in` from the customer, `out` to the customer. */
  readonly direction: 'in' | 'out';
  readonly author: TurnAuthor;
  /** The channel the message came or went through. */
  readonly channel: ChannelKind;
  /** When it was received or sent, ISO 8601 in UTC. */
  readonly at: string;
  readonly text: string;
}

/** The channel of the conversation: its kind and what it can carry. */
export interface TurnChannel {
  readonly kind: ChannelKind;
  readonly capabilities: ChannelCapabilities;
}

/** What is known of the lead: the name when one is known and the channels it wrote on. */
export interface TurnLead {
  readonly name: string | null;
  readonly channels: readonly ChannelKind[];
}

/** Everything one turn is built from (the source's `EngineTurnInput`, slim). */
export interface TurnInput {
  readonly trigger: TurnTrigger;
  /** The turn's clock, ISO 8601 in UTC; the prompt never reads the wall clock. */
  readonly now: string;
  readonly channel: TurnChannel;
  readonly lead: TurnLead;
  /** Messages already answered, oldest first. */
  readonly history: readonly TurnHistoryItem[];
  /** The customer messages this turn answers, oldest first. */
  readonly unanswered: readonly TurnHistoryItem[];
  /** The tenant's AI settings the whole turn runs under. */
  readonly settings: InboxAiSettings;
  /** True when no AI or member reply was sent in this conversation yet. */
  readonly firstReply: boolean;
  /**
   * The business's core facts (the ask `core` of `readKnowledge`) when knowledge is on for the
   * turn (`knowledge.core`); absent or null: knowledge off, and the prompt, the tools and the
   * guard are what they are without it (TKNW2S01).
   */
  readonly coreFacts?: readonly PromptFact[] | null;
}

/** Why a customer is not a lead. The first four mirror the source's `scoring.auto_disqualify`. */
export const NOT_A_FIT_CATEGORIES = [
  'spam',
  'solicitation',
  'job_seeker',
  'wrong_number',
  'service_not_offered',
  'outside_service_area',
  'other',
] as const;
export type NotAFitCategory = (typeof NOT_A_FIT_CATEGORIES)[number];

/**
 * `completed`: the conversation reached its natural end; the AI answers if the customer writes
 * again. `stop_replying`: the AI stays silent from now on until a member hands it back.
 */
export const END_DISPOSITIONS = ['completed', 'stop_replying'] as const;
export type EndDisposition = (typeof END_DISPOSITIONS)[number];

export const HANDOFF_URGENCIES = ['normal', 'high'] as const;
export type HandoffUrgency = (typeof HANDOFF_URGENCIES)[number];

/** What the model asked for besides its text, one per kept tool; applied after the turn. */
export const TurnAction = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('handoff_to_human'),
    reason: z.string().min(1),
    urgency: z.enum(HANDOFF_URGENCIES),
  }),
  z.object({
    type: z.literal('mark_not_a_fit'),
    reason: z.string().min(1),
    category: z.enum(NOT_A_FIT_CATEGORIES),
  }),
  z.object({
    type: z.literal('end_conversation'),
    reason: z.string().min(1),
    disposition: z.enum(END_DISPOSITIONS),
  }),
]);
export type TurnAction = z.infer<typeof TurnAction>;
export type TurnActionType = TurnAction['type'];
