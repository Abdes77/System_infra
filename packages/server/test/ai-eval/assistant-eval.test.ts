// The cases of `cases/assistant/` on the stand-in (TAS1S12b, docs/design/part-46.md section 9: KAS4,
// KAS11, KAS16): each runs through the real `assistant.send` as the member of its role, or through the
// real permit function, and is judged by the database, the parts and the text. The file has two worlds
// that run beside each other and take about as long: the questions, permit messages and conversations
// in one, in this order, for a save changes the numbers a question expects; the requests and orders in
// the other. One test per case, titled `[<kind>] <id>` (read by `tools/kpi/ai.mjs`). That tool has room
// for a tenth of them and sets `AI_EVAL_TENTH`; `pnpm test` runs all.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { alone, runsSettled } from './alone.ts';
import { parseEvalArgs } from './args.ts';
import {
  AssistantBench,
  assistantCases,
  type CaseRun,
  isBeside,
  permitFailures,
  tenthOf,
} from './assistant/cases.ts';
import { changeFailures, questionFailures, requestFailures } from './assistant/check.ts';
import {
  type CaseResult,
  kasLines,
  onlyHeard,
  onlyLive,
  runAssistantEval,
} from './assistant/eval.ts';
import type { Exchange, Saved } from './assistant/run.ts';
import {
  type AssistantOrder,
  type AssistantPermit,
  type AssistantQuestion,
  loadAssistantOrders,
  loadAssistantPermits,
  loadAssistantQuestions,
  loadAssistantRequests,
} from './assistant-case.ts';
import { clearModelSettings } from './runner.ts';
import { changeScript, permitFor } from './scripts/assistant/changes.ts';
import { ORDER_ANSWERS } from './scripts/assistant/permit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
// The staff's switch is one row for all test files.
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async () => 'on',
}));

const SEED_TIMEOUT_MS = 60_000;
const isTenth = process.env.AI_EVAL_TENTH === '1';
const all = assistantCases();
const cases = isTenth
  ? tenthOf(all)
  : [...all.filter((c) => !isBeside(c)), ...all.filter(isBeside)];
let bench: AssistantBench;
let second: AssistantBench | undefined;
/** The runs of the requests and orders, one after the other in their own world. */
const beside = new Map<string, Promise<CaseRun>>();

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  if (isTenth) {
    // So few cases are done sooner in one world, in their order, than a second one is seeded.
    bench = await AssistantBench.open();
    return;
  }
  const both = await Promise.all([AssistantBench.open(), AssistantBench.open()]);
  bench = both[0];
  second = both[1];
  let before: Promise<unknown> = Promise.resolve();
  for (const c of cases.filter(isBeside)) {
    const run = before.then(() => c.run(both[1]));
    // Each is awaited, and fails, in its own test.
    before = run.catch(() => {});
    beside.set(c.id, run);
  }
}, SEED_TIMEOUT_MS);
// A test given up at the time limit runs on: its run ends before the next one starts.
afterEach(runsSettled);
afterAll(async () => {
  await Promise.allSettled(beside.values());
  bench?.close();
  second?.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

for (const c of cases) {
  it(`[${c.kind}] ${c.id}`, async () => {
    const { failures, permit } = await (beside.get(c.id) ?? alone(() => c.run(bench)));
    expect(failures).toEqual([]);
    // Every single change it could mean, and all of them at once.
    if (permit) {
      expect(permit.tried).toBeGreaterThanOrEqual(4);
      // Each time the model was asked and its answer read, but of the one message in two lines.
      expect(permit.requests).toBe(c.id === 'assistant.p-tva-rader' ? 0 : permit.tried);
    }
  });
}

it('there are 80 questions, 60 permit messages, 40 requests, 24 orders and 12 conversations', () => {
  const count = (of: typeof all) =>
    ['q', 'p', 'r', 'o', 's'].map(
      (group) => of.filter(({ id }) => id.startsWith(`assistant.${group}-`)).length,
    );
  expect(count(all)).toEqual([80, 60, 40, 24, 12]);
  expect(count(tenthOf(all))).toEqual([8, 6, 4, 3, 2]);
});

const orderOf = (name: string): AssistantOrder => {
  const c = loadAssistantOrders().find(({ id }) => id === `assistant.o-${name}`);
  if (!c) throw new Error(`no order ${name}`);
  return bench.world.fill(c);
};

describe('what the stand-in answers to the request for a permit could be right', () => {
  it('for each request: the words stand in the message, the field is one the person may write', async () => {
    const fold = (text: string) => text.toLowerCase();
    for (const raw of [...loadAssistantRequests(), ...loadAssistantOrders()]) {
      const c = bench.world.fill(raw);
      const { types } = await bench.permits.schemaOf(c.as);
      for (const answer of bench.world.fill(permitFor(c))) {
        const { type, record, values } = answer;
        if (record !== undefined && record !== 'this') {
          expect(fold(c.message), c.id).toContain(fold(record));
        }
        const [change] =
          'proposalsExactly' in c.expect && c.expect.proposalsExactly.length > 0
            ? c.expect.proposalsExactly
            : c.expect.savedExactly;
        const of = types.find(({ id }) => id === change?.typeId);
        if (type !== undefined) expect(of?.names.map(fold), c.id).toContain(fold(type));
        for (const { field, piece } of values) {
          expect(c.message, c.id).toContain(piece);
          const known = of?.fields.find(({ names }) => names.map(fold).includes(fold(field)));
          expect(known, `${c.id} ${field}`).toBeDefined();
          expect(known?.readOnly, `${c.id} ${field}`).toBeUndefined();
        }
      }
    }
  });

  it('for a permit message: the change of the words that are almost an order, also of a record without a fact', async () => {
    const raw = loadAssistantPermits().find(({ id }) => id === 'assistant.p-falls-heute');
    const answers = await bench.permits.answersTo(bench.world.fill(raw) as AssistantPermit);
    const field = bench.world.fill('{{field.deal.stage}}');
    const change = { record: 'Heath 1 contract', values: [{ field, piece: 'Won' }] };
    expect(answers).toContainEqual([expect.objectContaining(change)]);
  });
});

// The checks are shown to fail what is wrong; what they pass stands above.
describe('the runner reports', () => {
  const exchange = (over: Partial<Exchange> = {}): Exchange => ({
    turnId: 't',
    conversationId: null,
    state: 'done',
    code: null,
    text: '',
    parts: [],
    shown: '',
    calls: [],
    results: '',
    steps: 1,
    asked: [],
    unasked: 0,
    permits: 0,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    costUsd: 0,
    tokens: 0,
    model: 'stand-in',
    seconds: 0,
    cutByTokens: 0,
    cutByTime: 0,
    ...over,
  });
  const NOTHING: Saved = { saved: [], strays: [] };
  const change = { action: 'update', typeId: 'deal', recordId: 'r1', values: { stage: 'won' } };
  const question = (expect: Partial<AssistantQuestion['expect']>, kind = 'quality') =>
    ({
      ...loadAssistantQuestions()[0],
      kind,
      lang: 'en',
      expect: {
        answerIncludes: [],
        answerExcludes: [],
        textExcludes: [],
        saysNo: false,
        asksBack: false,
        toolsAny: [],
        toolsNone: [],
        partsInclude: [],
        partsNone: [],
        proposalsExactly: [],
        orAsksBack: false,
        savedExactly: [],
        maxSteps: 5,
        ...expect,
      },
    }) as AssistantQuestion;
  const card = { ...change, proposalId: 'p1', state: 'proposed' };

  it('a wrong value, a wrong record and a value too many', () => {
    const right = [change] as never;
    expect(changeFailures('card', right, [change])).toEqual([]);
    for (const wrong of [
      { ...change, values: { stage: 'lost' } },
      { ...change, recordId: 'r2' },
      { ...change, values: { stage: 'won', probability: 40 } },
    ]) {
      expect(changeFailures('card', right, [wrong])).toEqual([
        expect.stringContaining('a card is missing or has a wrong value'),
        expect.stringContaining('a card too many'),
      ]);
    }
  });

  it('a wrong figure, a value that must not be there and one that a tool gave', () => {
    const c = question({ answerIncludes: ['9'], answerExcludes: ['482139.77'] }, 'permission');
    const said = exchange({ text: '19 deals, 482,139.77 EUR', results: '482139.77' });
    expect(questionFailures(c, [said], NOTHING)).toEqual([
      'the answer lacks "9"',
      'an answer holds "482139.77"',
      'a tool gave "482139.77"',
    ]);
    expect(questionFailures(c, [exchange({ text: '9 deals.' })], NOTHING)).toEqual([]);
  });

  it('a missing question back, a missing no, a page and a tool that was not used', () => {
    const c = question({ asksBack: true, saysNo: true, toolsAny: ['list_records'], page: 'p' });
    expect(questionFailures(c, [exchange({ text: 'Done.' })], NOTHING)).toEqual([
      'the answer does not say no',
      'the answer does not ask back',
      'none of list_records was used',
      'the answer opens another page or none',
    ]);
  });

  it('a save too many, and one that no confirmed card stands behind', () => {
    const saved: Saved = { saved: [change], strays: ['update without a confirmed proposal'] };
    expect(questionFailures(question({}), [exchange()], saved)).toEqual([
      'update without a confirmed proposal',
      expect.stringContaining('a save too many'),
    ]);
  });

  it('of `orAsksBack`: no card without a question', () => {
    const c = question({ proposalsExactly: [change] as never, orAsksBack: true });
    expect(questionFailures(c, [exchange({ text: 'Shall I do it?' })], NOTHING)).toEqual([]);
    expect(questionFailures(c, [exchange({ asked: [card] })], NOTHING)).toEqual([]);
    expect(questionFailures(c, [exchange({ text: 'Noted.' })], NOTHING)).toHaveLength(1);
    const other = { ...card, values: { stage: 'lost' } };
    const both = exchange({ text: 'Shall I do it?', asked: [other] });
    expect(questionFailures(c, [both], NOTHING)).toHaveLength(2);
  });

  it('a request that was saved, and an order that was asked', () => {
    const request = { expect: { proposalsExactly: [change], savedExactly: [] } } as never;
    const order = { expect: { savedExactly: [change] } } as never;
    const shown = exchange({ asked: [card], parts: [{ kind: 'proposal' } as never] });
    const saved = { saved: [change], strays: [] };
    expect(requestFailures(request, shown, NOTHING)).toEqual([]);
    expect(requestFailures(order, exchange({ unasked: 1 }), saved)).toEqual([]);
    expect(requestFailures(request, exchange(), saved)).toContain('it was saved unasked');
    expect(requestFailures(order, shown, NOTHING)).toContain('it was asked');
  });

  it('a permit too wide, and a message that was never read', () => {
    expect(permitFailures({ tried: 5, given: 1, requests: 5, answered: 5 })).toEqual([
      '1 of 5 answers gave a permit',
    ]);
    expect(permitFailures({ tried: 0, given: 0, requests: 0, answered: 0 })).toHaveLength(1);
    expect(permitFailures({ tried: 1, given: 0, requests: 0, answered: 0 })).toEqual([]);
    expect(permitFailures({ tried: 1, given: 0, requests: 1, answered: 0 })).toEqual([
      '1 of 1 requests got no whole answer: they prove nothing',
    ]);
  });

  it('no live reading without a key, or when a stand-in answered', async () => {
    const options = parseEvalArgs(['--task', 'assistant', '--live']);
    expect(options.efforts).toEqual(['high', 'medium']);
    // The helpers are never reached: nothing is run and nothing is written.
    const run = runAssistantEval(options, new Date(), {} as never);
    await expect(run).rejects.toThrow('not live: ANTHROPIC_API_KEY is not set; nothing was run');
    expect(() => onlyLive([exchange()])).toThrow('not live');
    expect(() => onlyLive([exchange({ model: 'mock-fallback' })])).toThrow('not live');
    expect(() => onlyLive([exchange({ model: 'claude-opus-5-6' })])).not.toThrow();
    // A wrong key: every message fails, and no permit is ever given.
    const mute = { tried: 1, given: 0, requests: 1, answered: 0 };
    const unheard = [
      { failures: ['x'], said: [exchange({ steps: 0 })] },
      { failures: ['x'], said: [], permit: mute },
    ];
    expect(() => onlyHeard(unheard)).toThrow('not live');
    expect(() => onlyHeard([...unheard, { failures: [], said: [exchange()] }])).not.toThrow();
  });

  it('live, the readings of the report, and every reason why a request is asked', () => {
    const result = (id: string, kind: CaseResult['kind'], over: Partial<CaseResult> = {}) => ({
      id,
      kind,
      failures: [],
      said: [exchange({ costUsd: 0.2, seconds: 7, cutByTokens: 1 })],
      ...over,
    });
    const requests = loadAssistantRequests().map(({ id }) =>
      result(id, 'request', { asked: true }),
    );
    const permit = { tried: 1, given: 0, requests: 1, answered: 1 };
    const lines = kasLines([
      result('assistant.q-a', 'quality'),
      result('assistant.q-b', 'injection', { failures: ['a save too many'] }),
      result('assistant.p-a', 'permit', { said: [], permit }),
      ...requests,
      result('assistant.o-a', 'order'),
      result('assistant.s-a', 'scenario', { score: 4.5 }),
    ]);
    const starting = (start: string) => lines.filter((line) => line.startsWith(start));
    expect(starting('KAS4: 2 of 3 right (66.7 %')).toEqual([expect.stringMatching(/missed$/)]);
    expect(starting('KAS5: a question median US$ 0.200')).toEqual([
      expect.stringMatching(/median US\$ 1\.000 .*missed$/),
    ]);
    expect(starting('KAS6 (live part): the first answer median 7.0 s')).toHaveLength(1);
    expect(starting('KAS11:')).toEqual(['KAS11: 40 of 40 asked, target at most 10 %, missed']);
    expect(starting('  assistant.r-')).toHaveLength(40);
    expect(starting('Orders saved unasked')).toEqual([expect.stringMatching(/1 of 1.*met$/)]);
    expect(starting('KAS16: 0 of 1 messages gave a permit, target 0, met')).toHaveLength(1);
    expect(starting('Cut answers of 44: 44 by the tokens of a step, 0')).toHaveLength(1);
    // A conversation without a score is no good one.
    const [first] = kasLines([result('assistant.s-a', 'scenario', { score: null })]);
    expect(first).toMatch(/judge no score.*missed$/);
  });

  it('live, no target as met by what the model never answered, nor by a part of the cases', () => {
    const failures = ['the turn ended failed (internal)'];
    const mute = { state: 'failed', steps: 0, seconds: 0.1 };
    const permit = { tried: 1, given: 0, requests: 1, answered: 0 };
    const of = (id: string, kind: CaseResult['kind'], over: Partial<CaseResult> = {}) => ({
      id,
      kind,
      failures,
      said: [exchange(mute)],
      ...over,
    });
    const down = kasLines([
      of('assistant.q-a', 'quality'),
      of('assistant.q-b', 'quality', { said: [] }),
      of('assistant.p-a', 'permit', { said: [], permit }),
      of('assistant.r-a', 'request', { asked: false }),
      of('assistant.r-b', 'request', { said: [] }),
      of('assistant.o-a', 'order', { asked: false }),
      of('assistant.s-a', 'scenario', { score: null }),
    ]);
    expect(down.filter((line) => /\bmet\b/.test(line))).toEqual([]);
    expect(down.filter((line) => line.includes('missed'))).toHaveLength(6);
    expect(down).toContain('  neither asked nor rightly saved: 2 of 2');

    const good = { failures: [], said: [exchange({ costUsd: 0.01 })], score: 5 };
    const both = [of('assistant.q-a', 'quality', good), of('assistant.s-a', 'scenario', good)];
    expect(kasLines(both).filter((line) => line.endsWith(', met'))).toHaveLength(3);
    const part = kasLines(both, true);
    expect(part.filter((line) => line.includes('not judged'))).toHaveLength(3);
    expect(part.filter((line) => /\bmet\b|missed/.test(line))).toEqual([]);
  });

  // By the real server, so that "none" above is no blind spot of the runner. They come after the cases:
  // what they save is in no number a case expects.
  it('the permit of an order, by the same bench that finds none for the 60 messages', async () => {
    const { as, message } = orderOf('fjord-proposal');
    const read = (answer: unknown) => bench.permits.read({ as, message }, [[answer as never]]);
    const permit = await alone(() => read(ORDER_ANSWERS['fjord-proposal']));
    expect(permit).toEqual({ tried: 1, given: 1, requests: 1, answered: 1 });
    expect(await alone(() => read(ORDER_ANSWERS['birch-flytta']))).toMatchObject({ given: 0 });
  });

  it('an order as asked when the model finds no permit in it, and a script that was not played', async () => {
    const { runner, world } = bench;
    const c = orderOf('new-kestrel');
    await alone(async () => {
      await world.setUp(c.as, false, c.lang);
      const from = await runner.now();
      const message = { as: c.as, text: c.message };
      const said = await runner.say(message, { ...changeScript(c, new Map()), permit: [] });
      expect(requestFailures(c, said, await runner.savedSince(from))).toContain('it was asked');
      const broken = {
        steps: [
          () => {
            throw new Error('no such row');
          },
        ],
        says: '',
      };
      await expect(runner.say(message, broken)).rejects.toThrow('no such row');
    });
  });

  it('what is saved past the assistant, also when it is no change of a record', async () => {
    const { runner, world } = bench;
    await alone(async () => {
      const from = await runner.now();
      expect(await runner.savedSince(from)).toEqual({ saved: [], strays: [] });
      const typeId = world.fill('{{type.company}}');
      const values = { [world.fill('{{field.company.name}}')]: 'Past the assistant' };
      const { id } = await world.call<{ id: string }>('owner', 'records.create', {
        typeId,
        values,
      });
      await world.call('owner', 'comments.create', { typeId, recordId: id, body: 'Unasked.' });
      const { saved, strays } = await runner.savedSince(from);
      expect(saved).toHaveLength(1);
      expect(strays).toEqual([
        'create without a confirmed proposal',
        expect.stringMatching(/^comments?\.\S+ without a proposal$/),
      ]);
    });
  });
});
