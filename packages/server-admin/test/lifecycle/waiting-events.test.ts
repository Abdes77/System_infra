// The events that waited in a workspace a failed deletion gives back (T12HS09a; review of the merge of main
// 5a021f0f7d, finding 2). Any host runs the cleanup that opens the workspace again, also one that does not
// reach its database: then the events stay noted in the deletion until a host that does sends them, each once.
// And those of one that a slice gives back (T12HS09b), whose process may die before it sent them.
//
// The two databases are those of `packages/db/test/ops-role/world.ts`, `b` in state B.
import { type Change, commitChange, getTenantDb, withTickReach, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { releaseLease, takeLease } from '../../src/fleet/cursors.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import { newDocuments } from '../../src/lifecycle/documents.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { waitingEventsNote } from '../../src/lifecycle/waiting-events.ts';
import { stubStores, unique } from './delete-support.ts';

const CASE_MS = 60_000;
const TOPICS = ['job.staff.waited', 'test.waited'];
let world: World;
let logged: string[] = [];
const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);

beforeAll(async () => {
  world = await makeWorld('B');
  stubStores();
}, WORLD_MS);
beforeEach(() => {
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map((arg) => JSON.stringify(arg) ?? String(arg)).join(' '));
    });
  }
});
afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

const asDispatcher = (text: string, tenantId: string) =>
  on(world.address('DISPATCH', 'b'), (q) => q.unsafe(text, [tenantId]));
/** The topics of the waiting events that the queue has a pointer to, one for each pointer. */
const pointers = async (tenantId: string): Promise<string[]> =>
  (
    await asDispatcher(
      'select topic from jobs.due where tenant_id = $1::uuid order by topic',
      tenantId,
    )
  )
    .map(({ topic }) => String(topic))
    .filter((topic) => TOPICS.includes(topic));
const event = (topic: string): Change<void> => ({
  actor: { userId: null, staffId: null, requestId: newId() },
  action: 'test.write',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply: async (tx) => {
    await writeEvent(tx, { topic, payload: {} });
  },
  audit: () => ({}),
  events: () => [{ topic: 'test.noise', payload: {} }],
});

/**
 * A workspace of `b` that its own deletion closed at the line; the deletion failed there and owes its
 * cleanup. One event of each side waits, without a pointer.
 */
async function failedAtItsLine(): Promise<{ tenantId: string; id: string }> {
  const { tenantId, id } = await closedAtItsLine();
  await sql(
    `update platform.tenant_operations
        set state = 'failed', error_code = 'ECONNREFUSED', finished_at = now() where id = $1::uuid`,
    [id],
  );
  return { tenantId, id };
}
/** The same with its deletion still running, which nobody holds. */
async function closedAtItsLine(): Promise<{ tenantId: string; id: string }> {
  world.prepare();
  const { tenantId } = await createTestTenant({ database: 'b' });
  world.host(true);
  await withTickReach(async () => {
    for (const topic of TOPICS) await commitChange(getTenantDb(tenantId), event(topic));
  });
  // The queue took the pointers and skipped the jobs of a closed workspace.
  await asDispatcher('delete from jobs.due where tenant_id = $1::uuid', tenantId);
  await sql(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [tenantId],
  );
  const id = newId();
  await sql(
    `insert into platform.tenant_operations
       (id, tenant_id, kind, state, lease_until, cursor)
     values ($1::uuid, $2::uuid, 'delete', 'running', now() - interval '1 minute',
             '{"phase": "objects", "removalStartedAt": "2026-12-01T00:00:00.000Z",
               "closedHere": {"closings": 0}}')`,
    [id, tenantId],
  );
  return { tenantId, id };
}
/** One tick of a host, over this tenant alone, with the product's parts of every tick, or a slice alone. */
const tick = (tenantId: string, slice?: DeleteRunnerOptions) =>
  runLifecycleTick({
    budgetMs: 60_000,
    seams: {
      cursorPrefix: unique('waits'),
      tenantIds: [tenantId],
      databaseIds: ['b'],
      hourly: {},
      ...(slice ? { perTick: [], runners: { delete: createDeleteRunner(slice) } } : {}),
    },
  });
const operation = async (id: string) =>
  (
    await sql(
      `select lease_until, cursor->'waitingEvents' as waiting, cursor->'closedHere' as closed
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    )
  )[0];
const statusOf = async (tenantId: string) =>
  (await sql('select status from platform.tenants where id = $1::uuid', [tenantId]))[0]?.status;

it(
  'a host without the reach opens the workspace and loses no event; the next one that reaches it sends each once',
  async () => {
    const { tenantId, id } = await failedAtItsLine();
    world.host(false);
    for (let n = 0; n < 2; n += 1) {
      const p = await tick(tenantId);
      expect(p).toMatchObject({ errors: {}, unreached: ['b'] });
      expect(p.cleanup).toEqual(n === 0 ? { kind: 'delete' } : null);
      expect(await statusOf(tenantId)).toBe('active');
      // The cleanup is over; what waits is on record, and nothing was tried in vain.
      expect(await operation(id)).toEqual({
        ...{ lease_until: null, closed: null, waiting: ['client', 'admin'] },
      });
      expect(await pointers(tenantId)).toEqual([]);
    }
    expect(logged.filter((line) => line.includes('reopen_events_failed'))).toEqual([]);

    world.host(true);
    const sent = await tick(tenantId);
    expect(sent).toMatchObject({ errors: {}, perTick: { waitingEvents: { ran: true, units: 1 } } });
    expect(await pointers(tenantId)).toEqual(TOPICS);
    expect(await operation(id)).toMatchObject({ waiting: null });
    await Promise.all([tick(tenantId), tick(tenantId)]);
    expect(await pointers(tenantId)).toEqual(TOPICS);
  },
  CASE_MS,
);

it(
  'two hosts at once send each event once, and a half that failed is sent again alone',
  async () => {
    const { tenantId, id } = await failedAtItsLine();
    world.host(false);
    await tick(tenantId);
    world.host(true);
    // One half went out before: what is left is the other.
    await sql(
      `update platform.tenant_operations
          set cursor = jsonb_set(cursor, '{waitingEvents}', '["admin"]') where id = $1::uuid`,
      [id],
    );
    await Promise.all([tick(tenantId), tick(tenantId), tick(tenantId)]);
    expect(await pointers(tenantId)).toEqual(['job.staff.waited']);
    expect(await operation(id)).toMatchObject({ waiting: null });
  },
  CASE_MS,
);

it(
  'a host that reaches it sends them in the cleanup; one closed again is owed nothing',
  async () => {
    const reached = await failedAtItsLine();
    expect((await tick(reached.tenantId)).cleanup).toEqual({ kind: 'delete' });
    expect(await pointers(reached.tenantId)).toEqual(TOPICS);
    expect(await operation(reached.id)).toMatchObject({ waiting: null });

    const shut = await failedAtItsLine();
    world.host(false);
    await tick(shut.tenantId);
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [shut.tenantId],
    );
    world.host(true);
    await tick(shut.tenantId);
    // Whoever opens it sends what waits then.
    expect(await pointers(shut.tenantId)).toEqual([]);
    expect(await operation(shut.id)).toMatchObject({ waiting: null });
  },
  CASE_MS,
);

/**
 * A deletion that closed the workspace at its line, before the first removal, and whose next slice finds that
 * somebody bought a plan meanwhile: it gives the workspace back.
 */
async function boughtAfterItsLine(): Promise<{ tenantId: string; id: string }> {
  const { tenantId, id } = await closedAtItsLine();
  await sql(
    `update platform.tenant_operations
        set cursor = cursor || $2::jsonb where id = $1::uuid`,
    [
      id,
      JSON.stringify({
        tenant: { closedAt: null },
        documents: { ...newDocuments(), step: 'done' },
      }),
    ],
  );
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Test', $1::text, now()) on conflict do nothing`,
    [tenantId],
  );
  await sql(
    `insert into auth.subscription (id, plan, reference_id, status)
     values ($1::uuid, 'standard', $2::uuid, 'active')`,
    [newId(), tenantId],
  );
  return { tenantId, id };
}

it(
  'a process that dies right after its slice opened the workspace: the next pass sends each event once',
  async () => {
    const { tenantId, id } = await boughtAfterItsLine();
    const died = await tick(tenantId, {
      afterGivenBack: () => {
        throw new Error('died');
      },
    });
    expect(died.operation).toEqual({ kind: 'delete', outcome: 'retry' });
    expect([await statusOf(tenantId), await pointers(tenantId)]).toEqual(['active', []]);
    expect(await operation(id)).toMatchObject({ waiting: ['client', 'admin'], closed: null });

    // Its next slice saves its position and ends; the note stays as it stands in the row.
    await sql('update platform.tenant_operations set lease_until = null where id = $1::uuid', [id]);
    expect((await tick(tenantId, {})).operation).toEqual({ kind: 'delete', outcome: 'cancelled' });
    expect(await operation(id)).toMatchObject({ waiting: ['client', 'admin'] });
    expect(await pointers(tenantId)).toEqual([]);

    await Promise.all([tick(tenantId), tick(tenantId)]);
    expect(await pointers(tenantId)).toEqual(TOPICS);
    expect(await operation(id)).toMatchObject({ waiting: null });
    await tick(tenantId);
    expect(await pointers(tenantId)).toEqual(TOPICS);
  },
  CASE_MS,
);

it(
  'a slice that lives sends them itself, once; one whose sending is held up leaves them to the next tick',
  async () => {
    const sent = await boughtAfterItsLine();
    expect((await tick(sent.tenantId, {})).operation?.outcome).toBe('cancelled');
    expect(await pointers(sent.tenantId)).toEqual(TOPICS);
    expect(await operation(sent.id)).toMatchObject({ waiting: null });

    const held = await boughtAfterItsLine();
    const [lease, holder] = ['lifecycle.waitingEvents.running', newId()];
    expect(await takeLease(lease, holder, { now: new Date(), seconds: 60 })).toBe(true);
    try {
      expect((await tick(held.tenantId, {})).operation?.outcome).toBe('cancelled');
    } finally {
      await releaseLease(lease, holder);
    }
    expect(await pointers(held.tenantId)).toEqual([]);
    expect(await operation(held.id)).toMatchObject({ waiting: ['client', 'admin'] });
    await tick(held.tenantId);
    expect(await pointers(held.tenantId)).toEqual(TOPICS);
  },
  CASE_MS,
);

it(
  'a workspace given back again while the events of the first time are sent keeps the new note',
  async () => {
    const { tenantId, id } = await boughtAfterItsLine();
    await tick(tenantId, {
      afterGivenBack: () => {
        throw new Error('died');
      },
    });
    // The sending waits for the queue.
    let over: Promise<unknown> = Promise.resolve();
    await on(world.address('MIGRATOR', 'b'), (q) =>
      q.begin(async (tx) => {
        await tx.unsafe('lock table jobs.due in exclusive mode');
        over = tick(tenantId);
        await vi.waitFor(async () => {
          const [row] = await tx.unsafe(
            `select count(*)::int as n from pg_locks
              where not granted and relation = 'jobs.due'::regclass`,
          );
          expect(row?.n).toBe(1);
        }, 10_000);
        await sql(
          'update platform.tenant_operations set cursor = cursor || $2::jsonb where id = $1::uuid',
          [id, waitingEventsNote()],
        );
      }),
    );
    await over;
    expect(await pointers(tenantId)).toEqual(TOPICS);
    expect(await operation(id)).toMatchObject({ waiting: ['client', 'admin'] });
    await asDispatcher('delete from jobs.due where tenant_id = $1::uuid', tenantId);
    await tick(tenantId);
    expect(await pointers(tenantId)).toEqual(TOPICS);
    expect(await operation(id)).toMatchObject({ waiting: null });
  },
  CASE_MS,
);
