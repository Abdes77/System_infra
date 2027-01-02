// The lasting signal (T12HS04b): the alerts about a tenant database that still leaves `erp_admin` its
// rights, the alert about one that no host reaches, a database that sleeps, one that hangs, and what
// the cron route and the health route say meanwhile.
//
// Two scratch databases (`packages/db/test/ops-role/world.ts`), `main` in state A and `b` in the state a
// case needs; every connection of the process is recorded. The age of evidence is set by the owner of
// the platform, whom no process of the product is.
import { createServer, type Socket } from 'node:net';
import { writeSleepNote } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetAsked, pools } from '../../../db/test/ops-role/pools.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { alertText } from '../../src/fleet/text.ts';
import { REACH_RULES } from '../../src/ops/alert-rules.ts';
import { evidenceFresh, forgetLooks, lookAtDatabases, reachCounts } from '../../src/ops/look.ts';
import { ADMIN_TEST_HOST, adminTestApp } from '../../src/testing.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { type Looks, looksOf, MINUTE, newProcess } from './looks.ts';

vi.mock('postgres', async (original) =>
  (await import('../../../db/test/ops-role/pools.ts')).recorded(await original()),
);

const HOUR = 60;
const SECRET = 'reach-cron-secret';
const PLANTED = 'planted-Qr27';
let world: World;
let t: Looks;

beforeAll(async () => {
  world = await makeWorld('A');
  t = looksOf(world);
}, WORLD_MS);

beforeEach(async () => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  await t.clear();
});

afterAll(async () => {
  vi.restoreAllMocks();
  await world?.drop();
}, WORLD_MS);

const cron = (app: ReturnType<typeof adminTestApp>) =>
  app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
      method: 'POST',
      headers: { 'x-cron-secret': SECRET },
    }),
  );

it('the words of the three name what the rule gives them, and never claim that nobody uses erp_admin', () => {
  for (const rule of REACH_RULES) {
    const params = Object.fromEntries(Object.keys(rule.params).map((name) => [name, `<${name}>`]));
    const { title, body } = alertText(rule.code, params);
    for (const value of Object.values(params)) expect(`${title} ${body}`).toContain(value);
    expect(`${title} ${body}`).not.toContain('{{');
  }
  expect(alertText('staff_rights_held_late').body).toContain(
    'A host on an older build reports nothing',
  );
});

describe('the rights that erp_admin still has', () => {
  it('keep the first alert open whatever the reach, the second opens after 48 hours, state B closes both', async () => {
    await world.bInState('A');
    expect((await t.pass(true, 'worker-1')).b).toMatchObject({ role: 'ops', state: 'A' });
    await t.evaluate();
    const held = (role: string, reason: string) => ({
      staff_rights_held: { severity: 'warning', params: { databaseId: 'b', role, reason } },
    });
    expect(await t.open()).toEqual(held('erp_ops', 'none'));

    // A host without addresses says so in the same alert.
    await t.pass(false, 'cron');
    await t.evaluate();
    expect(await t.open()).toEqual(held('erp_admin', 'no_credential'));
    expect(await t.opened('staff_rights_held')).toBe(1);

    // 47 hours; 48 hours, but `erp_admin` was seen in between; the work of `erp_ops` is long ago.
    const late = async (ops: [number, number], admin: [number, number]) => {
      await t.age('erp_ops', ...ops);
      await t.age('erp_admin', ...admin);
      await t.evaluate();
      return 'staff_rights_held_late' in (await t.open());
    };
    expect(await late([47 * HOUR, 0], [90 * HOUR, 49 * HOUR])).toBe(false);
    expect(await late([50 * HOUR, 0], [90 * HOUR, 47 * HOUR])).toBe(false);
    expect(await late([50 * HOUR, 11], [90 * HOUR, 49 * HOUR])).toBe(false);
    expect(await late([50 * HOUR, 0], [90 * HOUR, 49 * HOUR])).toBe(true);
    expect((await t.open()).staff_rights_held_late).toMatchObject({ severity: 'critical' });

    // Nothing but state B closes them: not `erp_admin` seen again, not a host that falls silent.
    expect(await late([50 * HOUR, 11], [90 * HOUR, 0])).toBe(true);
    // A database that does not answer is `unknown`, and that neither opens nor closes.
    world.host(true);
    newProcess();
    for (const role of ['OPS', 'ADMIN'] as const)
      world.lead(role, 'b', 'postgres://x:y@127.0.0.1:1/none');
    const away = await lookAtDatabases({ host: 'worker-1' });
    expect(away.find((l) => l.databaseId === 'b')).toMatchObject({
      role: 'off',
      why: 'no answer',
      state: 'unknown',
    });
    await t.evaluate();
    expect(Object.keys(await t.open())).toEqual(
      expect.arrayContaining(['staff_rights_held', 'staff_rights_held_late']),
    );
    // Nor does a process that looked at nothing.
    newProcess();
    expect(await t.evaluate()).toMatchObject({ opened: 0, resolved: 0, updated: 0 });

    await world.bInState('B');
    await t.pass(true, 'worker-1');
    await t.evaluate();
    expect(await t.open()).toEqual({});
  });

  it('a database that left the list: its alerts are closed, unless another host lists it', async () => {
    await world.bInState('A');
    await t.pass(true, 'worker-1');
    await t.evaluate();
    expect(Object.keys(await t.open())).toEqual(['staff_rights_held']);
    await t.sql(`update platform.databases set state = 'retired' where id = 'b'`);
    try {
      // The environment of the other host still names it; this one has no address of it.
      const looks = await t.pass('main alone', 'cron');
      expect(Object.keys(looks)).toEqual(['main']);
      expect(Object.keys(await t.open())).toEqual(['staff_rights_held']);
      await t.sql(
        `update platform.job_cursors set updated_at = now() - interval '11 minutes'
          where name = 'reach.host.worker-1'`,
      );
      await t.pass('main alone', 'cron');
      expect(await t.open()).toEqual({});
    } finally {
      await t.sql(`update platform.databases set state = 'active' where id = 'b'`);
    }
  });
});

describe('nobody reaches this database', () => {
  it.each(['preparing', 'retired'])(
    'says nothing of a %s one, also while an address of it is in the environment',
    async (state) => {
      await world.bInState('B');
      const evaluate = async () => {
        await t.evaluate();
        return Object.keys(await t.open());
      };
      expect((await t.pass(false, 'cron')).b?.role).toBe('off');
      expect(await evaluate()).toEqual(['database_unreached']);
      await t.sql(`update platform.databases set state = $1 where id = 'b'`, [state]);
      try {
        // The address of `erp_admin` still names it.
        expect(Object.values(process.env).includes(world.address('ADMIN', 'b'))).toBe(true);
        expect(Object.keys(await t.pass(false, 'cron'))).toEqual(['main']);
        expect(await evaluate()).toEqual([]);
      } finally {
        await t.sql(`update platform.databases set state = 'active' where id = 'b'`);
      }
    },
  );

  it('stays closed while one of two hosts does, opens once when that one is gone, closes when it is back', async () => {
    await world.bInState('B');
    const [ready, bare] = [
      () => t.pass(true, 'worker-1'),
      async () => {
        expect((await t.pass(false, 'cron')).b?.role).toBe('off');
      },
    ];
    for (const turn of [ready, bare, ready, bare, bare]) {
      await turn();
      await t.evaluate();
      expect(await t.open()).toEqual({});
    }
    await t.age('erp_ops', 20, 11);
    for (let i = 0; i < 3; i++) {
      await bare();
      await t.evaluate();
      expect(await t.open()).toEqual({
        database_unreached: {
          severity: 'critical',
          params: { databaseId: 'b', reason: 'no_credential' },
        },
      });
    }
    await ready();
    await t.evaluate();
    expect(await t.open()).toEqual({});
    await bare();
    await t.evaluate();
    expect(await t.open()).toEqual({});
    expect(await t.opened('database_unreached')).toBe(1);
  });
});

describe('a database that sleeps', () => {
  const asked = () =>
    pools.filter((p) => p.side === 'tenant' && p.database === world.names.b && p.asked.size > 0);
  const from = Date.now();
  /** The note of a worker of `kind` that put `b` to sleep at `since`, for an hour. */
  const sleep = (kind: 'staff' | 'worker', since = from) =>
    writeSleepNote(
      kind,
      'b',
      {
        worker: 'w',
        since,
        until: since + 60 * MINUTE,
        touchedAt: null,
        reason: 'check',
        idleSince: since,
        openFailures: 0,
      },
      'admin',
    );
  const at = async (minutes: number) => {
    const now = from + minutes * MINUTE;
    const looks = await lookAtDatabases({ host: 'worker-1', now: () => now });
    await t.evaluate(now);
    return looks.find((look) => look.databaseId === 'b');
  };

  beforeAll(async () => {
    await t.sql(`update platform.databases set kind = 'dedicated' where id = 'b'`);
    await t.sql(
      `insert into platform.job_cursors (name, cursor) values ('jobs.sleep', '{"all":"on","off":[]}')`,
    );
  });
  afterAll(async () => {
    await t.sql(`delete from platform.job_cursors where name like 'jobs.%'`);
    await t.sql(`update platform.databases set kind = 'shared' where id = 'b'`);
  });

  it('is not opened by the look; no alert at 30 minutes, the alert at 76; awake, it is looked at again', async () => {
    await world.bInState('B');
    await t.pass(true, 'worker-1', from);
    expect(await t.uses('b')).toEqual(['erp_ops']);
    await sleep('staff');
    await sleep('worker');
    forgetAsked();
    expect(await at(30)).toMatchObject({ asleep: true, role: 'ops', state: 'unknown' });
    expect(await t.open()).toEqual({});
    // What the host found while it was awake is still in its row.
    expect((await t.hosts())['worker-1']?.databases.b).toMatchObject({
      role: 'ops',
      state: 'B',
      asleep: true,
    });
    // Another process of this host begins meanwhile: it knows as much.
    newProcess();
    expect(await at(31)).toMatchObject({ asleep: true, role: 'ops' });
    // Put to sleep again and again without a look between.
    await sleep('staff', from + 45 * MINUTE);
    await sleep('worker', from + 45 * MINUTE);
    await at(74);
    expect(await t.open()).toEqual({});
    await at(76);
    expect(await t.open()).toMatchObject({
      database_unreached: { params: { databaseId: 'b', reason: 'asleep' } },
    });
    expect(asked()).toEqual([]);

    // Its time is over: the next pass looks.
    expect(await at(106)).toMatchObject({ asleep: false, role: 'ops', state: 'B', noted: true });
    expect(asked()).not.toEqual([]);
    // (the clock of the platform is the real one)
    await t.sql(
      `update platform.staff_reach_use set last_at = now() + interval '106 minutes' where database_id = 'b'`,
    );
    await t.evaluate(from + 106 * MINUTE);
    expect(await t.open()).toEqual({});
  });

  it('between its waking and the next look the evidence still counts as that of a sleeping one', async () => {
    await world.bInState('B');
    await t.pass(true, 'worker-1', from);
    await sleep('staff');
    await sleep('worker');
    await lookAtDatabases({ host: 'worker-1', now: () => from + 59.5 * MINUTE });
    await t.evaluate(from + 60.2 * MINUTE);
    expect(await t.open()).toEqual({});
  });

  it.each(['with evidence', 'never looked at'])(
    'woken (%s), a host without addresses that looks first opens nothing; the alert comes when nobody follows',
    async (evidence) => {
      await world.bInState('B');
      for (const kind of ['staff', 'worker'] as const)
        await writeSleepNote(kind, 'b', null, 'admin');
      if (evidence === 'with evidence') await t.pass(true, 'worker-1', from);
      expect(await t.uses('b')).toEqual(evidence === 'with evidence' ? ['erp_ops'] : []);
      await sleep('staff');
      await sleep('worker');
      // From here on the other host alone, which knew the database asleep.
      expect((await t.pass(false, 'cron', from + 59.5 * MINUTE)).b?.asleep).toBe(true);
      expect(await at(60.5)).toMatchObject({ asleep: false, role: 'off', state: 'B' });
      expect(await t.open()).toEqual({});
      expect(await at(70)).toMatchObject({ asleep: false, role: 'off' });
      expect(await t.open()).toMatchObject({
        database_unreached: { params: { databaseId: 'b', reason: 'no_credential' } },
      });
    },
  );

  it('one that no host could look at yet opens nothing, and the log says so once', async () => {
    await sleep('staff');
    await sleep('worker');
    vi.mocked(console.log).mockClear();
    expect((await t.pass(true, 'worker-1', from)).b).toMatchObject({ asleep: true, role: 'off' });
    await at(2);
    const lines = vi.mocked(console.log).mock.calls.map(([line]) => String(line));
    expect(lines.filter((line) => line.includes('"databaseId":"b"'))).toEqual([
      'staff.reach {"databaseId":"b","role":"off","why":"asleep","state":"unknown"}',
    ]);
    await t.evaluate(from);
    expect(await t.open()).toEqual({});
  });

  it('is awake while the other side has it open, and asleep when nobody says so', async () => {
    await world.bInState('B');
    await writeSleepNote('worker', 'b', null, 'admin');
    await sleep('staff');
    // Nothing says that the client side serves it.
    expect((await t.pass(true, 'worker-1', from)).b?.asleep).toBe(true);
    await t.sql(
      `insert into platform.job_cursors (name, cursor) values ('jobs.serves:worker', $1)`,
      [JSON.stringify({ at: new Date(from).toISOString(), worker: 'w', serves: ['main', 'b'] })],
    );
    expect((await t.pass(true, 'worker-1', from)).b).toMatchObject({ asleep: false, role: 'ops' });
    // The client side too: nothing has it open.
    await sleep('worker');
    expect((await t.pass(true, 'worker-1', from)).b?.asleep).toBe(true);
  });

  it('of another region is awake while the client worker of that region has it open', async () => {
    await world.bInState('B');
    await writeSleepNote('worker', 'b', null, 'admin');
    await sleep('staff');
    // The region of a database is fixed: only the owner of the table can change it here.
    const region = async (id: string) => {
      const trigger = 'alter table platform.databases %s trigger databases_region_fixed';
      await t.sql(trigger.replace('%s', 'disable'));
      await t.sql(`update platform.databases set region = $1 where id = 'b'`, [id]);
      await t.sql(trigger.replace('%s', 'enable'));
    };
    const serves = (name: string, ids: string[]) =>
      t.sql(
        `insert into platform.job_cursors (name, cursor) values ($1, $2)
         on conflict (name) do update set cursor = excluded.cursor`,
        [name, JSON.stringify({ at: new Date(from).toISOString(), worker: 'w', serves: ids })],
      );
    await region('na');
    try {
      await serves('jobs.serves:worker', ['main']);
      expect((await t.pass(true, 'worker-1', from)).b?.asleep).toBe(true);
      await serves('jobs.serves:worker.na', ['b']);
      expect((await t.pass(true, 'worker-1', from)).b).toMatchObject({
        asleep: false,
        role: 'ops',
      });
    } finally {
      await region('eu');
    }
  });

  it('the two limits', () => {
    const now = new Date();
    const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
    expect([9, 10].map((m) => evidenceFresh(ago(m), false, now))).toEqual([true, false]);
    expect([74, 75].map((m) => evidenceFresh(ago(m), true, now))).toEqual([true, false]);
    expect(evidenceFresh(null, true, now)).toBe(false);
  });
});

describe('the staff API', () => {
  it('a database that hangs: every tick runs, its look is unknown, health answers at once and names no id', async () => {
    await world.bInState('A');
    stubStores();
    const sockets: Socket[] = [];
    const silent = createServer((socket) => void sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as { port: number };
    try {
      world.host(true);
      newProcess();
      vi.stubEnv('CRON_SECRET', SECRET);
      world.lead('OPS', 'hangs', `postgres://erp_ops:${PLANTED}@127.0.0.1:${port}/none`);
      await t.sql(
        `insert into platform.databases (id, region, kind, host, state)
         select 'hangs', region, 'shared', 'local', 'active' from platform.databases where id = 'b'`,
      );
      // Five looks of this hour at the one that hangs are done, each on its own claim (T12HS04c), which the
      // others do not have, and so is `jobs_failing` of these five minutes: each of the two rules of the
      // queues gives a database 5 s (main's TS6BS14c; `worker_down` takes them in this call). They wait as long as the driver does, 30 s, and a call has 12 s for the fleet:
      // the call that takes one of these claims has no time left for more, and the next goes on.
      const later = new Date(Date.now() + 60 * MINUTE).toISOString();
      for (const [name, cursor] of [
        ['lifecycle.parts:hangs', later.slice(0, 13)],
        ['fleet.isolation:hangs', JSON.stringify({ slot: later.slice(0, 13) })],
        ['fleet.rule.partitions_short:hangs', JSON.stringify({ slot: later })],
        ['fleet.rule.default_rows:hangs', JSON.stringify({ slot: later })],
        ['lifecycle.hourly.archiveRuns:hangs', JSON.stringify({ slot: later.slice(0, 13) })],
        ['fleet.rule.jobs_failing', JSON.stringify({ slot: later })],
      ]) {
        await t.sql('insert into platform.job_cursors (name, cursor) values ($1, $2)', [
          name,
          cursor,
        ]);
      }
      const app = adminTestApp({ session: null });
      const health = async () => {
        const began = Date.now();
        const res = await app.get('/api/health');
        const text = await res.text();
        expect(text).not.toMatch(/hangs|main/);
        expect(text).not.toContain(PLANTED);
        return { status: res.status, body: JSON.parse(text), quick: Date.now() - began < 2_000 };
      };
      const answers = (staffReach: object) => ({
        status: 200,
        body: { ok: true, staffReach },
        quick: true,
      });
      expect((await health()).body.staffReach).toMatchObject({ A: 0, B: 0 });
      const began = Date.now();
      const running = cron(app);
      const during = await health();
      expect(during).toMatchObject({ status: 200, quick: true });
      const res = await running;
      const said = await res.text();
      expect(res.status).toBe(200);
      for (const secret of [PLANTED, 'postgres://', '127.0.0.1'])
        expect(said).not.toContain(secret);
      const body = JSON.parse(said) as Record<string, Record<string, unknown> | null>;
      expect(body.reach).toEqual({
        main: { role: 'ops', state: 'A' },
        b: { role: 'ops', state: 'A' },
        hangs: { role: 'off', state: 'unknown' },
      });
      const parts = body.fleet?.parts as Record<string, { detail?: { stopped?: string } }>;
      // Nine since main's parts `automations` (TSI1) and `sites` (TWS12).
      expect(Object.keys(parts)).toHaveLength(9);
      expect(body.fleet?.errors).toEqual([]);
      expect(parts.rules?.detail?.stopped).toBeUndefined();
      expect(body.rollouts).toMatchObject({ errors: [] });
      expect(body.lifecycle).toMatchObject({ stoppedEarly: false, errors: {} });
      expect(body.drain).toMatchObject({ failed: 0 });
      expect(Date.now() - began).toBeLessThan(15_000);
      expect(await health()).toEqual(answers({ A: 2, B: 0, unknown: 1 }));
      // The rules ran in the same call, after the looks had begun.
      expect(Object.keys(await t.open())).toEqual(['staff_rights_held']);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
      forgetLooks();
    }
  }, 60_000);

  it('the looks begin before the ticks and are awaited after them; one that fails fails no request', async () => {
    world.host(true);
    newProcess();
    vi.stubEnv('CRON_SECRET', SECRET);
    const order: string[] = [];
    const app = adminTestApp({
      session: null,
      fleetTick: async () => {
        order.push('fleet');
        return { parts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };
      },
      rolloutTick: false,
      capacityTick: false,
      lifecycleTick: async () => {
        order.push('lifecycle');
        throw new Error('ends here');
      },
      reachLook: async () => {
        order.push('looks begin');
        await new Promise((resolve) => setTimeout(resolve, 300));
        order.push('looks end');
        throw new Error('a look never fails a request');
      },
    });
    const res = await cron(app);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { reach: unknown }).reach).toEqual({});
    expect(order[0]).toBe('looks begin');
    expect(order).toEqual(expect.arrayContaining(['fleet', 'lifecycle', 'looks end']));
  });

  it('with no time left after the ticks the answer does not wait: a look under way is unknown', async () => {
    await world.bInState('A');
    const sockets: Socket[] = [];
    const silent = createServer((socket) => void sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as { port: number };
    try {
      world.host(true);
      newProcess();
      vi.stubEnv('CRON_SECRET', SECRET);
      world.lead('OPS', 'hangs', `postgres://erp_ops:x@127.0.0.1:${port}/none`);
      let left = 0;
      const app = adminTestApp({
        session: null,
        fleetTick: false,
        rolloutTick: false,
        capacityTick: false,
        lifecycleTick: async () => {
          await vi.waitFor(() => expect(reachCounts()).toMatchObject({ A: 2 }), 4_000);
          left = performance.now();
          const real = Date.now;
          vi.spyOn(Date, 'now').mockImplementation(() => real() + 10 * MINUTE);
          throw new Error('ends here');
        },
      });
      const res = await cron(app);
      // The look that hangs would be given up only 5 s after it began.
      expect(performance.now() - left).toBeLessThan(1_000);
      expect(((await res.json()) as { reach: unknown }).reach).toEqual({
        main: { role: 'ops', state: 'A' },
        b: { role: 'ops', state: 'A' },
        hangs: { role: 'off', state: 'unknown' },
      });
    } finally {
      vi.mocked(Date.now).mockRestore?.();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => silent.close(resolve));
      forgetLooks();
    }
  }, 30_000);
});
