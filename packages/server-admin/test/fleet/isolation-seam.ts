// The seam every test file that reaches the staff procedure `isolation.run` uses (T11DS04,
// autobuild/steps/T11D-contract.md sections 6 and 8): a fake probe that reports the file's own
// database ids clean, the file's own cursor prefix (so its lease `<prefix>.isolation.running` is
// its own), and no alert email. The real probe never runs from these files. The file sets the seam
// with `setIsolationCheckForTests(seam.options)` before its calls and restores the product with
// `setIsolationCheckForTests(null)` in `afterAll`, then calls `seam.cleanup()`, which deletes the
// check rows naming its database ids, their `isolation_defect` alerts and its cursors.
import type { IsolationProbeOptions, IsolationReport } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { IsolationCheckSeam } from '../../src/fleet/isolation.ts';

export interface FakeIsolationSeam {
  /** The cursor prefix of the file: the lease is `<prefix>.isolation.running`. */
  prefix: string;
  /** The database ids the fake probe checks (`t11d_<suffix>_<label>...`). */
  databaseIds: string[];
  /** What `setIsolationCheckForTests` takes. */
  options: IsolationCheckSeam;
  /** The databases the fake probe was asked about, in order. */
  probed: string[];
  /** Deletes what the file's checks wrote. */
  cleanup(): Promise<void>;
}

/** A seam of the file `label` (letters and digits) with `count` database ids. */
export function fakeIsolationSeam(label: string, count = 1): FakeIsolationSeam {
  const suffix = newId().replaceAll('-', '').slice(-10);
  const prefix = `t11d_${label}${suffix}`;
  const databaseIds = Array.from({ length: count }, (_, i) => `t11d_${suffix}_${label}${i}`);
  const probed: string[] = [];
  const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
    const id = o.databaseIds?.[0] ?? '';
    probed.push(id);
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      durationMs: 1,
      databases: [{ id, relations: 1, defects: [] }],
    };
  };
  return {
    prefix,
    databaseIds,
    probed,
    options: { probe, databaseIds, cursorPrefix: prefix, deps: { env: {} } },
    async cleanup() {
      await withConn('admin', 'platform', async (c) => {
        await c.query('delete from platform.alerts where key = any($1::text[])', [
          databaseIds.map((id) => `isolation_defect:${id}`),
        ]);
        await c.query(
          `delete from platform.isolation_checks c
            where exists (select from jsonb_array_elements(c.databases) d
                           where d.value->>'id' = any($1::text[]))`,
          [databaseIds],
        );
        await c.query('delete from platform.job_cursors where name like $1', [`${prefix}.%`]);
      });
    },
  };
}
