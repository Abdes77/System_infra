// The chat's tool loop in ai/loop.ts (T13DS02, design part 13 §2.24, §2.25, §4.3): without the
// display option it offers the three read tools and the system text of `ai.ask`, as before; with
// it the three display tools join, each call is checked and adds a part, and the loop notes the
// records `list_records` returned and those behind the totals of a stored answer (the grounds). The model turn is a stub given to `runAsk`, so
// the tests read the tools and the conversation it was given; the context is a small fake.
import { newId } from '@erp/db/id';
import { QueryLimitError, type RecordRow, type TypePolicy, ValidationError } from '@erp/records';
import { describe, expect, it, vi } from 'vitest';
import type { AskModelInput, ModelToolCall, ModelTurn } from '../../src/adapters/model.ts';
import {
  type AskOutcome,
  DISPLAY_SYSTEM_PROMPT,
  MAX_CALLS_PER_STEP,
  MAX_STEPS,
  runAsk,
  SYSTEM_PROMPT,
  TOOLS,
} from '../../src/ai/loop.ts';
import { answerPartsOf } from '../../src/ai/parts.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import * as procedures from '../../src/procedures/ai.ts';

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
