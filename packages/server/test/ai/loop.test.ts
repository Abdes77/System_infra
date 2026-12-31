// The chat's tool loop in ai/loop.ts (T13DS02, design part 13 §2.24, §2.25, §4.3): without the
// display option it offers the three read tools and the system text of `ai.ask`, as before; with
// it the three display tools join, each call is checked and adds a part, and the loop notes the
// records `list_records` returned and those behind the totals of a stored answer (the grounds). The model turn is a stub given to `runAsk`, so
// the tests read the tools and the conversation it was given; the context is a small fake.
// With proposals on (T13BS02B) the propose tools join, with `workflows` (T13BS04B) also those of
// workflows; the store's own check of a write and the checks of a start are replaced here
// (`actions.test.ts` runs the real ones).
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { QueryLimitError, type RecordRow, type TypePolicy, ValidationError } from '@erp/records';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  askModel,
  type ModelToolCall,
  type ModelTurn,
  ModelUnavailableError,
} from '../../src/adapters/model.ts';
import {
  type AskOutcome,
  DISPLAY_SYSTEM_PROMPT,
  MAX_CALLS_PER_STEP,
  MAX_STEPS,
  MIN_TURN_MS,
  type RunAskOptions,
  runAsk,
  SYSTEM_PROMPT,
  TOOLS,
} from '../../src/ai/loop.ts';
import { answerPartsOf } from '../../src/ai/parts.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import * as procedures from '../../src/procedures/ai.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// A create passes as sent; an update finds its record, at version 1.
vi.mock('@erp/records', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erp/records')>()),
  checkWrite: vi.fn(async (_deps: unknown, write: import('@erp/records').DryWrite) => ({
    values: write.values,
    row:
      write.action === 'update'
        ? { id: write.id, typeId: write.typeId, version: 1, values: {} }
        : null,
  })),
}));

// Every start passes; the trigger's type is the deals.
vi.mock('../../src/procedures/workflows.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/procedures/workflows.ts')>()),
  checkButtonStart: vi.fn(async () => ({ body: {}, typeId: 'type-deal' })),
  monthRunsUsedUp: vi.fn(async () => false),
  startableButtons: vi.fn(async () => []),
}));

const DEAL = 'type-deal';
const PERSON = 'type-person';
const NAME = 'field-name';
const MARGIN = 'field-margin';

const policy = (read: boolean): TypePolicy => ({
  read: { allow: read },
  create: { allow: true },
  update: { allow: false },
  delete: { allow: false },
  hidden: [MARGIN],
  readonly: [],
});
const row = (typeId: string, id: string): RecordRow => ({
  id,
  typeId,
  ownerId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  createdBy: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  updatedBy: null,
  version: 1,
  values: { [NAME]: `name of ${id}` },
});

/** The caller's context: rows the store lists per type, a store that counts totals. */
function fakeContext(listed: Record<string, RecordRow[]> = {}) {
  const store = {
    list: vi.fn(async (q: { typeId: string }) => ({
      rows: listed[q.typeId] ?? [],
      nextCursor: null,
    })),
    totals: vi.fn(async () => ({ groups: [{ key: null, values: [3] }], truncated: false })),
  };
  const ctx = {
    features: ['ai.chat'],
    config: {
      recordTypes: [
        {
          id: DEAL,
          key: 'deal',
          name: { en: 'Deal' },
          fields: [{ id: NAME, key: 'name', name: { en: 'Name' }, type: 'text' }],
        },
        { id: PERSON, key: 'person', name: { en: 'Person' }, fields: [] },
      ],
    },
    policy: { types: { [DEAL]: policy(true), [PERSON]: policy(false) } },
    store,
  } as unknown as TenantContext;
  return { ctx, store };
}

let seq = 0;
const call = (name: string, input: unknown): ModelToolCall => ({
  id: `call-${++seq}`,
  name,
  input,
});
const turn = (
  text: string,
  toolCalls: ModelToolCall[] = [],
  stop: ModelTurn['stop'] = 'end',
): ModelTurn => ({
  text,
  toolCalls,
  tokens: 10,
  usage: { input: 6, output: 4, cacheRead: 0, cacheWrite: 0 },
  model: 'model-under-test',
  stop: toolCalls.length > 0 ? 'tool_use' : stop,
});

/** A scripted model: answers the turns in order and keeps what each turn was given. */
function scripted(...turns: ModelTurn[]) {
  const given: AskModelInput[] = [];
  const ask = async (input: AskModelInput) => {
    given.push({ ...input, messages: structuredClone(input.messages) });
    const next = turns[given.length - 1];
    if (!next) throw new Error('the script has no more turns');
    return next;
  };
  return { ask, given };
}

const question = [{ role: 'user' as const, content: 'Which deals are open?' }];
const run = (ctx: TenantContext, ask: ReturnType<typeof scripted>['ask'], display?: boolean) =>
  runAsk(
    ctx,
    question,
    { tokens: 0 },
    ask,
    undefined,
    display === undefined ? undefined : { display },
  );
/** The tool results the model was given in its last turn. */
const lastResults = (given: AskModelInput[]) =>
  (given.at(-1)?.messages ?? []).flatMap((m) => (m.role === 'tool' ? m.results : []));
const countQuery = { typeId: DEAL, measures: [{ fn: 'count' }] };

describe('procedures/ai.ts', () => {
  it('re-exports what moved to ai/loop.ts', () => {
    expect(procedures.runAsk).toBe(runAsk);
    expect(procedures.TOOLS).toBe(TOOLS);
    expect(procedures.SYSTEM_PROMPT).toBe(SYSTEM_PROMPT);
    expect(procedures.MAX_STEPS).toBe(MAX_STEPS);
    expect(procedures.MAX_CALLS_PER_STEP).toBe(MAX_CALLS_PER_STEP);
    expect(procedures.LIST_LIMIT).toBe(50);
  });
});

describe('runAsk without the display option', () => {
  it('offers only the three read tools and the system text of ai.ask', async () => {
    const { ctx } = fakeContext();
    for (const display of [undefined, false]) {
      const { ask, given } = scripted(turn('Nothing yet.'));
      const outcome = await run(ctx, ask, display);
      expect(outcome).toMatchObject({ answer: 'Nothing yet.', stopped: 'done', steps: 1 });
      const [input] = given;
      expect(Object.keys(input?.tools ?? {})).toEqual([
        'describe_schema',
        'list_records',
        'totals',
      ]);
      expect(input?.tools).toBe(TOOLS);
      expect(input?.system).toBe(SYSTEM_PROMPT);
      expect(input).toMatchObject({ task: 'chat', route: 'default' });
    }
  });

  it('answers a display call as an unknown tool and keeps no part', async () => {
    const { ctx } = fakeContext();
    const { ask, given } = scripted(
      turn('', [call('show_record', { typeId: DEAL, id: newId() })]),
      turn('Done.'),
    );
    const outcome = await run(ctx, ask);
    expect(lastResults(given)).toEqual([
      expect.objectContaining({
        isError: true,
        output: expect.objectContaining({ error: 'unknown_tool' }),
      }),
    ]);
    expect(outcome.parts).toEqual([]);
    expect(answerPartsOf(outcome)).toEqual([{ kind: 'text', text: 'Done.' }]);
  });
});

describe('runAsk with display on', () => {
  it('offers six tools and a system text naming them all', async () => {
    const { ctx } = fakeContext();
    const { ask, given } = scripted(turn('Hello.'));
    await run(ctx, ask, true);
    expect(Object.keys(given[0]?.tools ?? {})).toEqual([
      'describe_schema',
      'list_records',
      'totals',
      'show_record',
      'show_table',
      'show_chart',
    ]);
    expect(given[0]?.system).toBe(DISPLAY_SYSTEM_PROMPT);
    for (const name of Object.keys(given[0]?.tools ?? {}))
      expect(DISPLAY_SYSTEM_PROMPT).toContain(name);
    // The system text of ai.ask stays as it was.
    expect(SYSTEM_PROMPT).not.toContain('show_');
  });

  it('keeps the parts of the passed calls in call order after the text; a failed call is a tool error', async () => {
    const { ctx, store } = fakeContext();
    const a = newId();
    const b = newId();
    const { ask, given } = scripted(
      turn('', [
        call('show_chart', { typeId: DEAL, query: countQuery, chart: 'bar' }),
        call('show_table', { typeId: DEAL, ids: [a, b], fieldIds: [MARGIN] }),
        call('show_record', { typeId: PERSON, id: a }),
        call('show_table', { typeId: DEAL, ids: [a, b], fieldIds: [NAME] }),
      ]),
      turn('', [call('show_record', { typeId: DEAL, id: b })]),
      turn('Two open deals.'),
    );
    const outcome = await run(ctx, ask, true);
    expect(store.totals).toHaveBeenCalledTimes(1);
    const results = given[1]?.messages.flatMap((m) => (m.role === 'tool' ? m.results : [])) ?? [];
    expect(
      results.map((r) => [r.isError, (r.output as { error?: string }).error ?? 'shown']),
    ).toEqual([
      [false, 'shown'],
      [true, 'unknown_field'],
      [true, 'forbidden'],
      [false, 'shown'],
    ]);
    expect(answerPartsOf(outcome)).toEqual([
      { kind: 'text', text: 'Two open deals.' },
      { kind: 'chart', typeId: DEAL, query: countQuery, chart: 'bar' },
      { kind: 'table', typeId: DEAL, ids: [a, b], fieldIds: [NAME] },
      { kind: 'record', typeId: DEAL, id: b },
    ]);
  });

  it('refuses the seventh display call with too_many_parts', async () => {
    const { ctx } = fakeContext();
    const show = () => call('show_record', { typeId: DEAL, id: newId() });
    const { ask, given } = scripted(
      turn('', [show(), show(), show(), show()]),
      turn('', [show(), show(), show()]),
      turn('Seven deals.'),
    );
    const outcome = await run(ctx, ask, true);
    expect(outcome.parts).toHaveLength(6);
    const errors = lastResults(given)
      .filter((r) => r.isError)
      .map((r) => (r.output as { error: string }).error);
    expect(errors).toEqual(['too_many_parts']);
    expect(answerPartsOf(outcome)).toHaveLength(7);
  });

  it('keeps no parts when the answer stops at the step limit or is declined', async () => {
    const { ctx } = fakeContext();
    const show = () => turn('', [call('show_record', { typeId: DEAL, id: newId() })]);
    const limited = scripted(...Array.from({ length: MAX_STEPS }, show));
    const outcome = await run(ctx, limited.ask, true);
    expect(outcome).toMatchObject({
      stopped: 'step_limit',
      steps: MAX_STEPS,
      parts: [],
      model: 'model-under-test',
    });
    expect(answerPartsOf(outcome)).toEqual([]);

    const declined = scripted(show(), turn('', [], 'refusal'));
    const refused = await run(ctx, declined.ask, true);
    expect(refused).toMatchObject({ stopped: 'declined', parts: [], model: 'model-under-test' });
  });
});

describe('the grounds', () => {
  it('note every row list_records returned, by type and distinct; the model is on every outcome', async () => {
    const [d1, d2, p1] = [newId(), newId(), newId()];
    const { ctx } = fakeContext({
      [DEAL]: [row(DEAL, d1), row(DEAL, d2)],
      [PERSON]: [row(PERSON, p1)],
    });
    const { ask } = scripted(
      turn('', [
        call('list_records', { typeId: DEAL }),
        call('list_records', { typeId: PERSON }),
        call('totals', countQuery),
      ]),
      turn('', [call('list_records', { typeId: DEAL })]),
      turn('Three records.'),
    );
    const outcome: AskOutcome = await run(ctx, ask);
    expect(outcome).toMatchObject({
      stopped: 'done',
      model: 'model-under-test',
      grounds: { [DEAL]: [d1, d2], [PERSON]: [p1] },
      groundsOverflow: false,
      tokens: 30,
    });
  });

  it('set groundsOverflow past 200 records', async () => {
    const { ctx } = fakeContext();
    // Every page holds 50 new records: four lists keep 200, the fifth overflows.
    ctx.store.list = vi.fn(async () => ({
      rows: Array.from({ length: 50 }, () => row(DEAL, newId())),
      nextCursor: 'next',
    })) as never;
    const list = () => call('list_records', { typeId: DEAL });
    const { ask } = scripted(
      turn('', [list(), list(), list(), list()]),
      turn('', [list()]),
      turn('Many.'),
    );
    const outcome = await run(ctx, ask);
    expect(outcome.grounds[DEAL]).toHaveLength(200);
    expect(outcome.groundsOverflow).toBe(true);
  });

  // T13DS09: a group key can be a record's name, so a stored answer's totals have grounds too.
  const filter = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'x' } } };
  const namedTotals = { ...countQuery, filter, groupBy: { field: NAME } };

  it('note the records behind a totals call when the answer is stored, listed before it is computed', async () => {
    const [d1, d2] = [newId(), newId()];
    const { ctx, store } = fakeContext({ [DEAL]: [row(DEAL, d1), row(DEAL, d2)] });
    const { ask } = scripted(turn('', [call('totals', namedTotals)]), turn('Two deals.'));
    const outcome = await run(ctx, ask, true);
    expect(outcome).toMatchObject({ grounds: { [DEAL]: [d1, d2] }, groundsOverflow: false });
    expect(store.list).toHaveBeenCalledExactlyOnceWith({ typeId: DEAL, filter, limit: 200 });
    // Computed now: a total kept in memory may hold a record the list no longer returns.
    expect(store.totals).toHaveBeenCalledExactlyOnceWith(namedTotals, { fresh: true });
    expect(store.list.mock.invocationCallOrder[0]).toBeLessThan(
      store.totals.mock.invocationCallOrder[0] as number,
    );
  });

  it('list nothing for the totals of ai.ask, which stores no answer', async () => {
    const { ctx, store } = fakeContext({ [DEAL]: [row(DEAL, newId())] });
    const { ask } = scripted(turn('', [call('totals', namedTotals)]), turn('One deal.'));
    expect(await run(ctx, ask)).toMatchObject({ grounds: {}, groundsOverflow: false });
    expect(store.list).not.toHaveBeenCalled();
  });

  it('overflow when the records behind a total are more than 200 or the store refuses to list them', async () => {
    const many = fakeContext();
    many.store.list.mockResolvedValue({
      rows: Array.from({ length: 200 }, () => row(DEAL, newId())),
      nextCursor: 'next' as never,
    });
    const slow = fakeContext();
    slow.store.list.mockRejectedValue(new QueryLimitError('FILTER_NOT_INDEXED', DEAL, NAME));
    for (const { ctx, store } of [many, slow]) {
      const { ask } = scripted(
        turn('', [call('totals', namedTotals), call('totals', countQuery)]),
        turn('Many deals.'),
      );
      expect(await run(ctx, ask, true)).toMatchObject({ grounds: {}, groundsOverflow: true });
      // Once overflowed, a further total is not listed again.
      expect(store.list).toHaveBeenCalledTimes(1);
      expect(store.totals).toHaveBeenCalledTimes(2);
    }
  });

  it('note nothing for a total the store refused: the model was given no data', async () => {
    const { ctx, store } = fakeContext({ [DEAL]: [row(DEAL, newId())] });
    store.totals.mockRejectedValue(
      new ValidationError([{ path: 'measures', code: 'unknown_field' }]),
    );
    const { ask, given } = scripted(turn('', [call('totals', countQuery)]), turn('No total.'));
    expect(await run(ctx, ask, true)).toMatchObject({ grounds: {}, groundsOverflow: false });
    expect(lastResults(given).map((r) => r.isError)).toEqual([true]);
  });
});

describe('the end time of the loop (T13DS09a)', () => {
  /** A clock the test moves; `performance.now()` reads it. */
  function fakeClock() {
    const clock = { now: 1_000_000 };
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
    return clock;
  }
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  /** A model whose every turn takes `ms` of the clock and answers what `next` gives (or throws). */
  function timed(clock: { now: number }, ...turns: { ms: number; next: ModelTurn | Error }[]) {
    const given: AskModelInput[] = [];
    const ask = async (input: AskModelInput) => {
      given.push(input);
      const scripted = turns[given.length - 1];
      if (!scripted) throw new Error('the script has no more turns');
      clock.now += scripted.ms;
      if (scripted.next instanceof Error) throw scripted.next;
      return scripted.next;
    };
    return { ask, given };
  }
  const bounded = (ctx: TenantContext, ask: (i: AskModelInput) => Promise<ModelTurn>, ms: number) =>
    runAsk(ctx, question, { tokens: 0 }, ask, undefined, {
      display: true,
      endsAt: performance.now() + ms,
    });
  const lists = () => turn('', [call('list_records', { typeId: DEAL })]);
  const aborted = (name: 'TimeoutError' | 'AbortError') => new DOMException('stopped', name);

  it('gives each turn the time left', async () => {
    const clock = fakeClock();
    const { ctx } = fakeContext();
    const { ask, given } = timed(
      clock,
      { ms: 4_000, next: lists() },
      { ms: 2_500.5, next: lists() },
      { ms: 1_000, next: turn('Done.') },
    );
    expect(await bounded(ctx, ask, 10_000)).toMatchObject({ stopped: 'done', answer: 'Done.' });
    expect(given.map((i) => i.timeoutMs)).toEqual([10_000, 6_000, 3_499]);
  });

  it('starts no turn when less than the minimum is left', async () => {
    const clock = fakeClock();
    const { ctx, store } = fakeContext();
    const none = timed(clock);
    expect(await bounded(ctx, none.ask, MIN_TURN_MS - 1)).toMatchObject({
      stopped: 'step_limit',
      steps: 0,
      tokens: 0,
      model: '',
    });
    expect(none.given).toEqual([]);

    // The tools of the turn that used the time are not run either: no turn would read them.
    const late = timed(clock, { ms: 9_001, next: lists() });
    expect(await bounded(ctx, late.ask, 10_000)).toMatchObject({
      stopped: 'step_limit',
      steps: 1,
      tokens: 10,
      model: 'model-under-test',
    });
    expect(late.given).toHaveLength(1);
    expect(store.list).not.toHaveBeenCalled();

    // Exactly the minimum left is enough.
    const just = timed(clock, { ms: 0, next: turn('Fast.') });
    expect(await bounded(ctx, just.ask, MIN_TURN_MS)).toMatchObject({ stopped: 'done' });
  });

  it('runs no further tool call once the time is used, and keeps what the earlier ones read', async () => {
    const clock = fakeClock();
    const id = newId();
    const { ctx, store } = fakeContext();
    store.list = vi.fn(async () => {
      clock.now += 8_000;
      return { rows: [row(DEAL, id)], nextCursor: null };
    });
    const two = turn('', [
      call('list_records', { typeId: DEAL }),
      call('list_records', { typeId: DEAL }),
    ]);
    const { ask, given } = timed(clock, { ms: 1_500, next: two });
    expect(await bounded(ctx, ask, 10_000)).toMatchObject({
      stopped: 'step_limit',
      grounds: { [DEAL]: [id] },
    });
    expect(store.list).toHaveBeenCalledTimes(1);
    expect(given).toHaveLength(1);
  });

  it('finishes as step_limit when the end time stops a turn, keeping grounds and tokens', async () => {
    const clock = fakeClock();
    const id = newId();
    for (const name of ['TimeoutError', 'AbortError'] as const) {
      const { ctx } = fakeContext({ [DEAL]: [row(DEAL, id)] });
      const show = turn('', [
        call('list_records', { typeId: DEAL }),
        call('show_record', { typeId: DEAL, id }),
      ]);
      const { ask } = timed(
        clock,
        { ms: 3_000, next: show },
        // A timer may fire a little before the clock says so.
        { ms: 6_999, next: aborted(name) },
      );
      const outcome = await bounded(ctx, ask, 10_000);
      expect(outcome).toMatchObject({
        answer: '',
        stopped: 'step_limit',
        steps: 1,
        tokens: 10,
        model: 'model-under-test',
        parts: [],
        grounds: { [DEAL]: [id] },
      });
      expect(answerPartsOf(outcome)).toEqual([]);
    }
  });

  it('still throws every other failure', async () => {
    const clock = fakeClock();
    const { ctx } = fakeContext();
    const down = new ModelUnavailableError('provider');
    // A failure of the provider, also one that comes back after the end time.
    for (const ms of [100, 10_000]) {
      const { ask } = timed(clock, { ms, next: down });
      await expect(bounded(ctx, ask, 10_000)).rejects.toBe(down);
    }
    // An abort while the loop still has time is not the loop's end.
    const early = aborted('TimeoutError');
    await expect(bounded(ctx, timed(clock, { ms: 100, next: early }).ask, 10_000)).rejects.toBe(
      early,
    );
    // Nor is another error once the time has passed.
    const bug = new TypeError('a bug');
    await expect(bounded(ctx, timed(clock, { ms: 10_000, next: bug }).ask, 10_000)).rejects.toBe(
      bug,
    );
  });

  it('passes no timeoutMs and throws an abort without the option', async () => {
    const { ctx } = fakeContext();
    const { ask, given } = scripted(turn('Hello.'));
    await run(ctx, ask, true);
    expect(given[0]).not.toHaveProperty('timeoutMs');
    const stop = aborted('TimeoutError');
    await expect(run(ctx, () => Promise.reject(stop), true)).rejects.toBe(stop);
  });

  it('recognises what the adapter throws for a live turn that its timeoutMs ends', async () => {
    const clock = fakeClock();
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    // A provider that never answers: the request ends only when its signal does.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: unknown, init?: { signal?: AbortSignal }) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              clock.now += 10_000;
              reject(init.signal?.reason);
            });
          }),
      ),
    );
    const { ctx } = fakeContext();
    // The loop's time is on the fake clock; the adapter's own timer is made 1 ms, not to wait.
    const outcome = await bounded(ctx, (input) => askModel({ ...input, timeoutMs: 1 }), 10_000);
    expect(outcome).toMatchObject({ stopped: 'step_limit', steps: 0 });
    expect(fetch).toHaveBeenCalledTimes(1);

    // An overloaded provider: the end comes while the SDK waits before its retry (`AbortError`).
    const overloaded = { type: 'error', error: { type: 'overloaded_error', message: 'busy' } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        clock.now += 10_000;
        return Response.json(overloaded, { status: 529 });
      }),
    );
    let thrown: unknown;
    const waiting = await bounded(
      ctx,
      (input) =>
        askModel({ ...input, timeoutMs: 1 }).catch((error: unknown) => {
          thrown = error;
          throw error;
        }),
      10_000,
    );
    expect(waiting).toMatchObject({ stopped: 'step_limit', steps: 0 });
    expect(thrown).toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('runAsk with proposals on (T13BS02B)', () => {
  /** The fake context, its types with access and fields of every kind. */
  function writing(listed: Record<string, RecordRow[]> = {}) {
    const fake = fakeContext(listed);
    const field = (key: string, more: object = {}) => ({
      id: `field-${key}`,
      key,
      name: { en: key },
      type: 'text',
      readonly: false,
      ...more,
    });
    const access = { create: { allow: true }, update: { allow: false } };
    Object.assign(fake.ctx.config, {
      recordTypes: [
        {
          id: DEAL,
          key: 'deal',
          name: { en: 'Deal' },
          access,
          fields: [
            field('name', { required: true }),
            field('locked', { readonly: true }),
            field('sum', { computed: { formula: '1' } }),
            field('serial', { autoNumber: { prefix: 'N-' } }),
            field('plain'),
          ],
        },
      ],
    });
    return fake;
  }
  const propose = (
    ctx: TenantContext,
    ask: ReturnType<typeof scripted>['ask'],
    proposals: Partial<NonNullable<RunAskOptions['proposals']>> = {},
  ) =>
    runAsk(ctx, question, { tokens: 0 }, ask, undefined, {
      display: true,
      proposals: { max: 3, workflows: false, ...proposals },
    });
  const createCall = (name: string) =>
    call('propose_create', { typeId: DEAL, values: { [NAME]: name } });
  const updateCall = (id: string) =>
    call('propose_update', { typeId: DEAL, id, expectedVersion: 1, values: { [NAME]: 'new' } });
  const list = () => call('list_records', { typeId: DEAL });
  const errors = (given: AskModelInput[]) =>
    given
      .at(-1)
      ?.messages.flatMap((m) => (m.role === 'tool' ? m.results : []))
      .map((r) => (r.isError ? (r.output as { error: string }).error : 'ok'));
  /** A store whose every page holds `size` new records. */
  const fresh = (size: number) =>
    vi.fn(async () => ({
      rows: Array.from({ length: size }, () => row(DEAL, newId())),
      nextCursor: null,
    }));
  const describeCall = () => turn('', [call('describe_schema', {})]);
  const described = (given: AskModelInput[]) =>
    (lastResults(given)[0] as { output: { recordTypes: object[] } }).output.recordTypes;

  it('changes nothing without the option, or without display', async () => {
    const { ctx } = writing();
    for (const display of [false, true]) {
      const { ask, given } = scripted(
        turn('', [call('describe_schema', {}), createCall('x')]),
        turn('No.'),
      );
      const outcome = await runAsk(ctx, question, { tokens: 0 }, ask, undefined, {
        display,
        ...(display ? {} : { proposals: { max: 3, workflows: true } }),
      });
      expect(Object.keys(given[0]?.tools ?? {})).toHaveLength(display ? 6 : 3);
      expect(given[0]?.system).toBe(display ? DISPLAY_SYSTEM_PROMPT : SYSTEM_PROMPT);
      expect(errors(given)).toEqual(['ok', 'unknown_tool']);
      const [type] = described(given);
      expect(Object.keys(type ?? {})).toEqual(['id', 'key', 'name', 'fields']);
      for (const field of (type as { fields: object[] }).fields)
        expect(Object.keys(field)).toEqual(['id', 'key', 'name', 'type']);
      expect(outcome.proposals).toEqual([]);
    }
  });

  it('offers eight tools, its own system text and what may be written', async () => {
    const { ctx } = writing();
    const { ask, given } = scripted(describeCall(), turn('Ok.'));
    await propose(ctx, ask, { max: 5 });
    expect(Object.keys(given[0]?.tools ?? {})).toEqual([
      'describe_schema',
      'list_records',
      'totals',
      'show_record',
      'show_table',
      'show_chart',
      'propose_create',
      'propose_update',
    ]);
    const system = given[0]?.system ?? '';
    for (const name of Object.keys(given[0]?.tools ?? {})) expect(system).toContain(name);
    expect(system).not.toContain('You can only read');
    for (const said of ['at most 5 per answer', 'presses Confirm', 'There is no delete'])
      expect(system).toContain(said);
    const [type] = described(given);
    expect(type).toMatchObject({ canCreate: true, canUpdate: false });
    const marks = (type as { fields: { key: string; required?: true; readOnly?: true }[] }).fields;
    expect(marks.map((f) => [f.key, f.required ?? false, f.readOnly ?? false])).toEqual([
      ['name', true, false],
      ['locked', false, true],
      ['sum', false, true],
      ['serial', false, true],
      ['plain', false, false],
    ]);
  });

  it('offers two more with workflows, named in the system text', async () => {
    const { ctx } = writing();
    const without = scripted(turn('Ok.'));
    await propose(ctx, without.ask);
    const { ask, given } = scripted(turn('Ok.'));
    await propose(ctx, ask, { workflows: true });
    const added = ['list_workflows', 'propose_workflow'];
    const before = Object.keys(without.given[0]?.tools ?? {});
    expect(before).toHaveLength(8);
    expect(Object.keys(given[0]?.tools ?? {})).toEqual([...before, ...added]);
    for (const name of added) {
      expect(given[0]?.system).toContain(name);
      expect(without.given[0]?.system).not.toContain(name);
    }
    expect(without.given[0]?.system).not.toContain('workflow');
    const said = without.given[0]?.system?.split('\n').slice(1) ?? [];
    for (const line of said) expect(given[0]?.system).toContain(line);
  });

  it('gives the version of a listed row, keeps drafts in call order and the updated record in the grounds', async () => {
    const id = newId();
    const { ctx } = writing({ [PERSON]: [row(PERSON, id)] });
    const { ask, given } = scripted(
      turn('', [call('list_records', { typeId: PERSON }), createCall('a'), updateCall(id)]),
      turn('Proposed.'),
    );
    const outcome = await propose(ctx, ask);
    expect(lastResults(given)[0]?.output).toMatchObject({ rows: [{ id, version: 1 }] });
    expect(outcome.proposals.map((p) => p.action.kind)).toEqual(['create', 'update']);
    expect(outcome.grounds).toEqual({ [PERSON]: [id], [DEAL]: [id] });
  });

  it('has no drafts when the answer stops at the step limit or is declined', async () => {
    const { ctx } = writing();
    const limited = scripted(
      ...Array.from({ length: MAX_STEPS }, () => turn('', [createCall('a')])),
    );
    expect(await propose(ctx, limited.ask)).toMatchObject({ stopped: 'step_limit', proposals: [] });
    const declined = scripted(turn('', [createCall('a')]), turn('', [], 'refusal'));
    expect(await propose(ctx, declined.ask)).toMatchObject({ stopped: 'declined', proposals: [] });
  });

  it('fits six components and three proposals in one answer', async () => {
    const { ctx } = writing();
    const show = () => call('show_record', { typeId: DEAL, id: newId() });
    const { ask } = scripted(
      turn('', [show(), show(), show(), show()]),
      turn('', [show(), show(), createCall('a'), createCall('b')]),
      turn('', [createCall('c'), createCall('d')]),
      turn('Done.'),
    );
    const outcome = await propose(ctx, ask);
    expect(outcome.parts).toHaveLength(6);
    expect(outcome.proposals).toHaveLength(3);
  });

  it('never overflows: no proposal once 200 records were passed', async () => {
    const id = newId();
    const full = { [PERSON]: Array.from({ length: 200 }, () => newId()) };
    for (const prior of [
      { grounds: full, overflow: true },
      { grounds: {}, overflow: true },
    ]) {
      const { ctx } = writing();
      const { ask, given } = scripted(turn('', [createCall('a')]), turn('No.'));
      expect((await propose(ctx, ask, { max: 3, prior })).proposals).toEqual([]);
      expect(errors(given)).toEqual(['too_many_records']);
    }
    // 200 from the history: an update of one more record does not fit, a create does.
    const { ctx } = writing();
    const { ask, given } = scripted(turn('', [updateCall(id), createCall('a')]), turn('One.'));
    const outcome = await propose(ctx, ask, {
      max: 3,
      prior: { grounds: full, overflow: false },
    });
    expect(errors(given)).toEqual(['too_many_records', 'ok']);
    expect(outcome.proposals.map((p) => p.action.kind)).toEqual(['create']);
    expect(outcome.grounds).toEqual({});
  });

  it('never overflows: this answer reading 201 records refuses a create', async () => {
    const { ctx } = writing();
    ctx.store.list = fresh(67) as never;
    const { ask, given } = scripted(
      turn('', [list(), list(), list()]),
      turn('', [createCall('a')]),
      turn('Many.'),
    );
    const outcome = await propose(ctx, ask);
    expect(outcome).toMatchObject({ proposals: [], groundsOverflow: true });
    expect(errors(given)?.at(-1)).toBe('too_many_records');
  });

  it('never overflows: after a create a list or total past 200 is refused and notes nothing', async () => {
    const { ctx, store } = writing();
    ctx.store.list = fresh(50) as never;
    const { ask, given } = scripted(
      turn('', [createCall('a'), list(), list(), list()]),
      turn('', [list(), list(), call('totals', countQuery)]),
      turn('Enough.'),
    );
    const outcome = await propose(ctx, ask);
    expect(errors(given)?.slice(-4)).toEqual(['ok', 'ok', 'too_many_records', 'too_many_records']);
    expect(lastResults(given).at(-1)?.output).not.toHaveProperty('groups');
    expect(outcome.proposals).toHaveLength(1);
    expect(outcome.groundsOverflow).toBe(false);
    expect(outcome.grounds[DEAL]).toHaveLength(200);
    expect(store.totals).toHaveBeenCalledTimes(1);
  });

  it('never overflows: after a create a total over more records than one page is refused', async () => {
    const { ctx } = writing();
    ctx.store.list = vi.fn(async () => ({
      rows: [row(DEAL, newId())],
      nextCursor: 'more',
    })) as never;
    const { ask, given } = scripted(
      turn('', [createCall('a'), call('totals', countQuery)]),
      turn('Enough.'),
    );
    const outcome = await propose(ctx, ask);
    expect(errors(given)).toEqual(['ok', 'too_many_records']);
    expect(outcome.proposals).toHaveLength(1);
    expect(outcome).toMatchObject({ grounds: {}, groundsOverflow: false });
  });

  describe('of a workflow', () => {
    const workflows = { workflows: true };
    const startCall = (recordId?: string) =>
      call('propose_workflow', { workflowId: newId(), ...(recordId ? { recordId } : {}) });
    const withCore = () => {
      const fake = writing();
      Object.assign(fake.ctx, { features: ['ai.chat', 'workflows.core'] });
      return fake;
    };

    it('is proposed after more than 200 records were read, and reading goes on; a create is not', async () => {
      const { ctx } = withCore();
      ctx.store.list = fresh(67) as never;
      const { ask, given } = scripted(
        turn('', [list(), list(), list()]),
        turn('', [startCall(newId()), createCall('a'), list(), startCall()]),
        turn('Proposed.'),
      );
      const outcome = await propose(ctx, ask, workflows);
      expect(errors(given)?.slice(-4)).toEqual(['ok', 'too_many_records', 'ok', 'ok']);
      expect(outcome.proposals.map((p) => p.action.kind)).toEqual(['workflow', 'workflow']);
      expect(outcome.groundsOverflow).toBe(true);
    });

    it('does not push out the grounds of a create: its record must fit then', async () => {
      const { ctx } = withCore();
      const prior = { grounds: { [PERSON]: Array.from({ length: 200 }, newId) }, overflow: false };
      const { ask, given } = scripted(
        turn('', [createCall('a'), startCall(newId()), startCall()]),
        turn('Proposed.'),
      );
      const outcome = await propose(ctx, ask, { ...workflows, prior });
      expect(errors(given)).toEqual(['ok', 'too_many_records', 'ok']);
      expect(outcome.proposals.map((p) => p.action.kind)).toEqual(['create', 'workflow']);
      expect(outcome).toMatchObject({ grounds: {}, groundsOverflow: false });
    });

    it('is in the count of proposals; a list of workflows is not', async () => {
      const { ctx } = withCore();
      const listed = () => call('list_workflows', {});
      const { ask, given } = scripted(
        turn('', [startCall(), listed(), startCall(), listed()]),
        turn('Proposed.'),
      );
      const outcome = await propose(ctx, ask, { ...workflows, max: 1 });
      expect(errors(given)).toEqual(['ok', 'ok', 'too_many_proposals', 'ok']);
      expect(outcome.proposals).toHaveLength(1);
    });
  });
});
