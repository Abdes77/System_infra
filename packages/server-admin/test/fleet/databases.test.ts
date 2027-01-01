// TS6BS09a: the one list of databases the staff server watches (docs/design/part-30.md 2.2). On the
// shared test database, with rows of this file only (`ts6b9a_<suffix>_...`, deleted after it): the
// list holds rows of other files too, so nothing is said about the whole of it. The rules without a
// restriction run in registry-rows.slow.test.ts, on a platform database of their own.
import type { IsolationProbeOptions, IsolationReport } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ISOLATION_DEFECT_RULE, WORKER_DOWN_RULE } from '../../src/fleet/alert-rules.ts';
import { servedDatabaseIds } from '../../src/fleet/databases.ts';
import { runIsolationCheck } from '../../src/fleet/isolation.ts';
import { platformDatabaseIds } from '../../src/lifecycle/parts-tick.ts';

const PREFIX = `ts6b9a_${newId().replaceAll('-', '').slice(-10)}`;
const STATES = ['active', 'draining', 'preparing', 'disabled', 'retired'] as const;
const idOf = (state: (typeof STATES)[number]): string => `${PREFIX}_${state}`;
const ALL = STATES.map(idOf);
const own = (ids: readonly string[]): string[] => ids.filter((id) => id.startsWith(PREFIX));

beforeAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    for (const state of STATES) {
      await c.query(
        `insert into platform.databases (id, region, note, state, accepts_new)
         select $1, region, 'TS6BS09a databases.test.ts', $2, false
           from platform.databases where id = 'main'`,
        [idOf(state), state],
      );
    }
  });
});

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.alerts where subject_id = any($1::text[])', [ALL]);
    await c.query(
      `delete from platform.isolation_checks c
        where exists (select from jsonb_array_elements(c.databases) d
                       where d.value->>'id' = any($1::text[]))`,
      [ALL],
    );
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
    await c.query('delete from platform.databases where id = any($1::text[])', [ALL]);
  });
});

describe('servedDatabaseIds', () => {
  it('holds the active and the draining databases and no preparing, disabled or retired one, by id', async () => {
    const served = await servedDatabaseIds();
    expect(own(served)).toEqual([idOf('active'), idOf('draining')]);
    expect(served).toContain('main');
    // The hourly look at the parts and the archive runs take the same list.
    expect(own(await platformDatabaseIds())).toEqual([idOf('active'), idOf('draining')]);
  });

  it('leaves a list the caller gives as it is: the queue rule, the check and its rule', async () => {
    const asked: string[] = [];
    const probed: string[] = [];
    const queueOf = async (id: string): Promise<Queue> => {
      asked.push(id);
      // Seen in 24 hours, not in 5 minutes.
      return { liveWorker: async (_kind: string, seconds: number) => seconds > 300 } as Queue;
    };
    const now = new Date();
    const down = await WORKER_DOWN_RULE.evaluate({ now, databaseIds: ALL, queueOf });
    // Every one is asked, also those in service without a credential of the queue's login: the
    // staff process does not look at that any more (TS6BS14c).
    expect([...asked].sort()).toEqual([...ALL].sort());
    expect(new Set(down.map((c) => c.subjectId))).toEqual(new Set(ALL));

    const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
      const id = o.databaseIds?.[0] ?? '';
      probed.push(id);
      const defects = [{ code: 'rls_off' as const, relation: 'tenant.t', detail: 'off' }];
      return {
        ok: false,
        checkedAt: now.toISOString(),
        durationMs: 1,
        databases: [{ id, relations: 1, defects }],
      };
    };
    await runIsolationCheck({
      now,
      databaseIds: ALL,
      cursorPrefix: PREFIX,
      probe,
      deps: { env: {} },
    });
    expect(probed).toEqual(ALL);
    const defects = await ISOLATION_DEFECT_RULE.evaluate({ now, databaseIds: ALL });
    expect(defects.map((c) => c.subjectId).sort()).toEqual([...ALL].sort());
  });
});
