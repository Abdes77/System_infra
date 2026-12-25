// The decisions of tools/standby/seeds.mjs without a database (docs/design/part-31.md 2.4): which
// database is purged, skipped or refused; the mark (read, kept, refused when malformed); when a purge
// is needed and that only a purge needs STANDBY_SOURCE_URLS; which rows go and in what order.
// `migrate-seeds.slow.test.ts` proves the statements on two private clusters.
import { describe, expect, it, vi } from 'vitest';
import { standbyMigrate } from '../migrate.mjs';
import {
  deleteOrder,
  nextMark,
  openSeeds,
  parseSeedMark,
  purgeSource,
  rowsToDelete,
  seedPairKind,
  sinceBoundary,
} from '../seeds.mjs';

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:pw@127.0.0.1:${port}/${db}?connect_timeout=2`;

describe('seedPairKind', () => {
  it("purges only this pair's standby with its subscription", () => {
    const standby = { role: 'standby', pair: 'main', subscribed: true };
    expect(seedPairKind('main', standby)).toBe('set-up');
  });

  it('leaves a standby before its first standby:init alone', () => {
    const fresh = { role: 'none', pair: null, subscribed: false };
    expect(seedPairKind('main', fresh)).toBe('not-set-up');
  });

  it.each([
    ['a primary', { role: 'primary', pair: 'main', subscribed: false }],
    ['a primary with a subscription', { role: 'primary', pair: 'main', subscribed: true }],
    ['the standby of another pair', { role: 'standby', pair: 'b', subscribed: true }],
    ['a standby without its subscription', { role: 'standby', pair: 'main', subscribed: false }],
    ['role none with a subscription', { role: 'none', pair: null, subscribed: true }],
  ])('refuses %s', (_name, facts) => {
    expect(() => seedPairKind('main', facts)).toThrow(/is not this pair's standby: .*nothing was/);
  });

  it('refuses an unreachable standby', async () => {
    const pair = {
      name: 'main',
      primaryUrl: url('erp_migrator', 1, 'p'),
      standbyUrl: url('erp_migrator', 1, 's'),
      replicatorUrl: url('erp_replicator', 1, 's'),
    };
    await expect(openSeeds([pair])).rejects.toThrow(/^the standby of "main": .*ECONNREFUSED/);
  });
});

describe('the mark', () => {
  it('is read from the comment, null without one', () => {
    expect(parseSeedMark(null, 'main')).toBeNull();
    expect(parseSeedMark('{"phase":"migrating","boundary":"812"}', 'main')).toEqual({
      phase: 'migrating',
      boundary: '812',
      files: [],
    });
    expect(parseSeedMark('{"phase":"purged","files":["tenant/1_a.sql"]}', 'main')).toEqual({
      phase: 'purged',
      boundary: null,
      files: ['tenant/1_a.sql'],
    });
  });

  it.each([
    'made by hand',
    'null',
    '{}',
    '[]',
    '{"phase":"migrating"}',
    '{"phase":"migrating","boundary":812}',
    '{"phase":"migrating","boundary":"1; drop"}',
    '{"phase":"purged","files":"a"}',
    '{"phase":"purged","files":[1]}',
    '{"phase":"done"}',
  ])('is refused when malformed: %s', (text) => {
    expect(() => parseSeedMark(text, 'main')).toThrow(/erp_standby_main is not a mark of/);
  });

  it('keeps the boundary of a run that stopped before its purge', () => {
    const earlier = { phase: 'migrating', boundary: '812', files: [] };
    expect(nextMark(earlier, '999')).toEqual({ phase: 'migrating', boundary: '812' });
  });

  it('takes a new boundary without a mark or after a purge, whose files it keeps', () => {
    expect(nextMark(null, '999')).toEqual({ phase: 'migrating', boundary: '999' });
    const purged = { phase: 'purged', boundary: null, files: ['tenant/1_a.sql'] };
    expect(nextMark(purged, '999')).toEqual({
      phase: 'migrating',
      boundary: '999',
      files: ['tenant/1_a.sql'],
    });
  });
});

describe('purgeSource', () => {
  const pair = {
    name: 'main',
    primaryUrl: url('erp_migrator', 1, 'p'),
    standbyUrl: url('erp_migrator', 1, 's'),
    replicatorUrl: url('erp_replicator', 1, 's'),
  };
  const idle = { earlier: null, ahead: [] as string[], applied: [] as { database: string }[] };
  const reasons: [string, Partial<Record<keyof typeof idle, unknown>>][] = [
    ['a file was applied', { applied: [{ database: 's' }] }],
    ['an earlier run left its mark', { earlier: { phase: 'purged', boundary: null, files: [] } }],
    ['the standby is ahead of its primary', { ahead: ['tenant/1_a.sql'] }],
  ];

  it('asks for no source when there is nothing to purge', () => {
    expect(purgeSource(pair, idle)).toBeNull();
    expect(purgeSource(pair, { ...idle, applied: [{ database: 'other' }] })).toBeNull();
  });

  it.each(reasons)('needs the source when %s', (_name, change) => {
    const facts = { ...idle, ...change } as typeof idle;
    expect(() => purgeSource(pair, facts)).toThrow(/^STANDBY_SOURCE_URLS has no entry for "main"/);
    const sourceUrl = url('erp_replicator', 1, 'p');
    expect(purgeSource({ ...pair, sourceUrl }, facts)).toBe(sourceUrl);
  });
});

describe('what is deleted', () => {
  const rows = [{ key: '["1"]' }, { key: '["2"]' }];

  it('of a copied table the rows whose key the primary lacks', () => {
    const onPrimary = new Set(['["2"]']);
    expect(rowsToDelete(rows, { subscribed: true, onPrimary })).toEqual([{ key: '["1"]' }]);
    expect(rowsToDelete(rows, { subscribed: true, onPrimary: new Set() })).toEqual(rows);
  });

  it('of a table no subscription fills every row', () => {
    expect(rowsToDelete(rows, { subscribed: false, onPrimary: undefined })).toEqual(rows);
  });

  it('children before parents, a table that references itself and a ring included', () => {
    const references = [
      { child: 'c', parent: 'b' },
      { child: 'b', parent: 'a' },
      { child: 'c', parent: 'a' },
      { child: 'a', parent: 'a' },
      { child: 'elsewhere', parent: 'a' },
    ];
    expect(deleteOrder(['a', 'b', 'c', 'd'], references)).toEqual(['c', 'b', 'a', 'd']);
    const ring = [
      { child: 'x', parent: 'y' },
      { child: 'y', parent: 'x' },
    ];
    expect(deleteOrder(['x', 'y'], ring).sort()).toEqual(['x', 'y']);
  });

  it('compares transaction ids by their distance from the boundary, never by its 64 bits', () => {
    expect(sinceBoundary('r.xmin', String(2n ** 32n + 7n))).toContain('pg_catalog.int8 - 7 +');
  });
});

describe('the secrets of the CI job', () => {
  it('none of the three set (empty strings) is exactly one migrate() and no look at a standby', async () => {
    const env = {
      MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'p'),
      MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'p'),
      STANDBY_URLS: '',
      STANDBY_REPLICATOR_URLS: '',
      STANDBY_SOURCE_URLS: '',
    };
    const migrateFn = vi.fn(async () => ({ applied: [], retries: 0 }));
    const seedsFn = vi.fn();
    expect(await standbyMigrate({ env, migrateFn, seedsFn, log: () => {} })).toBe(0);
    expect(migrateFn).toHaveBeenCalledTimes(1);
    expect(migrateFn).toHaveBeenCalledWith(expect.objectContaining({ env }));
    expect(seedsFn).not.toHaveBeenCalled();
  });
});
