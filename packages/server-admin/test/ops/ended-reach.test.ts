// A workspace that is only shut, because its subscription ended (main's track TUI26), in a tenant database
// that the staff side reaches as `erp_ops` alone (T12H, merge of main 5a021f0f7d): the hourly part finds its
// database although nobody closed it; its deletion closes it at the line and gives it back when somebody
// bought meanwhile, and what waited then is sent by the reach, for a workspace whose tenant events no
// client role of this process may send; and a deletion past its line whose database this process does not
// reach any more goes to a host that does, decides nothing and uses up no attempt.
//
// The two databases are those of `packages/db/test/ops-role/world.ts`, `b` in state B.
import { type Change, commitChange, getTenantDb, withTickReach, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../../db/test/ops-role/support.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import type { LifecycleSeams } from '../../src/lifecycle/tick.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import {
  giveBillingUser,
  setAutoDelete,
  stubStores,
  unique,
  useFakeInbox,
} from '../lifecycle/delete-support.ts';
import {
  deletionToldOf,
  endedSince,
  saveSubscription,
  standing,
} from '../lifecycle/ended-support.ts';

const CASE_MS = 60_000;
let world: World;
let logged: string[] = [];
const sql = (text: string, params: unknown[] = []) => world.owner('main', text, params);

beforeAll(async () => {
  useFakeInbox();
  world = await makeWorld('B');
  stubStores();
}, WORLD_MS);
beforeEach(() => {
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

/** A workspace of `b` that is shut since 100 days; its own side is at hand afterwards. */
async function shut(): Promise<string> {
  world.prepare();
  const { tenantId } = await createTestTenant({ database: 'b' });
  await endedSince(tenantId, 100);
  expect(await standing(tenantId)).toMatchObject({ status: 'active', state: 'shut' });
  return tenantId;
}
const tick = (tenantId: string, seams: LifecycleSeams, options: DeleteRunnerOptions = {}) =>
  runLifecycleTick({
    budgetMs: 60_000,
    seams: {
      cursorPrefix: unique('ended'),
      tenantIds: [tenantId],
      runners: { delete: createDeleteRunner({ revenue: false, ...options }) },
      hourly: {},
      perTick: [],
      ...seams,
    },
  });
/** Ticks until the deletion does not go on by itself. */
async function run(
  tenantId: string,
  options: DeleteRunnerOptions = {},
  seams: LifecycleSeams = {},
) {
  for (let n = 0; n < 100; n += 1) {
    const { operation } = await tick(tenantId, seams, options);
    if (operation?.outcome !== 'more') return operation?.outcome;
  }
  throw new Error('the deletion goes on for ever');
}
const operation = async (id: string) =>
  (
    await sql(
      `select state, error_code, attempts, lease_until, cursor->'closedHere' is not null as "closedHere",
              cursor->>'removalStartedAt' is not null as marked
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    )
  )[0];

it(
  'has its deletion made and told by the hourly part, although nobody closed it',
  async () => {
    const tenantId = await shut();
    await setAutoDelete(tenantId);
    const mail = await giveBillingUser(tenantId);
    const since = Date.now();
    world.host(true);
    const p = await tick(tenantId, { hourly: { autoDeletions: createAutoDeletions() } });
    expect(p.errors).toEqual({});
    expect(p.hourly.autoDeletions?.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await readFakeInboxSince(mail, since)).toHaveLength(1);
    // A host that does not reach the database takes no hour of it and tells nobody.
    const other = await shut();
    await setAutoDelete(other);
    await giveBillingUser(other);
    world.host(false);
    const left = await tick(other, { hourly: { autoDeletions: createAutoDeletions() } });
    expect(left).toMatchObject({ errors: {}, unreached: ['b'] });
    expect(
      await sql('select id from platform.tenant_operations where tenant_id = $1::uuid', [other]),
    ).toEqual([]);
  },
  CASE_MS,
);

describe('bought at the moment of the line', () => {
  it(
    'it is given back, and the events that waited are sent by the reach, those of both sides',
    async () => {
      const tenantId = await shut();
      // Events that nobody points at any more: the queue skipped their jobs while it was closed.
      // The dispatcher alone sees them.
      const pointers = (text: string) =>
        on(world.address('DISPATCH', 'b'), (q) => q.unsafe(text, [tenantId]));
      const topics = async () =>
        (await pointers('select distinct topic from jobs.due where tenant_id = $1::uuid')).map(
          ({ topic }) => topic,
        );
      const events = ['job.staff.k-waited', 'k.waited'];
      const write = (topic: string): Change<void> => ({
        actor: { userId: null, staffId: null, requestId: newId() },
        action: 'k.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await writeEvent(tx, { topic, payload: {} });
        },
        audit: () => ({}),
        events: () => [{ topic: 'k.noise', payload: {} }],
      });
      world.host(true);
      // One of a staff job is written by the staff side alone.
      await withTickReach(async () => {
        for (const topic of events) await commitChange(getTenantDb(tenantId), write(topic));
      });
      await pointers('delete from jobs.due where tenant_id = $1::uuid');
      expect(await topics()).toEqual([]);
      world.prepare();
      const id = await deletionToldOf(tenantId);

      world.host(true);
      const outcome = await run(tenantId, {
        afterLine: async () =>
          void (await saveSubscription(tenantId, unique('sub_'), 'active', sql)),
      });
      expect(outcome).toBe('cancelled');
      expect(await operation(id)).toMatchObject({
        ...{ state: 'cancelled', error_code: 'not_closed', closedHere: false, marked: false },
      });
      expect(await standing(tenantId)).toMatchObject({ status: 'active', state: 'active' });
      expect(await topics()).toEqual(expect.arrayContaining(events));
      expect(logged.filter((line) => line.includes('reopen_events_failed'))).toEqual([]);
    },
    CASE_MS,
  );
});

describe('past its line, and its database is not reached any more', () => {
  it(
    'it goes to a host that reaches it: no attempt is used, and nothing is decided before',
    async () => {
      const tenantId = await shut();
      const id = await deletionToldOf(tenantId);
      world.host(true);
      // The process dies right after the line; an earlier try may have closed the database for good.
      const dies = {
        afterLine() {
          throw new Error('the process died (test)');
        },
      };
      expect(await run(tenantId, dies)).toBe('retry');
      await sql(
        `update platform.tenant_operations
            set attempts = 0, lease_until = null, error_code = null,
                cursor = cursor || jsonb_build_object('sealedAt', now()::text)
          where id = $1::uuid`,
        [id],
      );
      expect(await operation(id)).toMatchObject({ state: 'running', closedHere: true });
      // Somebody paid meanwhile, so the database is asked whether it takes writes.
      await saveSubscription(tenantId, unique('sub_'), 'active', sql);

      // Claimed as if it were reached, as when the reach ends right after the claim.
      world.host(false);
      expect(await run(tenantId, {}, { reachOf: async () => ({ role: 'ops' }) })).toBe('unreached');
      expect(await operation(id)).toMatchObject({
        ...{ state: 'running', error_code: null, attempts: 0, lease_until: null },
        ...{ closedHere: true, marked: true },
      });
      expect(await standing(tenantId)).toMatchObject({ status: 'closed' });

      world.host(true);
      expect(await run(tenantId)).toBe('cancelled');
      expect(await operation(id)).toMatchObject({ state: 'cancelled', error_code: 'not_closed' });
      expect(await standing(tenantId)).toMatchObject({ status: 'active', state: 'active' });
    },
    CASE_MS,
  );
});
