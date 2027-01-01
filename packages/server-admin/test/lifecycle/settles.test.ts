// A closed workspace settles its payments beside a deletion (step TWS9F1S01;
// autobuild/archive/TWS9F1/SPEC.md): the platform's answer `tenant_settles` is the deletion's own
// `removalBegun`, but for the moment in which its mark may still be taken back, and with the real deletion an event that passed the gate before its line neither
// stops it nor leaves a row behind. The client app and the deletion each have their connections.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/index.ts';
import {
  onEffect,
  plannedTenant,
  startPaymentsRig,
} from '../../../server/test/tenant-payments/payments-rig.ts';
import type { Delivered } from '../../../server/test/tenant-payments/support.ts';
import { createDeleteRunner, removalBegun } from '../../src/lifecycle/delete.ts';
import { createOperation, PHASES_BEFORE_REMOVAL } from '../../src/lifecycle/operations.ts';
import {
  operationRow,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setStatus,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('tenant_settles and removalBegun', () => {
  const settles = (id: string) => platformApi('client').tenant_settles(id);
  const listed = async (id: string): Promise<boolean> => {
    // The id before it, so that one page holds it.
    const before = `${id.slice(0, 24)}000000000000`;
    return (await platformApi('client').settling_tenants('main', before, 1000)).includes(id);
  };

  it('say the same of every place a deletion can stand at, but the mark alone, which may be taken back', async () => {
    const tenantId = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenants
           (id, name, subdomain, status, region, database_id, plan_key, closed_at)
         select $1::uuid, 'settles', $2, 'closed', 'eu', 'main', key, now()
           from platform.plans order by key limit 1`,
        [tenantId, `t${tenantId.replaceAll('-', '').slice(-14)}`],
      ),
    );
    try {
      expect([await settles(tenantId), await listed(tenantId)]).toEqual([true, true]);
      const seen = { true: 0, false: 0 };
      for (const kind of ['delete', 'export']) {
        for (const state of ['queued', 'running', 'done', 'failed', 'cancelled']) {
          for (const cursor of [
            {},
            // Each phase the deletion counts as before its removal: migration 6005 names the same ones in SQL,
            // and one that is missing there would have payments ignored while the deletion may still be given back.
            ...PHASES_BEFORE_REMOVAL.map((phase) => ({ phase })),
            { phase: 'retain', removalStartedAt: null, filesRemoved: null },
            { phase: 'objects', removalStartedAt: '2026-12-25T10:00:00.000Z' },
            { phase: 'objects', filesRemoved: 0 },
            { phase: 'purge' },
            { phase: 'names' },
            { phase: 'platform' },
            { phase: 'of a later release' },
          ]) {
            const [begun, forMails] = await withConn('migrator', 'platform', async (c) => {
              await c.query('delete from platform.tenant_operations where tenant_id = $1::uuid', [
                tenantId,
              ]);
              await c.query(
                `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
                 values ($1::uuid, $2::uuid, $3, $4, $5::text::jsonb)`,
                [newId(), tenantId, kind, state, JSON.stringify(cursor)],
              );
              const [mails] = await c.query<{ begun: boolean }>(
                'select platform.billing_deletion_begun($1::uuid) as begun',
                [tenantId],
              );
              return [await removalBegun(tenantId, c), mails?.begun];
            });
            const marked = 'removalStartedAt' in cursor && cursor.removalStartedAt && begun;
            const over = begun && !marked;
            const what = `${kind} ${state} ${JSON.stringify(cursor)}`;
            expect([await settles(tenantId), await listed(tenantId)], what).toEqual([!over, !over]);
            // The mails of its end count the mark too, as the deletion does (migrations 5991 and 6005).
            expect(forMails, what).toBe(begun);
            seen[`${over}`] += 1;
          }
        }
      }
      // 4 states of a deletion that was not cancelled, 5 places past the closing.
      expect(seen).toEqual({ true: 20, false: 100 });
      // An open one is asked about by its status, and is on no list of closed ones.
      await setStatus(tenantId, 'active');
      expect(await listed(tenantId)).toBe(false);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from platform.tenant_operations where tenant_id = $1::uuid', [
          tenantId,
        ]);
        await c.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
      });
    }
    expect(await settles(tenantId)).toBe(false);
  }, 60_000);
});

describe('events beside the real deletion', () => {
  const TABLES = ['payment_events', 'payment_refunds', 'payments'];
  let rig: Awaited<ReturnType<typeof startPaymentsRig>>;
  beforeAll(async () => {
    stubStores();
    rig = await startPaymentsRig();
  });
  afterAll(() => rig.close());
  beforeEach(() => rig.use());

  it('one that is writing at the line is waited for, one that writes later is refused: done, no row', async () => {
    const t = await plannedTenant(rig);
    const { tenantId } = t;
    const [writing, asking] = [await rig.opened(t), await rig.opened(t)];
    const paid = async (sessionId: string) =>
      (await rig.during(() => rig.connect.paySession(sessionId)))[0] as Delivered;
    const [first, second] = [await paid(writing.sessionId), await paid(asking.sessionId)];
    await setStatus(tenantId, 'closed');

    // Each event passes the gate and has its answer from Stripe, and stands still until it is let go.
    const held: (() => void)[] = [];
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'sessions.read' || phase !== 'done' || held.length === 2) return;
      await new Promise<void>((goOn) => held.push(goOn));
    });
    const firstAnswer = rig.send(first);
    await vi.waitFor(() => expect(held).toHaveLength(1), 5_000);
    const secondAnswer = rig.send(second);
    await vi.waitFor(() => expect(held).toHaveLength(2), 5_000);

    let late: number | undefined;
    const op = await createOperation(tenantId, 'delete');
    const runner = createDeleteRunner({
      cancelSubscriptions: false,
      onlyTables: TABLES,
      // The first one writes: its rows are there and not committed when the line is passed.
      afterLine: () =>
        new Promise<void>((written) => {
          onEffect(async () => {
            onEffect(null);
            written();
            await new Promise((resolve) => setTimeout(resolve, 400));
          });
          held[0]?.();
        }),
      // The second one writes when every table was emptied.
      afterPhase: async (next) => {
        if (next !== 'platform') return;
        held[1]?.();
        late = await secondAnswer;
      },
    });
    const { state, runs } = await quietly(() => runToEnd(op.id, { runner }));
    stop();
    expect([state, runs, (await operationRow(op.id))?.error_code]).toEqual(['done', 1, null]);
    expect([await firstAnswer, late]).toEqual([200, 200]);
    // The provider sends it again: its account is nobody's any more.
    rig.sent.length = 0;
    expect(await rig.send(second)).toBe(200);
    expect(rig.sent).toEqual([]);

    // The audit row of the one that was let in is kept with the others; the other left none.
    const kept: unknown[] = [];
    for (const f of await registered(tenantId)) {
      for (const line of await retainedLines(f.object_key)) {
        if (line.action === 'payments.event') kept.push(line.object_id);
      }
    }
    expect(kept).toEqual([writing.paymentId]);
    expect(await rowsAfter(tenantId)).toEqual([0, 0, 0]);
  }, 60_000);

  const rowsAfter = (tenantId: string): Promise<number[]> =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const out: number[] = [];
        for (const table of TABLES) {
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
            [tenantId],
          );
          out.push(Number(row?.n));
        }
        return out;
      } finally {
        await c.query('rollback');
      }
    });
});
