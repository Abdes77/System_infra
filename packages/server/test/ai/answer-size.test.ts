// What one question gives the model and what a refused model turn leaves (chain F, repairs 13).
// Part 1: every tool result as a whole is bounded (`MAX_RESULT_BYTES`), stays JSON, says what was
// left out and how to ask for it, and the rest can be reached. Part 2: a turn the provider refuses as
// too large, or the end time cuts off, ends the answer as `step_limit` and says what is known of its
// cost. The model turn is a stub given to `runAsk`; the store is a small fake that pages.
import { newId } from '@erp/db/id';
import type { RecordRow, TypePolicy } from '@erp/records';
import { APICallError } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  askModel,
  type ModelToolCall,
  type ModelToolResult,
  type ModelTurn,
} from '../../src/adapters/model.ts';
import { runAsk } from '../../src/ai/loop.ts';
import type { TenantContext } from '../../src/middleware/context.ts';

/** `MAX_RESULT_BYTES`, written out: a change of the limit is a change of this file too. */
const LIMIT = 32_000;
const DEAL = 'type-deal';
const open: TypePolicy = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: false },
  hidden: ['field-margin'],
  readonly: [],
};

interface FakeField {
  id: string;
  key: string;
  name: Record<string, string>;
  type: string;
  options?: { id: string; label: Record<string, string> }[];
}
const field = (id: string, more: Partial<FakeField> = {}): FakeField => ({
  id,
  key: id,
  name: { en: `The name of ${id}` },
  type: 'text',
  ...more,
});
const typeOf = (id: string, fields: FakeField[]) => ({
  id,
  key: id,
  name: { en: `Type ${id}` },
  access: { create: { allow: true }, update: { allow: true } },
  fields,
});
const row = (values: Record<string, unknown>): RecordRow =>
  ({
    id: newId(),
    typeId: DEAL,
    ownerId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values,
  }) as RecordRow;

/** A context whose store pages through `rows` as the real one does (the cursor is a position). */
function world(rows: RecordRow[], types = [typeOf(DEAL, [field('field-name')])], groups = 1) {
  const store = {
    list: vi.fn(async (q: { limit: number; cursor?: string }) => {
      const from = Number(q.cursor ?? 0);
      const to = from + q.limit;
      return { rows: rows.slice(from, to), nextCursor: to < rows.length ? String(to) : null };
    }),
    totals: vi.fn(async () => ({
      groups: Array.from({ length: groups }, (_, at) => ({
        key: `a group with a long name, number ${at}`,
        values: [at],
      })),
      truncated: false,
    })),
  };
  const ctx = {
    features: ['ai.chat'],
    config: { recordTypes: types },
    policy: { types: { [DEAL]: open }, all: open },
    store,
  } as unknown as TenantContext;
  return { ctx, store };
}

let seq = 0;
const call = (name: string, input: unknown): ModelToolCall => ({ id: `c${++seq}`, name, input });
const turn = (text: string, toolCalls: ModelToolCall[] = []): ModelTurn => ({
  text,
  toolCalls,
  tokens: 10,
  usage: { input: 6, output: 4, cacheRead: 0, cacheWrite: 0 },
  model: 'model-under-test',
  stop: toolCalls.length > 0 ? 'tool_use' : 'end',
});
const question = [{ role: 'user' as const, content: 'Which deals are open?' }];

/** Runs one tool call and gives its result as the model reads it, with the answer's outcome. */
async function resultOf(ctx: TenantContext, made: ModelToolCall, options = {}) {
  let result: ModelToolResult | undefined;
  const outcome = await runAsk(
    ctx,
    question,
    { tokens: 0 },
    async (input: AskModelInput) => {
      const last = input.messages.at(-1);
      if (last?.role !== 'tool') return turn('', [made]);
      result = structuredClone(last.results[0]);
      return turn('Done.');
    },
    undefined,
    options,
  );
  if (!result) throw new Error('test: no result');
  const json = JSON.stringify(result.output);
  return { result, output: JSON.parse(json), bytes: Buffer.byteLength(json), outcome };
}

describe('a tool result as a whole is bounded', () => {
  const long = 'x'.repeat(400);
  const wide = (n: number) =>
    row(Object.fromEntries(Array.from({ length: n }, (_, at) => [`f${at}`, `${at} ${long}`])));

  it('leaves an answer that fits as it was: no note, one read', async () => {
    const { ctx, store } = world([row({ a: 'one' }), row({ a: 'two' })]);
    const { output } = await resultOf(ctx, call('list_records', { typeId: DEAL }));
    expect(Object.keys(output)).toEqual(['rows', 'nextCursor']);
    expect(store.list).toHaveBeenCalledTimes(1);
  });

  it('cuts a list of many rows, says so, and the cursor reaches every other row', async () => {
    const rows = Array.from({ length: 120 }, () => wide(6));
    const { ctx } = world(rows);
    const seen: string[] = [];
    let cursor: string | null | undefined;
    let pages = 0;
    do {
      const input = { typeId: DEAL, ...(cursor ? { cursor } : {}) };
      const { output, bytes, result, outcome } = await resultOf(ctx, call('list_records', input));
      expect(bytes).toBeLessThanOrEqual(LIMIT);
      expect(result.isError).toBe(false);
      const ids = output.rows.map((r: { id: string }) => r.id);
      // The grounds are the rows the model was given, not those left out.
      expect(outcome.grounds[DEAL]).toEqual(ids);
      if (output.nextCursor) expect(output.note).toMatch(/nextCursor/);
      seen.push(...ids);
      cursor = output.nextCursor;
      pages += 1;
    } while (cursor && pages < 50);
    expect(seen).toEqual(rows.map((r) => r.id));
  });

  it('counts bytes, not characters', async () => {
    const { ctx } = world(Array.from({ length: 50 }, () => row({ a: 'م'.repeat(450) })));
    const { bytes, output } = await resultOf(ctx, call('list_records', { typeId: DEAL }));
    expect(bytes).toBeLessThanOrEqual(LIMIT);
    expect(output.rows.length).toBeGreaterThan(20);
  });

  it('cuts one row with too many values, names what is missing, and fieldIds reads it', async () => {
    const { ctx } = world([wide(200), wide(200)]);
    const { output, bytes } = await resultOf(ctx, call('list_records', { typeId: DEAL }));
    expect(bytes).toBeLessThanOrEqual(LIMIT);
    expect(output.rows).toHaveLength(1);
    expect(output.nextCursor).toBe('1');
    const given = Object.keys(output.rows[0].values);
    expect(given.length).toBeGreaterThan(50);
    expect(output.rows[0].valuesLeftOut).toBe(200 - given.length);
    expect(output.note).toMatch(/fieldIds/);
    const asked = await resultOf(
      ctx,
      call('list_records', { typeId: DEAL, fieldIds: ['f198', 'f199', 'field-margin'] }),
    );
    expect(asked.output.rows).toHaveLength(2);
    expect(Object.keys(asked.output.rows[0].values)).toEqual(['f198', 'f199']);
    expect(asked.output.note).toBeUndefined();
  });

  it('cuts totals of many groups and says that they do not add up', async () => {
    const { ctx } = world([], undefined, 1000);
    const query = { typeId: DEAL, measures: [{ fn: 'count' }], groupBy: { field: 'field-name' } };
    const { output, bytes } = await resultOf(ctx, call('totals', query));
    expect(bytes).toBeLessThanOrEqual(LIMIT);
    expect(output.groups.length).toBeGreaterThan(100);
    expect(output.truncated).toBe(true);
    expect(output.note).toMatch(/of 1000 groups/);
  });

  it('turns a refusal with endless issues into a short one with the same code', async () => {
    const { ctx } = world([]);
    const sort = Array.from({ length: 900 }, () => ({ field: 1, dir: 'up' }));
    const { output, bytes, result } = await resultOf(
      ctx,
      call('list_records', { typeId: DEAL, sort }),
    );
    expect(result.isError).toBe(true);
    expect(output.error).toBe('invalid_input');
    expect(bytes).toBeLessThanOrEqual(LIMIT);
  });
});

describe('describe_schema is bounded', () => {
  const options = (n: number) =>
    Array.from({ length: n }, (_, at) => ({ id: `option-${at}`, label: { en: `Choice ${at}` } }));
  const ask = (ctx: TenantContext, input: object) => resultOf(ctx, call('describe_schema', input));

  it('gives a workspace that fits whole, as before', async () => {
    const { ctx } = world([]);
    const { output } = await ask(ctx, {});
    expect(Object.keys(output)).toEqual(['recordTypes']);
    expect(output.recordTypes[0].fields).toHaveLength(1);
  });

  it('leaves out the options first, and gives them when one type is asked', async () => {
    const many = (id: string) =>
      typeOf(id, [field(`${id}-stage`, { type: 'select', options: options(300) })]);
    const { ctx } = world([], [many('a'), many('b'), many('c')]);
    const { output, bytes } = await ask(ctx, {});
    expect(bytes).toBeLessThanOrEqual(LIMIT);
    expect(output.recordTypes.map((t: { id: string }) => t.id)).toEqual(['a', 'b', 'c']);
    expect(output.recordTypes[0].fields[0]).toMatchObject({ id: 'a-stage', optionCount: 300 });
    expect(output.note).toMatch(/typeIds/);
    const one = await ask(ctx, { typeIds: ['b'] });
    expect(one.output.recordTypes[0].fields[0].options).toHaveLength(300);
    expect(one.output.note).toBeUndefined();
  });

  /** Follows `skip` to the end and gives everything `pick` found on the way. */
  async function all(ctx: TenantContext, input: object, pick: (output: never) => string[]) {
    const found: string[] = [];
    let skip: number | undefined;
    let calls = 0;
    do {
      const { output, bytes } = await ask(ctx, { ...input, ...(skip ? { skip } : {}) });
      expect(bytes).toBeLessThanOrEqual(LIMIT);
      found.push(...pick(output as never));
      skip = output.nextSkip;
      if (skip) expect(output.note).toMatch(/skip/);
    } while (skip && ++calls < 50);
    return found;
  }
  type Out = { recordTypes: { id: string; fields: { id: string; options: { id: string }[] }[] }[] };

  it('gives very many types without their fields, page by page, none lost', async () => {
    const types = Array.from({ length: 900 }, (_, at) =>
      typeOf(`type-${at}`, [field('f1'), field('f2')]),
    );
    const { ctx } = world([], types);
    const { output } = await ask(ctx, {});
    expect(output.recordTypes[0]).toMatchObject({ id: 'type-0', fieldCount: 2 });
    const ids = await all(ctx, {}, (o: Out) => o.recordTypes.map((t) => t.id));
    expect(ids).toEqual(types.map((t) => t.id));
  });

  it('pages the fields of one type and the options of one field, none lost', async () => {
    const fields = Array.from({ length: 700 }, (_, at) => field(`field-${at}`));
    const stage = field('stage', { type: 'select', options: options(2000) });
    const { ctx } = world([], [typeOf('big', [stage, ...fields]), typeOf('small', [])]);
    const got = await all(ctx, { typeIds: ['big'] }, (o: Out) =>
      (o.recordTypes[0]?.fields ?? []).map((f) => f.id),
    );
    expect(got).toEqual(['stage', ...fields.map((f) => f.id)]);
    const choices = await all(ctx, { typeIds: ['big'], fieldIds: ['stage'] }, (o: Out) =>
      (o.recordTypes[0]?.fields[0]?.options ?? []).map((c) => c.id),
    );
    expect(choices).toEqual(stage.options?.map((o) => o.id));
  });

  it('answers a type the user cannot see exactly as one that does not exist', async () => {
    const { ctx } = world([]);
    const { output } = await ask(ctx, { typeIds: ['type-hidden'] });
    expect(output.recordTypes).toEqual([]);
  });
});

describe('a turn that ends without an answer', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const refusal = (status: number, message: string) =>
    new APICallError({ message, url: 'x', requestBodyValues: {}, statusCode: status });
  /** One finished turn that lists, then a turn that fails with `error`. */
  const failing = (error: unknown) => {
    let turns = 0;
    return async () => {
      turns += 1;
      if (turns === 1) return turn('', [call('list_records', { typeId: DEAL })]);
      throw error;
    };
  };
  const big = 'prompt is too long: 213000 tokens > 200000 maximum';

  it('ends as step_limit when the provider refuses the request as too large', async () => {
    for (const error of [refusal(413, 'Request too large'), refusal(400, big)]) {
      const { ctx } = world([row({ a: 'one' })]);
      const spent = { tokens: 0 };
      for (const options of [{}, { display: true }]) {
        const outcome = await runAsk(ctx, question, spent, failing(error), undefined, options);
        expect(outcome).toMatchObject({ stopped: 'step_limit', answer: '', steps: 1, parts: [] });
      }
      expect(spent.tokens).toBe(20);
    }
  });

  it('throws every other refusal on', async () => {
    const { ctx } = world([]);
    for (const error of [refusal(400, 'tools.0: bad schema'), refusal(401, 'bad key')]) {
      await expect(runAsk(ctx, question, { tokens: 0 }, failing(error))).rejects.toBe(error);
    }
  });

  it('keeps the tokens of a declined ask whose fallback is cut off or refused as too large', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    vi.stubEnv('AI_FALLBACK_MODEL', 'fallback-model');
    const declined = () =>
      Response.json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'model-under-test',
        content: [],
        stop_reason: 'refusal',
        stop_sequence: null,
        usage: { input_tokens: 30, output_tokens: 2 },
      });
    const tooLarge = async () =>
      Response.json(
        { type: 'error', error: { type: 'invalid_request_error', message: big } },
        { status: 400 },
      );
    const never = (init?: { signal?: AbortSignal }) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    for (const second of [tooLarge, never]) {
      let asks = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: unknown, init?: { signal?: AbortSignal }) => {
          asks += 1;
          return asks === 1 ? declined() : second(init);
        }),
      );
      const { ctx } = world([]);
      const spent = { tokens: 0 };
      const outcome = await runAsk(ctx, question, spent, askModel, undefined, {
        endsAt: performance.now() + 1_200,
      });
      expect(asks).toBe(2);
      expect(outcome).toMatchObject({ stopped: 'step_limit', steps: 0, tokens: 32 });
    }
  });
});
