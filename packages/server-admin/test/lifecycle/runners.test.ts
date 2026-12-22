// T11FS07: every kind an operation may have (the `kind` check constraint of
// `platform.tenant_operations`, read from the catalog) has its runner in LIFECYCLE_RUNNERS, and no
// runner stands under a kind the table refuses; the export's runner and its expiry part are the
// tick's defaults.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { exportExpiry, exportRunner } from '../../src/lifecycle/export.ts';
import { LIFECYCLE_HOURLY, LIFECYCLE_RUNNERS } from '../../src/lifecycle/index.ts';

/** The values the `kind` check constraint of `platform.tenant_operations` allows. */
async function allowedKinds(): Promise<string[]> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<{ def: string }>(
      `select pg_get_constraintdef(k.oid) as def
         from pg_constraint k
        where k.conrelid = 'platform.tenant_operations'::regclass and k.contype = 'c'`,
    ),
  );
  const defs = rows.map((r) => r.def).filter((d) => /\bkind\b/.test(d));
  expect(defs.length, 'a check constraint on kind').toBeGreaterThan(0);
  const kinds = new Set<string>();
  for (const def of defs)
    for (const m of def.matchAll(/'([a-z_]+)'::text/g)) kinds.add(m[1] as string);
  return [...kinds].sort();
}

describe('the runners of the lifecycle tick', () => {
  it('has a runner for every kind of the check constraint and none for another kind', async () => {
    const kinds = await allowedKinds();
    expect(kinds).toEqual(expect.arrayContaining(['delete', 'export']));
    expect(Object.keys(LIFECYCLE_RUNNERS).sort()).toEqual(kinds);
    for (const kind of kinds) {
      const runner = LIFECYCLE_RUNNERS[kind as keyof typeof LIFECYCLE_RUNNERS];
      expect(typeof runner?.run, kind).toBe('function');
      expect(typeof runner?.cleanup, kind).toBe('function');
    }
  });

  it('runs the export runner and the hourly exportExpiry by default', () => {
    expect(LIFECYCLE_RUNNERS.export).toBe(exportRunner);
    expect(LIFECYCLE_HOURLY.exportExpiry).toBe(exportExpiry);
  });
});
