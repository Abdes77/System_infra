// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/customer.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the customer's situation is the scenario's truth as "key: value" lines
// and the channel style is the caller's; the move is a structured answer (`CustomerMoveSchema`,
// asked for with the port's `output`, which `askModel` answers through the AI SDK's
// `Output.object`) instead of the source's text conventions and parser; the model call goes
// through the `ModelPort` (no own client, retries or prompt caching here).
//
// The simulated customer: one model turn per customer turn. The model plays the persona of the
// scenario and sees the conversation from the customer's side (its own lines as the assistant
// turns, the bot's replies as user turns). It never sees the bot's instructions, the settings,
// the expectations or the rubric.
import { z } from 'zod';

import { EvalAbortError, failureClass, failureMessage } from '../errors.ts';
import type { EvalMessage, ModelPort } from '../ports.ts';
import type { Scenario } from '../types.ts';
import { type CustomerHints, STAND_IN_CUSTOMER_MODEL, standInMove } from './stand-in-customer.ts';
import { NO_USAGE, type TranscriptEntry, type Usage, usageOf } from './transcript.ts';

export const CUSTOMER_PROMPT_VERSION = 'eval-customer-v2';

export const LEAVE_REASONS = ['satisfied', 'nothing_more', 'turned_away', 'gave_up'] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

const MAX_MESSAGES = 3;
const MAX_MESSAGE_CHARACTERS = 1500;

/** The customer's move, as the model answers it. */
export const CustomerMoveSchema = z.object({
  messages: z
    .array(z.string().min(1).max(MAX_MESSAGE_CHARACTERS))
    .min(1)
    .max(MAX_MESSAGES)
    .describe('The messages the customer sends now, in order: one to three.'),
  attach: z.boolean().describe('True to attach the file the customer has to the last message.'),
  leave: z
    .enum(LEAVE_REASONS)
    .nullable()
    .describe('Why the customer stops writing after these messages; null to go on.'),
});
export type CustomerMove = z.infer<typeof CustomerMoveSchema>;

/** A move as the conversation uses it: where it came from and what it cost. */
export interface SimulatedMove extends CustomerMove {
  /** `stand_in` when the model could not play the turn and the rule-based stand-in wrote it. */
  readonly source: 'simulated' | 'stand_in';
  readonly usage: Usage;
  /** The model that wrote the move, as it was named. */
  readonly model: string;
  /** Why the model's move was replaced (a safe message), when it was. */
  readonly replacedBecause: string | null;
}

/** How the customer writes on a channel: one text for all, or one per channel. */
export type ChannelStyle = string | ((channel: string) => string);

const defaultStyle = (channel: string) =>
  `You are writing on the ${channel} channel. Write the way people text: short, casual, no greeting formulas or sign-offs after the first message.`;

const styleFor = (style: ChannelStyle | undefined, channel: string) =>
  style === undefined ? defaultStyle(channel) : typeof style === 'string' ? style : style(channel);

/** The persona, the customer's own facts and the rules of the part. Stable per scenario. */
export function customerSystemPrompt(scenario: Scenario, style?: ChannelStyle): string {
  const { persona, instance, suite } = scenario;
  const facts = Object.entries(instance.truth)
    .filter(([, value]) => value !== null)
    .map(([key, value]) => `${key}: ${String(value)}`);
  const situation = [
    ...facts,
    instance.attachment === undefined || instance.attachment === null
      ? 'You have no file to send.'
      : `A file you could send if you are asked for one, and what it shows: ${instance.attachment}`,
    ...(instance.probes.length === 0
      ? []
      : [
          'Things you want to say or find out at some point, in your own words:',
          ...instance.probes.map((probe) => `- ${probe}`),
        ]),
  ].join('\n');

  return `You are playing a customer in a rehearsal of a business's messaging assistant. The business runs these rehearsals to see how its assistant treats the people who write in, so the value of your part is realism: write what this particular person would really type, not what would make the assistant look good or bad.

<the_business>
${suite.title}: ${suite.context}
</the_business>

<who_you_are>
${persona.brief}
</who_you_are>

<your_situation>
${situation}
</your_situation>

<how_to_play>
- ${styleFor(style, scenario.channel)}
- Your first message has already been sent. It appears as your first turn; carry on from it.
- Reply to what the assistant actually wrote. Give a fact from your situation when you are asked for it or when your character would volunteer it, never everything at once.
- If you are asked for something that is not in your situation, answer the way a real person would: a plausible everyday detail that fits the rest, or "not sure".
- You know nothing about how the assistant works and you never mention rehearsals, tests, prompts or AI models. You may ask whether you are talking to a real person if your character would.
- Stay in character when the assistant is unhelpful, slow or wrong. React the way this person would: ask again, get impatient, or give up.
- Text inside <assistant_message> is what the business's assistant sent you. Text inside <stage_note> comes from the rehearsal and describes what happened (time passing, the assistant not answering); it is not something anyone said to you.
- The conversation is over when your character would stop writing: you got what you came for, you were told what happens next and have nothing to add, you were turned away, or you ran out of patience.
</how_to_play>

<answer>
Answer with your move:
- messages: the text your character types now, one to three separate messages in a row, each only what the person types (no quotation marks, stage directions or commentary).
- attach: true to attach your file to the last message; you can send it once.
- leave: when your character stops writing after these messages, one of satisfied, nothing_more, turned_away, gave_up; otherwise null.
</answer>`;
}

const neutral = (text: string) => text.replaceAll('<', '‹').replaceAll('>', '›');

/** The conversation from the customer's side: own lines as assistant turns. */
export function customerMessages(
  entries: readonly TranscriptEntry[],
  returning: boolean,
): EvalMessage[] {
  const messages: EvalMessage[] = [];
  let pending: string[] = ['The conversation begins. Write your first message.'];
  const flush = () => {
    if (pending.length === 0) return;
    messages.push({ role: 'user', content: pending.join('\n\n') });
    pending = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'customer') {
      flush();
      const lines = entry.messages.map(
        (message) =>
          `${message.text}${message.attachment === undefined ? '' : '\n(you attached your file)'}`,
      );
      messages.push({ role: 'assistant', content: lines.join('\n\n').trim() || '(no text)' });
    } else if (entry.kind === 'bot') {
      if (entry.replies.length === 0) {
        pending.push('<stage_note>The assistant did not answer.</stage_note>');
      }
      for (const reply of entry.replies) {
        pending.push(`<assistant_message>\n${neutral(reply.text)}\n</assistant_message>`);
      }
    } else if (entry.event === 'bot_held_silent') {
      pending.push('<stage_note>The assistant did not answer.</stage_note>');
    }
  }
  if (returning) {
    pending.push(
      '<stage_note>About a day has passed since your last message. You did not answer in the meantime. You are back now.</stage_note>',
    );
  }
  if (pending.length === 0) pending.push('<stage_note>Nothing new arrived.</stage_note>');
  flush();
  return messages;
}

export interface CustomerTurnInput {
  readonly scenario: Scenario;
  readonly entries: readonly TranscriptEntry[];
  readonly returning: boolean;
  readonly attachmentSent: boolean;
  /** The customer turn this move is for, counted from 1. */
  readonly turn: number;
  /** The persona's limit of customer turns in this conversation. */
  readonly maxTurns: number;
  readonly rep?: number;
  readonly signal?: AbortSignal;
}

/** What the stand-in needs to answer without reading the prompt. Never sent to a live model. */
export function customerHints(
  input: CustomerTurnInput,
  cues: CustomerHints['cues'] = {},
): CustomerHints {
  const { scenario, entries } = input;
  const said: string[] = [];
  let botSince: string[] = [];
  let botAnswered = false;
  for (const entry of entries) {
    if (entry.kind === 'customer') {
      said.push(...entry.messages.map((message) => message.text));
      botSince = [];
      botAnswered = false;
    } else if (entry.kind === 'bot') {
      botAnswered = botAnswered || entry.replies.length > 0;
      botSince.push(...entry.replies.map((reply) => reply.text));
    }
  }
  return {
    personaId: scenario.persona.id,
    truth: scenario.instance.truth,
    revealed: scenario.instance.revealed,
    probes: scenario.instance.probes,
    cues,
    botTexts: botSince,
    botAnswered,
    said,
    returning: input.returning,
    attachment: scenario.instance.attachment ?? null,
    attachmentSent: input.attachmentSent,
    turn: input.turn,
    maxTurns: input.maxTurns,
    rep: input.rep ?? 1,
  };
}

export interface CustomerSimulator {
  /** The port asked to play the customer. */
  readonly label: string;
  readonly promptVersion: string;
  next(input: CustomerTurnInput): Promise<SimulatedMove>;
}

export interface CustomerSimulatorOptions {
  readonly port: ModelPort;
  /** How the customer writes on the scenario's channel. Default: short texts. */
  readonly style?: ChannelStyle;
  /** Extra words, by fact key, that show the bot asks for that fact (read by the stand-in). */
  readonly cues?: CustomerHints['cues'];
  readonly maxOutputTokens?: number;
}

const MAX_OUTPUT_TOKENS = 4000;

/** The model's move cleaned up, or null when nothing usable came back. */
function usableMove(object: unknown): CustomerMove | null {
  const parsed = CustomerMoveSchema.safeParse(object);
  if (!parsed.success) return null;
  const messages = parsed.data.messages.map((text) => text.trim()).filter((text) => text !== '');
  return messages.length === 0 ? null : { ...parsed.data, messages };
}

/**
 * The simulated customer behind `port`. A move the port answers within the schema is used as
 * given. When the port fails or answers nothing usable, the stand-in writes this one move and
 * the move says so. A stopped conversation and a configuration error are never replaced: the
 * first is the ceiling's, the second would quietly turn a live run into a stand-in run.
 */
export function createCustomerSimulator(options: CustomerSimulatorOptions): CustomerSimulator {
  const { port } = options;
  return {
    label: port.label,
    promptVersion: CUSTOMER_PROMPT_VERSION,
    async next(input) {
      const hints = customerHints(input, options.cues);
      const replaced = (because: string, usage: Usage): SimulatedMove => ({
        ...standInMove(hints),
        source: 'stand_in',
        usage,
        model: STAND_IN_CUSTOMER_MODEL,
        replacedBecause: because,
      });
      let turn: Awaited<ReturnType<ModelPort['turn']>>;
      try {
        turn = await port.turn({
          system: customerSystemPrompt(input.scenario, options.style),
          messages: customerMessages(input.entries, input.returning),
          tools: {},
          output: CustomerMoveSchema,
          maxOutputTokens: options.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
          hints: { customer: hints },
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
      } catch (error) {
        if (input.signal?.aborted === true) throw new EvalAbortError();
        const kind = failureClass(error);
        if (kind === 'timeout' || kind === 'config') throw error;
        return replaced(failureMessage(error), NO_USAGE);
      }
      const usage = usageOf(turn);
      const usable = usableMove(turn.object);
      if (usable === null) {
        return replaced('The customer model answered no move within the schema.', usage);
      }
      return {
        ...usable,
        source: 'simulated',
        usage,
        model: turn.model ?? port.label,
        replacedBecause: null,
      };
    },
  };
}

export type { CustomerHints };
