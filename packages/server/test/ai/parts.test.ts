// The display tools and the parts of an answer (T13DS02, design part 13 §2.25, §4.3): every check a
// display call goes through, on a small fake of the caller's configuration, policy and store, and
// how the parts of an answer are put together. No database, no model.
import { schemas } from '@erp/api-contract';
import { ForbiddenError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TypePolicy } from '@erp/records';
import { describe, expect, it, vi } from 'vitest';
import type { ModelToolCall } from '../../src/adapters/model.ts';
import {
  answerPartsOf,
  type ComponentPart,
  checkDisplayCall,
  DISPLAY_TOOLS,
  type DisplayContext,
  MAX_DISPLAY_PARTS,
} from '../../src/ai/parts.ts';

const DEAL = 'type-deal';
/** A type the caller may create but not read (a create-only role). */
const DROPBOX = 'type-dropbox';
/** A type of the workspace the caller has no rule for at all. */
const SECRET = 'type-secret';
const NAME = 'field-name';
const AMOUNT = 'field-amount';
/** Hidden from the caller: in the policy's `hidden`, left out of `config.recordTypes`. */
const MARGIN = 'field-margin';
const NOTE = 'field-note';

const rule = (allow: boolean) => ({ allow });
const typePolicy = (read: boolean, create: boolean, hidden: string[] = []): TypePolicy => ({
  read: rule(read),
  create: rule(create),
  update: rule(false),
  delete: rule(false),
  hidden,
  readonly: [],
});
const field = (id: string) => ({ id, key: id, name: { en: id }, type: 'text' });

function fakeContext(
  totals: DisplayContext['store']['totals'] = vi.fn(async () => ({ groups: [], truncated: false })),
) {
  return {
    config: {
      // As the resolver gives it (§5.8): every type with any action allowed, without hidden fields.
      recordTypes: [
        { id: DEAL, key: 'deal', name: { en: 'Deal' }, fields: [field(NAME), field(AMOUNT)] },
        { id: DROPBOX, key: 'dropbox', name: { en: 'Dropbox' }, fields: [field(NOTE)] },
      ],
    },
    policy: {
      types: {
        [DEAL]: typePolicy(true, true, [MARGIN]),
        [DROPBOX]: typePolicy(false, true),
      },
    },
    store: { totals },
  } as unknown as DisplayContext;
}

let seq = 0;
const call = (name: string, input: unknown): ModelToolCall => ({
  id: `call-${++seq}`,
  name,
  input,
});
const ids = (n: number) => Array.from({ length: n }, () => newId());
const countQuery = (typeId = DEAL) => ({ typeId, measures: [{ fn: 'count' as const }] });

/** Expects the call refused with `error` as a tool error with no part. */
async function refused(ctx: DisplayContext, c: ModelToolCall, error: string, shown = 0) {
  const checked = await checkDisplayCall(ctx, c, shown);
  expect(checked.part).toBeUndefined();
  expect(checked.result).toMatchObject({ id: c.id, name: c.name, isError: true });
  expect(checked.result.output).toMatchObject({ error, message: expect.any(String) });
  return checked.result.output as { error: string; issues?: unknown[] };
}

describe('the display tools', () => {
  it('are show_record, show_table and show_chart, each with a description and a Zod input', () => {
    expect(Object.keys(DISPLAY_TOOLS)).toEqual(['show_record', 'show_table', 'show_chart']);
    for (const spec of Object.values(DISPLAY_TOOLS)) {
      expect(spec.description.length).toBeGreaterThan(20);
      expect(typeof spec.inputSchema.safeParse).toBe('function');
    }
  });

  it('pass a readable type with visible fields and answer a short result with the part', async () => {
    const ctx = fakeContext();
    const id = newId();
    const record = await checkDisplayCall(ctx, call('show_record', { typeId: DEAL, id }), 0);
    expect(record.result).toMatchObject({ isError: false, output: { shown: true } });
    expect(record.part).toEqual({ kind: 'record', typeId: DEAL, id });

    const rows = ids(20);
    const table = await checkDisplayCall(
      ctx,
      call('show_table', { typeId: DEAL, ids: rows, fieldIds: [NAME, AMOUNT] }),
      1,
    );
    expect(table.result.isError).toBe(false);
    expect(table.part).toEqual({
      kind: 'table',
      typeId: DEAL,
      ids: rows,
      fieldIds: [NAME, AMOUNT],
    });

    const chart = await checkDisplayCall(
      ctx,
      call('show_chart', { typeId: DEAL, query: countQuery(), chart: 'bar' }),
      2,
    );
    expect(chart.result.isError).toBe(false);
    expect(chart.part).toEqual({ kind: 'chart', typeId: DEAL, query: countQuery(), chart: 'bar' });
    expect(ctx.store.totals).toHaveBeenCalledTimes(1);
    expect(ctx.store.totals).toHaveBeenCalledWith(countQuery());
    // Every part matches the contract's schema.
    for (const p of [record.part, table.part, chart.part]) {
      expect(schemas.answerPartSchema.safeParse(p).success).toBe(true);
    }
  });

  it('refuse a type the caller may not read', async () => {
    const ctx = fakeContext();
    await refused(ctx, call('show_record', { typeId: SECRET, id: newId() }), 'forbidden');
    await refused(
      ctx,
      call('show_table', { typeId: SECRET, ids: ids(1), fieldIds: [NAME] }),
      'forbidden',
    );
    await refused(
      ctx,
      call('show_chart', { typeId: SECRET, query: countQuery(SECRET), chart: 'pie' }),
      'forbidden',
    );
    // Not even a probe of the store for a type that is not readable.
    expect(ctx.store.totals).not.toHaveBeenCalled();
  });

  it('refuse, never throw on, a policy entry without a read rule (as the store reads it)', async () => {
    const ctx = fakeContext();
    const { read: _read, ...noRead } = typePolicy(true, true);
    ctx.policy.types[DEAL] = noRead as TypePolicy;
    await refused(ctx, call('show_record', { typeId: DEAL, id: newId() }), 'forbidden');
    await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: ids(1), fieldIds: [NAME] }),
      'forbidden',
    );
  });

  it('refuse a type the caller may create but not read, although the schema lists it', async () => {
    const ctx = fakeContext();
    expect(ctx.config.recordTypes.map((t) => t.id)).toContain(DROPBOX);
    await refused(ctx, call('show_record', { typeId: DROPBOX, id: newId() }), 'forbidden');
    await refused(
      ctx,
      call('show_table', { typeId: DROPBOX, ids: ids(2), fieldIds: [NOTE] }),
      'forbidden',
    );
  });

  it('refuse a hidden field and an unknown field the same way', async () => {
    const ctx = fakeContext();
    const hidden = await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: ids(2), fieldIds: [NAME, MARGIN] }),
      'unknown_field',
    );
    expect(hidden.issues).toEqual([{ path: 'fieldIds', fieldId: MARGIN }]);
    const unknown = await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: ids(2), fieldIds: ['field-nope'] }),
      'unknown_field',
    );
    expect(unknown.issues).toEqual([{ path: 'fieldIds', fieldId: 'field-nope' }]);
    // A field of another readable type is not a field of this one.
    await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: ids(1), fieldIds: [NOTE] }),
      'unknown_field',
    );
  });

  it('refuse 21 ids, 7 field ids, no ids, a record id that is no UUID and an unknown chart', async () => {
    const ctx = fakeContext();
    await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: ids(21), fieldIds: [NAME] }),
      'invalid_input',
    );
    await refused(
      ctx,
      call('show_table', {
        typeId: DEAL,
        ids: ids(2),
        fieldIds: [NAME, AMOUNT, NAME, AMOUNT, NAME, AMOUNT, NAME],
      }),
      'invalid_input',
    );
    await refused(
      ctx,
      call('show_table', { typeId: DEAL, ids: [], fieldIds: [NAME] }),
      'invalid_input',
    );
    await refused(ctx, call('show_record', { typeId: DEAL, id: 'not-a-uuid' }), 'invalid_input');
    await refused(
      ctx,
      call('show_chart', { typeId: DEAL, query: countQuery(), chart: 'donut' }),
      'invalid_input',
    );
  });

  it('refuse a chart whose query is of another type, without asking the store', async () => {
    const ctx = fakeContext();
    const output = await refused(
      ctx,
      call('show_chart', { typeId: DEAL, query: countQuery(SECRET), chart: 'bar' }),
      'invalid_input',
    );
    expect(output.issues).toEqual([{ path: 'query.typeId', message: 'must equal typeId' }]);
    expect(ctx.store.totals).not.toHaveBeenCalled();
  });

  it('refuse a chart query the store refuses, as the read tools map the store errors', async () => {
    const issues = [{ path: 'measures.0.fieldId', code: 'hidden_field' }];
    const invalid = fakeContext(
      vi.fn(async () => {
        throw new ValidationError(issues);
      }),
    );
    const output = await refused(
      invalid,
      call('show_chart', { typeId: DEAL, query: countQuery(), chart: 'line' }),
      'invalid_input',
    );
    expect(output.issues).toEqual(issues);
    expect(invalid.store.totals).toHaveBeenCalledTimes(1);

    const forbidden = fakeContext(
      vi.fn(async () => {
        throw new ForbiddenError();
      }),
    );
    await refused(
      forbidden,
      call('show_chart', { typeId: DEAL, query: countQuery(), chart: 'bar' }),
      'forbidden',
    );

    const broken = fakeContext(
      vi.fn(async () => {
        throw new Error('database gone');
      }),
    );
    await expect(
      checkDisplayCall(
        broken,
        call('show_chart', { typeId: DEAL, query: countQuery(), chart: 'bar' }),
        0,
      ),
    ).rejects.toThrow('database gone');
  });

  it(`refuse a call past ${MAX_DISPLAY_PARTS} parts with too_many_parts`, async () => {
    const ctx = fakeContext();
    expect(MAX_DISPLAY_PARTS).toBe(6);
    const ok = await checkDisplayCall(ctx, call('show_record', { typeId: DEAL, id: newId() }), 5);
    expect(ok.part).toBeDefined();
    await refused(ctx, call('show_record', { typeId: DEAL, id: newId() }), 'too_many_parts', 6);
  });

  it('refuse a tool that is not a display tool', async () => {
    await refused(fakeContext(), call('list_records', { typeId: DEAL }), 'unknown_tool');
    await refused(fakeContext(), call('constructor', {}), 'unknown_tool');
  });
});

describe('answerPartsOf', () => {
  const record: ComponentPart = { kind: 'record', typeId: DEAL, id: newId() };
  const chart: ComponentPart = { kind: 'chart', typeId: DEAL, query: countQuery(), chart: 'pie' };

  it('puts the final text first, then the components in call order', () => {
    expect(
      answerPartsOf({ answer: 'Two deals.', stopped: 'done', parts: [chart, record] }),
    ).toEqual([{ kind: 'text', text: 'Two deals.' }, chart, record]);
  });

  it('cuts the text to 8,000 characters, never inside a surrogate pair', () => {
    const long = answerPartsOf({ answer: 'a'.repeat(9000), stopped: 'done', parts: [] });
    expect(long).toEqual([{ kind: 'text', text: 'a'.repeat(8000) }]);
    expect(schemas.answerPartSchema.safeParse(long[0]).success).toBe(true);
    expect(
      schemas.answerPartSchema.safeParse({ kind: 'text', text: 'a'.repeat(8001) }).success,
    ).toBe(false);
    const emoji = answerPartsOf({ answer: `${'a'.repeat(7999)}😀b`, stopped: 'done', parts: [] });
    expect((emoji[0] as { text: string }).text).toBe('a'.repeat(7999));
    const exact = answerPartsOf({ answer: 'a'.repeat(8000), stopped: 'done', parts: [] });
    expect((exact[0] as { text: string }).text).toHaveLength(8000);
  });

  it('leaves out an empty text', () => {
    expect(answerPartsOf({ answer: '', stopped: 'done', parts: [record] })).toEqual([record]);
    expect(answerPartsOf({ answer: ' \n ', stopped: 'done', parts: [] })).toEqual([]);
  });

  it('gives none for a declined or step-limited answer', () => {
    expect(answerPartsOf({ answer: 'x', stopped: 'declined', parts: [record] })).toEqual([]);
    expect(answerPartsOf({ answer: 'x', stopped: 'step_limit', parts: [record] })).toEqual([]);
  });
});
