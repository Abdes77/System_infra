// The staff job `staff.tenant_restore.run` (track TRST1, docs/design/part-38.md §2.14, §5): it
// works on the restore run its payload names, read only with `id = runId and tenant_id = <the
// job's tenant>`. `setup` takes a capture of the fake restore source (this file's own tag) and
// writes one open dry run for each of A, B and C (as the migrator: the isolation world's tenants
// are too young for a request's restore point). A's event naming A's run runs that dry run on the
// capture; the same event naming B's and C's runs (also with B's or C's tenant id beside it) reads
// nothing and fails `wrong_tenant`. `produced` throws when A's run did not end `done`, a run of
// B or C changed in any column or in its `xmin` (it was never written, locked for update or moved),
// or an event naming B's or C's run did not end in a failure `wrong_tenant` of A (its row of
// `jobs.failures`, by the event's outbox id) while A's own event failed; then it answers B's and
// C's run rows (without their tenant id) and A's state; it also drops the capture and the run
// copies of the tag and removes B's and C's runs.
import { newId } from '@erp/db/id';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { captureFakeSnapshot } from '../../../../tools/tenant-restore/capture.ts';
import {
  setRestoreRuntime,
  TENANT_RESTORE_JOB,
} from '../../../server-admin/src/jobs/tenant-restore.ts';
import { fakeSource } from '../../../server-admin/src/restore/fake.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const TAG = 'k1-jobs-tenant-restore';
const source = fakeSource({ tag: TAG });
const TOPIC = `job.${TENANT_RESTORE_JOB}`;
/** A moment far enough ahead that every capture and copy of the tag is older. */
const FAR_AHEAD = () => new Date(Date.now() + 86_400_000);

const runs = { a: '', b: '', c: '' };
/** B's and C's run rows as `setup` left them. */
let before = '';

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Every column of B's and C's runs but the tenant id, and the row version: what must not change. */
const otherRuns = async () =>
  sql<{ row: string; xmin: string; xmax: string }>(
    `select (to_jsonb(r) - 'tenant_id')::text as row, r.xmin::text as xmin, r.xmax::text as xmax
       from platform.tenant_restore_runs r
      where id = any($1::uuid[]) order by id`,
    [[runs.b, runs.c]],
  );

/**
 * How each event of the case ended, by the run its payload names: the codes of A's rows of
 * `jobs.failures` for the event's outbox id, in every tenant database (`[]`: it did not fail).
 */
async function failuresByRun(tenantA: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = { [runs.a]: [], [runs.b]: [], [runs.c]: [] };
  for (const { target } of tenantDatabases()) {
    await withConn('migrator', target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantA]);
      const events = await c.query<{ id: string; run: string }>(
        `select id::text as id, payload ->> 'runId' as run from tenant.outbox
          where tenant_id = $1::uuid and topic = $2 and payload ->> 'runId' = any($3::text[])`,
        [tenantA, TOPIC, [runs.a, runs.b, runs.c]],
      );
      const failures = await c.query<{ outbox_id: string; code: string }>(
        `select outbox_id::text as outbox_id, code from jobs.failures
          where tenant_id = $1::uuid and job = $2 and outbox_id = any($3::uuid[])`,
        [tenantA, TENANT_RESTORE_JOB, events.map((e) => e.id)],
      );
      await c.query('commit');
      for (const e of events) {
        const codes = failures.filter((f) => f.outbox_id === e.id).map((f) => f.code);
        out[e.run] = [...(out[e.run] ?? []), ...(codes.length > 0 ? codes : ['none'])];
      }
    });
  }
  return out;
}

/** A dry run of `tenantId` to `at`, open (`requested`). */
async function insertRun(tenantId: string, at: Date): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via)
     values ($1::uuid, $2::uuid, $3::timestamptz, true, 'k1 isolation case', $4::uuid, 'api')`,
    [id, tenantId, at.toISOString(), newId()],
  );
  return id;
}

/** `pg_dump` fails when a table it listed is dropped meanwhile by a file beside this one. */
async function capture(takenAt: Date): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await captureFakeSnapshot({ tag: TAG, takenAt });
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

export const jobs: JobInputs = {
  [TENANT_RESTORE_JOB]: {
    setup: async ({ a, b, c }: JobCaseIds) => {
      await source.sweep(FAR_AHEAD());
      const takenAt = new Date(Date.now() - 2_000);
      await capture(takenAt);
      const at = new Date(takenAt.getTime() + 1_000);
      runs.a = await insertRun(a.tenantId, at);
      runs.b = await insertRun(b.tenantId, at);
      runs.c = await insertRun(c.tenantId, at);
      before = JSON.stringify(await otherRuns());
      setRestoreRuntime({ source });
    },
    events: ({ b, c }) => [
      { topic: TOPIC, payload: { runId: runs.a } },
      { topic: TOPIC, payload: { runId: runs.b } },
      { topic: TOPIC, payload: { runId: runs.c } },
      // The tenant of a job is the one its event was written in, never one the payload names.
      { topic: TOPIC, payload: { runId: runs.b, tenantId: b.tenantId } },
      { topic: TOPIC, payload: { runId: runs.c, tenantId: c.tenantId } },
    ],
    produced: async ({ a }: JobCaseIds) => {
      try {
        const [own] = await sql<{ state: string; error_code: string | null }>(
          'select state, error_code from platform.tenant_restore_runs where id = $1::uuid',
          [runs.a],
        );
        // Control: A's own run was run to its end; without it the case would prove nothing.
        if (own?.state !== 'done') {
          throw new Error(`${TENANT_RESTORE_JOB}: A's run ended ${own?.state} ${own?.error_code}`);
        }
        const others = await otherRuns();
        if (JSON.stringify(others) !== before) {
          throw new Error(`${TENANT_RESTORE_JOB}: a run of B or C changed (or its row version)`);
        }
        // A's own event did not fail; each of the four naming B's or C's run failed `wrong_tenant`.
        const ended = await failuresByRun(a.tenantId);
        const expected = {
          [runs.a]: ['none'],
          [runs.b]: ['wrong_tenant', 'wrong_tenant'],
          [runs.c]: ['wrong_tenant', 'wrong_tenant'],
        };
        if (JSON.stringify(ended) !== JSON.stringify(expected)) {
          throw new Error(
            `${TENANT_RESTORE_JOB}: the events ended ${JSON.stringify(Object.values(ended))}, not ${JSON.stringify(Object.values(expected))}`,
          );
        }
        return { a: own, others: others.map((r) => JSON.parse(r.row) as unknown) };
      } finally {
        setRestoreRuntime({});
        await sql('delete from platform.tenant_restore_runs where id = any($1::uuid[])', [
          [runs.b, runs.c],
        ]);
        await source.sweep(FAR_AHEAD());
      }
    },
    outcomes: ['done', 'failed'],
  },
};
