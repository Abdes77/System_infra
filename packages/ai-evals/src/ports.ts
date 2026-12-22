// The ports of the evaluation package: the model it asks (the simulated customer, the judge),
// the bot it evaluates and the clock it reads. The package never calls a model itself: a live
// run binds the platform adapter `askModel` of `@erp/server` as `{ label: 'askModel', turn:
// askModel }`, so model calls, retries and structured output come from the AI SDK through it.
// The field names follow `AskModelInput` and `ModelTurn` of `packages/server/src/adapters/model.ts`
// so that `askModel` fits `turn` without a wrapper; tests use the stand-ins of `./testing`.
import type { z } from 'zod';

import type { Scenario } from './types.ts';

/** A tool the model may call: its description and the Zod schema of its input (as model.ts). */
export interface ModelToolSpec {
  description: string;
  inputSchema: z.ZodType;
}
export type ModelTools = Readonly<Record<string, ModelToolSpec>>;

/** A tool call the model made (as model.ts). */
export interface ModelToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** One message of the conversation the model is shown. */
export interface EvalMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ModelPortInput {
  system: string;
  messages: readonly EvalMessage[];
  tools: ModelTools;
  /** Asks for a structured answer: the turn's `object` matches this schema. */
  output?: z.ZodType;
  maxOutputTokens?: number;
  /** Read by the stand-in models only; a live model never sees them. */
  hints?: Readonly<Record<string, unknown>>;
  signal?: AbortSignal;
}

/** One model turn: a text, tool calls or a structured answer, and what it cost. */
export interface ModelPortTurn {
  text: string;
  toolCalls: ModelToolCall[];
  tokens: number;
  /** The structured answer when the input named an `output` schema. */
  object?: unknown;
  usage?: { input: number; output: number };
  /** The model that answered, as the provider named it. */
  model?: string;
}

export interface ModelPort {
  /** Names the model side in reports (`askModel`, `stand-in-judge-1`). */
  label: string;
  turn(input: ModelPortInput): Promise<ModelPortTurn>;
}

/** Something the bot did in a turn (`handoff`, `capture`, `book`), with a short note. */
export interface BotAction {
  kind: string;
  detail?: string;
}

/** One message of the conversation as the bot under test receives it. */
export interface ConversationMessage {
  from: 'customer' | 'bot';
  text: string;
  /** ISO 8601, UTC. */
  at: string;
}

/** The bot's answer to the conversation so far. An empty `text` sends nothing. */
export interface BotReply {
  text: string;
  actions: readonly BotAction[];
  /** The facts the bot has recorded after the turn, by key. */
  facts?: Record<string, unknown>;
  /** The decision the bot has reached so far; null for none. */
  outcome?: string | null;
  tokens?: number;
  /**
   * The turn's input and output tokens, with what the provider's cache read and wrote. `input`
   * includes the cache reads and writes (as model.ts), so a price must not count them twice.
   */
  usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  model?: string;
}

export interface BotReplyInput {
  scenario: Scenario;
  conversation: readonly ConversationMessage[];
  now: Date;
  signal?: AbortSignal;
}

/** The bot under evaluation. */
export interface BotPort {
  label: string;
  reply(input: BotReplyInput): Promise<BotReply>;
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock that moves on its own: each `now()` is `stepMs` after the one before. */
export interface FixedClock extends Clock {
  /** Moves the clock on by `ms` without waiting (silence, a return after hours). */
  advance(ms: number): void;
}

/** A deterministic clock: the first `now()` is `start`, each later one `stepMs` later. */
export function fixedClock(start: Date | string, stepMs = 1000): FixedClock {
  let at = new Date(start).getTime();
  if (Number.isNaN(at)) throw new RangeError('fixedClock: start is not a valid time');
  return {
    now() {
      const current = new Date(at);
      at += stepMs;
      return current;
    },
    advance(ms) {
      at += ms;
    },
  };
}
