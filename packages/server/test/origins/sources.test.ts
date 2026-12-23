// The sources are data (Q41.1608): each has its text, an unknown one is refused, and a second one
// works from the call to the reading without a change of code.
import { readFileSync } from 'node:fs';
import { createRecordStore } from '@erp/records';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { originOf } from '../../src/origins/read.ts';
import SOURCES from '../../src/origins/sources.json' with { type: 'json' };
import { addOriginSourceForTests, originSource } from '../../src/origins/sources.ts';
import { LEAD, LEAD_NAME, leadTenant } from '../advertising/leads/support.ts';
import { arrival, write } from './support.ts';

const CARD = { key: 'test_card', labelKey: 'origins.sources.testCard' };
afterEach(() => vi.unstubAllEnvs());

describe('sources', () => {
  it('each has a text in the catalog', () => {
    const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
    expect(SOURCES.map((s) => s.key)).toEqual(['ad_form']);
    for (const source of SOURCES) {
      expect(originSource(source.key)).toEqual(source);
      const text = source.labelKey.split('.').reduce((at, key) => at?.[key], catalog);
      expect(text, source.key).toEqual(expect.stringMatching(/\w/));
    }
  });

  it('an unknown one is a TypeError that does not repeat it', () => {
    for (const key of ['nobody', '', 'Ad_form', '__proto__']) {
      expect(() => originSource(key)).toThrow(TypeError);
      expect(() => originSource(key)).toThrow(/^source is no key of the origin sources$/);
    }
  });

  it('the seam refuses a malformed or known key, and everything outside a test', () => {
    for (const key of ['Card', '1card', 'c'.repeat(41), 'ad_form']) {
      expect(() => addOriginSourceForTests({ ...CARD, key })).toThrow(/malformed or listed twice/);
    }
    vi.stubEnv('APP_ENV', 'production');
    expect(() => addOriginSourceForTests(CARD)).toThrow(/only with APP_ENV=test/);
  });

  it('a second source works from the call to the reading', async () => {
    const t = await leadTenant('origsrc');
    const rule = { allow: true };
    const policy = {
      types: {
        [LEAD]: { read: rule, create: rule, update: rule, delete: rule, hidden: [], readonly: [] },
      },
    };
    const actor = { userId: null, staffId: null, requestId: 'origins-test' };
    const store = createRecordStore({ db: t.db, schema: t.schema, policy, actor });
    const { id } = await store.create(LEAD, { values: { [LEAD_NAME]: 'Test Person' } });
    const row = arrival({ typeId: LEAD, recordId: id, source: CARD.key });
    await expect(write(t.db, row)).rejects.toThrow(TypeError);
    const takeAway = addOriginSourceForTests(CARD);
    try {
      expect(await write(t.db, row)).toMatchObject({ first: true });
      await write(t.db, { ...row, source: 'ad_form' });
      expect(await originOf(store, t.db, LEAD, id)).toMatchObject({ source: CARD.key, others: 1 });
    } finally {
      takeAway();
    }
    await expect(write(t.db, row)).rejects.toThrow(TypeError);
  }, 60_000);
});
