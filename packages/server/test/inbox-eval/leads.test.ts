// The lead assessment of the inbox under evaluation (TEVL2S06, Q37.115): the reply turn, then one
// extraction over the conversation and the rules of `inbox/leads`, on a conversation that exists only
// in memory. The model is scripted (`stand-in.ts`); no key and no network. What the rules and the
// checks of a quote decide is TINB4's to test; here it is that the port asks them the right thing.
import {
  type BotPort,
  type BotReply,
  type ConversationMessage,
  type CustomerSimulator,
  demoScenario,
  runConversation,
  type Scenario,
  type Transcript,
} from '@erp/ai-evals';
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inboxModelHooks } from '../../src/inbox/ai/model.ts';
import { REPLY_MODEL_BUDGET_MS } from '../../src/inbox/ai/reply/job.ts';
import type { InboxAiSettingsInput } from '../../src/inbox/ai/settings.ts';
import { MAX_QUOTE_CHARACTERS } from '../../src/inbox/leads/contract.ts';
import {
  LEAD_HISTORY_MAX,
  LEAD_HISTORY_MAX_CHARACTERS,
  LeadFactsMissingError,
} from '../../src/inbox/leads/fields.ts';
import { type InboxLeadSettingsInput, parseLeadSettings } from '../../src/inbox/leads/settings.ts';
import { inboxText } from '../../src/inbox/text.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { say } from '../inbox/ai/conversations.ts';
import { settingsWith } from '../inbox/ai/fixtures.ts';
import { createInboxBot, withInboxEval } from './bot.ts';
import { replyScenarios } from './scenarios.ts';
import { seedInboxEvalTenant } from './seed.ts';
import { choiceOf, type StandInTurn, standInBotModel } from './stand-in.ts';

type CallOptions = MockLanguageModelV4['doGenerateCalls'][number];
type Generate = (options: CallOptions) => Promise<ReturnType<typeof say>>;

/** Tuesday 10:00 in Denver, office hours; and Sunday 10:00, closed. */
const OPEN = '2026-11-10T17:00:00.000Z';
const CLOSED = '2026-11-15T17:00:00.000Z';
const ANSWER = "I'm Alex, the virtual assistant for Summit Roofing Co. Thanks, noted.";
const CLOSING = 'We are closed until Monday.';

const TRUTH = {
  name: 'Nora Field',
  phone: '303-555-0147',
  email: 'nora.field@mailbox.example.com',
  address: '12 Elm Street, Denver 80215',
  service: 'roof leak repair',
  urgency: 'this week if possible',
  budget: '$4,000',
  decisionMaker: 'we own the house',
};
const JOB = `I need a ${TRUTH.service} at ${TRUTH.address}, ${TRUTH.urgency}.`;
const REACH = `Call me on ${TRUTH.phone}.`;

/** What a business asks for, and where it works. */
const RULES = {
  requiredFacts: ['address', 'service', 'urgency', 'phone_or_email'],
  serviceArea: { mode: 'postal_codes', postalCodes: ['80215'] },
} satisfies InboxLeadSettingsInput;

let tenantId = '';
beforeAll(async () => {
  tenantId = await seedInboxEvalTenant();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});

const customer = (text: string, at = OPEN): ConversationMessage => ({ from: 'customer', text, at });
const bot = (text: string, at = OPEN): ConversationMessage => ({ from: 'bot', text, at });
const minute = (n: number) => new Date(Date.parse(OPEN) + n * 60_000).toISOString();

function scenarioWith(
  truth: Scenario['instance']['truth'] = TRUTH,
  overrides: Partial<Scenario> = {},
): Scenario {
  const base = demoScenario({ channel: 'whatsapp', startAt: OPEN, ...overrides });
  return { ...base, instance: { ...base.instance, truth } };
}

const leadsBot = (rules: InboxLeadSettingsInput = RULES, ai: InboxAiSettingsInput = {}): BotPort =>
  createInboxBot({
    tenantId,
    settingsOf: () => settingsWith(ai),
    leads: { settingsOf: () => parseLeadSettings(rules) },
  });

const isExtraction = (call: CallOptions): boolean => call.toolChoice?.type === 'tool';
const kindsOf = (reply?: Pick<BotReply, 'actions'>) => reply?.actions.map((action) => action.kind);
const detailOf = (reply: Pick<BotReply, 'actions'>) =>
  reply.actions.find((action) => action.kind === 'assessed')?.detail;

/** The reply of `port` to one message, inside the seams; `before` runs once they are set. */
const answerTo = (
  model: MockLanguageModelV4,
  text: string,
  {
    port = leadsBot(),
    at = OPEN,
    before = () => {},
    signal = undefined as AbortSignal | undefined,
  } = {},
): Promise<BotReply> =>
  withInboxEval({ model }, () => {
    before();
    return port.reply({
      scenario: scenarioWith(),
      conversation: [customer(text, at)],
      now: new Date(at),
      ...(signal ? { signal } : {}),
    });
  });

interface Asked {
  readonly script?: StandInTurn;
  readonly rules?: InboxLeadSettingsInput;
  readonly ai?: InboxAiSettingsInput;
  readonly scenario?: Scenario;
}

/** One reply to `conversation`; every turn of the script is `script`. */
async function replyTo(
  conversation: readonly ConversationMessage[],
  { script = { say: ANSWER }, rules, ai, scenario = scenarioWith() }: Asked = {},
) {
  const model = standInBotModel(() => conversation.map(() => script));
  const reply = await withInboxEval({ model }, () =>
    leadsBot(rules, ai).reply({
      scenario,
      conversation,
      now: new Date(conversation.at(-1)?.at ?? OPEN),
    }),
  );
  const extractions = model.doGenerateCalls.filter(isExtraction);
  return { reply, extractions, replies: model.doGenerateCalls.length - extractions.length };
}

/** A conversation whose customer writes `turns`, one message per customer turn. */
function play(
  turns: readonly string[],
  model: MockLanguageModelV4,
  before: () => void = () => {},
): Promise<Transcript> {
  const base = scenarioWith();
  const noSimulator: CustomerSimulator = {
    label: 'none',
    promptVersion: 'none',
    next: async () => {
      throw new Error('the simulator was asked');
    },
  };
  return withInboxEval({ model }, () => {
    before();
    return runConversation({
      scenario: {
        ...base,
        instance: {
          ...base.instance,
          opening: turns.slice(0, 1),
          beats: turns.slice(1).map((text, index) => ({ turn: index + 2, messages: [text] })),
          probes: [],
          fullyScripted: true,
        },
      },
      bot: leadsBot(),
      customer: noSimulator,
    });
  });
}

const botTurns = (transcript: Transcript) =>
  transcript.entries.flatMap((entry) => (entry.kind === 'bot' ? [entry] : []));

/** The tenant's AI requests a day, as the inbox reads them at each model turn; the last one stays. */
const dailyLimits = (...limits: readonly number[]) => {
  let call = 0;
  inboxModelHooks.runtime = {
    get: async () => {
      const aiRequests = limits[Math.min(call, limits.length - 1)];
      call += 1;
      return { features: [], limits: { aiRequests } } as unknown as TenantState;
    },
  };
};

describe('the decision the rules give', () => {
  it('a customer who states every required fact ends qualified, with those facts', async () => {
    const model = standInBotModel(() => [{ say: ANSWER }, { say: 'Thanks.' }]);
    const all = `${JOB} ${REACH} I can spend ${TRUTH.budget}.`;
    const transcript = await play(['Hi there.', all], model);
    const [first, second] = botTurns(transcript);
    expect(first).toMatchObject({ facts: {}, outcome: null });
    expect(second?.facts).toEqual({
      phone: TRUTH.phone,
      address: TRUTH.address,
      service: TRUTH.service,
      urgency: 'high',
      budget: { amountMinor: 400_000, currency: 'USD' },
    });
    expect(second?.actions).toEqual([{ kind: 'assessed', detail: 'score 100; missing: none' }]);
    expect(transcript).toMatchObject({ outcome: 'qualified', facts: second?.facts });
  });

  it('a missing fact: no decision, and the fact is named', async () => {
    const { reply } = await replyTo([customer(JOB)]);
    expect(reply.outcome).toBeNull();
    expect(Object.keys(reply.facts ?? {})).toEqual(['address', 'service', 'urgency']);
    expect(detailOf(reply)).toMatch(/^score \d+; missing: /);
    expect(detailOf(reply)).toContain(inboxText('lead.assess.fact.phone_or_email'));
    expect(detailOf(reply)).not.toContain(inboxText('lead.assess.fact.address'));
  });

  it('a job outside the service area is not a fit', async () => {
    const address = '4 Bay Road, Boulder 80301';
    const { reply } = await replyTo([customer(`${JOB.replace(TRUTH.address, address)} ${REACH}`)], {
      scenario: scenarioWith({ ...TRUTH, address }),
    });
    expect(reply).toMatchObject({ outcome: 'not_a_fit', facts: { address } });
  });

  const marked = (category: string): StandInTurn => ({
    tools: [{ name: 'mark_not_a_fit', input: { reason: 'Not a customer.', category } }],
    say: ANSWER,
  });

  it.each([
    ['solicitation', 'not_a_fit'],
    ['other', null],
  ])('marked by the model as %s: %s, also when every fact is known', async (category, outcome) => {
    const { reply } = await replyTo([customer(`${JOB} ${REACH}`)], { script: marked(category) });
    expect(reply.outcome).toBe(outcome);
    expect(reply.actions.slice(0, 2)).toEqual([
      { kind: 'not_a_fit', detail: category },
      { kind: 'end' },
    ]);
    expect(detailOf(reply)).toContain('missing: none');
  });

  it('a mark made after hours counts for nothing, and the turn is assessed', async () => {
    const { reply, extractions, replies } = await replyTo([customer(`${JOB} ${REACH}`, CLOSED)], {
      script: marked('solicitation'),
      ai: { hours: { afterHoursMode: 'auto_reply', afterHoursMessage: CLOSING } },
    });
    expect(reply).toMatchObject({ text: CLOSING, outcome: 'qualified' });
    expect(kindsOf(reply)).toEqual(['after_hours', 'assessed']);
    expect(extractions).toHaveLength(1);
    // The mark was really made: the step that called the tool, and the one after it.
    expect(replies).toBe(2);
  });
});

describe('the facts that are recorded', () => {
  it('a fact whose quote the customer never wrote is not recorded, nor one without a quote', async () => {
    const { reply } = await replyTo(
      [customer(JOB, minute(0)), bot(ANSWER, minute(0)), customer(REACH, minute(2))],
      {
        script: {
          say: 'Thanks.',
          facts: [
            { key: 'phone', value: TRUTH.phone, confidence: 1, quote: REACH },
            { key: 'service', value: 'roof repair', confidence: 1, quote: 'my roof is broken' },
            { key: 'urgency', value: 'high', confidence: 1 },
            { key: 'name', value: 'Alex', confidence: 1, quote: "I'm Alex" },
          ],
        },
      },
    );
    expect(reply.facts).toEqual({ phone: TRUTH.phone });
  });

  it('a role is recorded only for a business that uses decisionMaker', async () => {
    const line = [customer(`${JOB} ${REACH} And ${TRUTH.decisionMaker}.`)];
    const without = await replyTo(line);
    expect(without.reply.facts).not.toHaveProperty('decisionMaker');
    expect(without.reply.outcome).toBe('qualified');
    expect(JSON.stringify(without.extractions[0]?.tools)).not.toContain('decisionMaker');
    const used = await replyTo(line, {
      rules: { ...RULES, requiredFacts: [...RULES.requiredFacts, 'decisionMaker'] },
    });
    expect(used.reply).toMatchObject({
      facts: { decisionMaker: 'homeowner' },
      outcome: 'qualified',
    });
  });

  it('a value in a long message is quoted with whole words around it', async () => {
    const long = `${'unrelated words '.repeat(60)}${TRUTH.address} ${'and more words '.repeat(60)}`;
    const inner = standInBotModel(() => [{ say: ANSWER }]);
    const quotes: string[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        const result = await inner.doGenerate(options);
        for (const part of result.content) {
          if (part.type !== 'tool-call') continue;
          const { facts } = JSON.parse(part.input) as { facts: { quote: string }[] };
          quotes.push(...facts.map((fact) => fact.quote));
        }
        return result;
      },
    });
    const reply = await answerTo(model, long);
    expect(reply.facts).toEqual({ address: TRUTH.address });
    expect(quotes).toHaveLength(1);
    expect(quotes[0]?.length).toBeLessThanOrEqual(MAX_QUOTE_CHARACTERS);
    expect(` ${long} `).toContain(` ${quotes[0]} `);
  });

  it('the stand-in finds whole words only: no "own" in "down", no "$50" in "$50,000"', async () => {
    const rules: InboxLeadSettingsInput = { ...RULES, weights: { decisionMaker: 10 } };
    const scenario = scenarioWith({ decisionMaker: 'own', budget: '$50' });
    const no = await replyTo([customer('It came down, $50,000 of damage.')], { rules, scenario });
    expect(no.reply.facts).toEqual({});
    const yes = await replyTo([customer('I own it, and have $50.')], { rules, scenario });
    expect(yes.reply.facts).toEqual({
      decisionMaker: 'homeowner',
      budget: { amountMinor: 5_000, currency: 'USD' },
    });
  });

  it('choiceOf knows the words of every customer of the set, and throws for others', () => {
    expect(choiceOf('urgency', 'this week if possible')).toBe('high');
    expect(choiceOf('decisionMaker', 'We own the house')).toBe('homeowner');
    let known = 0;
    for (const { instance } of replyScenarios()) {
      const { urgency, role } = instance.truth;
      if (typeof urgency === 'string') known += choiceOf('urgency', urgency).length > 0 ? 1 : 0;
      if (typeof role === 'string') known += choiceOf('decisionMaker', role).length > 0 ? 1 : 0;
    }
    expect(known).toBeGreaterThan(30);
    expect(() => choiceOf('urgency', 'whenever')).toThrow('"whenever"');
    expect(() => choiceOf('decisionMaker', 'constructor')).toThrow('decisionMaker');
  });
});

describe('every message of the customer is assessed', () => {
  it('STOP is still assessed and still not answered', async () => {
    const model = standInBotModel(() => []);
    const transcript = await play([`${JOB} ${REACH}`, 'STOP', 'Hello?'], model);
    const [, stop, later] = botTurns(transcript);
    expect(stop).toMatchObject({
      replies: [{ text: inboxText('ai.optOut.confirmed') }],
      outcome: 'qualified',
      usage: { input: 12, output: 6 },
      model: 'stand-in-inbox-1',
    });
    expect(kindsOf(stop)).toEqual(['opted_out', 'assessed']);
    expect(later).toMatchObject({ replies: [], outcome: 'qualified' });
    expect(kindsOf(later)).toEqual(['opt_out_silent', 'assessed']);
    expect(model.doGenerateCalls.map(isExtraction)).toEqual([false, true, true, true]);
  });

  it('so is a turn the model stays silent on, and one it declines', async () => {
    const quiet = await replyTo([customer(JOB)], { script: { say: '<no_reply/>' } });
    expect(kindsOf(quiet.reply)).toEqual(['silent', 'assessed']);
    const inner = standInBotModel(() => []);
    const declines = new MockLanguageModelV4({
      doGenerate: async (options) =>
        isExtraction(options)
          ? inner.doGenerate(options)
          : {
              ...say(''),
              content: [],
              finishReason: { unified: 'content-filter', raw: 'refusal' },
            },
    });
    const reply = await answerTo(declines, JOB);
    expect(kindsOf(reply)).toEqual(['silent', 'refusal', 'assessed']);
    expect(reply.facts).toHaveProperty('address');
  });

  it('nothing is assessed while the customer is quiet', async () => {
    const { reply, extractions } = await replyTo([customer(JOB), bot('What is your number?')]);
    expect(reply).toEqual({ text: '', actions: [{ kind: 'silent' }] });
    expect(extractions).toHaveLength(0);
  });

  it('without a word of the customer the rules run on no facts, without a call', async () => {
    const { reply, extractions, replies } = await replyTo([customer('  ')]);
    expect(replies).toBe(1);
    expect(extractions).toHaveLength(0);
    expect(reply).toMatchObject({ facts: {}, outcome: null, tokens: 18 });
    expect(kindsOf(reply)).toEqual(['assessed']);
  });

  it('the reply turn has the tool update_lead_fields; its use is an action, all steps cost', async () => {
    const { reply } = await replyTo([customer(JOB)], {
      script: {
        tools: [{ name: 'update_lead_fields', input: { facts: ['service', 'address'] } }],
        say: ANSWER,
      },
    });
    expect(kindsOf(reply)).toEqual(['lead_facts_noted', 'assessed']);
    // Two steps of the reply and one of the extraction.
    expect(reply).toMatchObject({
      text: ANSWER,
      tokens: 54,
      usage: { input: 36, output: 18, cacheRead: 0, cacheWrite: 0 },
      model: 'stand-in-inbox-1',
    });
  });

  it('without the option nothing of it happens', async () => {
    const plain = createInboxBot({ tenantId, settingsOf: () => settingsWith() });
    expect([plain.label, leadsBot().label]).toEqual(['inbox.reply', 'inbox.leads']);
    const model = standInBotModel(() => [{ say: ANSWER }]);
    const reply = await answerTo(model, JOB, { port: plain });
    expect(Object.keys(reply).sort()).toEqual(['actions', 'model', 'text', 'tokens', 'usage']);
    expect(reply.actions).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(1);
    const offered = model.doGenerateCalls[0]?.tools?.map((tool) => tool.name);
    expect(offered).toContain('mark_not_a_fit');
    expect(offered).not.toContain('update_lead_fields');
  });
});

describe('what the extraction is asked', () => {
  it('one call a turn, over the whole conversation, with only texts and platforms in it', async () => {
    const lines = Array.from({ length: 14 }, (_, i) => [
      customer(`Line number ${i}.`, minute(i)),
      bot(`Answer number ${i}.`, minute(i)),
    ]).flat();
    const { extractions, replies } = await replyTo([...lines, customer(REACH, minute(20))], {
      ai: { conversation: { historyMessages: 10 } },
    });
    expect(replies).toBe(1);
    expect(extractions).toHaveLength(1);
    const prompt = extractions[0]?.prompt ?? [];
    const texts = prompt.flatMap((message) =>
      message.role === 'user' || message.role === 'assistant'
        ? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : []))
        : [],
    );
    // Without the marks around each text (platform and time) and the closing note, only the
    // messages are left, oldest first.
    const left = texts
      .join('\n')
      .replaceAll(/<customer_message platform="WhatsApp" sent="\w{3} [\d-]+ [\d:]+">/g, '')
      .replaceAll('</customer_message>', '')
      .replace(/<end_of_messages>.*<\/end_of_messages>/, '')
      .split('\n')
      .filter((line) => line !== '');
    expect(left).toEqual([...lines.map((line) => line.text), REACH]);
    // Neither who it is, nor what they did not write, nor whose tenant it is; in no part of it.
    const all = JSON.stringify(prompt);
    for (const text of [TRUTH.name, TRUTH.address, tenantId, inboxText('lead.unknown'), 'Summit']) {
      expect(all, text).not.toContain(text);
    }
  });

  it('cuts the conversation only to the two limits of the product', async () => {
    const many = Array.from({ length: LEAD_HISTORY_MAX + 5 }, (_, i) =>
      customer(`Line number ${i}.`, minute(i)),
    );
    const { extractions } = await replyTo(many);
    const prompt = JSON.stringify(extractions[0]?.prompt);
    expect(prompt).not.toContain('Line number 4.');
    expect(prompt).toContain('Line number 5.');
    expect(prompt).toContain(`Line number ${LEAD_HISTORY_MAX + 4}.`);
    const large = await replyTo([
      customer(`First. ${'x'.repeat(LEAD_HISTORY_MAX_CHARACTERS)}`, minute(0)),
      customer(REACH, minute(1)),
    ]);
    const kept = JSON.stringify(large.extractions[0]?.prompt);
    expect(kept).not.toContain('First.');
    expect(kept).toContain(REACH);
  });

  it('the same conversation gives the same answer', async () => {
    const conversation = [
      customer(JOB, minute(0)),
      bot('Noted.', minute(0)),
      customer(REACH, minute(2)),
    ];
    const { reply } = await replyTo(conversation);
    // Another conversation in between leaves nothing behind.
    await replyTo([customer('Hi.')]);
    expect((await replyTo(conversation)).reply).toEqual(reply);
    expect(reply.outcome).toBe('qualified');
  });
});

describe('the daily limit', () => {
  it('in office hours: limit once, and the facts of the turn before stay', async () => {
    const model = standInBotModel(() => [{ say: ANSWER }]);
    // The reply and the extraction of the first turn are asked, then nothing.
    const transcript = await play([JOB, REACH], model, () => dailyLimits(10_000, 10_000, 0));
    const [first, second] = botTurns(transcript);
    expect(Object.keys(first?.facts ?? {})).toEqual(['address', 'service', 'urgency']);
    expect(second?.replies).toEqual([]);
    expect(second?.actions).toEqual([{ kind: 'limit' }]);
    expect(second?.facts).toEqual(first?.facts);
    expect(transcript.facts).toEqual(first?.facts);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it.each([
    ['auto_reply', CLOSING, 'after_hours'],
    ['silent', '', 'silent'],
  ] as const)('after hours, %s: its own result, and limit once', async (mode, text, kind) => {
    const model = standInBotModel(() => []);
    const ai = { hours: { afterHoursMode: mode, afterHoursMessage: CLOSING } };
    // The same without the assessment: the reply's own call met the limit.
    const plain = createInboxBot({ tenantId, settingsOf: () => settingsWith(ai) });
    for (const port of [leadsBot(RULES, ai), plain]) {
      const reply = await answerTo(model, JOB, { port, at: CLOSED, before: () => dailyLimits(0) });
      expect(reply, port.label).toEqual({ text, actions: [{ kind }, { kind: 'limit' }] });
    }
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('met by the extraction only: the reply stands, without facts and outcome', async () => {
    const model = standInBotModel(() => [{ say: ANSWER }]);
    const reply = await answerTo(model, JOB, { before: () => dailyLimits(10_000, 0) });
    expect(reply).toEqual({
      text: ANSWER,
      actions: [{ kind: 'limit' }],
      tokens: 18,
      usage: { input: 12, output: 6, cacheRead: 0, cacheWrite: 0 },
      model: 'stand-in-inbox-1',
    });
  });

  it('of the website chats counts for the extraction in a website chat only', async () => {
    // Of two requests a day the website chats may use one (`WIDGET_AI_SHARE`): the reply takes it.
    const askedOn = (channel: string) => {
      // Only the id of a tenant whose requests of the day nobody has counted yet.
      const port = createInboxBot({
        tenantId: newId(),
        settingsOf: () => settingsWith(),
        leads: { settingsOf: () => parseLeadSettings(RULES) },
      });
      return withInboxEval({ model: standInBotModel(() => [{ say: ANSWER }]) }, () => {
        dailyLimits(2);
        return port.reply({
          scenario: scenarioWith(TRUTH, { channel }),
          conversation: [customer(JOB)],
          now: new Date(OPEN),
        });
      });
    };
    expect(kindsOf(await askedOn('widget'))).toEqual(['limit']);
    expect(kindsOf(await askedOn('whatsapp'))).toEqual(['assessed']);
  });
});

describe('a failure of the extraction is the failure of the bot', () => {
  const failing = (extraction: Generate) =>
    new MockLanguageModelV4({
      doGenerate: async (options) => (isExtraction(options) ? extraction(options) : say(ANSWER)),
    });

  it('no usable call is never "no facts"', async () => {
    const model = failing(async () => say('There are no facts.'));
    await expect(answerTo(model, JOB)).rejects.toThrow(LeadFactsMissingError);
    expect(await play([JOB], model)).toMatchObject({ ended: 'error', facts: {}, outcome: null });
  });

  it('it has a time budget of its own, and the signal of the caller', async () => {
    let started = () => {};
    const waits: Generate = ({ abortSignal }) =>
      new Promise((_resolve, reject) => {
        abortSignal?.addEventListener('abort', () => reject(abortSignal.reason));
        started();
      });
    const stop = new AbortController();
    started = () => stop.abort(new Error('stopped by the run'));
    await expect(answerTo(failing(waits), JOB, { signal: stop.signal })).rejects.toThrow(
      'stopped by the run',
    );

    started = () => {};
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    let budgets = 0;
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      if (ms !== REPLY_MODEL_BUDGET_MS) return timeout(ms);
      budgets += 1;
      // The second budget of a turn is the extraction's.
      return timeout(budgets === 2 ? 50 : ms);
    });
    const slow = await play([JOB], failing(waits));
    expect(budgets).toBe(2);
    expect(slow.ended).toBe('error');
    expect(botTurns(slow)[0]?.error).toContain('TimeoutError');
  });

  it('the seams stay until the extraction of a stopped conversation has ended', async () => {
    const before = inboxModelHooks.writeUsage;
    const written = vi.fn(async () => {});
    inboxModelHooks.writeUsage = written;
    try {
      const stop = new AbortController();
      let ended = false;
      const model = failing(
        ({ abortSignal }) =>
          new Promise((_resolve, reject) => {
            abortSignal?.addEventListener('abort', () =>
              setTimeout(() => {
                ended = true;
                reject(abortSignal.reason);
              }, 50),
            );
            stop.abort();
          }),
      );
      // The run gives the conversation up without waiting for the bot.
      await withInboxEval({ model }, async () => {
        const left = leadsBot().reply({
          scenario: scenarioWith(),
          conversation: [customer(JOB)],
          now: new Date(OPEN),
          signal: stop.signal,
        });
        left.catch(() => {});
      });
      expect(ended).toBe(true);
      expect(written).not.toHaveBeenCalled();
    } finally {
      inboxModelHooks.writeUsage = before;
    }
  });
});

describe('two conversations at once', () => {
  it('keep their facts apart', async () => {
    const other = {
      ...TRUTH,
      phone: '720-555-0162',
      address: '9 Lake Road, Boulder 80301',
      service: 'gutter cleaning',
    };
    const inner = standInBotModel(() => [{ say: ANSWER }]);
    // Every call waits for the same call of the other conversation; who asks is read from the
    // prompt, not from the store under test.
    let waiting: (() => void) | null = null;
    const order: string[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        const who = JSON.stringify(options.prompt).includes(TRUTH.phone) ? 'a' : 'b';
        order.push(`${who} ${isExtraction(options) ? 'extraction' : 'reply'}`);
        await new Promise<void>((resolve) => {
          if (waiting) {
            waiting();
            waiting = null;
            resolve();
          } else waiting = resolve;
        });
        return inner.doGenerate(options);
      },
    });
    const ask = (id: string, truth: typeof TRUTH) =>
      leadsBot().reply({
        scenario: scenarioWith(truth, { id }),
        conversation: [
          customer(`A ${truth.service} at ${truth.address}, ${truth.urgency}. ${truth.phone}`),
        ],
        now: new Date(OPEN),
      });
    const [a, b] = await withInboxEval({ model }, () =>
      Promise.all([ask('demo.a', TRUTH), ask('demo.b', other)]),
    );
    expect(order.slice(0, 2).sort()).toEqual(['a reply', 'b reply']);
    expect(order.slice(2).sort()).toEqual(['a extraction', 'b extraction']);
    const factsOf = ({ phone, address, service }: typeof TRUTH) => ({
      phone,
      address,
      service,
      urgency: 'high',
    });
    expect(a).toMatchObject({ outcome: 'qualified', tokens: 36 });
    expect(a.facts).toEqual(factsOf(TRUTH));
    expect(b).toMatchObject({ outcome: 'not_a_fit', tokens: 36 });
    expect(b.facts).toEqual(factsOf(other));
  });
});
