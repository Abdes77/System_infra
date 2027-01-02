// A call over several tenants has a staff task for each (T12HS08d): `advertisingFunds.funds.compare` with
// tenants of both databases, `b` in state B, and `runStaffTasksOf` for a kind that writes, which tells how
// each task ended. Together or not at all: what keeps one task from being made keeps them all, the answer
// has every line or none, and a repeated call makes nothing. What `compare` answers else is in
// `../advertising/funds.test.ts`.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminContext } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { contractError } from '../../src/staff-tasks/errors.ts';
import { registerStaffTaskKind } from '../../src/staff-tasks/kinds.ts';
import { runStaffTasksOf, type StaffTaskAsk } from '../../src/staff-tasks/request.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTasks } from '../../src/staff-tasks/store.ts';
import {
  type StaffTenantAccessEntry,
  setStaffTenantAccessForTests,
} from '../../src/tenant-access.ts';
import { fund, spend } from '../advertising/support.ts';
import { act, runs } from './fixtures/kinds.ts';
import { type Answer, gate, makeTasks, lines as quiet, type Tasks, WORLD_MS } from './tasks.ts';

/** How many calls made or joined their tasks. */
const seams = vi.hoisted(() => ({ queued: 0 }));
vi.mock('../../src/staff-tasks/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/staff-tasks/store.ts')>();
  return {
    ...real,
    queueTasks: (async (...args) => {
      const ids = await real.queueTasks(...args);
      seams.queued += 1;
      return ids;
    }) as typeof real.queueTasks,
  };
});

const COMPARE = 'advertisingFunds.funds.compare';
const MONTH = '2026-11';
const CASE_MS = 40_000;

interface Line {
  tenantId: string;
  accountId: string;
  month: string;
  invoicedMinor: number;
  currency: string;
}
interface Place {
  id: string;
  database: 'main' | 'b';
  /** What it spent in `MONTH` on `act_1`. */
  spent: number;
}

let t: Tasks;
/** Who asks; another person for each case, so that the rows of a case are its own. */
let owner = '';
/** Tenants of both databases, one after the other. */
let places: Place[] = [];
let ask: (lines: Line[], task?: string, staffId?: string) => Promise<Answer>;

beforeAll(async () => {
  t = await makeTasks('B');
  for (const [i, database] of (['main', 'b', 'main', 'b'] as const).entries()) {
    const id = await t.tenant(database);
    const spent = 1_000 * (i + 1);
    await fund(getTenantDb(id), { currency: 'EUR' });
    await spend(getTenantDb(id), 'act_1', `${MONTH}-05`, spent);
    places.push({ id, database, spent });
  }
  // Not in the order of their ids, and the two databases in turn.
  places = [3, 0, 1, 2].map((i) => places[i] as Place);
  const call = t.app({ router: procedures });
  ask = (lines, task, staffId = owner) =>
    call(staffId, COMPARE, { lines } as never, task === undefined ? {} : { 'x-staff-task': task });
  registerStaffTaskKind<{ tenantId: string }, { request: string }>({
    name: 'test.press',
    permission: 'tenants.write',
    access: 'totals_write',
    mode: 'write',
    perRequest: true,
    tenantOf: ({ tenantId }) => tenantId,
    run: async (_input, { requestId }) => ({ output: { request: requestId } }),
  });
}, WORLD_MS);

beforeEach(async () => {
  quiet();
  await t.clear();
  owner = await t.staff();
  t.be(true);
});
afterEach(() => setStaffTenantAccessForTests(null));
afterAll(() => t?.drop(), WORLD_MS);

const place = (i: number): Place => places[i] as Place;
const line = ({ id }: Place, more: Partial<Line> = {}): Line => ({
  ...{ tenantId: id, accountId: 'act_1', month: MONTH, invoicedMinor: 1_000, currency: 'EUR' },
  ...more,
});
/** What a line is answered. */
const answered = (given: Line, ledgerMinor: number) => ({
  ...{ tenantId: given.tenantId, accountId: given.accountId, month: given.month, ledgerMinor },
  diffMinor: ledgerMinor - given.invoicedMinor,
});
const conflict = (reason: string, fields?: string[]) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason, ...(fields ? { fields } : {}) } },
});
const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };

/** What the asker left in the log of each tenant. */
const logs = async (staffId = owner) =>
  Promise.all(
    places.map(async ({ id, database }) =>
      (await t.log(id, database)).filter((r) => r.staff === staffId).map((r) => r.action),
    ),
  );
const ONE_EACH = Array.from({ length: 4 }, () => ['staff_access.config_read']);
const NO_ROW = Array.from({ length: 4 }, () => []);
/** The asker's rows in the staff audit log. */
const audits = async () =>
  (
    await t.sql('select action from platform.staff_audit where staff_id = $1::uuid order by at', [
      owner,
    ])
  ).map((r) => r.action);
const tasks = () =>
  t.sql(
    `select id::text as id, tenant_id::text as tenant, request_id as request, state
       from platform.staff_tenant_tasks order by created_at, id`,
  );
/** Makes the tasks of a call as the request does, without a pass. */
const queued = (lines: Line[]) =>
  queueTasks(
    lines.map((one) => ({
      ...{ kind: COMPARE, tenantId: one.tenantId, staffId: owner },
      input: JSON.stringify({ lines: [one] }),
    })),
    `req-${newId()}`,
  );
/** Another host says that it works in `b`. */
const elsewhere = () =>
  t.sql(
    `insert into platform.staff_reach_use (database_id, role, last_at) values ('b', 'erp_ops', now())`,
  );
/** No log row, no task and no word of one. */
const nothing = async () => {
  await passesEnded();
  expect(await tasks()).toEqual([]);
  expect(await audits()).toEqual([]);
  expect(await logs()).toEqual(NO_ROW);
};

describe('advertisingFunds.funds.compare', () => {
  it('tenants of both databases, one twice, once in capitals: the lines in the order given, one task and one log row each', async () => {
    const given = [
      line(place(0)),
      line(place(1), { invoicedMinor: 7 }),
      line(place(0), { tenantId: place(0).id.toUpperCase(), month: '2026-10' }),
      line(place(2)),
      line(place(0), { invoicedMinor: 5 }),
      line(place(3)),
    ];
    const spent = [0, 1, null, 2, 0, 3].map((i) => (i === null ? 0 : place(i).spent));
    const res = await ask(given);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((res.data as { lines?: unknown }).lines).toMatchObject(
      given.map((one, i) => answered(one, spent[i] ?? 0)),
    );
    const made = await tasks();
    expect(made.map(({ tenant }) => tenant)).toEqual(places.map(({ id }) => id));
    expect(new Set(made.map(({ request }) => request)).size).toBe(1);
    expect(await logs()).toEqual(ONE_EACH);
    // The platform keeps no reads: only what stands of the tasks.
    const said = await audits();
    expect(said.sort()).toEqual([
      ...Array.from({ length: 4 }, () => 'staff_task.ended'),
      ...Array.from({ length: 4 }, () => 'staff_task.queued'),
    ]);
  });

  it(
    'not done in 8 seconds: task_pending with the first task alone; the repeat gets the whole answer and makes none',
    async () => {
      // This host does the two of `main` and leaves those of `b` to the other.
      await elsewhere();
      t.be(false);
      const given = places.map((one) => line(one));
      const from = performance.now();
      const res = await ask(given);
      expect(performance.now() - from).toBeGreaterThan(7_900);
      const made = await tasks();
      const first = String(made[0]?.id);
      expect(made.map(({ state }) => state)).toEqual(['queued', 'done', 'queued', 'done']);
      expect(res).toMatchObject(conflict('task_pending', [first]));
      await passesEnded();

      t.be(true);
      const again = await ask(given, first);
      expect(again.status).toBe(200);
      expect(again.data).toMatchObject({
        lines: given.map((one, i) => answered(one, place(i).spent)),
      });
      // And once more, as after a lost answer.
      expect((await ask(given, first)).data).toEqual(again.data);
      expect((await tasks()).map(({ id }) => id)).toEqual(made.map(({ id }) => id));
      expect(await logs()).toEqual(ONE_EACH);
    },
    CASE_MS,
  );

  it('a repeat with other lines, of another person, or that names a task that is not the first: not found', async () => {
    const given = [0, 1, 2].map((i) => line(place(i)));
    expect((await ask(given)).status).toBe(200);
    const ids = (await tasks()).map(({ id }) => String(id));
    const [first = '', second = ''] = ids;
    const other = await t.staff();
    t.be(true);
    const swapped = [given[1], given[0], given[2]] as Line[];
    for (const [lines, task, staffId] of [
      [[line(place(0), { invoicedMinor: 1 }), ...given.slice(1)], first, owner],
      [[...given.slice(0, 2), line(place(2), { month: '2026-10' })], first, owner],
      [[...given, line(place(3))], first, owner],
      [[...given, line(place(2), { month: '2026-10' })], first, owner],
      [swapped, first, owner],
      [given, second, owner],
      [given, newId(), owner],
      [given, 'x', owner],
      [given, first, other],
    ] as const) {
      const res = await ask([...lines], task, staffId);
      expect(res, JSON.stringify([lines, task])).toMatchObject(NOT_FOUND);
    }
    expect((await tasks()).map(({ id }) => id)).toEqual(ids);
    expect(await logs(other)).toEqual(NO_ROW);

    // Once one answer is no longer kept there is none at all.
    await t.age(ids[2] as string, 11);
    await t.pass();
    expect(await ask(given, first)).toMatchObject(NOT_FOUND);
    expect(await tasks()).toHaveLength(3);
  });

  it('a repeat that names fewer tenants, or one more that was answered elsewhere: each line by its own question', async () => {
    const given = [0, 1, 2].map((i) => line(place(i)));
    const more = line(place(3));
    expect((await ask(given)).status).toBe(200);
    expect((await ask([more])).status).toBe(200);
    const made = (await tasks()).map(({ id }) => id);
    const first = String(made[0]);
    for (const named of [[0], [0, 2], [0, 1, 2, 3]]) {
      const lines = named.map((i) => [...given, more][i] as Line);
      expect(await ask(lines, first)).toMatchObject({
        status: 200,
        data: { lines: lines.map((one, k) => answered(one, place(named[k] ?? 0).spent)) },
      });
    }
    expect((await tasks()).map(({ id }) => id)).toEqual(made);
  });

  it('a repeat takes the task of its own call before a newer one of the same question', async () => {
    const given = [line(place(1)), line(place(3))];
    expect((await ask(given)).status).toBe(200);
    const [first = ''] = (await tasks()).map(({ id }) => String(id));
    const own = (await ask(given, first)).data;
    // Another call about the second tenant alone, whose task waits.
    const [newer = ''] = await queued([line(place(3))]);
    expect(await ask(given, first)).toMatchObject({ status: 200, data: own });
    await passesEnded();
    // It was not waited for, so no pass began.
    expect(await t.row(newer)).toMatchObject({ state: 'queued' });

    // A call that joined that task finds it again, though another request made it.
    await t.clear();
    t.be(true);
    const [joined = ''] = await queued([line(place(3))]);
    expect((await ask(given)).status).toBe(200);
    const made = await tasks();
    expect(made).toHaveLength(2);
    const mine = String(made.find(({ id }) => id !== joined)?.id);
    expect(await ask(given, mine)).toMatchObject({ status: 200, data: own });
    expect(await tasks()).toHaveLength(2);
  });

  it('two calls at once, the second with its tenants the other way round: one task for each tenant, both answered', async () => {
    const all = gate();
    setStaffTenantAccessForTests({ write: () => all.passed });
    const from = seams.queued;
    const given = places.map((one) => line(one));
    const turned = [...given].reverse();
    const both = Promise.all([ask(given), ask(given), ask(turned)]);
    try {
      await vi.waitFor(() => expect(seams.queued - from).toBe(3), { timeout: 7_000 });
    } finally {
      all.open();
    }
    const [one, two, three] = await both;
    const expected = given.map((of, i) => answered(of, place(i).spent));
    expect(one).toMatchObject({ status: 200, data: { lines: expected } });
    expect(two).toMatchObject({ status: 200, data: { lines: expected } });
    expect(three).toMatchObject({ status: 200, data: { lines: [...expected].reverse() } });
    expect(await tasks()).toHaveLength(4);
    expect(await logs()).toEqual(ONE_EACH);
  });

  it('calls over many tenants at once, in opposite orders, never wait for each other in a ring', async () => {
    const input = JSON.stringify({ lines: [] });
    for (let i = 0; i < 5; i += 1) {
      const of = Array.from({ length: 300 }, () => ({
        ...{ kind: COMPARE, tenantId: newId(), staffId: owner, input },
      }));
      const [one, two] = await Promise.all([
        queueTasks(of, 'req-1'),
        queueTasks([...of].reverse(), 'req-2'),
      ]);
      expect(two).toEqual([...one].reverse());
    }
    expect(await tasks()).toHaveLength(1_500);
  });

  it('one that is overdue is not joined, nor an older one that ended; the attempt that met it leaves nothing', async () => {
    const [ended = ''] = await queued([line(place(2))]);
    await t.pass();
    const [old = ''] = await queued([line(place(2))]);
    await t.age(old, 11);
    expect((await ask(places.map((one) => line(one)))).status).toBe(200);
    const made = await tasks();
    expect(made).toHaveLength(6);
    expect(made[0]).toMatchObject({ id: old, state: 'expired' });
    expect(made[1]).toMatchObject({ id: ended, state: 'done' });
    expect((await audits()).filter((action) => action === 'staff_task.queued')).toHaveLength(6);
  });

  it('a task that ends while an equal call joins it is joined all the same', async () => {
    const [ending = ''] = await queued([line(place(1))]);
    // It ends between the insert that met it open and the look for the open ones. What an attempt does
    // is undone with it, so each further attempt would meet the same.
    await t.sql(
      `create function platform.test_ends() returns trigger language plpgsql as
       $f$ begin
         update platform.staff_tenant_tasks set state = 'done', result = '{}', finished_at = now()
          where id = '${ending}';
         return null;
       end $f$`,
    );
    await t.sql(
      `create trigger test_ends after insert on platform.staff_tenant_tasks
       for each statement execute function platform.test_ends()`,
    );
    let ids: string[];
    try {
      ids = await queued(places.map((one) => line(one)));
    } finally {
      await t.sql('drop trigger test_ends on platform.staff_tenant_tasks');
      await t.sql('drop function platform.test_ends()');
    }
    expect(ids[1]).toBe(ending);
    expect(await t.row(ending)).toMatchObject({ state: 'done' });
    expect((await tasks()).map(({ id }) => id).sort()).toEqual([...ids].sort());
    expect(await audits()).toEqual(Array.from({ length: 4 }, () => 'staff_task.queued'));
  });

  it('a deletion of the last tenant runs: refused, and nothing for anybody', async () => {
    const id = newId();
    await t.sql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
      [id, place(3).id],
    );
    try {
      expect(await ask(places.map((one) => line(one)))).toMatchObject(conflict('deletion_running'));
    } finally {
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
    }
    await nothing();
  });

  it('no host reaches the database of the last tenant: refused, and nothing for anybody', async () => {
    t.be(false);
    const last = places.filter(({ database }) => database === 'b').slice(0, 1);
    const given = [...places.filter(({ database }) => database === 'main'), ...last];
    expect(await ask(given.map((one) => line(one)))).toMatchObject(conflict('background_off'));
    await nothing();
  });

  it('the tasks of a call that could not all be made leave none', async () => {
    await t.sql(
      `create function platform.test_refuses() returns trigger language plpgsql as
       $f$ begin raise exception 'refused (test)'; end $f$`,
    );
    await t.sql(
      `create trigger test_refuses before insert on platform.staff_audit for each row
       when (new.detail ->> 'tenantId' = '${place(3).id}') execute function platform.test_refuses()`,
    );
    try {
      expect((await ask(places.map((one) => line(one)))).status).toBe(500);
    } finally {
      await t.sql('drop trigger test_refuses on platform.staff_audit');
      await t.sql('drop function platform.test_refuses()');
    }
    await nothing();
  });

  it('one task failed and one expired: the error of the first such line, and no line', async () => {
    const [fine, failing, late] = [0, 1, 2].map((i) => line(place(i))) as [Line, Line, Line];
    for (const [given, reason] of [
      [[fine, failing, late], 'by_the_test'],
      [[fine, late, failing], 'task_expired'],
      [[failing, late, fine], 'by_the_test'],
    ] as const) {
      await t.clear();
      t.be(true);
      setStaffTenantAccessForTests({
        write: (entry: StaffTenantAccessEntry) => {
          if (entry.tenantId === failing.tenantId) {
            throw contractError('CONFLICT', { reason: 'by_the_test' });
          }
        },
      });
      const ids = await queued([...given]);
      await t.age(String(ids[given.indexOf(late)]), 11);
      await t.pass();
      const ends = (await tasks()).map(({ state }) => state).sort();
      expect(ends).toEqual(['done', 'expired', 'failed']);
      const res = await ask([...given], ids[0]);
      expect(res).toMatchObject(conflict(reason));
      expect(res.data).not.toHaveProperty('lines');
    }
  });
});

describe('runStaffTasksOf', () => {
  const context = (requestId: string, staffTask?: string) =>
    ({ requestId, staff: { staffId: owner }, ...(staffTask ? { staffTask } : {}) }) as AdminContext;
  const asksOf = (...of: number[]): StaffTaskAsk[] =>
    of.map((i) => ({ tenantId: place(i).id, input: { tenantId: place(i).id } }));

  it('of a kind that writes: how each ended, in the order asked, with what it says for the audit row', async () => {
    const asks = asksOf(0, 1, 2, 3);
    act.write = async ({ tenantId }) => {
      if (tenantId === place(1).id) throw contractError('CONFLICT', { reason: 'by_the_test' });
      return { output: { tenantId }, audit: { detail: { of: tenantId } } };
    };
    const ids = await queueTasks(
      asks.map(({ tenantId, input }) => ({
        ...{ kind: 'test.write', tenantId, staffId: owner, input: JSON.stringify(input) },
      })),
      'req-writes',
    );
    // The runner of the third died, and nobody came for the last.
    await t.sql(
      `update platform.staff_tenant_tasks
          set state = 'running', lease_owner = id, lease_until = now() - interval '1 second'
        where id = $1::uuid`,
      [ids[2]],
    );
    await t.age(ids[3] as string, 11);
    await t.pass();
    expect(runs).toHaveLength(2);
    const ends = await runStaffTasksOf(context('req-other', ids[0]), 'test.write', asks);
    const failed = (reason: string) => ({
      ok: false,
      error: { code: 'CONFLICT', data: { reason } },
    });
    const { id } = place(0);
    expect(ends).toMatchObject([
      { ok: true, output: { tenantId: id }, audit: { detail: { of: id } } },
      failed('by_the_test'),
      failed('task_interrupted'),
      failed('task_expired'),
    ]);
    expect(runs).toHaveLength(2);

    // 10 minutes later the reason of the second is gone: no entry says what nobody knows any more.
    await t.age(ids[1] as string, 11);
    await t.pass();
    await expect(
      runStaffTasksOf(context('req-other', ids[0]), 'test.write', asks),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('of a kind whose requests are never one task: each has its own, and a repeat asks as the request it names', async () => {
    const asks = asksOf(0, 1);
    const said = async (requestId: string, task?: string) =>
      (await runStaffTasksOf(context(requestId, task), 'test.press', asks)).map((end) =>
        end.ok ? end.output : end.error,
      );
    expect(await said('req-1')).toEqual([{ request: 'req-1' }, { request: 'req-1' }]);
    expect(await said('req-2')).toEqual([{ request: 'req-2' }, { request: 'req-2' }]);
    const made = await tasks();
    expect(made.map(({ request }) => request)).toEqual(['req-1', 'req-1', 'req-2', 'req-2']);
    for (const requestId of ['req-3', 'req-2']) {
      expect(await said(requestId, String(made[0]?.id))).toEqual([
        { request: 'req-1' },
        { request: 'req-1' },
      ]);
    }
    expect(await tasks()).toHaveLength(4);
  });

  it('nothing asked makes no task; a tenant asked about twice, or an unknown one, is refused before any', async () => {
    expect(await runStaffTasksOf(context('req-1'), 'test.write', [])).toEqual([]);
    const [one] = asksOf(0) as [StaffTaskAsk];
    const twice = [one, { ...one, tenantId: one.tenantId.toUpperCase() }];
    await expect(runStaffTasksOf(context('req-1'), 'test.write', twice)).rejects.toThrow(TypeError);
    const unknown = { tenantId: newId(), input: {} };
    await expect(
      runStaffTasksOf(context('req-1'), 'test.write', [one, unknown]),
    ).rejects.toMatchObject({ name: 'TenantNotFoundError' });
    await nothing();
  });
});
