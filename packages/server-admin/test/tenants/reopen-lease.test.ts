// A deletion that stands right before its line without its mark holds staff up only while somebody works on it
// (T12HS09b; autobuild/reports/T12HmergeMain5.review.md, finding 1, cases 1 to 8). Its database stopped being reached,
// its slice ran out or its process died: nothing is removed, so staff open the workspace, which ends it. The rows
// are those the runner leaves, in a database `b` that a host without `erp_ops` stops reaching.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReach } from '../../../db/src/reach.ts';
import { on } from '../../../db/test/ops-role/support.ts';
import { createDeleteRunner, type DeletePhase, removalBegun } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { procedures } from '../../src/procedures/index.ts';
import { passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { stubStores, useFakeInbox } from '../lifecycle/delete-support.ts';
import { lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

useFakeInbox();
const CASE_MS = 90_000;
const ENDED = { state: 'cancelled', code: 'not_closed' };
let t: Tasks;
let owner = '';
let call: ReturnType<Tasks['app']>;
let files = '';

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  call = t.app({ router: procedures });
  files = stubStores().objectsDir;
}, WORLD_MS);
beforeEach(async () => {
  lines();
  await t.clear();
  // Only the ticks of a case work on a deletion.
  startPassesBy(() => void t.pass({ asked: false }));
});
afterAll(async () => {
  startPassesBy(passHere);
  await t?.drop();
}, WORLD_MS);

/** As which host the process goes on: one that reaches `b`, or one that does not (any more). */
const reached = (yes: boolean) => t.be(yes);

interface Closed {
  tenantId: string;
  id: string;
  file: string;
}
/** A closed tenant of `b` with an uploaded file and its deletion: staff's, or the automatic one on its day. */
async function closed(by: 'staff' | 'automatic' = 'staff'): Promise<Closed> {
  const tenantId = await t.tenant('b');
  await t.sql(
    `update platform.tenants
        set status = 'closed', closed_at = date_trunc('milliseconds', now() - interval '200 days'),
            created_at = now() - interval '300 days'
      where id = $1::uuid`,
    [tenantId],
  );
  const dir = join(files, 't', tenantId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'a-file');
  writeFileSync(file, 'x');
  let id: string;
  if (by === 'staff') {
    id = (await createOperation(tenantId, 'delete', { requestedBy: owner })).id;
  } else {
    await t.sql(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, '{"lifecycle.auto_delete": true}')
       on conflict (tenant_id) do update set features = excluded.features`,
      [tenantId],
    );
    id = (await createOperation(tenantId, 'delete', { reason: 'automatic' })).id;
    await t.sql(
      `update platform.tenant_operations
          set notice_sent_at = now() - interval '10 days', created_at = now() - interval '11 days'
        where id = $1::uuid`,
      [id],
    );
  }
  reached(true);
  return { tenantId, id, file };
}
/** One tick over the tenant; `at` is called when `phase` begins. */
const tick = (
  { tenantId }: Pick<Closed, 'tenantId'>,
  at?: () => unknown,
  more: { clock?: () => number; phase?: DeletePhase } = {},
) =>
  runLifecycleTick({
    budgetMs: 60_000,
    ...(more.clock ? { clock: more.clock } : {}),
    seams: {
      cursorPrefix: newId(),
      tenantIds: [tenantId],
      hourly: {},
      perTick: [],
      runners: {
        delete: createDeleteRunner({
          cancelSubscriptions: false,
          async afterPhase(next) {
            if (next === (more.phase ?? 'objects')) await at?.();
          },
        }),
      },
    },
  });
const operation = async (id: string) =>
  (
    await t.sql(
      `select state, error_code as code, attempts, cursor->>'phase' as phase,
              cursor->>'removalStartedAt' as mark, lease_until > now() as held
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    )
  )[0];
const statusOf = async (tenantId: string) =>
  (await t.sql('select status from platform.tenants where id = $1::uuid', [tenantId]))[0]?.status;
const started = async (tenantId: string) =>
  (
    (await call(owner, 'tenants.get', { tenantId } as never)).data as {
      reopen: { deletionStarted: boolean } | null;
    }
  ).reopen?.deletionStarted;
async function reopen(tenantId: string) {
  const [row] = await t.sql('select closed_at from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const expectedClosedAt = new Date(row?.closed_at as string | Date).toISOString();
  return call(owner, 'tenants.reopen', {
    tenantId,
    reason: 'They asked us to go on',
    expectedClosedAt,
  } as never);
}
const refused = { status: 409, data: { data: { reason: 'deletion_started' } } };
/** Ends the lease of the deletion, as a minute does. */
const leaseEnds = (id: string) =>
  t.sql(
    `update platform.tenant_operations set lease_until = now() - interval '1 second' where id = $1::uuid`,
    [id],
  );

/** Opened by staff: the deletion ended, nothing was removed, and no tick takes it up again. */
async function expectOpened(c: Closed): Promise<void> {
  expect(await started(c.tenantId)).toBe(false);
  const res = await reopen(c.tenantId);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(await operation(c.id)).toMatchObject({ ...ENDED, phase: 'objects', mark: null });
  reached(true);
  for (let n = 0; n < 2; n += 1) expect((await tick(c)).operation).toBeNull();
  expect(await operation(c.id)).toMatchObject(ENDED);
  expect(await statusOf(c.tenantId)).toBe('active');
  expect(existsSync(c.file)).toBe(true);
}
/** Brings the deletion to stand right before its line because its database is not reached any more. */
async function offAtTheLine(c: Closed): Promise<void> {
  const p = await tick(c, () => {
    reached(false);
    forgetReach('b');
  });
  expect(p.operation).toEqual({ kind: 'delete', outcome: 'unreached' });
  expect(await operation(c.id)).toMatchObject({ state: 'running', phase: 'objects', mark: null });
}

describe('a deletion that stands right before its line, unmarked', () => {
  it.each(['staff', 'automatic'] as const)(
    '1: of %s, its database not reached any more: staff open, and it is ended',
    async (by) => {
      const c = await closed(by);
      await offAtTheLine(c);
      await expectOpened(c);
    },
    CASE_MS,
  );

  it(
    '2: whose slice ran out there: the same',
    async () => {
      const c = await closed();
      let now = 0;
      const spend = () => {
        now = 59_000;
      };
      const p = await tick(c, spend, { clock: () => now });
      expect(p.operation?.outcome).toBe('more');
      reached(false);
      await expectOpened(c);
    },
    CASE_MS,
  );

  it(
    '3: whose holder died: refused while its lease lasts, then the same',
    async () => {
      const c = await closed();
      const p = await tick(c, () => {
        throw new Error('died');
      });
      expect(p.operation?.outcome).toBe('retry');
      reached(false);
      expect(await operation(c.id)).toMatchObject({ phase: 'objects', held: true });
      expect(await started(c.tenantId)).toBe(true);
      expect(await reopen(c.tenantId)).toMatchObject(refused);
      expect(await statusOf(c.tenantId)).toBe('closed');
      await leaseEnds(c.id);
      await expectOpened(c);
    },
    CASE_MS,
  );

  it(
    '4: whose holder slept past its lease: woken after the opening, or after another took it, it changes nothing',
    async () => {
      const c = await closed();
      let status = 0;
      const p = await tick(c, async () => {
        await leaseEnds(c.id);
        status = (await reopen(c.tenantId)).status;
      });
      expect(status).toBe(200);
      expect(p.operation?.outcome).toBe('cancelled');
      expect(await operation(c.id)).toMatchObject({ ...ENDED, mark: null });
      expect([existsSync(c.file), await statusOf(c.tenantId)]).toEqual([true, 'active']);

      const other = await closed();
      let taken: unknown;
      const late = await tick(other, async () => {
        await t.sql(
          `update platform.tenant_operations
              set lease_until = now() + interval '90 seconds', attempts = attempts + 1
            where id = $1::uuid`,
          [other.id],
        );
        taken = await operation(other.id);
      });
      expect(late.operation?.outcome).toBe('lease_lost');
      expect(await operation(other.id)).toEqual(taken);
      expect(existsSync(other.file)).toBe(true);
    },
    CASE_MS,
  );

  it(
    '5: the opening and a claim at the same moment: one wins, in both orders',
    async () => {
      const c = await closed();
      await offAtTheLine(c);
      reached(true);
      // The opening first: it stands at its last statement, and the claim waits for the table.
      const { opening, claimed } = await on(t.world.address('MIGRATOR', 'platform'), (sql) =>
        sql.begin(async (tx) => {
          await tx.unsafe('lock table platform.staff_audit in share mode');
          const waits = (n: number) =>
            vi.waitFor(async () => {
              const [row] = await tx.unsafe(
                `select count(*)::int as n from pg_locks where not granted and locktype = 'relation'
                    and database = (select oid from pg_database where datname = current_database())`,
              );
              expect(row?.n).toBe(n);
            }, 10_000);
          const opening = reopen(c.tenantId);
          await waits(1);
          const claimed = tick(c);
          await waits(2);
          // Both are handed out unawaited: they wait for this transaction.
          return { opening: () => opening, claimed: () => claimed };
        }),
      );
      expect((await opening()).status).toBe(200);
      expect((await claimed()).operation).toBeNull();
      expect(await operation(c.id)).toMatchObject(ENDED);
      expect(existsSync(c.file)).toBe(true);

      // The claim first: the opening finds the row held, and the deletion goes to its end.
      const late = await closed();
      await offAtTheLine(late);
      reached(true);
      let answer: unknown;
      const p = await runLifecycleTick({
        budgetMs: 60_000,
        seams: {
          cursorPrefix: newId(),
          tenantIds: [late.tenantId],
          hourly: {},
          perTick: [],
          runners: {
            delete: {
              run: async (op, ctx) => {
                answer = await reopen(late.tenantId);
                return createDeleteRunner({ cancelSubscriptions: false }).run(op, ctx);
              },
              cleanup: async () => {},
            },
          },
        },
      });
      expect(answer).toMatchObject(refused);
      expect(p.operation?.outcome).toBe('done');
    },
    CASE_MS,
  );

  it(
    '6: with its mark it counts as begun, held or not',
    async () => {
      const c = await closed();
      await offAtTheLine(c);
      await t.sql(
        `update platform.tenant_operations
            set cursor = cursor || '{"removalStartedAt": "2026-12-01T00:00:00.000Z"}' where id = $1::uuid`,
        [c.id],
      );
      expect(await operation(c.id)).toMatchObject({ held: null });
      expect(await started(c.tenantId)).toBe(true);
      expect(await reopen(c.tenantId)).toMatchObject(refused);
      expect(await removalBegun(c.tenantId, authDb('admin'))).toBe(true);
      expect(await operation(c.id)).toMatchObject({ state: 'running' });
    },
    CASE_MS,
  );

  it(
    '7: that nobody opens ends once its database is back, with its attempts kept',
    async () => {
      const c = await closed();
      await offAtTheLine(c);
      for (let n = 0; n < 7; n += 1) expect((await tick(c)).unreached).toEqual(['b']);
      expect(await operation(c.id)).toMatchObject({ attempts: 0, code: null });
      reached(true);
      expect((await tick(c)).operation).toEqual({ kind: 'delete', outcome: 'done' });
      expect((await tick(c)).operation).toBeNull();
      expect(
        await t.sql('select 1 from platform.deletion_certificates where tenant_id = $1::uuid', [
          c.tenantId,
        ]),
      ).toHaveLength(1);
      expect([existsSync(c.file), await statusOf(c.tenantId)]).toEqual([false, undefined]);
    },
    CASE_MS,
  );

  it(
    '8: closed anew after the opening: the old one does not run, and a new one can be asked for',
    async () => {
      const c = await closed();
      await offAtTheLine(c);
      expect((await reopen(c.tenantId)).status).toBe(200);
      reached(true);
      await t.sql(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [c.tenantId],
      );
      expect((await tick(c)).operation).toBeNull();
      expect([await statusOf(c.tenantId), existsSync(c.file)]).toEqual(['closed', true]);
      const again = await createOperation(c.tenantId, 'delete', { requestedBy: owner });
      expect((await tick(c)).operation).toEqual({ kind: 'delete', outcome: 'done' });
      expect(await operation(again.id)).toMatchObject({ state: 'done' });
      expect(await operation(c.id)).toMatchObject(ENDED);
    },
    CASE_MS,
  );
});
