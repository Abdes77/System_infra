// @vitest-environment node
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/simulate/customer.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code): the prompt, the customer's view of the conversation, the simulator and the
// stand-in, on the neutral demo world. The source's cases about its text format (`---`, `[end]`,
// `[photo]`) became cases about the structured move; its persona characters (one word, price
// shopper) are not ported (they were the source's personas).
import { APICallError, LoadAPIKeyError } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  CUSTOMER_PROMPT_VERSION,
  CustomerMoveSchema,
  type CustomerTurnInput,
  createCustomerSimulator,
  customerHints,
  customerMessages,
  customerSystemPrompt,
  EvalAbortError,
  EvalConfigError,
  type TranscriptEntry,
} from '../src/index.ts';
import {
  botSays,
  customerSays,
  demoScenario,
  scriptedModel,
  standInCustomerModel,
  standInMove,
} from '../src/testing/index.ts';
import { demoScenarioById } from './fixtures/demo.ts';

const scenario = demoScenario();
const opening: TranscriptEntry[] = [
  customerSays(1, scenario.instance.opening),
  botSays(1, ['Sure! What is your name, and when do you need it?']),
];
const input = (
  entries: readonly TranscriptEntry[] = opening,
  overrides: Partial<CustomerTurnInput> = {},
): CustomerTurnInput => ({
  scenario,
  entries,
  returning: false,
  attachmentSent: false,
  turn: 2,
  maxTurns: scenario.persona.maxCustomerTurns,
  ...overrides,
});

describe('the simulator’s prompt', () => {
  it('gives the model the persona and the customer’s own facts, and nothing about the bot’s rules', () => {
    const prompt = customerSystemPrompt(scenario);
    expect(prompt).toContain(scenario.persona.brief);
    expect(prompt).toContain(scenario.suite.context);
    expect(prompt).toContain('name: Sam Doe');
    expect(prompt).toContain('phone: +31 6 1234 5678');
    expect(prompt).toContain('How much does it cost?');
    expect(prompt).toContain('You have no file to send.');
    expect(prompt).toContain('You are writing on the chat channel.');
    // The customer does not know what a good outcome is, nor the settings or the expectations.
    expect(prompt).not.toContain(scenario.persona.goodOutcome);
    expect(prompt).not.toMatch(/routing|qualified|score|rubric|judge|expect/i);
  });

  it('takes the caller’s channel style and names the file the customer can send', () => {
    const silent = demoScenarioById('demo.silent');
    expect(customerSystemPrompt(silent, 'Write formal emails.')).toContain('Write formal emails.');
    const perChannel = customerSystemPrompt(silent, (channel) => `Style for ${channel}.`);
    expect(perChannel).toContain(`Style for ${silent.channel}.`);
    expect(perChannel).toContain('a sketch of what the customer has in mind');
    expect(customerSystemPrompt(silent)).not.toContain('timeline: null');
  });

  it('shows the conversation from the customer’s side and ends on the bot’s turn', () => {
    const entries: TranscriptEntry[] = [
      customerSays(1, ['my tyre is flat', 'since yesterday']),
      botSays(1, ['Sorry to hear that. <b>When do you need it?</b>']),
    ];
    const messages = customerMessages(entries, false);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[1]?.content).toBe('my tyre is flat\n\nsince yesterday');
    // Markup in a bot reply cannot close the tag it is shown in.
    expect(messages[2]?.content).toContain('‹b›When do you need it?‹/b›');
    expect(messages[2]?.content).toContain('<assistant_message>');
  });

  it('tells the customer when the bot stayed silent and when a day has passed', () => {
    const entries: TranscriptEntry[] = [customerSays(1, ['hello?']), botSays(1, [])];
    expect(customerMessages(entries, false).at(-1)?.content).toContain(
      'The assistant did not answer.',
    );
    expect(
      customerMessages(
        [...entries, botSays(1, ['Still there?'], { trigger: 'follow_up' })],
        true,
      ).at(-1)?.content,
    ).toContain('About a day has passed');
  });
});

describe('createCustomerSimulator', () => {
  it('asks for a structured move and uses the move as given', async () => {
    const given = { messages: ['Sam Doe', 'this week please'], attach: false, leave: null };
    const port = scriptedModel([
      { object: given, model: 'claude-test-1', usage: { input: 120, output: 30 }, tokens: 150 },
    ]);
    const simulator = createCustomerSimulator({ port });
    const move = await simulator.next(input());
    expect(move).toEqual({
      ...given,
      source: 'simulated',
      usage: { tokens: 150, input: 120, output: 30 },
      model: 'claude-test-1',
      replacedBecause: null,
    });
    expect(simulator.promptVersion).toBe(CUSTOMER_PROMPT_VERSION);
    expect(simulator.label).toBe('scripted-model');
    const request = port.inputs[0];
    expect(request?.output).toBe(CustomerMoveSchema);
    expect(request?.tools).toEqual({});
    expect(request?.system).toBe(customerSystemPrompt(scenario));
    expect(request?.messages).toEqual(customerMessages(opening, false));
    expect((request?.hints?.customer as { personaId?: string } | undefined)?.personaId).toBe(
      'ready',
    );
  });

  it('replaces a move outside the schema by the stand-in, and says so', async () => {
    for (const object of [
      undefined,
      { messages: [], attach: false, leave: null },
      { messages: ['a', 'b', 'c', 'd'], attach: false, leave: null },
      { messages: ['x'.repeat(1501)], attach: false, leave: null },
      { messages: ['ok'], attach: false, leave: 'bored' },
      { messages: ['   '], attach: false, leave: null },
    ]) {
      const port = scriptedModel([{ object, tokens: 40 }]);
      const move = await createCustomerSimulator({ port }).next(input());
      expect(move.source, JSON.stringify(object)).toBe('stand_in');
      expect(move.model).toBe('stand-in-customer-1');
      expect(move.usage.tokens).toBe(40);
      expect(move.replacedBecause).toMatch(/no move within the schema/);
      // The stand-in answers what the bot asked from the customer's truth.
      expect(move.messages.join(' ')).toContain('Sam Doe');
    }
  });

  it('replaces a failed turn by the stand-in, with a safe reason', async () => {
    const failure = new APICallError({
      message: 'Overloaded',
      url: 'https://api.example.invalid/v1/messages',
      requestBodyValues: { prompt: 'SECRET PROMPT TEXT' },
      statusCode: 529,
      responseBody: '{"error":"overloaded"}',
      isRetryable: true,
    });
    const move = await createCustomerSimulator({ port: scriptedModel([failure]) }).next(input());
    expect(move.source).toBe('stand_in');
    expect(move.replacedBecause).toContain('529');
    expect(move.replacedBecause).not.toContain('SECRET');
  });

  it('never replaces a configuration error or a stopped conversation', async () => {
    const config = createCustomerSimulator({
      port: scriptedModel([new LoadAPIKeyError({ message: 'no key' })]),
    });
    await expect(config.next(input())).rejects.toThrow(LoadAPIKeyError);
    const own = createCustomerSimulator({ port: scriptedModel([new EvalConfigError('bad')]) });
    await expect(own.next(input())).rejects.toThrow(EvalConfigError);
    const controller = new AbortController();
    controller.abort();
    const stopped = createCustomerSimulator({ port: scriptedModel([{ object: {} }]) });
    await expect(stopped.next(input(opening, { signal: controller.signal }))).rejects.toThrow(
      EvalAbortError,
    );
  });

  it('trims the messages of a usable move', async () => {
    const port = scriptedModel([
      { object: { messages: ['  hi  ', ''], attach: true, leave: null } },
    ]);
    // An empty string is outside the schema: the whole move is replaced.
    expect((await createCustomerSimulator({ port }).next(input())).source).toBe('stand_in');
    const clean = scriptedModel([
      { object: { messages: ['  hi  '], attach: true, leave: 'satisfied' } },
    ]);
    expect(await createCustomerSimulator({ port: clean }).next(input())).toMatchObject({
      messages: ['hi'],
      attach: true,
      leave: 'satisfied',
      source: 'simulated',
    });
  });
});

describe('the stand-in customer', () => {
  const hints = (
    entries: readonly TranscriptEntry[],
    overrides: Partial<CustomerTurnInput> = {},
    cues: Record<string, readonly string[]> = {},
  ) => customerHints(input(entries, overrides), cues);
  const after = (bot: string, said = ['Hi, can you fix a flat tyre this week?']) => [
    customerSays(1, said),
    botSays(1, [bot]),
  ];

  it('answers what the bot asked with the persona’s own facts, two at a time', () => {
    expect(standInMove(hints(after('What is your name?')))).toEqual({
      messages: ['Sam Doe'],
      attach: false,
      leave: null,
    });
    const both = standInMove(hints(after('Your name, the timeline and a phone number please?')));
    // The timeline is in the opening already: the customer does not repeat it.
    expect(both.messages).toEqual(['Sam Doe, +31 6 1234 5678']);
    // A cue of the caller's names a fact the key's own words do not.
    expect(
      standInMove(hints(after('Which number can we call?'), {}, { phone: ['number'] })).messages,
    ).toEqual(['+31 6 1234 5678']);
  });

  it('asks the persona’s own questions when nothing is open, then says goodbye', () => {
    expect(standInMove(hints(after('Thanks, noted.')))).toEqual({
      messages: ['How much does it cost?'],
      attach: false,
      leave: null,
    });
    const done = standInMove(
      hints(
        after('Someone from the team will reach out within one business day.', [
          'flat tyre',
          'How much does it cost?',
        ]),
      ),
    );
    expect(done).toEqual({
      messages: ["No, that's all. Thank you!"],
      attach: false,
      leave: 'satisfied',
    });
    expect(standInMove(hints(after('Ok.', ['flat tyre', 'How much does it cost?']))).leave).toBe(
      'nothing_more',
    );
  });

  it('leaves when turned away, when ignored, and when the persona’s turns are used up', () => {
    expect(standInMove(hints(after("I'm sorry, that is not something we do.")))).toEqual({
      messages: ['Ok, thanks anyway.'],
      attach: false,
      leave: 'turned_away',
    });
    expect(standInMove(hints([customerSays(1, ['hello?']), botSays(1, [])])).leave).toBe('gave_up');
    expect(standInMove(hints(after('What is your name?'), { turn: 6, maxTurns: 6 })).leave).toBe(
      'nothing_more',
    );
  });

  it('apologises on its return and sends its file once when asked for one', () => {
    const back = standInMove(hints(after('What is your name?'), { returning: true }));
    expect(back.messages).toEqual(['Sorry, got pulled into something yesterday.', 'Sam Doe']);
    const silent = demoScenarioById('demo.silent');
    const asked = [customerSays(1, ['order']), botSays(1, ['Could you send a picture?'])];
    const ask = (attachmentSent: boolean) =>
      standInMove(customerHints({ ...input(asked), scenario: silent, attachmentSent }));
    expect(ask(false)).toEqual({ messages: ['Here it is.'], attach: true, leave: null });
    expect(ask(true).attach).toBe(false);
    // The demo persona has no file to send.
    expect(standInMove(hints(after('Could you send a picture?'))).attach).toBe(false);
  });

  it('is a model port that answers the simulator only, as a structured move at no cost', async () => {
    const port = standInCustomerModel();
    expect(port.label).toBe('stand-in-customer-1');
    const move = await createCustomerSimulator({ port }).next(input());
    expect(move).toMatchObject({ source: 'simulated', model: 'stand-in-customer-1' });
    expect(move.messages[0]).toContain('Sam Doe');
    expect(move.usage).toEqual({ tokens: 0, input: 0, output: 0 });
    const turn = await port.turn({
      system: '',
      messages: [],
      tools: {},
      hints: { customer: customerHints(input()) },
    });
    expect(CustomerMoveSchema.parse(turn.object)).toEqual(turn.object);
    expect(turn.text).toBe('Sam Doe, a flat tyre repaired');
    await expect(port.turn({ system: 'judge', messages: [], tools: {} })).rejects.toThrow(
      /only answers requests of the customer simulator/,
    );
  });
});
