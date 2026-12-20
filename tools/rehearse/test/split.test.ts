// The pieces of `pnpm rehearse:split` (KS1) that decide the result, without a database: the tenant
// lines of the online step, the comparison of the API's answers with the rows of records_v2, the
// pass rule and the log row, and the load keeping the last answer per record.
import { describe, expect, it } from 'vitest';
import { compareRecords, KS1, ks1Row, ks1Verdict, parseSplitLine } from '../lib.mjs';
import { createLoad } from '../load.mjs';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

type Known = {
  tenantId: string;
  id: string;
  version: number;
  values: Record<string, unknown>;
  laterWrite: boolean;
};
const known = (n: number, over: Partial<Known> = {}): Known => ({
  tenantId: T1,
  id: id(n),
  version: 2,
  values: { f1: `name ${n}`, f2: { amount: 100, currency: 'EUR' } },
  laterWrite: false,
  ...over,
});
const rowsOf = (list: Known[]) =>
  new Map(list.map((k) => [`${k.tenantId} ${k.id}`, { version: k.version, values: k.values }]));

describe('records-split tenant line', () => {
  it('reads the rows, the longest lock and the repairs', () => {
    expect(
      parseSplitLine(
        `rehearse: db:online: records-split: tenant ${T1}: 412 rows in 380 ms, longest lock 12 ms, repaired 0`,
      ),
    ).toEqual({ tenantId: T1, rows: 412, ms: 380, lockMs: 12, repaired: 0 });
    expect(
      parseSplitLine(
        'records-split: done: 3 tenants, 9 rows in 5 ms, longest lock 2 ms, repaired 0',
      ),
    ).toBeNull();
    expect(parseSplitLine('records-split: database x: default split after walk 1')).toBeNull();
  });
});

describe('comparison', () => {
  it('matches the same version and the same values', () => {
    const list = [known(1), known(2, { tenantId: T2 })];
    const r = compareRecords(list, rowsOf(list));
    expect(r).toMatchObject({ compared: 2, mismatched: 0, byTenant: { [T1]: 1, [T2]: 1 } });
  });

  it('counts a version that differs as a mismatch', () => {
    const k = known(1);
    const rows = rowsOf([{ ...k, version: 3 }]);
    const r = compareRecords([k], rows);
    expect(r.mismatched).toBe(1);
    expect(r.mismatches[0].reason).toBe('version differs');
    expect(compareRecords([k], rowsOf([{ ...k, version: 1 }])).mismatched).toBe(1);
  });

  it('accepts a higher version only when a later write of the load is known', () => {
    const k = known(1, { laterWrite: true });
    expect(compareRecords([k], rowsOf([{ ...k, version: 3 }])).mismatched).toBe(0);
    expect(compareRecords([k], rowsOf([{ ...k, version: 1 }])).mismatched).toBe(1);
  });

  it('counts a value that differs as a mismatch, deeply', () => {
    const k = known(1);
    const changed = { ...k, values: { ...k.values, f2: { amount: 101, currency: 'EUR' } } };
    const r = compareRecords([k], rowsOf([changed]));
    expect(r.mismatched).toBe(1);
    expect(r.mismatches[0].reason).toBe('values differ');
    const extra = { ...k, values: { ...k.values, f3: 'x' } };
    expect(compareRecords([k], rowsOf([extra])).mismatched).toBe(1);
  });

  it('counts a record without a live row as a mismatch', () => {
    const r = compareRecords([known(1)], new Map());
    expect(r).toMatchObject({ compared: 1, mismatched: 1 });
    expect(r.mismatches[0].reason).toBe('no live row in records_v2');
  });

  it('does not compare a record the load never saw', () => {
    const seen = [known(1)];
    const rows = rowsOf([...seen, known(2, { version: 9 }), known(3, { tenantId: T2 })]);
    const r = compareRecords(seen, rows);
    expect(r).toMatchObject({ compared: 1, mismatched: 0, byTenant: { [T1]: 1 } });
  });
});

describe('pass rule', () => {
  const good = {
    requests: 11_000,
    failed: 0,
    afterFlip: 9_000,
    repaired: 0,
    tenants: 4,
    split: 4,
    compared: 1_150,
    mismatched: 0,
    longestLockMs: 40,
    comparedByTenant: { [T1]: 800, [T2]: 350 },
    wroteTo: [T1, T2],
  };

  it('passes when every target is met', () => {
    expect(ks1Verdict(good)).toEqual({ pass: true, reasons: [] });
    expect(
      ks1Verdict({ ...good, longestLockMs: KS1.maxLockMs, compared: KS1.minCompared }).pass,
    ).toBe(true);
  });

  it.each([
    ['a failed request', { failed: 1 }],
    ['fewer than 5,000 requests', { requests: 4_999 }],
    ['fewer than 1,000 after the last flip', { afterFlip: 999 }],
    ['a repaired row', { repaired: 1 }],
    ['a tenant not split', { split: 3 }],
    ['no tenant', { tenants: 0, split: 0 }],
    ['a mismatch', { mismatched: 1 }],
    ['fewer than 1,000 compared', { compared: 999 }],
    ['a lock over 500 ms', { longestLockMs: 501 }],
    ['no lock reading', { longestLockMs: null }],
    ['a tenant written to without a compared record', { comparedByTenant: { [T1]: 1_150 } }],
  ])('fails on %s', (_name, change) => {
    const v = ks1Verdict({ ...good, ...change });
    expect(v.pass).toBe(false);
    expect(v.reasons).toHaveLength(1);
  });

  it('writes a log row the KPI log check reads', () => {
    const row = ks1Row('2026-12-09', 'T02BS10', good, ks1Verdict(good));
    const cells = row
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    expect(cells.slice(0, 3)).toEqual(['2026-12-09', 'T02BS10', 'KS1']);
    expect(cells[4]).toMatch(/^target met/);
    const missed = ks1Row(
      '2026-12-09',
      'manual',
      { ...good, failed: 2 },
      ks1Verdict({ ...good, failed: 2 }),
    );
    expect(missed.split('|').slice(1, -1)).toHaveLength(5);
    expect(missed).toContain('target missed: 2 request(s) failed');
  });
});

describe('load answers', () => {
  it('keeps the last answer per record and marks an update without a good answer', async () => {
    let updates = 0;
    let version = 0;
    const session = {
      email: 'x@test',
      host: 'acme.localhost',
      call: async (procedure: string, input: { id?: string }) => {
        if (procedure === 'records.update' && ++updates === 2) {
          return { status: 500, text: 'boom' };
        }
        if (procedure === 'records.create' || procedure === 'records.update') {
          version++;
          return {
            status: 200,
            data: { id: input.id ?? 'c1', typeId: 't', version, values: { f: `v${version}` } },
            text: '{}',
          };
        }
        if (procedure === 'records.get') {
          return {
            status: 200,
            data: { id: 'r1', typeId: 't', version: 4, values: { f: 'seeded' } },
            text: '{}',
          };
        }
        return { status: 200, data: { rows: [] }, text: '{}' };
      },
    };
    const state = {
      session,
      writtenType: 't',
      nameField: 'f',
      listedType: 'l',
      readIds: ['r1'],
      idle: [] as { id: string; version: number }[],
    };
    const load = createLoad([state], { rate: 1000 });
    load.start();
    for (let i = 0; i < 200 && updates < 3; i++) await new Promise((r) => setTimeout(r, 10));
    const stats = await load.stop();
    expect(updates).toBeGreaterThanOrEqual(3);
    const byId = new Map(stats.records.map((r: { id: string }) => [r.id, r]));
    expect(byId.get('r1')).toMatchObject({ host: 'acme.localhost', version: 4, laterWrite: false });
    const c1 = byId.get('c1') as { version: number; values: { f: string }; laterWrite: boolean };
    expect(c1.version).toBe(version);
    expect(c1.values).toEqual({ f: `v${version}` });
    expect(c1.laterWrite).toBe(true);
    expect(load.seen()).toBe(byId.size);
  });
});
