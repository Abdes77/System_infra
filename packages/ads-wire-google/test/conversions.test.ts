// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { createConversion, listConversions } from '../src/conversions.ts';
import { readCursor, writeCursor } from '../src/cursor.ts';
import type { WireOperation, WireResponse } from '../src/wire.ts';
import { unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

const answered = (body: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read: ${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

function followsFixtures<I>(
  name: string,
  effect: 'read' | 'change',
  operation: WireOperation<I, unknown>,
): void {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);

    it('has the effect, and fixtures of each sort', () => {
      expect(operation.effect).toBe(effect);
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const input = f.input as I;
      const request = operation.build(f.context, input);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(f.context.accountId);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('listConversions', 'read', listConversions);
followsFixtures('createConversion', 'change', createConversion);

describe('listConversions', () => {
  const rows = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      conversionAction: { id: `${from + i}`, name: `C${i}` },
    }));
  const page = (results: unknown[], cursor: string | null = null) =>
    listConversions.parse(CONTEXT, { cursor }, answered({ fieldMask: 'customer.id', results }));

  it('goes on after the last id of a full page, and ends with a page that is not full', () => {
    const full = page(rows(1001, 500));
    if (!full.ok) throw new Error('the page cannot be read');
    expect(full.value.items).toHaveLength(500);
    const cursor = full.value.nextCursor as string;
    expect(readCursor(cursor, ['conversion'])).toEqual({ stage: 'conversion', token: '1500' });
    expect(page(rows(1501, 499), cursor)).toMatchObject({ ok: true, value: { nextCursor: null } });
  });

  it('does not take a page whose ids do not rise', () => {
    const wrong = unreadable('results is out of order');
    expect(page([...rows(889, 1), ...rows(888, 1)])).toEqual(wrong);
    expect(page([...rows(888, 1), ...rows(888, 1)])).toEqual(wrong);
    expect(page(rows(888, 1), writeCursor('conversion', '888'))).toEqual(wrong);
  });

  it('never throws for an odd answer', () => {
    expect(page([null])).toMatchObject({ ok: false, error: { class: 'unknown' } });
    expect(page([{}])).toEqual(unreadable('conversionAction is missing'));
    expect(page([{ conversionAction: { id: 'x', name: 'C' } }])).toEqual(
      unreadable('id is not an id'),
    );
    expect(page([{ conversionAction: { id: '1' } }])).toEqual(unreadable('name is missing'));
  });

  it('takes only a cursor of its own', () => {
    for (const cursor of [
      '',
      'x',
      writeCursor('lead_form', '1'),
      writeCursor('conversion', '1 OR'),
    ]) {
      expect(() => listConversions.build(CONTEXT, { cursor }), cursor).toThrow(TypeError);
    }
  });
});

describe('createConversion', () => {
  const input = { name: 'Qualified lead', kind: 'qualified' } as const;

  it('throws for a name or a kind that breaks the contract', () => {
    for (const wrong of [
      { ...input, name: '' },
      { ...input, name: ' ' },
      { ...input, kind: 'lost' as 'won' },
      { ...input, kind: 'toString' as 'won' },
    ]) {
      expect(() => createConversion.build(CONTEXT, wrong)).toThrow(TypeError);
    }
  });

  it('counts as made only what the answer names in this account', () => {
    const answer = (resourceName?: string) =>
      createConversion.parse(
        CONTEXT,
        input,
        answered({ mutateOperationResponses: [{ conversionActionResult: { resourceName } }] }),
      );
    expect(answer('customers/1234567890/conversionActions/888')).toEqual({
      ok: true,
      value: { id: '888' },
    });
    for (const wrong of [
      undefined,
      '',
      'customers/9876543210/conversionActions/888',
      'customers/1234567890/campaigns/888',
      'customers/1234567890/conversionActions/x',
    ]) {
      expect(answer(wrong), wrong).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
    }
    for (const body of [{}, { mutateOperationResponses: [{}] }, { mutateOperationResponses: 1 }]) {
      expect(createConversion.parse(CONTEXT, input, answered(body))).toMatchObject({
        ok: false,
        error: { class: 'unknown', outcome: 'unknown' },
      });
    }
  });
});
