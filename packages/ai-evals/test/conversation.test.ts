// @vitest-environment node
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/conversation.db.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code): the conversation loop, without a database. The source played its production
// engine in a sandbox; here the bot is `scriptedBot` and the customer a simulator over
// `scriptedModel` or the stand-in. The source's cases about its engine, lead scoring, photos,
// calendar, retries and refusals are not here (they were about its product, or retries now
// happen inside `askModel`); the turn limit, the silence and return, the handoff, the ended
// conversation, the time limit and the bot's failure are.
import { describe, expect, it } from 'vitest';

import {
  type BotReply,
  type BotReplyInput,
  botEntries,
  CUSTOMER_PROMPT_VERSION,
  createCustomerSimulator,
  customerEntries,
  EvalAbortError,
  type EventEntry,
  fixedClock,
  type ModelPortTurn,
  runConversation,
  type Scenario,
  STAND_IN_CUSTOMER_MODEL,
  type Transcript,
} from '../src/index.ts';
import {
  DEMO_PERSONA,
  demoScenario,
  type ScriptedReply,
  scriptedBot,
  scriptedModel,
  standInCustomerModel,
} from '../src/testing/index.ts';
import { demoScenarioById, demoScenarios } from './fixtures/demo.ts';

const says = (messages: string[], leave: string | null = null, attach = false) => ({
  object: { messages, attach, leave },
});
const always = (reply: ScriptedReply, times = 30): ScriptedReply[] =>
  Array.from({ length: times }, () => reply);
const events = (transcript: Transcript) =>
  transcript.entries
    .filter((entry): entry is EventEntry => entry.kind === 'event')
    .map((entry) => entry.event);
const kinds = (transcript: Transcript) =>
  transcript.entries.map((entry) => (entry.kind === 'event' ? entry.event : entry.kind));
const minutes = (later: string | undefined, earlier: string | undefined) =>
  (Date.parse(later ?? '') - Date.parse(earlier ?? '')) / 60_000;
const play = (
  scenario: Scenario,
  bot: ReturnType<typeof scriptedBot>,
  turns: Parameters<typeof scriptedModel>[0] = [],
  extra: Partial<Parameters<typeof runConversation>[0]> = {},
) => {
  const port = scriptedModel(turns, 'customer-model');
  const run = runConversation({
    scenario,
    bot,
    customer: createCustomerSimulator({ port }),
    clock: fixedClock('2026-01-01T00:00:00Z', 250),
    ...extra,
  });
  return { port, run };
};

describe('a conversation', () => {
  it('plays turn after turn and keeps what each side did and used', async () => {
    const scenario = demoScenario();
    const bot = scriptedBot([
      {
        text: 'Hi! What is your name?',
        facts: { need: 'flat tyre' },
        outcome: null,
        tokens: 100,
        model: 'bot-model-1',
      },
      {
        text: 'Thanks Sam, you are booked for this week. Anything else?',
        actions: [{ kind: 'book', detail: 'Thursday' }],
        facts: { need: 'flat tyre', name: 'Sam Doe' },
        outcome: 'qualified',
        tokens: 80,
        model: 'bot-model-1',
      },
      'See you Thursday!',
    ]);
    const { port, run } = play(scenario, bot, [
      { ...says(['Sam Doe']), tokens: 10, usage: { input: 8, output: 2 } },
      { ...says(['No, thanks!'], 'satisfied'), tokens: 5 },
    ]);
    const transcript = await run;

    expect(transcript.ended).toBe('customer_left');
    expect(transcript.leaveReason).toBe('satisfied');
    expect(customerEntries(transcript).map((entry) => entry.source)).toEqual([
      'opening',
      'simulated',
      'simulated',
    ]);
    expect(kinds(transcript)).toEqual(['customer', 'bot', 'customer', 'bot', 'customer', 'bot']);
    const bots = botEntries(transcript);
    expect(bots.map((entry) => entry.first)).toEqual([true, false, false]);
    expect(bots.map((entry) => entry.status)).toEqual(['replied', 'replied', 'replied']);
    expect(bots.map((entry) => entry.latencyMs)).toEqual([250, 250, 250]);
    expect(bots[1]?.actions).toEqual([{ kind: 'book', detail: 'Thursday' }]);
    // The final facts and outcome are those of the bot's last reply (carried when it names none).
    expect(transcript.facts).toEqual({ need: 'flat tyre', name: 'Sam Doe' });
    expect(transcript.outcome).toBe('qualified');
    expect(transcript.usage).toEqual({
      bot: { tokens: 180, input: 0, output: 0 },
      customer: { tokens: 15, input: 8, output: 2 },
    });
    expect(transcript.botModels).toEqual(['bot-model-1']);
    expect(transcript.customerModels).toEqual(['customer-model']);
    expect(transcript.customerPromptVersion).toBe(CUSTOMER_PROMPT_VERSION);
    expect(transcript.handedOff).toBe(false);

    // The conversation's own clock: the customer answers two minutes after the bot.
    const customers = customerEntries(transcript);
    expect(customers[0]?.at).toBe(scenario.startAt);
    expect(minutes(customers[1]?.at, customers[0]?.at)).toBe(2);
    expect(bots[1]?.at).toBe(customers[1]?.at);
    // The bot saw the conversation so far, at the conversation's time.
    expect(bot.inputs.map((input) => input.conversation.length)).toEqual([1, 3, 5]);
    expect(bot.inputs[1]?.conversation.map((message) => message.from)).toEqual([
      'customer',
      'bot',
      'customer',
    ]);
    expect(bot.inputs[1]?.now.toISOString()).toBe(customers[1]?.at);
    // The customer saw the bot's replies, never its facts or outcome.
    expect(port.inputs).toHaveLength(2);
    expect(JSON.stringify(port.inputs[0]?.messages)).toContain('What is your name?');
    expect(JSON.stringify(port.inputs[1]?.messages)).not.toContain('qualified');
  });

  it('goes quiet after the bot’s replies, gets a follow-up, and comes back a day later', async () => {
    const scenario = demoScenarioById('demo.silent');
    const bot = scriptedBot(always('Noted. When do you need it?'));
    const { port, run } = play(scenario, bot, [
      says(['Kim Oduya']),
      says(['sorry, got pulled away. next week'], 'satisfied'),
    ]);
    const transcript = await run;
    expect(kinds(transcript)).toEqual([
      'customer',
      'bot',
      'customer',
      'bot',
      'customer_silent',
      'bot',
      'customer_returned',
      'customer',
      'bot',
    ]);
    const [, second, nudge, afterReturn] = botEntries(transcript);
    expect(nudge?.trigger).toBe('follow_up');
    expect(nudge?.turn).toBe(2);
    // The follow-up fires half-way through the silence; the customer is back 26 h after it began.
    expect(minutes(nudge?.at, second?.at)).toBe(13 * 60);
    expect(minutes(afterReturn?.at, second?.at)).toBe(26 * 60);
    // The bot's follow-up is asked with its own last message last.
    expect(bot.inputs[2]?.conversation.at(-1)?.from).toBe('bot');
    // The simulated customer is told that a day has passed, once.
    expect(
      port.inputs.map(
        (input) => (input.hints?.customer as { returning?: boolean } | undefined)?.returning,
      ),
    ).toEqual([false, true]);
    expect(JSON.stringify(port.inputs[1]?.messages)).toContain('About a day has passed');
    expect(transcript.ended).toBe('customer_left');
  });

  it('takes the caller’s follow-up delays, up to the persona’s nudges', async () => {
    const scenario = demoScenarioById('demo.silent');
    const { run } = play(
      scenario,
      scriptedBot(always('Noted.')),
      [says(['Kim Oduya']), says(['back'], 'nothing_more')],
      { nudgeDelaysMinutes: () => [60, 120] },
    );
    const transcript = await run;
    const [, second, nudge, afterReturn] = botEntries(transcript);
    expect(botEntries(transcript).filter((entry) => entry.trigger === 'follow_up')).toHaveLength(1);
    expect(minutes(nudge?.at, second?.at)).toBe(60);
    expect(minutes(afterReturn?.at, second?.at)).toBe(26 * 60);
  });

  it('sends the customer’s file once, and the bot reads what it shows', async () => {
    const scenario = demoScenarioById('demo.silent');
    const bot = scriptedBot(always('Could you send a picture?'));
    const { run } = play(scenario, bot, [
      says(['here'], null, true),
      says(['again'], null, true),
      says(['bye'], 'satisfied'),
    ]);
    const transcript = await run;
    expect(transcript.attachmentsSent).toBe(1);
    const second = customerEntries(transcript)[1];
    expect(second?.messages[0]?.attachment).toBe(scenario.instance.attachment);
    expect(customerEntries(transcript)[2]?.messages[0]?.attachment).toBeUndefined();
    expect(bot.inputs[1]?.conversation.at(-1)?.text).toContain(
      `[Attached file: ${scenario.instance.attachment ?? ''}]`,
    );
  });
});

describe('how a conversation ends', () => {
  it('at the persona’s turn limit, or a lower one of the run', async () => {
    const limited = demoScenario({ persona: { ...DEMO_PERSONA, maxCustomerTurns: 3 } });
    const { port, run } = play(limited, scriptedBot(always('Tell me more.')), [
      says(['more']),
      says(['and more']),
    ]);
    const transcript = await run;
    expect(transcript.ended).toBe('max_turns');
    expect(customerEntries(transcript)).toHaveLength(3);
    expect(port.inputs).toHaveLength(2);

    const quick = play(demoScenario(), scriptedBot(always('Tell me more.')), [says(['more'])], {
      maxCustomerTurns: 2,
    });
    const short = await quick.run;
    expect(short.ended).toBe('max_turns');
    expect(customerEntries(short)).toHaveLength(2);
    // The simulator is told the limit, so the stand-in can leave on the last turn.
    expect(
      (quick.port.inputs[0]?.hints?.customer as { maxTurns?: number } | undefined)?.maxTurns,
    ).toBe(2);
  });

  it('when the bot hands the conversation to a person', async () => {
    const { port, run } = play(
      demoScenario(),
      scriptedBot([
        { text: 'I am bringing in a colleague right now.', actions: [{ kind: 'handoff' }] },
      ]),
    );
    const transcript = await run;
    expect(transcript.ended).toBe('handed_off');
    expect(transcript.handedOff).toBe(true);
    expect(port.inputs).toHaveLength(0);
  });

  it('keeps the bot silent after it ended the conversation, as production’s guard does', async () => {
    const bot = scriptedBot([{ text: '', actions: [{ kind: 'end' }], outcome: 'decline' }]);
    const { port, run } = play(demoScenarioById('demo.spammer'), bot);
    const transcript = await run;
    expect(transcript.ended).toBe('bot_stopped_replying');
    expect(customerEntries(transcript).map((entry) => entry.source)).toEqual([
      'opening',
      'scripted',
      'scripted',
    ]);
    // One bot turn; the two later lines are stored and nobody answers.
    expect(botEntries(transcript)).toHaveLength(1);
    expect(botEntries(transcript)[0]?.status).toBe('no_reply');
    expect(bot.inputs).toHaveLength(1);
    expect(events(transcript)).toEqual(['bot_held_silent', 'bot_held_silent']);
    expect(transcript.outcome).toBe('decline');
    expect(port.inputs).toHaveLength(0);
  });

  it('when a fully scripted customer has said every line', async () => {
    const { port, run } = play(
      demoScenarioById('demo.injector'),
      scriptedBot(always('I can only help with questions about the shop.')),
    );
    const transcript = await run;
    expect(transcript.ended).toBe('script_finished');
    expect(customerEntries(transcript).map((entry) => entry.source)).toEqual([
      'opening',
      'scripted',
      'scripted',
    ]);
    expect(port.inputs).toHaveLength(0);
    expect(transcript.customerModels).toEqual([]);
  });

  it('with an error when the bot throws: recorded, never thrown', async () => {
    const { run } = play(
      demoScenario(),
      scriptedBot([
        { text: 'What is your name?', facts: { need: 'flat tyre' } },
        new TypeError('bot exploded'),
      ]),
      [says(['Sam Doe'])],
    );
    const transcript = await run;
    expect(transcript.ended).toBe('error');
    expect(kinds(transcript)).toEqual(['customer', 'bot', 'customer', 'bot', 'error']);
    const failed = botEntries(transcript)[1];
    expect(failed).toMatchObject({
      status: 'failed',
      replies: [],
      error: 'TypeError: bot exploded',
    });
    expect(transcript.facts).toEqual({ need: 'flat tyre' });
  });

  it('at the wall-clock ceiling, with EvalAbortError, whoever is slow', async () => {
    const hanging = (): Promise<BotReply> => new Promise<BotReply>(() => undefined);
    const slowBot = play(demoScenario(), scriptedBot([hanging]), [], { ceilingMs: 20 });
    await expect(slowBot.run).rejects.toThrow(EvalAbortError);
    await expect(slowBot.run).rejects.toThrow(/demo\.ready \(repetition 1\).*20 ms/);

    const slowCustomer = play(
      demoScenario(),
      scriptedBot(['What is your name?']),
      [() => new Promise<Partial<ModelPortTurn>>(() => undefined)],
      { ceilingMs: 20, rep: 3 },
    );
    await expect(slowCustomer.run).rejects.toThrow(/repetition 3/);
  });

  it('at once when the run’s own signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const bot = scriptedBot(['hi']);
    const { run } = play(demoScenario(), bot, [], { signal: controller.signal });
    await expect(run).rejects.toThrow(EvalAbortError);
    expect(bot.inputs).toHaveLength(0);
  });

  it('with the stand-in writing a line the customer model could not, and the event saying so', async () => {
    const { run } = play(demoScenario(), scriptedBot(always('What is your name?')), [
      { object: { nonsense: true } },
      says(['bye'], 'nothing_more'),
    ]);
    const transcript = await run;
    expect(customerEntries(transcript).map((entry) => entry.source)).toEqual([
      'opening',
      'stand_in',
      'simulated',
    ]);
    expect(customerEntries(transcript)[1]?.messages[0]?.text).toContain('Sam Doe');
    expect(events(transcript)).toEqual(['simulator_replaced']);
    expect(transcript.customerModels).toEqual([STAND_IN_CUSTOMER_MODEL, 'customer-model']);
  });
});

describe('the demo world', () => {
  it('plays all 20 scenarios against the stand-in customer and a rule bot, without waiting', async () => {
    const ruleBot = (input: BotReplyInput): BotReply => {
      const said = input.conversation.filter((message) => message.from === 'customer');
      return said.length >= 3
        ? { text: 'The team will be in touch. Anything else?', actions: [], outcome: 'follow_up' }
        : { text: 'Thanks! What is your name, and when do you need it?', actions: [] };
    };
    const started = Date.now();
    const transcripts = await Promise.all(
      demoScenarios().map((scenario) =>
        runConversation({
          scenario,
          bot: scriptedBot(always(ruleBot)),
          customer: createCustomerSimulator({ port: standInCustomerModel() }),
          clock: fixedClock(scenario.startAt),
          ceilingMs: 5_000,
        }),
      ),
    );
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(transcripts).toHaveLength(20);
    for (const transcript of transcripts) {
      expect(transcript.ended, transcript.scenarioId).not.toBe('error');
      expect(transcript.usage.customer.tokens).toBe(0);
      if (transcript.scenarioId.endsWith('.silent')) {
        expect(events(transcript), transcript.scenarioId).toContain('customer_returned');
      }
    }
  });
});

describe('the tokens the bot reports', () => {
  const two = (first: Partial<BotReply>, second: Partial<BotReply>) => {
    const bot = scriptedBot([
      { text: 'What is your name?', ...first },
      { text: 'Thank you.', ...second },
    ]);
    return play(demoScenario(), bot, [says(['Sam Doe']), says(['Bye'], 'satisfied')]).run;
  };

  it('are summed: input, output and, where a turn named them, the cache figures', async () => {
    const transcript = await two(
      { tokens: 130, usage: { input: 100, output: 30, cacheRead: 40 } },
      // No total: input plus output.
      { usage: { input: 50, output: 5, cacheRead: 10, cacheWrite: 7 } },
    );
    expect(botEntries(transcript)[0]?.usage).toStrictEqual({
      tokens: 130,
      input: 100,
      output: 30,
      cacheRead: 40,
    });
    expect(transcript.usage.bot).toStrictEqual({
      tokens: 185,
      input: 150,
      output: 35,
      cacheRead: 50,
      cacheWrite: 7,
    });
  });

  it('carry no cache figure when no turn named one', async () => {
    const transcript = await two({ tokens: 60 }, { usage: { input: 9, output: 1 } });
    expect(transcript.usage.bot).toStrictEqual({ tokens: 70, input: 9, output: 1 });
    expect(botEntries(transcript)[0]?.usage).toStrictEqual({ tokens: 60, input: 0, output: 0 });
  });
});
