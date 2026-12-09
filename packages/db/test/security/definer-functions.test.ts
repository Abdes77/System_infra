// QSEC1.3 (autobuild/SPEC.md, step TSEC1S03): in the platform database and in every tenant
// database, every function that is SECURITY DEFINER or sets a search_path follows both rules of
// ./definer-rules.ts: its path ends with pg_temp and its body names no type without its schema.
// Every function of every schema is read, whatever its owner, so a later migration of any
// track that adds or replaces such a function wrongly fails here, naming it and the rule.
import { describe, expect, it } from 'vitest';
import type { DbTarget } from '../../src/contract.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { catalogFindings, readCatalog } from './definer-rules.ts';

const targets: { label: string; target: DbTarget; floor: number }[] = [
  // Floors, not exact numbers: 23 in the platform database and 2 in a tenant database when
  // the track began (autobuild/PLAN_REVIEW.md, deviation 3).
  { label: 'the platform database', target: 'platform', floor: 23 },
  ...tenantDatabases().map((d) => ({
    label: `the tenant database ${d.id} (${d.name})`,
    target: d.target,
    floor: 2,
  })),
];

describe('functions that are security definer or set a search_path', () => {
  for (const { label, target } of targets) {
    it(`follow both rules in ${label}`, async () => {
      const findings = await withConn('migrator', target, (c) => catalogFindings(c));
      expect(findings, findings.join('\n')).toEqual([]);
    });
  }

  it('are found: at least 23 in the platform database and 2 in each tenant database', async () => {
    const counts: Record<string, number> = {};
    const floors: Record<string, number> = {};
    for (const { label, target, floor } of targets) {
      const { functions } = await withConn('migrator', target, (c) => readCatalog(c));
      counts[label] = functions.length;
      floors[label] = floor;
    }
    for (const label of Object.keys(floors)) {
      expect(counts[label], label).toBeGreaterThanOrEqual(floors[label] as number);
    }
  });
});
