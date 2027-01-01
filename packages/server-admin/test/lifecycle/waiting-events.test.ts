// The events that waited in a workspace a failed deletion gives back (T12HS09a; review of the merge of main
// 5a021f0f7d, finding 2). Any host runs the cleanup that opens the workspace again, also one that does not
// reach its database: then the events stay noted in the deletion until a host that does sends them, each once.
//
// The two databases are those of `packages/db/test/ops-role/world.ts`, `b` in state B.
import { type Change, commitChange, getTenantDb, withTickReach, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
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
       (id, tenant_id, kind, state, error_code, finished_at, lease_until, cursor)
     values ($1::uuid, $2::uuid, 'delete', 'failed', 'ECONNREFUSED', now(), now() - interval '1 minute',
             '{"phase": "objects", "removalStartedAt": "2026-12-01T00:00:00.000Z",
               "closedHere": {"closings": 0}}')`,
    [id, tenantId],
  );
  return { tenantId, id };
}
/** One tick of a host, over this tenant alone, with the product's parts of every tick. */
const tick = (tenantId: string) =>
  runLifecycleTick({
    budgetMs: 60_000,
    seams: { cursorPrefix: unique('waits'), tenantIds: [tenantId], databaseIds: ['b'], hourly: {} },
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
