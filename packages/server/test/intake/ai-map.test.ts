// The call of AI intake mapping (TIMPAS04, Q40.64 and Q40.65): one turn at most, a valid plan
// whatever the model or the credit does, going on with what a store kept, and what it costs. On the
// stand-in and on a stubbed `fetch`: no model is asked anything.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withConn } from '@erp/db/testing';
import {
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planSchema,
  proposePlan,
  type TargetType,
} from '@erp/intake';
import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import {
  type AskModelInput,
  askModel,
  type MockStep,
  ModelUnavailableError,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import {
  DATABASE_GRACE_MS,
  intakeAiHooks,
  type ProposeInput,
  type ProposeResult,
  proposeWithModel,
  RULES_RESERVE_MS,
  TIME_LIMIT_MS,
} from '../../src/intake/ai-map.ts';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import type { MapSamples, MapTable, ToAsk } from '../../src/intake/ai-map-request.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { seedTenant } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { grant } from '../ai/support.ts';

vi.mock('@erp/intake', async (load) => {
  const actual = await load<typeof import('@erp/intake')>();
  return { ...actual, proposePlan: vi.fn(actual.proposePlan) };
});
vi.mock('../../src/intake/ai-map-answer.ts', async (load) => {
  const actual = await load<typeof import('../../src/intake/ai-map-answer.ts')>();
  return { ...actual, mergeProposal: vi.fn(actual.mergeProposal) };
});
const rulesRuns = vi.mocked(proposePlan);

// ---- the file

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
};
const NEW_FIELDS: ProposeHints = { ...HINTS, allowNewFields: true };

function mapTable(name: string, cells: Record<string, (string | null)[]>): MapTable {
  const columns = Object.keys(cells);
  const size = Math.max(0, ...Object.values(cells).map((list) => list.length));
  const rows = Array.from({ length: size }, (_, r) =>
    columns.map((column) => cells[column]?.[r] ?? null),
  );
  const table = { name, columns, rows };
  return { table, profiles: detectColumns(table) };
}
/** Columns `<prefix>0` and on that no rule knows, with texts of their own. */
const unknownColumns = (prefix: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, n) => [
      `${prefix}${n}`,
      [`${prefix} ${n} alpha`, `${prefix} ${n} beta`, `${prefix} ${n} gamma`],
    ]),
  );
const NAMES = {
  'First name': ['Anna', 'Bo', 'Cia'],
  'Last name': ['Alm', 'Berg', 'Ceder'],
  Email: ['anna@example.com', 'bo@example.com', 'cia@example.com'],
  Phone: ['+46701234567', '+46701234568', '+46701234569'],
};
/** So many columns the rules know that a table with 13 unknown ones is still of persons. */
const MORE = {
  Mobile: ['+46731234567', '+46731234568', '+46731234569'],
  'Postal code': ['111 22', '222 33', '333 44'],
  City: ['Stockholm', 'Uppsala', 'Lund'],
  Country: ['Sverige', 'Norge', 'Danmark'],
  Language: ['Swedish', 'English', 'Swedish'],
  Newsletter: ['yes', 'no', 'yes'],
  Status: ['Lead', 'Customer', 'Lead'],
};
/** Persons to the rules, with two columns they do not know. */
const people = (name = 'People', more: Record<string, (string | null)[]> = {}) =>
  mapTable(name, {
    ...NAMES,
    Zorg: ['Glazier', 'Fitter', 'Welder'],
    Blip: ['North gate', 'South gate', 'East gate'],
    ...more,
  });
/** A table the rules know nothing of. */
const stuff = (name = 'Stuff', count = 2) => mapTable(name, unknownColumns('q', count));

const rulesOf = (tables: MapTable[], hints = HINTS) =>
  proposePlan({ tables, targets: TARGETS, dictionary, hints });
/** What the rules make of tables that somebody said hold persons. */
const personsPlan = (tables: MapTable[], hints = HINTS): IntakePlan =>
  proposePlan({
    tables,
    targets: TARGETS,
    dictionary,
    hints,
    types: Object.fromEntries(tables.map(({ table }) => [table.name, 'person'])),
  }).plan;
const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });
const object = (source: string, fields: PlanField[] = [], typeKey = 'person'): PlanObject => ({
  source,
  target: { typeKey },
  match: { by: 'link' },
  fields,
});
const text = (column: string, fieldKey: string): PlanField => ({
  to: { fieldKey },
  from: { column },
  transform: { kind: 'text' },
  onError: 'skip_value',
});
/** The key a column fills, by name. */
const filledBy = (plan: IntakePlan, source: string): Record<string, string> =>
  Object.fromEntries(
    (plan.objects.find((one) => one.source === source)?.fields ?? []).flatMap(({ to, from }) =>
      'column' in from
        ? [[from.column, 'fieldKey' in to ? to.fieldKey : 'newField' in to ? 'new' : 'owner']]
        : [],
    ),
  );

// ---- the answer

type AnswerTable = MapAnswer['tables'][number];
type AnswerField = AnswerTable['fields'][number];
const item = (column: string, fieldKey: string, over: Partial<AnswerField> = {}): AnswerField => ({
  columns: [column],
  join: null,
  to: 'field',
  fieldKey,
  newFieldType: null,
  values: [],
  format: null,
  decimal: null,
  thousands: null,
  currency: null,
  currencyColumn: null,
  part: null,
  separator: null,
  reference: null,
  transform: 'text',
  ...over,
});
const about = (
  source: string,
  fields: AnswerField[] = [],
  over: Partial<AnswerTable> = {},
): AnswerTable => ({ source, typeKey: null, newType: null, fields, ...over });
const answer = (...tables: AnswerTable[]): MockStep => ({ object: { tables, unsure: [] } });
const NOTHING = answer();
/** `Zorg` is the job title. */
const GOOD = answer(about('People', [item('Zorg', 'job_title')]));

interface SentTable {
  name: string;
  type: string;
  ask: { name: string; question: string; format?: { dateAlternatives?: string[] } }[];
}
const userText = ({ messages: [message] }: AskModelInput): string =>
  message?.role === 'user' ? message.content : '';
/** The tables a request asks about, read back from its block. */
const askedOf = (input: AskModelInput): SentTable[] => {
  const [, json = ''] = /<file>\n(.*)\n<\/file>/.exec(userText(input)) ?? [];
  return JSON.parse(json).tables;
};
const columnsAsked = (input: AskModelInput) =>
  askedOf(input).flatMap(({ name, ask }) => ask.map((column) => `${name}.${column.name}`));

// ---- the world: the seams of the call, each as if all were well

const TENANT = 'tenant-under-test';
const defaults = { ...intakeAiHooks };
const stateOf = (over: { features?: string[]; limits?: object; stage?: string } = {}) =>
  ({
    status: 'active',
    features: over.features ?? ['intake.ai'],
    limits: over.limits ?? {},
    billing: { stage: over.stage ?? 'ok' },
  }) as unknown as TenantState;

/** What the model says, a turn after the other: a step of the stand-in, or a function of the ask. */
type Turn = MockStep | ((input: AskModelInput) => ReturnType<typeof askModel>);
let turns: (Turn | ((input: AskModelInput) => MockStep))[] = [];
let sent: AskModelInput[] = [];
let written: Record<string, number>[] = [];
let warned: ReturnType<typeof vi.spyOn>;
const steps: string[] = [];

const play = (step: MockStep, input: AskModelInput) => {
  setMockFixtures([{ match: '', steps: [step] }]);
  return askModel(input);
};
const AI_SETTINGS = [
  'ANTHROPIC_API_KEY',
  'AI_MODEL',
  'AI_FALLBACK_MODEL',
  'AI_TASK_OVERRIDES',
  'AI_BEDROCK_REGION',
  'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID',
  'AI_BEDROCK_SECRET_ACCESS_KEY',
  'AI_BEDROCK_FALLBACK_MODEL',
];

beforeEach(() => {
  for (const name of AI_SETTINGS) vi.stubEnv(name, '');
  rulesRuns.mockClear();
  turns = [];
  sent = [];
  written = [];
  steps.length = 0;
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(intakeAiHooks, {
    ask: async (input: AskModelInput) => {
      sent.push(input);
      const turn = turns.shift() ?? NOTHING;
      if (typeof turn !== 'function') return play(turn, input);
      const made = await turn(input);
      return 'usage' in made ? made : play(made, input);
    },
    ready: () => steps.push('ready') > 0,
    runtime: { get: async () => stateOf() },
    quota: async () => {
      steps.push('quota');
      return null;
    },
    countDaily: async () => steps.push('countDaily') > 0,
    writeUsage: async (batch: { metric: string; value: number }[]) => {
      written.push(Object.fromEntries(batch.map(({ metric, value }) => [metric, value])));
    },
  });
});
afterEach(() => {
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** One call, with what must hold of every result. */
async function propose(over: Partial<ProposeInput> = {}): Promise<ProposeResult> {
  const input: ProposeInput = {
    tenantId: TENANT,
    userId: 'user-under-test',
    tables: [people()],
    targets: TARGETS,
    hints: HINTS,
    dictionary,
    samples: 'examples',
    ...over,
  };
  const { tables, targets, goOn } = input;
  const before = JSON.stringify([tables, targets, goOn]);
  const result = await proposeWithModel(input);
  expect(JSON.stringify([tables, targets, goOn])).toBe(before);
  expect(planSchema.safeParse(result.plan).success).toBe(true);
  return result;
}
/** What the core keeps between two calls: the plan and the list, through JSON. */
const stored = ({ plan, stillToAsk }: Pick<ProposeResult, 'plan' | 'stillToAsk'>) =>
  JSON.parse(JSON.stringify({ plan, stillToAsk })) as { plan: IntakePlan; stillToAsk: ToAsk[] };

/** Calls until nothing is left to ask; `goOn` makes the next call's from the last result. */
async function toTheEnd(
  over: Partial<ProposeInput>,
  goOn: (last: ProposeResult) => ProposeInput['goOn'] = stored,
): Promise<ProposeResult[]> {
  const results = [await propose(over)];
  for (let last = results[0]; last && last.stillToAsk.length > 0; last = results.at(-1)) {
    expect(results.length).toBeLessThan(30);
    results.push(await propose({ ...over, goOn: goOn(last) }));
  }
  return results;
}

const apiError = (statusCode: number) =>
  new APICallError({
    message: 'the request said Glazier',
    url: 'https://provider.test/v1/messages',
    requestBodyValues: { text: 'Glazier' },
    statusCode,
  });
const fails = (error: unknown) => () => Promise.reject(error);
const sdkUsage = (inputTokens: number, outputTokens: number) => ({
  inputTokens,
  outputTokens,
  totalTokens: inputTokens + outputTokens,
  inputTokenDetails: { noCacheTokens: inputTokens - 5, cacheReadTokens: 3, cacheWriteTokens: 2 },
  outputTokenDetails: { textTokens: outputTokens, reasoningTokens: 0 },
});
const misfit = (modelId = 'model-one', finishReason: 'stop' | 'length' = 'stop') =>
  new NoObjectGeneratedError({
    message: 'the answer said Glazier',
    text: 'Glazier',
    response: { id: 'r', timestamp: new Date(0), modelId },
    usage: sdkUsage(70, 20),
    finishReason,
  });
const estimateOf = (input: AskModelInput) =>
  Math.ceil((input.system.length + userText(input).length) / 4);

/** A file whose first request leaves a column and a table for a later one. */
const later = () => [people('People', { ...MORE, ...unknownColumns('z', 11) }), stuff('Stuff', 3)];
const LEFT: ToAsk[] = [
  { table: 'People', from: 23 },
  { table: 'Stuff', from: 0, type: true },
];

/** The rules' plan stands, nothing is left to ask, and each open table is `not_asked`. */
async function expectNotAsked(over: Partial<ProposeInput> = {}) {
  const tables = later();
  const rules = rulesOf(tables);
  for (const goOn of [undefined, { plan: rules.plan }]) {
    const result = await propose({ tables, ...(goOn && { goOn }), ...over });
    expect(result).toEqual({
      ...rules,
      source: 'rules',
      usage: result.usage,
      stillToAsk: [],
      taken: [],
      dropped: [
        { table: 'People', column: null, code: 'not_asked' },
        { table: 'Stuff', column: null, code: 'not_asked' },
      ],
    });
  }
}
/** The rules' plan stands, and what the turn asked is `not_finished` and not asked again. */
async function expectNotFinished(turn: () => Turn, over: Partial<ProposeInput> = {}) {
  const tables = later();
  const rules = rulesOf(tables);
  for (const goOn of [undefined, { plan: rules.plan }]) {
    turns = [turn()];
    const result = await propose({ tables, ...(goOn && { goOn }), ...over });
    expect(result).toEqual({
      ...rules,
      source: 'rules',
      usage: result.usage,
      stillToAsk: LEFT,
      taken: [],
      dropped: [{ table: 'People', column: null, code: 'not_finished' }],
    });
  }
}

describe('whatever the model or the credit does', () => {
  it('falls back: nothing to ask gives the plan, and nothing is counted', async () => {
    const tables = [mapTable('People', NAMES)];
    const rules = rulesOf(tables);
    expect(rules.open).toEqual([]);
    expect(await propose({ tables })).toEqual({
      ...rules,
      source: 'rules',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      stillToAsk: [],
      taken: [],
      dropped: [],
    });
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it('falls back: the feature is off', async () => {
    intakeAiHooks.runtime = { get: async () => stateOf({ features: ['ai.chat'] }) };
    await expectNotAsked();
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it('falls back: a tenant that is unknown or not active', async () => {
    intakeAiHooks.runtime = { get: async () => null };
    await expectNotAsked();
    intakeAiHooks.runtime = { get: async () => ({ ...stateOf(), status: 'closed' }) };
    await expectNotAsked();
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
  });

  it.each(['restricted', 'shut'])('falls back: the billing stage %s', async (stage) => {
    intakeAiHooks.runtime = { get: async () => stateOf({ stage }) };
    await expectNotAsked();
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('falls back: no model is set, so the stand-in never answers a customer', async () => {
    intakeAiHooks.ready = defaults.ready;
    await expectNotAsked();
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('falls back: no credit, and the allowance is not touched', async () => {
    const asked: unknown[] = [];
    intakeAiHooks.quota = async (...args) => {
      asked.push([args[0].tenantId, args[1]]);
      return { key: 'ai.tokens_month', used: 9, limit: 9 };
    };
    await expectNotAsked();
    expect(asked[0]).toEqual([TENANT, 'ai.tokens_month']);
    expect(steps).toEqual(['ready', 'ready']);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it('falls back: the allowance of the day is spent', async () => {
    const limits: number[] = [];
    intakeAiHooks.runtime = { get: async () => stateOf({ limits: { aiRequests: 7 } }) };
    intakeAiHooks.countDaily = async (_, limit) => {
      limits.push(limit);
      return false;
    };
    await expectNotAsked();
    expect(limits).toEqual([7, 7]);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it('falls back: the route is not set', async () => {
    turns = [fails(new ModelUnavailableError('route')), fails(new ModelUnavailableError('route'))];
    await expectNotAsked();
    expect(sent).toHaveLength(2);
  });

  it('falls back: the provider is down', async () => {
    turns = [
      fails(new ModelUnavailableError('provider')),
      fails(new ModelUnavailableError('provider')),
    ];
    await expectNotAsked();
    expect(sent).toHaveLength(2);
  });

  it.each([400, 401, 413])('falls back: the provider refuses the request with %i', async (code) => {
    turns = [fails(apiError(code)), fails(apiError(code))];
    await expectNotAsked();
    expect(sent).toHaveLength(2);
  });

  it('falls back: the model declines', async () => {
    await expectNotFinished(() => ({ refusal: true }));
  });

  it('falls back: the answer is cut off, also one that has the shape by chance', async () => {
    await expectNotFinished(() => fails(misfit('model-one', 'length')));
    await expectNotFinished(() => async (input) => ({
      ...(await play(GOOD, input)),
      stop: 'max_tokens',
    }));
  });

  it('falls back: a turn without output', async () => {
    await expectNotFinished(() => ({ text: 'I would say person.' }));
    await expectNotFinished(() => fails(new NoOutputGeneratedError()));
  });

  it('falls back: an answer outside the schema', async () => {
    await expectNotFinished(() => fails(misfit()));
    await expectNotFinished(() => ({ object: { tables: 'People' } }));
    await expectNotFinished(() => ({
      object: { tables: [], unsure: [], plan: { version: 1, objects: [] } },
    }));
  });

  it('falls back: a model that never ends is left after the time limit', async () => {
    const tables = later();
    const { plan, open } = rulesOf(tables);
    turns = [() => new Promise(() => {})];
    const started = performance.now();
    const result = await propose({ tables, goOn: { plan }, timeLimitMs: 120 });
    expect(performance.now() - started).toBeLessThan(120 + DATABASE_GRACE_MS);
    expect(result).toMatchObject({ plan, open, source: 'rules', stillToAsk: LEFT });
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_finished' }]);
  });

  it('falls back: the time limit of the adapter itself', async () => {
    await expectNotFinished(() => fails(new DOMException('Glazier', 'TimeoutError')));
  });

  it('falls back: a late answer is thrown away, a late failure too', async () => {
    const late: unknown[] = [];
    const onLate = (reason: unknown) => late.push(reason);
    process.on('unhandledRejection', onLate);
    const goOn = { plan: rulesOf([people()]).plan };
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    turns = [
      async (input) => {
        await wait(60);
        return play(GOOD, input);
      },
      async () => {
        await wait(60);
        throw apiError(400);
      },
    ];
    for (let call = 0; call < 2; call += 1) {
      const result = await propose({ goOn, timeLimitMs: 20 });
      const before = JSON.stringify(result);
      await wait(80);
      expect(JSON.stringify(result)).toBe(before);
      expect(result).toMatchObject({ plan: goOn.plan, taken: [], source: 'rules' });
    }
    process.off('unhandledRejection', onLate);
    expect(late).toEqual([]);
  });

  it('falls back: the signal is aborted during the turn', async () => {
    const stop = new AbortController();
    const tables = later();
    const { plan } = rulesOf(tables);
    turns = [
      () => {
        setTimeout(() => stop.abort(new Error('gone')), 5);
        return new Promise(() => {});
      },
    ];
    const result = await propose({ tables, goOn: { plan }, signal: stop.signal });
    expect(result).toMatchObject({ plan, stillToAsk: LEFT });
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_finished' }]);
    expect(sent[0]?.abortSignal).toBe(stop.signal);
    expect(warned).not.toHaveBeenCalled();
  });

  it('falls back: the signal was aborted before, so nobody is asked and nothing counted', async () => {
    const result = await propose({ tables: later(), signal: AbortSignal.abort() });
    expect(result.stillToAsk).toEqual(LEFT);
    expect(result.usage.input).toBe(0);
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it.each(['runtime', 'quota', 'countDaily'] as const)(
    'falls back: %s throws, in a promise or at once',
    async (hook) => {
      const thrown = () => {
        throw new Error('Glazier');
      };
      for (const broken of [fails(new Error('Glazier')), thrown]) {
        Object.assign(intakeAiHooks, { [hook]: hook === 'runtime' ? { get: broken } : broken });
        await expectNotAsked();
      }
      expect(sent).toEqual([]);
    },
  );

  it('falls back: a reader that never ends does not hold the call', async () => {
    intakeAiHooks.runtime = { get: () => new Promise(() => {}) };
    const goOn = { plan: rulesOf([people()]).plan };
    const result = await propose({ goOn, timeLimitMs: 10 });
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_asked' }]);
  });

  it('falls back: AI_TASK_OVERRIDES is malformed', async () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{oops');
    await expectNotAsked(); // the turn throws
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    intakeAiHooks.ready = defaults.ready;
    sent = [];
    await expectNotAsked(); // the readiness test does
    expect(sent).toEqual([]);
  });

  it('falls back: the merge throws', async () => {
    vi.mocked(mergeProposal).mockImplementationOnce(() => {
      throw new Error('Glazier');
    });
    turns = [GOOD];
    const rules = rulesOf([people()]);
    const result = await propose();
    expect(result).toMatchObject({ ...rules, source: 'rules', stillToAsk: [], taken: [] });
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_asked' }]);
    expect(result.usage.input).toBeGreaterThan(0);
  });

  it('falls back: after slow rules no turn is made, and the next call asks everything', async () => {
    const tables = later();
    const rules = rulesOf(tables);
    let clock = performance.now();
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    rulesRuns.mockImplementationOnce(() => {
      clock += 15_500;
      return rules;
    });
    const slow = await propose({ tables });
    expect(slow).toMatchObject({ ...rules, source: 'rules', taken: [], dropped: [] });
    expect(slow.stillToAsk).toEqual([
      { table: 'People', from: 0 },
      { table: 'Stuff', from: 0, type: true },
    ]);
    expect(sent).toEqual([]);
    expect(steps).toEqual([]);

    await propose({ tables, goOn: stored(slow) });
    await propose({ tables, goOn: { plan: rules.plan } });
    expect(columnsAsked(sent[0] as AskModelInput)).toHaveLength(12);
    expect(sent[0]?.messages).toEqual(sent[1]?.messages);
  });

  it('falls back: the log has one line with the kind of failure, and nothing of the file', async () => {
    const kinds: [Turn, string][] = [
      [fails(new ModelUnavailableError('provider')), 'unavailable'],
      [fails(apiError(400)), 'refused_request'],
      [fails(new Error('Glazier')), 'unexpected'],
      [fails(misfit()), 'misfit'],
      [fails(misfit('m', 'length')), 'cut_off'],
      [fails(new NoOutputGeneratedError()), 'no_output'],
      [fails(new DOMException('Glazier', 'TimeoutError')), 'timeout'],
      [{ refusal: true }, 'declined'],
    ];
    for (const [turn, kind] of kinds) {
      warned.mockClear();
      turns = [turn];
      const result = await propose();
      expect(warned.mock.calls).toEqual([[JSON.stringify({ msg: 'intake.map.failed', kind })]]);
      expect(JSON.stringify(result)).not.toContain('Glazier');
    }
    warned.mockClear();
    turns = [GOOD];
    await propose();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe('what is asked', () => {
  it('asks: once a call, for what is open, and merges the answer', async () => {
    const seen: string[] = [];
    setModelTurnListenerForTests((_, turn) => seen.push(turn.model));
    turns = [GOOD, GOOD, GOOD];
    const rules = rulesOf([people()]);
    const result = await propose();
    expect(seen).toEqual(['mock']);
    expect(columnsAsked(sent[0] as AskModelInput)).toEqual(['People.Zorg', 'People.Blip']);
    expect(filledBy(result.plan, 'People')).toEqual({
      ...filledBy(rules.plan, 'People'),
      Zorg: 'job_title',
    });
    expect(result).toMatchObject({
      open: [{ kind: 'column_unmatched', table: 'People', column: 'Blip' }],
      source: 'rules+ai',
      stillToAsk: [],
      taken: [{ table: 'People', column: 'Zorg' }],
      dropped: [],
    });
    await toTheEnd({ tables: later() });
    expect(seen).toHaveLength(sent.length);
  });

  it('asks: one turn also when the model fails', async () => {
    for (const turn of [{ refusal: true }, fails(misfit()), fails(apiError(500))] as Turn[]) {
      sent = [];
      turns = [turn, GOOD];
      await propose();
      expect(sent).toHaveLength(1);
    }
  });

  it('asks: with the task, the schema, no tool, no retry and what is left of the time', async () => {
    await propose({ timeLimitMs: 9_000 });
    const [input] = sent as [AskModelInput];
    expect(input).toMatchObject({ task: 'intake.map', tools: {}, maxRetries: 0, route: 'default' });
    expect(input.output).toBeDefined();
    expect(Object.keys(input)).not.toContain('toolChoice');
    expect(Object.keys(input)).not.toContain('abortSignal');
    expect(Number.isInteger(input.timeoutMs)).toBe(true);
    expect(input.timeoutMs).toBeGreaterThan(5_000);
    expect(input.timeoutMs).toBeLessThanOrEqual(9_000);
    expect(JSON.stringify(input.messages)).not.toContain('user-under-test');
    expect(JSON.stringify(input.messages)).not.toContain(TENANT);
  });

  it.each([undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, 60_000])(
    'asks: a time limit of %s is 20 seconds',
    async (timeLimitMs) => {
      const goOn = { plan: rulesOf([people()]).plan };
      await propose({ goOn, ...(timeLimitMs !== undefined && { timeLimitMs }) });
      expect(sent[0]?.timeoutMs).toBeGreaterThan(TIME_LIMIT_MS - 5_000);
      expect(sent[0]?.timeoutMs).toBeLessThanOrEqual(TIME_LIMIT_MS);
    },
  );

  it('asks: a tenant of the eu route stays there when the caller says default', async () => {
    const ready: unknown[] = [];
    intakeAiHooks.ready = (...args) => ready.push(args) > 0;
    intakeAiHooks.runtime = {
      get: async () => stateOf({ features: ['ai.route_eu', 'intake.ai'] }),
    };
    await propose({ route: 'default' });
    await propose();
    expect(sent.map(({ route }) => route)).toEqual(['eu', 'eu']);
    expect(ready).toEqual([
      ['eu', 'intake.map'],
      ['eu', 'intake.map'],
    ]);
  });

  it('asks: a caller may put another tenant on the eu route too', async () => {
    await propose({ route: 'eu' });
    await propose({ route: 'default' });
    expect(sent.map(({ route }) => route)).toEqual(['eu', 'default']);
  });

  it('asks: the allowance is counted last, once a turn', async () => {
    await propose();
    expect(steps).toEqual(['ready', 'quota', 'countDaily']);
    expect(sent).toHaveLength(1);
  });

  it('asks: a file with only names no request can ask uses no allowance', async () => {
    const long = `Zorg ${'x'.repeat(200)}`;
    const tables = [mapTable('People', { ...NAMES, [long]: ['a b', 'c d', 'e f'] })];
    const result = await propose({ tables });
    expect(result.open).toHaveLength(1);
    expect(result.stillToAsk).toEqual([]);
    expect(steps).toEqual([]);
    expect(sent).toEqual([]);
    expect(written).toEqual([]);
  });

  it('asks: at none no value of any row is sent, on the first and on a later call', async () => {
    const tables = later();
    // Short texts and the words of the workspace itself would be found by chance.
    const own = JSON.stringify(TARGETS);
    const cells = tables
      .flatMap(({ table }) => table.rows.flat())
      .filter((cell) => cell !== null && cell.length > 4 && !own.includes(cell)) as string[];
    const valuesSent = (samples: MapSamples) =>
      toTheEnd({ tables, samples }).then(() => {
        const texts = sent.map((input) => JSON.stringify([input.system, input.messages]));
        sent = [];
        return texts.map((all) => cells.filter((cell) => all.includes(cell)).length);
      });
    const none = await valuesSent('none');
    expect(none.length).toBeGreaterThan(1);
    expect(none.every((count) => count === 0)).toBe(true);
    // The same look finds them where they may be sent.
    expect((await valuesSent('rows')).every((count) => count > 0)).toBe(true);
  });

  it('asks: only for the tenant it is called for, whatever other tenants have or spent', async () => {
    const tag = Math.random().toString(36).slice(2, 8);
    const seed = async (name: string, on: boolean, limits: Record<string, number>) => {
      const { tenantId } = await seedTenant({
        subdomain: `imap-${name}-${tag}`,
        plan: 'standard',
        users: [`imap-${name}-${tag}@example.com`],
      });
      await grant(tenantId, { 'intake.ai': on }, limits);
      return tenantId;
    };
    const credit = { 'limits.enforce': 1, 'ai.tokens_month': 1_000_000 };
    const [good, off, spent] = await Promise.all([
      seed('good', true, { ...credit, aiRequests: 1 }),
      seed('off', false, credit),
      seed('spent', true, { ...credit, 'ai.tokens_month': 1 }),
    ]);
    const day = new Date().toISOString().slice(0, 10);
    const { runtime, quota, countDaily, writeUsage } = defaults;
    Object.assign(intakeAiHooks, { runtime, quota, countDaily, writeUsage });
    await writeUsage([{ tenantId: spent, day, metric: 'ai_tokens', value: 5 }]);
    const asked = async (tenantId: string) => {
      sent = [];
      turns = [GOOD];
      const { source } = await propose({ tenantId });
      return [sent.length, source];
    };
    expect(await asked(off)).toEqual([0, 'rules']);
    expect(await asked(spent)).toEqual([0, 'rules']);
    expect(await asked(good)).toEqual([1, 'rules+ai']);
    expect(await asked(good)).toEqual([0, 'rules']); // its one request of the day is used
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ tenant_id: string; metric: string; value: number }>(
        `select tenant_id, metric, value::int from platform.usage_daily
          where tenant_id = any($1) and metric in ('ai_requests', 'ai_tokens.intake.map')`,
        [[good, off, spent]],
      ),
    );
    expect(rows.every((row) => row.tenant_id === good)).toBe(true);
    expect(rows.find((row) => row.metric === 'ai_requests')?.value).toBe(1);
    expect(rows).toHaveLength(2);
  }, 60_000);

  it('asks: never from a job or a workflow', () => {
    const src = join(import.meta.dirname, '../../src');
    for (const folder of ['jobs', 'workflows']) {
      const files = readdirSync(join(src, folder), { recursive: true, encoding: 'utf8' });
      const code = files.filter((file) => file.endsWith('.ts'));
      expect(code.length).toBeGreaterThan(0);
      const importing = code.filter((file) =>
        /intake\/ai-map/.test(readFileSync(join(src, folder, file), 'utf8')),
      );
      expect(importing).toEqual([]);
    }
  });
});

describe('a type the model settles', () => {
  const PERSON = { typeKey: 'person' };

  it('settles: the type and the fields of one answer', async () => {
    const tables = [stuff()];
    turns = [answer(about('Stuff', [item('q0', 'job_title')], PERSON))];
    const result = await propose({ tables });
    expect(result.plan.objects[0]?.target).toEqual({ typeKey: 'person' });
    expect(filledBy(result.plan, 'Stuff')).toEqual({ q0: 'job_title' });
    expect(result).toMatchObject({
      source: 'rules+ai',
      stillToAsk: [],
      open: [{ kind: 'column_unmatched', table: 'Stuff', column: 'q1' }],
      taken: [
        { table: 'Stuff', column: null },
        { table: 'Stuff', column: 'q0' },
      ],
    });
  });

  it('settles: the other columns of a wide table are asked in the next call', async () => {
    const tables = [stuff('Stuff', 15)];
    turns = [answer(about('Stuff', [], PERSON)), answer(about('Stuff', [item('q13', 'city')]))];
    const [first, second, ...more] = await toTheEnd({ tables });
    expect(first?.stillToAsk).toEqual([{ table: 'Stuff', from: 12, done: { ai: true } }]);
    expect(first?.dropped).toEqual([]);
    expect(columnsAsked(sent[1] as AskModelInput)).toEqual(['Stuff.q12', 'Stuff.q13', 'Stuff.q14']);
    expect(askedOf(sent[1] as AskModelInput)[0]?.type).toBe('known');
    expect(filledBy((second as ProposeResult).plan, 'Stuff')).toEqual({ q13: 'city' });
    expect(more).toEqual([]);
  });

  it('settles: a table that becomes a new type leaves the list', async () => {
    const tables = [stuff('Stuff', 15)];
    turns = [answer(about('Stuff', [], { newType: true }))];
    const result = await propose({ tables, hints: NEW_FIELDS });
    expect(result.plan.objects[0]?.target).toHaveProperty('newType');
    expect(Object.keys(filledBy(result.plan, 'Stuff'))).toHaveLength(15);
    expect(result.stillToAsk).toEqual([]);
    expect(result.dropped).toEqual([]);
  });

  it('settles: a failed turn leaves the type open and does not ask it again', async () => {
    const tables = [stuff('Stuff', 15), people()];
    turns = [{ refusal: true }];
    const [first, second] = await toTheEnd({ tables });
    expect(first?.open).toContainEqual({ kind: 'type_unknown', table: 'Stuff' });
    expect(first?.stillToAsk).toEqual([{ table: 'People', from: 0 }]);
    expect(first?.dropped).toEqual([{ table: 'Stuff', column: null, code: 'not_finished' }]);
    expect(second?.open).toContainEqual({ kind: 'type_unknown', table: 'Stuff' });
    expect(columnsAsked(sent[1] as AskModelInput)).toEqual(['People.Zorg', 'People.Blip']);
  });

  it('settles: the rules run for the settled tables only', async () => {
    const tables = [people(), stuff('One', 3), stuff('Two', 3), stuff('Three', 3)];
    const { plan } = rulesOf(tables);
    rulesRuns.mockClear();
    turns = [answer(about('Two', [], PERSON), about('One', [], { typeKey: 'unheard' }))];
    const result = await propose({ tables, goOn: { plan } });
    expect(rulesRuns).toHaveBeenCalledTimes(1);
    expect(rulesRuns.mock.calls[0]?.[0].tables.map(({ table }) => table.name)).toEqual(['Two']);
    expect(result.dropped).toEqual([{ table: 'One', column: null, code: 'unknown_type' }]);

    rulesRuns.mockClear();
    turns = [GOOD];
    await propose({ goOn: { plan: rulesOf([people()]).plan } });
    expect(rulesRuns).toHaveBeenCalledTimes(1); // this test's own
  });

  it('settles: the turn has less time by the reserve, for the rules run after it', async () => {
    // The clock stands still on a whole millisecond, as in `ai-map-limits.test.ts`: from a real start,
    // which has a fraction, `start + 9000 - start` can be 8999.999… and lose a millisecond.
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    for (const tables of [[people()], [stuff()]]) {
      await propose({ tables, goOn: { plan: rulesOf(tables).plan }, timeLimitMs: 9_000 });
    }
    expect(sent.map(({ timeoutMs }) => timeoutMs)).toEqual([9_000, 9_000 - RULES_RESERVE_MS]);
    // Without `goOn` the turn needs 5 seconds beside the reserve; with it, it is always made.
    sent = [];
    const late = await propose({ tables: [stuff()], timeLimitMs: 7_900 });
    expect(late.stillToAsk).toEqual([{ table: 'Stuff', from: 0, type: true }]);
    expect(sent).toEqual([]);
    turns = [() => new Promise(() => {})];
    const ended = await propose({
      tables: [stuff()],
      goOn: { plan: planOf(), stillToAsk: late.stillToAsk },
      timeLimitMs: 100,
    });
    expect(sent[0]?.timeoutMs).toBe(1);
    expect(ended.stillToAsk).toEqual([]);
  });
});

describe('going on with a stored plan', () => {
  const DATES = ['03/04/1981', '05/06/1979', '07/08/1990'];
  /** People with a date question, an unknown table that is wide, and one more. */
  const threeCalls = () => [
    people('People', { ...MORE, Birthday: DATES, ...unknownColumns('z', 9) }),
    stuff('Stuff', 14),
    stuff('Rest', 5),
  ];
  /** Answers every question the same way each time, from the request alone. */
  const careful = (input: AskModelInput): MockStep =>
    answer(
      ...askedOf(input).map(({ name, type, ask }) =>
        about(
          name,
          ask.flatMap((column) => {
            const [first] = column.format?.dateAlternatives ?? [];
            if (column.question === 'date_order' && first !== undefined) {
              return [item(column.name, 'birthday', { transform: 'date', format: first })];
            }
            const known: Record<string, string> = { Zorg: 'job_title', q0: 'city', q13: 'street' };
            const key = known[column.name];
            return key === undefined ? [] : [item(column.name, key)];
          }),
          type === 'open' ? { typeKey: 'person' } : {},
        ),
      ),
    );
  const always = (turn: (input: AskModelInput) => MockStep) => {
    turns = Array.from({ length: 30 }, () => turn);
  };

  it('goes on: three calls with the plan and the list alone end as with open and source', async () => {
    const tables = threeCalls();
    always(careful);
    const alone = await toTheEnd({ tables });
    const texts = sent.map(({ messages }) => messages);
    sent = [];
    always(careful);
    const whole = await toTheEnd({ tables }, ({ plan, stillToAsk, open, source }) =>
      JSON.parse(JSON.stringify({ plan, stillToAsk, open, source })),
    );
    expect(alone).toHaveLength(3);
    const asked = sent.flatMap(columnsAsked);
    expect(asked).toHaveLength(12 + 14 + 5);
    expect(new Set(asked).size).toBe(asked.length);
    expect(sent.map(({ messages }) => messages)).toEqual(texts);
    expect(alone).toEqual(whole);
    const last = alone.at(-1) as ProposeResult;
    expect(last).toMatchObject({ source: 'rules+ai', stillToAsk: [] });
    // The answer left the pattern as it stood: noted, or the question would be open again.
    expect(alone.flatMap(({ taken }) => taken)).toContainEqual({
      table: 'People',
      column: 'Birthday',
    });
    expect(last.open.some(({ kind }) => kind === 'date_order')).toBe(false);
  });

  it.each([HINTS, NEW_FIELDS])(
    'goes on: both forms of a first call ask the same, and as a call without goOn (%#)',
    async (hints) => {
      const tables = threeCalls();
      const { plan } = rulesOf(tables, hints);
      const everything = tables.map(({ table }) => ({ table: table.name, from: 0, type: true }));
      const results: ProposeResult[] = [];
      for (const goOn of [undefined, { plan }, { plan, stillToAsk: everything }]) {
        turns = [careful];
        results.push(
          await propose({ tables, hints, ...(goOn && { goOn: JSON.parse(JSON.stringify(goOn)) }) }),
        );
      }
      expect(sent[1]?.messages).toEqual(sent[0]?.messages);
      expect(sent[2]?.messages).toEqual(sent[0]?.messages);
      expect(results[1]).toEqual(results[0]);
      expect(results[2]).toEqual(results[0]);
    },
  );

  it.each([[[]], [null], ['People'], [7], [{ table: 'People', from: 0 }], [[{ table: 'Gone' }]]])(
    'goes on: a list of %j is done: no turn, nothing counted',
    async (stillToAsk) => {
      const { plan, open } = rulesOf([people()]);
      expect(await propose({ goOn: { plan, stillToAsk } })).toEqual({
        plan,
        open,
        source: 'rules',
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        stillToAsk: [],
        taken: [],
        dropped: [],
      });
      expect(steps).toEqual([]);
      expect(sent).toEqual([]);
      expect(written).toEqual([]);
    },
  );

  it('goes on: a list with one bad entry is asked for the good ones', async () => {
    const tables = later();
    const { plan } = rulesOf(tables);
    const stillToAsk = [{ table: 'Gone', from: 0 }, { table: 'People', from: 1e9 }, ...LEFT];
    await propose({ tables, goOn: { plan, stillToAsk } });
    expect(columnsAsked(sent[0] as AskModelInput)).toEqual([
      'Stuff.q0',
      'Stuff.q1',
      'Stuff.q2',
      'People.z10',
    ]);
  });

  it('goes on: a column a person mapped between two calls is neither asked nor changed', async () => {
    const tables = [people('People', unknownColumns('z', 13))];
    const first = await propose({ tables, goOn: { plan: personsPlan(tables) } });
    const { plan, stillToAsk } = stored(first);
    plan.objects[0]?.fields.push(text('z11', 'note'));
    turns = [answer(about('People', [item('z11', 'city'), item('z10', 'street')]))];
    const second = await propose({ tables, goOn: { plan, stillToAsk } });
    expect(columnsAsked(sent[1] as AskModelInput)).toEqual(['People.z10', 'People.z12']);
    expect(filledBy(second.plan, 'People')).toMatchObject({ z10: 'street', z11: 'note' });
    expect(second.dropped.map(({ column }) => column)).toContain('z11');
  });

  it('goes on: a new field a person renamed is neither asked nor changed', async () => {
    const tables = [people('People', unknownColumns('z', 13))];
    const start = { plan: personsPlan(tables, NEW_FIELDS) };
    const first = await propose({ tables, hints: NEW_FIELDS, goOn: start });
    const { plan, stillToAsk } = stored(first);
    const renamed = plan.objects[0]?.fields.find(
      ({ from }) => 'column' in from && from.column === 'z11',
    ) as PlanField;
    if ('newField' in renamed.to) renamed.to.newField.label = 'Shoe size';
    const before = JSON.stringify(renamed);
    turns = [answer(about('People', [item('z11', 'city'), item('z10', 'street')]))];
    const second = await propose({ tables, hints: NEW_FIELDS, goOn: { plan, stillToAsk } });
    expect(columnsAsked(sent[1] as AskModelInput)).toEqual(['People.z10', 'People.z12']);
    expect(second.plan.objects[0]?.fields.map((field) => JSON.stringify(field))).toContain(before);
    expect(filledBy(second.plan, 'People')).toMatchObject({ z10: 'street' });
  });

  it('goes on: a table a person took out is neither asked nor put back', async () => {
    const tables = later();
    const { plan, stillToAsk } = stored(await propose({ tables }));
    const without = { ...plan, objects: plan.objects.filter(({ source }) => source !== 'People') };
    turns = [answer(about('People', [item('z11', 'city')], { typeKey: 'person' }))];
    const second = await propose({ tables, goOn: { plan: without, stillToAsk } });
    expect(askedOf(sent[1] as AskModelInput).map(({ name }) => name)).toEqual(['Stuff']);
    expect(second.plan.objects).toEqual([]);
    expect(second.stillToAsk).toEqual([]);
  });

  it('goes on: 100 columns, each asked once', async () => {
    const tables = [mapTable('Wide', unknownColumns('w', 100))];
    const results = await toTheEnd({ tables, goOn: { plan: planOf(object('Wide')) } });
    const asked = sent.flatMap(columnsAsked);
    expect(asked).toHaveLength(100);
    expect(new Set(asked).size).toBe(100);
    expect(results).toHaveLength(9);
    expect(steps.filter((step) => step === 'countDaily')).toHaveLength(9);
  });

  it('goes on: a failed second turn keeps the result and the source of the first', async () => {
    const tables = later();
    for (const turn of [{ refusal: true }, fails(new ModelUnavailableError('provider'))]) {
      turns = [GOOD, turn];
      const first = await propose({ tables });
      expect(first.source).toBe('rules+ai');
      const second = await propose({ tables, goOn: stored(first) });
      expect(second).toMatchObject({ plan: first.plan, open: first.open, source: 'rules+ai' });
      expect(second.stillToAsk).toEqual([]);
      expect(second.taken).toEqual([]);
    }
  });

  it('goes on: the notes of the first call outlive a failed one', async () => {
    const tables = threeCalls();
    turns = [careful, { refusal: true }];
    const first = await propose({ tables });
    const second = await propose({ tables, goOn: stored(first) });
    expect(first.stillToAsk[0]?.done?.ai).toBe(true);
    expect(second.stillToAsk[0]?.done).toEqual(first.stillToAsk[0]?.done);
    expect(second.source).toBe('rules+ai');
  });

  it('goes on: a table whose type stays open leaves the list, its later columns too', async () => {
    const tables = [stuff('Stuff', 30), stuff('Rest', 3)];
    turns = [NOTHING];
    const first = await propose({ tables });
    expect(first.stillToAsk).toEqual([{ table: 'Rest', from: 0, type: true }]);
    expect(first.dropped).toEqual([{ table: 'Stuff', column: null, code: 'not_finished' }]);
    const second = await propose({ tables, goOn: stored(first) });
    expect(askedOf(sent[1] as AskModelInput).map(({ name }) => name)).toEqual(['Rest']);
    // All its columns were asked, so nothing of it is unfinished.
    expect(second).toMatchObject({ stillToAsk: [], dropped: [] });
  });

  it('goes on: with a field in the plan that is hidden by now', async () => {
    const targets: TargetType[] = TARGETS.map((type) => ({
      ...type,
      fields: type.fields.filter(({ key }) => key !== 'mobile'),
    }));
    const plan = planOf(object('People', [text('Email', 'email'), text('Phone', 'mobile')]));
    plan.objects[0]?.fields.splice(0, 1, {
      ...text('Email', 'email'),
      transform: { kind: 'email' },
    });
    turns = [GOOD];
    const result = await propose({ targets, goOn: { plan } });
    expect(filledBy(result.plan, 'People')).toMatchObject({ Zorg: 'job_title', Phone: 'mobile' });
    expect(result.taken).toEqual([{ table: 'People', column: 'Zorg' }]);
    expect(JSON.stringify(sent[0]?.messages)).not.toContain('mobile');
  });

  it('goes on: open items of the caller that are not in the file are left out', async () => {
    const { plan, open } = rulesOf([people()]);
    const strange: OpenItem[] = [
      { kind: 'type_unknown', table: 'Gone' },
      { kind: 'column_unmatched', table: 'Gone', column: 'Zorg' },
      { kind: 'column_unmatched', table: 'People', column: 'Gone' },
    ];
    const result = await propose({
      goOn: { plan, open: [...strange, ...open], source: 'rules+ai' },
    });
    expect(result.open).toEqual(open);
    expect(result.source).toBe('rules+ai');
    // What the caller settled is not open, whatever the plan looks like.
    sent = [];
    await propose({ goOn: { plan, open: open.slice(1) } });
    expect(columnsAsked(sent[0] as AskModelInput)).toEqual(['People.Blip']);
  });
});

describe('what a call costs', () => {
  const metrics = (input: number, output: number, more: Record<string, number> = {}) => ({
    ai_requests: 1,
    ...(input + output > 0 && {
      ai_tokens: input + output,
      'ai_tokens.intake.map': input + output,
    }),
    ...(input > 0 && { ai_input_tokens: input }),
    ...(output > 0 && { ai_output_tokens: output }),
    ...more,
  });
  const CACHE = { ai_cache_read_tokens: 3, ai_cache_write_tokens: 2 };

  it('usage: an answer is counted as the adapter says, written once', async () => {
    turns = [GOOD];
    const { usage } = await propose();
    expect(usage.output).toBeGreaterThan(0);
    expect(written).toEqual([metrics(usage.input, usage.output)]);
  });

  it('usage: the counters of the caller are filled and not written here', async () => {
    const counters = new UsageCounters();
    const { usage } = await propose({ counters });
    expect(written).toEqual([]);
    const items = counters.items(TENANT, new Date());
    expect(Object.fromEntries(items.map(({ metric, value }) => [metric, value]))).toEqual(
      metrics(usage.input, usage.output),
    );
  });

  it('usage: a refusal costs its tokens', async () => {
    turns = [async (input) => ({ ...(await play({ refusal: true }, input)), usage: cost(40, 9) })];
    expect((await propose()).usage).toEqual(cost(40, 9));
    expect(written).toEqual([metrics(40, 9)]);
  });
  const cost = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
    input,
    output,
    cacheRead,
    cacheWrite,
  });

  it('usage: a model that is unavailable costs what its error says', async () => {
    turns = [fails(new ModelUnavailableError('provider', undefined, cost(50, 8)))];
    expect((await propose()).usage).toEqual(cost(50, 8));
    turns = [fails(new ModelUnavailableError('route'))];
    await propose();
    turns = [fails(apiError(400))];
    await propose();
    expect(written).toEqual([metrics(50, 8), metrics(0, 0), metrics(0, 0)]);
  });

  it('usage: an answer outside the schema costs the usage of the error', async () => {
    turns = [fails(misfit())];
    expect((await propose()).usage).toEqual(cost(70, 20, 3, 2));
    expect(written).toEqual([metrics(70, 20, CACHE)]);
  });

  it('usage: a misfit of the fallback model costs the first ask too, by estimate', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-two');
    turns = [fails(misfit('model-one')), fails(misfit('model-two'))];
    expect((await propose()).usage).toEqual(cost(70, 20, 3, 2));
    const second = await propose();
    const estimate = estimateOf(sent[1] as AskModelInput);
    expect(second.usage).toEqual(cost(70 + estimate, 20, 3, 2));
    // On the eu route its own fallback model counts, never the other.
    vi.stubEnv('AI_BEDROCK_FALLBACK_MODEL', 'model-eu');
    turns = [fails(misfit('model-two')), fails(misfit('model-eu'))];
    expect((await propose({ route: 'eu' })).usage.input).toBe(70);
    expect((await propose({ route: 'eu' })).usage.input).toBe(70 + estimate);
  });

  it('usage: a turn over its time costs its request, by estimate', async () => {
    const goOn = { plan: rulesOf([people()]).plan };
    turns = [() => new Promise(() => {}), fails(new DOMException('late', 'TimeoutError'))];
    const own = await propose({ goOn, timeLimitMs: 15 });
    const theirs = await propose({ goOn });
    const estimate = estimateOf(sent[0] as AskModelInput);
    expect(own.usage).toEqual(cost(estimate, 0));
    expect(theirs.usage).toEqual(cost(estimate, 0));
    expect(written).toEqual([metrics(estimate, 0), metrics(estimate, 0)]);
  });

  it('usage: a turn that was aborted costs its request, by estimate', async () => {
    const stop = new AbortController();
    turns = [
      async () => {
        stop.abort();
        throw new Error('whatever the reason was');
      },
    ];
    const { usage } = await propose({ signal: stop.signal });
    expect(usage).toEqual(cost(estimateOf(sent[0] as AskModelInput), 0));
    expect(written).toHaveLength(1);
  });

  it('usage: a turn without output costs its request and the output limit of the task', async () => {
    turns = [fails(new NoOutputGeneratedError()), fails(new NoOutputGeneratedError())];
    const { usage } = await propose();
    const estimate = estimateOf(sent[0] as AskModelInput);
    expect(usage).toEqual(cost(estimate, 8192));
    // The adapter sends 16,000 at most, so no more can have been written.
    vi.stubEnv('AI_TASK_OVERRIDES', '{"intake.map":{"maxOutputTokens":50000}}');
    expect((await propose()).usage).toEqual(cost(estimate, 16_000));
  });

  it('usage: a write that fails, throws or never ends changes no answer', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const goOn = { plan: rulesOf([people()]).plan };
    turns = [GOOD];
    const good = await propose({ goOn });
    const writers = [
      fails(new Error('down')),
      () => {
        throw new Error('down');
      },
      () => new Promise<void>(() => {}),
    ];
    for (const write of writers) {
      intakeAiHooks.writeUsage = write;
      turns = [GOOD];
      const started = performance.now();
      const call = await propose({ goOn, timeLimitMs: 200 });
      expect(call).toEqual(good);
      expect(performance.now() - started).toBeLessThan(DATABASE_GRACE_MS + 1_000);
    }
    expect(JSON.stringify(logged.mock.calls)).not.toContain('Glazier');
  });

  it('usage: the credit is read with the counters of the call', async () => {
    intakeAiHooks.quota = async ({ usage }) => {
      usage?.add('over.ai.tokens_month', 1);
      return null;
    };
    await propose();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ ai_requests: 1, 'over.ai.tokens_month': 1 });
  });
});

describe('the live path, on a stubbed fetch', () => {
  type Body = Record<string, unknown>;
  interface Reply {
    status?: number;
    stop?: string;
    text?: string;
  }
  /** The provider: one reply a request, the last one again when there are more requests. */
  function provider(...replies: Reply[]) {
    const bodies: Body[] = [];
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_: unknown, init?: { body?: string; signal?: AbortSignal | null }) => {
        const body = JSON.parse(init?.body ?? '{}') as Body;
        const {
          status = 200,
          stop = 'end_turn',
          text: said,
        } = (replies[bodies.length] ?? replies.at(-1)) as Reply;
        bodies.push(body);
        signals.push(init?.signal);
        const error = { type: 'error', error: { type: 'overloaded_error', message: 'busy' } };
        const message = {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: said === undefined ? [] : [{ type: 'text', text: said }],
          stop_reason: stop,
          stop_sequence: null,
          usage: { input_tokens: 300, output_tokens: 40 },
        };
        return new Response(JSON.stringify(status === 200 ? message : error), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    return { bodies, signals };
  }
  const said = JSON.stringify(GOOD.object);
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'claude-opus-5-5');
    const { ask, ready } = defaults;
    Object.assign(intakeAiHooks, { ask, ready });
  });

  it('live: one request with the schema and no tool; its answer is merged and counted', async () => {
    const { bodies } = provider({ text: said });
    const result = await propose();
    expect(bodies).toHaveLength(1);
    const [body] = bodies as [Body];
    expect(body.output_config).toMatchObject({ format: { type: 'json_schema' } });
    expect(JSON.stringify(body.output_config)).toContain('newFieldType');
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(body.max_tokens).toBe(8192);
    expect(filledBy(result.plan, 'People')).toMatchObject({ Zorg: 'job_title' });
    expect(result.usage).toMatchObject({ input: 300, output: 40 });
  });

  it.each([529, 429, 500])('live: one request on a %i', async (status) => {
    const { bodies } = provider({ status });
    const result = await propose();
    expect(bodies).toHaveLength(1);
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_asked' }]);
    expect(written).toEqual([{ ai_requests: 1 }]);
  });

  it('live: a request the provider refuses is made once', async () => {
    const { bodies } = provider({ status: 400 });
    const result = await propose();
    expect(bodies).toHaveLength(1);
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_asked' }]);
  });

  it('live: a lost connection and an answer nobody can read are told apart in the log', async () => {
    const lost = new TypeError('fetch failed', { cause: new Error('Glazier ECONNREFUSED') });
    const endings: [() => Promise<Response>, string][] = [
      [() => Promise.reject(lost), 'unavailable'],
      [async () => new Response('<html>Glazier</html>', { status: 200 }), 'unexpected'],
    ];
    for (const [reply, kind] of endings) {
      warned.mockClear();
      const fetched = vi.fn(reply);
      vi.stubGlobal('fetch', fetched);
      const result = await propose();
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_asked' }]);
      expect(warned.mock.calls).toEqual([[JSON.stringify({ msg: 'intake.map.failed', kind })]]);
    }
  });

  it('live: the time limit reaches the request', async () => {
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_: unknown, init?: { signal?: AbortSignal | null }) =>
          new Promise((_resolve, reject) => {
            signal = init?.signal;
            signal?.addEventListener('abort', () => reject(signal?.reason), { once: true });
          }),
      ),
    );
    const goOn = { plan: rulesOf([people()]).plan };
    const result = await propose({ goOn, timeLimitMs: 150 });
    expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_finished' }]);
    expect(result.usage.input).toBeGreaterThan(0);
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it('live: a misfit, a cut answer and one of thinking alone are counted', async () => {
    const endings: [Reply, string, number][] = [
      [{ text: '{"tables":"People"}' }, 'misfit', 40],
      [{ text: said.slice(0, 60), stop: 'max_tokens' }, 'cut_off', 40],
      [{ text: said, stop: 'max_tokens' }, 'cut_off', 40],
      [{ stop: 'max_tokens' }, 'no_output', 8192],
    ];
    for (const [reply, kind, output] of endings) {
      warned.mockClear();
      const { bodies } = provider(reply);
      const result = await propose();
      expect(bodies).toHaveLength(1);
      expect(result.usage.output).toBe(output);
      expect(result.dropped).toEqual([{ table: 'People', column: null, code: 'not_finished' }]);
      expect(warned.mock.calls.flat().join()).toContain(`"kind":"${kind}"`);
    }
  });

  it('live: a refusal is one request, and two only with a fallback model set', async () => {
    const alone = provider({ stop: 'refusal' });
    expect((await propose()).dropped).toEqual([
      { table: 'People', column: null, code: 'not_finished' },
    ]);
    expect(alone.bodies).toHaveLength(1);

    vi.stubEnv('AI_FALLBACK_MODEL', 'claude-sonnet-5-5');
    const answered = provider({ stop: 'refusal' }, { text: said });
    const result = await propose();
    expect(answered.bodies.map(({ model }) => model)).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
    ]);
    expect(result).toMatchObject({ source: 'rules+ai', usage: { input: 600, output: 80 } });

    const lost = provider({ stop: 'refusal' }, { text: '{}' });
    const { usage } = await propose();
    expect(lost.bodies).toHaveLength(2);
    expect(usage.input).toBeGreaterThan(300 + 500);
  });
});
