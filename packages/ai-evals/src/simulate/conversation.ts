// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/conversation.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code), made domain-free: the source's sandbox engine, lead scoring, routing and settings
// calls are replaced by the `BotPort`; a handoff and an ended conversation are the bot's actions
// `handoff` and `end`; follow-up delays come from the caller (default: spread over the silence);
// retries are not the driver's (they happen inside `askModel`); a failed bot turn is an `error`
// event and end reason instead of an exception; the wall-clock ceiling is `AbortSignal.timeout`.
//
// One simulated conversation: the customer of a scenario against the bot under evaluation. The
// loop stands in for what sits around a bot in production: the conversation's clock (it moves
// on without waiting), the guards that keep the bot silent once a person holds the conversation
// or the bot ended it, and the follow-up turn that fires when a customer goes quiet.
import { EvalAbortError, failureMessage } from '../errors.ts';
import {
  type BotPort,
  type BotReply,
  type Clock,
  type ConversationMessage,
  systemClock,
} from '../ports.ts';
import type { Scenario } from '../types.ts';
import type { CustomerMove, CustomerSimulator } from './customer.ts';
import {
  addUsage,
  type BotEntry,
  type BotTrigger,
  type CustomerMessage,
  type CustomerSource,
  type EndReason,
  NO_USAGE,
  type Transcript,
  type TranscriptEntry,
  type Usage,
  usageOf,
} from './transcript.ts';

/** The action kind with which the bot hands the conversation to a person. */
export const HANDOFF_ACTION = 'handoff';
/** The action kind with which the bot ends the conversation and stops replying. */
export const END_ACTION = 'end';

/** Minutes between a bot reply and the customer's next message. */
const CUSTOMER_REPLY_MINUTES = 2;
/** The shortest time a silent customer stays away after the last follow-up. */
const MIN_RETURN_MINUTES = 30;

export interface ConversationOptions {
  readonly scenario: Scenario;
  readonly bot: BotPort;
  readonly customer: CustomerSimulator;
  /** Measures how long each bot turn takes. Default: the system clock. */
  readonly clock?: Clock;
  /** The wall-clock ceiling of the whole conversation; past it, `EvalAbortError`. */
  readonly ceilingMs?: number;
  /** Stops the conversation from outside (the run's own signal). */
  readonly signal?: AbortSignal;
  /** The repetition of the scenario this conversation is, counted from 1. */
  readonly rep?: number;
  /** Lowers the persona's own limit of customer turns, for quick runs. */
  readonly maxCustomerTurns?: number;
  /**
   * Minutes from the bot's last reply to each follow-up while the customer is quiet (the
   * caller's settings). Default: the persona's nudges spread evenly over the silence.
   */
  readonly nudgeDelaysMinutes?: (scenario: Scenario) => readonly number[];
}

/** Settles as `work` does, or rejects as soon as `signal` aborts. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function stopSignal(ceilingMs: number | undefined, signal: AbortSignal | undefined): AbortSignal {
  const signals = [
    ...(ceilingMs === undefined ? [] : [AbortSignal.timeout(ceilingMs)]),
    ...(signal === undefined ? [] : [signal]),
  ];
  return signals.length === 0 ? new AbortController().signal : AbortSignal.any(signals);
}

const withAttachment = (message: CustomerMessage) =>
  message.attachment === undefined
    ? message.text
    : `${message.text}\n[Attached file: ${message.attachment}]`;

export async function runConversation(options: ConversationOptions): Promise<Transcript> {
  const { scenario, bot, customer } = options;
  const { instance } = scenario;
  const clock = options.clock ?? systemClock;
  const rep = options.rep ?? 1;
  const stop = stopSignal(options.ceilingMs, options.signal);
  const abortError = () =>
    new EvalAbortError(
      `The conversation ${scenario.id} (repetition ${rep}) was stopped before it finished` +
        (options.ceilingMs === undefined ? '.' : ` (time limit ${options.ceilingMs} ms).`),
    );
  const checkAbort = () => {
    if (stop.aborted) throw abortError();
  };
  const maxTurns = Math.min(
    scenario.persona.maxCustomerTurns,
    options.maxCustomerTurns ?? Number.POSITIVE_INFINITY,
  );

  // The conversation's own time: it starts at the scenario's start and moves on without waiting.
  let time = Date.parse(scenario.startAt);
  const stamp = () => new Date(time).toISOString();
  const later = (minutes: number) => {
    time += minutes * 60_000;
  };

  const entries: TranscriptEntry[] = [];
  const conversation: ConversationMessage[] = [];
  let botUsage: Usage = NO_USAGE;
  let customerUsage: Usage = NO_USAGE;
  const botModels = new Set<string>();
  const customerModels = new Set<string>();
  let facts: Readonly<Record<string, unknown>> = {};
  let outcome: string | null = null;
  let handedOff = false;
  let ended = false;
  let botTurns = 0;
  let attachmentsSent = 0;
  let leaveReason: string | null = null;

  /** True once production would keep the bot silent, whatever the customer writes. */
  const botHeld = () => handedOff || ended;

  const finish = (reason: EndReason): Transcript => ({
    scenarioId: scenario.id,
    entries,
    ended: reason,
    leaveReason,
    facts,
    outcome,
    handedOff,
    attachmentsSent,
    customerPromptVersion: customer.promptVersion,
    usage: { bot: botUsage, customer: customerUsage },
    botModels: [...botModels],
    customerModels: [...customerModels],
  });

  /** One bot turn, recorded. A failure of the bot is recorded as such; a stop is thrown. */
  const botTurn = async (customerTurn: number, trigger: BotTrigger): Promise<BotEntry> => {
    checkAbort();
    const at = stamp();
    const started = clock.now().getTime();
    let reply: BotReply;
    try {
      reply = await untilAborted(
        bot.reply({ scenario, conversation: [...conversation], now: new Date(time), signal: stop }),
        stop,
      );
    } catch (error) {
      if (stop.aborted) throw abortError();
      const failed: BotEntry = {
        kind: 'bot',
        turn: customerTurn,
        at,
        trigger,
        status: 'failed',
        replies: [],
        actions: [],
        facts,
        outcome,
        error: failureMessage(error),
        first: false,
        usage: NO_USAGE,
        latencyMs: Math.max(0, clock.now().getTime() - started),
        model: null,
      };
      entries.push(failed, {
        kind: 'event',
        at,
        event: 'error',
        note: `The bot failed: ${failed.error ?? ''}`,
      });
      return failed;
    }
    const latencyMs = Math.max(0, clock.now().getTime() - started);
    const text = reply.text.trim();
    if (reply.facts !== undefined) facts = reply.facts;
    if (reply.outcome !== undefined) outcome = reply.outcome;
    const usage = usageOf({
      ...(reply.tokens === undefined ? {} : { tokens: reply.tokens }),
      ...(reply.usage === undefined ? {} : { usage: reply.usage }),
    });
    botUsage = addUsage(botUsage, usage);
    if (reply.model !== undefined) botModels.add(reply.model);
    handedOff = handedOff || reply.actions.some((action) => action.kind === HANDOFF_ACTION);
    ended = ended || reply.actions.some((action) => action.kind === END_ACTION);
    const entry: BotEntry = {
      kind: 'bot',
      turn: customerTurn,
      at,
      trigger,
      status: text === '' ? 'no_reply' : 'replied',
      replies: text === '' ? [] : [{ text: reply.text }],
      actions: [...reply.actions],
      facts,
      outcome,
      error: null,
      first: botTurns === 0 && text !== '',
      usage,
      latencyMs,
      model: reply.model ?? null,
    };
    if (text !== '') {
      botTurns += 1;
      conversation.push({ from: 'bot', text: reply.text, at });
    }
    entries.push(entry);
    return entry;
  };

  let move: CustomerMove = { messages: [...instance.opening], attach: false, leave: null };
  let source: CustomerSource = 'opening';
  let silenceDone = instance.silence === null;

  for (let customerTurn = 1; ; customerTurn += 1) {
    // The customer writes.
    const attach =
      move.attach &&
      instance.attachment !== undefined &&
      instance.attachment !== null &&
      attachmentsSent === 0;
    const messages: CustomerMessage[] = move.messages.map((text, index) => ({
      text,
      ...(attach && index === move.messages.length - 1
        ? { attachment: instance.attachment ?? '' }
        : {}),
    }));
    if (attach) attachmentsSent += 1;
    if (move.leave !== null) leaveReason = move.leave;
    if (messages.length === 0) return finish('customer_left');

    const at = stamp();
    entries.push({ kind: 'customer', turn: customerTurn, at, source, messages });
    for (const message of messages) {
      conversation.push({ from: 'customer', text: withAttachment(message), at });
    }
    if (botHeld()) {
      // Production's guards stop the turn here; the message is stored and nobody answers.
      entries.push({
        kind: 'event',
        at,
        event: 'bot_held_silent',
        note: handedOff
          ? 'A person holds the conversation: the bot does not answer.'
          : 'The bot ended this conversation: it does not answer.',
      });
    } else {
      const entry = await botTurn(customerTurn, 'message');
      if (entry.status === 'failed') return finish('error');
    }
    let returning = false;
    let gap = CUSTOMER_REPLY_MINUTES;

    // What ends the conversation after this exchange.
    if (move.leave !== null) return finish('customer_left');
    const scripted = instance.beats.find((beat) => beat.turn === customerTurn + 1);
    if (botHeld() && scripted === undefined) {
      return finish(handedOff ? 'handed_off' : 'bot_stopped_replying');
    }
    if (customerTurn >= maxTurns) return finish('max_turns');
    if (instance.fullyScripted && scripted === undefined) return finish('script_finished');

    // The customer goes quiet: follow-ups fire, then the customer comes back.
    const { silence } = instance;
    if (!silenceDone && silence !== null && botTurns >= silence.afterBotTurns) {
      silenceDone = true;
      const away = silence.returnAfterHours * 60;
      const delays =
        options.nudgeDelaysMinutes?.(scenario) ??
        Array.from({ length: silence.nudges }, () => Math.floor(away / (silence.nudges + 1)));
      const nudges = Math.min(silence.nudges, delays.length);
      entries.push({
        kind: 'event',
        at: stamp(),
        event: 'customer_silent',
        note: `The customer stops answering for ${silence.returnAfterHours} hours.`,
      });
      let waited = 0;
      for (let nudge = 0; nudge < nudges && !botHeld(); nudge += 1) {
        const delay = delays[nudge] ?? 0;
        waited += delay;
        later(delay);
        const entry = await botTurn(customerTurn, 'follow_up');
        if (entry.status === 'failed') return finish('error');
      }
      gap = Math.max(MIN_RETURN_MINUTES, away - waited);
      returning = true;
      later(gap);
      gap = 0;
      entries.push({
        kind: 'event',
        at: stamp(),
        event: 'customer_returned',
        note: 'The customer writes again.',
      });
    }
    later(gap);

    // The customer's next line: fixed by the scenario, or written by the simulator.
    if (scripted !== undefined) {
      move = { messages: [...scripted.messages], attach: false, leave: null };
      source = 'scripted';
      continue;
    }
    checkAbort();
    let next: Awaited<ReturnType<CustomerSimulator['next']>>;
    try {
      next = await untilAborted(
        customer.next({
          scenario,
          entries,
          returning,
          attachmentSent: attachmentsSent > 0,
          turn: customerTurn + 1,
          maxTurns,
          rep,
          signal: stop,
        }),
        stop,
      );
    } catch (error) {
      if (stop.aborted) throw abortError();
      throw error;
    }
    customerUsage = addUsage(customerUsage, next.usage);
    customerModels.add(next.model);
    move = { messages: next.messages, attach: next.attach, leave: next.leave };
    source = next.source;
    if (next.source === 'stand_in') {
      entries.push({
        kind: 'event',
        at: stamp(),
        event: 'simulator_replaced',
        note: `The customer model could not write this line; the rule-based stand-in did. ${next.replacedBecause ?? ''}`.trim(),
      });
    }
  }
}
