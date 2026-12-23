// T18AS02: the shapes of automatic ledger posting (docs/design/part-18.md 4.3 and L4). Per schema
// one good value and one refusal per rule.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { schemas } from '../src/index.ts';

const ID = '019a0000-0000-7000-8000-000000000001';
const OTHER = '019a0000-0000-7000-8000-000000000002';

/** The schema takes `good` unchanged and refuses each of `bad`. */
function check(schema: z.ZodType, good: unknown, bad: Record<string, unknown>) {
  expect(schema.parse(good)).toEqual(good);
  for (const [rule, value] of Object.entries(bad)) {
    expect(schema.safeParse(value).success, rule).toBe(false);
  }
}

const posting = {
  id: ID,
  source: 'invoice',
  sourceId: OTHER,
  state: 'failed',
  issue: 'no_rate',
  detail: { from: 'EUR', to: 'SEK', day: '2026-03-01' },
  attempts: 1,
  legalEntityId: null,
  date: '2028-02-29',
  document: { typeId: 't', id: 'r', ref: 'INV-1' },
  entry: null,
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
};

const taxAccount = {
  packId: 'se',
  taxCode: 'SE_25',
  category: null,
  outputAccountId: ID,
  inputAccountId: null,
  reverseOutputAccountId: null,
  reverseInputAccountId: null,
  salesAccountId: null,
  version: 1,
};

describe('ledger autopost schemas', () => {
  it('knows the three states', () => {
    for (const state of ['posted', 'failed', 'skipped']) {
      expect(schemas.ledgerPostingStateSchema.parse(state)).toBe(state);
    }
    expect(schemas.ledgerPostingStateSchema.safeParse('pending').success).toBe(false);
  });

  it('checks a posting and never answers receivableBase', () => {
    check(schemas.ledgerPostingSchema, posting, {
      state: { ...posting, state: 'pending' },
      date: { ...posting, date: '2027-02-30' },
      entry: { ...posting, entry: { typeId: 't', id: 'r' } },
      detail: { ...posting, detail: [] },
    });
    const parsed = schemas.ledgerPostingSchema.parse({
      ...posting,
      receivableBase: 12_500,
    });
    expect(parsed).toEqual(posting);
    expect('receivableBase' in parsed).toBe(false);
  });

  it('checks the list input and answer', () => {
    check(
      schemas.ledgerPostingsListInputSchema,
      { state: 'skipped', legalEntityId: ID, cursor: 'c' },
      {
        'unknown member': { limit: 10 },
        state: { state: 'pending' },
        id: { legalEntityId: 'main' },
        cursor: { cursor: 'c'.repeat(501) },
      },
    );
    expect(schemas.ledgerPostingsListInputSchema.parse({})).toEqual({});
    check(
      schemas.ledgerPostingsListSchema,
      { rows: [posting], nextCursor: null },
      { 'more than 50': { rows: Array(51).fill(posting), nextCursor: null } },
    );
  });

  it('checks retry', () => {
    check(
      schemas.ledgerPostingRetryInputSchema,
      { id: ID, rate: '11.4325', date: '2026-04-01' },
      {
        'unknown member': { id: ID, force: true },
        id: { id: '42' },
        'a rate with a letter': { id: ID, rate: '11.4a' },
        'a rate as a number': { id: ID, rate: 11.4 },
        '13 decimals': { id: ID, rate: `1.${'1'.repeat(13)}` },
        date: { id: ID, date: '2027-02-30' },
        'month 13': { id: ID, date: '2027-13-01' },
        'the year 0000': { id: ID, date: '0000-01-01' },
      },
    );
  });

  it('checks skip and trims the reason', () => {
    check(
      schemas.ledgerPostingSkipInputSchema,
      { id: ID, reason: 'r'.repeat(500) },
      {
        '501 characters': { id: ID, reason: 'r'.repeat(501) },
        blank: { id: ID, reason: '   ' },
        'no reason': { id: ID },
        'a NUL character': { id: ID, reason: 'by\u0000hand' },
        'half of a surrogate pair': { id: ID, reason: 'by hand \ud83d' },
        id: { id: 'x', reason: 'booked by hand' },
        'unknown member': { id: ID, reason: 'booked by hand', by: ID },
      },
    );
    expect(
      schemas.ledgerPostingSkipInputSchema.parse({
        id: ID,
        reason: '  by hand  ',
      }).reason,
    ).toBe('by hand');
    const emoji = { id: ID, reason: 'by hand \u{1f600}' };
    expect(schemas.ledgerPostingSkipInputSchema.parse(emoji)).toEqual(emoji);
  });

  it('checks reconcile', () => {
    const good = { legalEntityId: ID, from: '2026-01-01', to: '2026-12-31' };
    check(schemas.ledgerReconcileInputSchema, good, {
      'unknown member': { ...good, limit: 1 },
      id: { ...good, legalEntityId: 'x' },
      from: { ...good, from: '2027-02-30' },
      to: { ...good, to: '31/12/2026' },
    });
    const row = { source: 'payment', id: ID, ref: 'INV-1', date: '2026-02-01' };
    check(
      schemas.ledgerReconcileSchema,
      { missing: [row], more: false, failed: 0 },
      {
        'more than 500': {
          missing: Array(501).fill(row),
          more: true,
          failed: 0,
        },
        failed: { missing: [], more: false, failed: -1 },
        date: {
          missing: [{ ...row, date: '2027-02-30' }],
          more: false,
          failed: 0,
        },
      },
    );
  });

  it('checks postNow', () => {
    const good = { source: 'payment_void', sourceId: ID };
    check(schemas.ledgerPostNowInputSchema, good, {
      'a source with a dash': { ...good, source: 'payment-void' },
      'a source of 31 characters': { ...good, source: 'a'.repeat(31) },
      id: { ...good, sourceId: 'x' },
      'unknown member': { ...good, rate: '1' },
    });
  });

  it('checks tax accounts', () => {
    check(schemas.ledgerTaxAccountSchema, taxAccount, {
      version: { ...taxAccount, version: 1.5 },
      'a missing account member': { ...taxAccount, salesAccountId: undefined },
    });
    check(
      schemas.ledgerTaxAccountsListInputSchema,
      { legalEntityId: ID },
      {
        'unknown member': { legalEntityId: ID, packId: 'se' },
        id: { legalEntityId: 'x' },
      },
    );
    check(
      schemas.ledgerTaxAccountsListSchema,
      { rows: [taxAccount] },
      { row: { rows: [{ ...taxAccount, packId: null }] } },
    );
  });

  it('keeps an account not sent apart from null in set', () => {
    const good = {
      legalEntityId: ID,
      taxCode: 'US_ST',
      expectedVersion: 2,
      inputAccountId: null,
    };
    check(schemas.ledgerTaxAccountsSetInputSchema, good, {
      'a lower-case tax code': { ...good, taxCode: 'us_st' },
      'a tax code of 13 characters': { ...good, taxCode: 'A'.repeat(13) },
      'an account that is no UUID': { ...good, salesAccountId: '3001' },
      version: { ...good, expectedVersion: -1 },
      id: { ...good, legalEntityId: 'x' },
      'unknown member': { ...good, taxCodeId: ID },
    });
    const parsed = schemas.ledgerTaxAccountsSetInputSchema.parse(good);
    expect('outputAccountId' in parsed).toBe(false);
    expect(parsed.inputAccountId).toBeNull();
  });

  it('checks fromPack', () => {
    check(
      schemas.ledgerTaxAccountsFromPackInputSchema,
      { legalEntityId: ID },
      {
        'unknown member': { legalEntityId: ID, chart: 'bas' },
        id: { legalEntityId: 'x' },
      },
    );
    check(
      schemas.ledgerTaxAccountsFromPackSchema,
      { mapped: ['SE_25'], unmapped: [] },
      { missing: { mapped: [] } },
    );
  });
});
