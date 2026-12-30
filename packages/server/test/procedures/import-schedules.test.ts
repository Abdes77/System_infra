// `importSchedules.*` but `preview` through the request path (T09FS07b, docs/design/part-09.md
// 2.43, 4.6): what is stored and queued, who becomes the owner and with whose rights a definition is
// judged, who is refused, the limit, the races with a changed connection and with each other, the
// audit rows, and the runs of the list. Nothing here calls the outside system; the server of
// `../datasources/support.ts` counts to prove it.
import { IMPORT_RUNS_LISTED, type ImportScheduleItem } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { nextRunAt } from '@erp/workflow';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectionPin, readConnection, updateConnection } from '../../src/connectors/index.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { IMPORT_SCHEDULES_FIRE_JOB } from '../../src/import-schedules/arm.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { setClock } from '../../src/workflows/clock.ts';
import { type OutsideServer, startServer, tag } from '../datasources/support.ts';
import { actor, onRows, type SourceWorkspace, sourceWorkspace } from '../datasources/workspace.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Member } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const word = tag();
const NAME_WORD = `planted-name-${word}`;
const PATH_WORD = `planted-path-${word}`;
const POINTER_WORD = `planted-pointer-${word}`;
const CELL_WORD = `planted-cell-${word}`;
const FEATURES = {
  'imports.scheduled': true,
  'records.csv': true,
  'connectors.core': true,
  'connectors.http': true,
  builder: true,
};

const THING = newId();
const F = { code: newId(), secret: newId() };
const R = {
  /** The grant and every right on the type. */
  editor: newId(),
  /** The grant, and a field hidden. */
  partly: newId(),
  /** Every right on the type and no grant. */
  writer: newId(),
};
const yes = { allow: true };
const write = { read: yes, create: yes, update: yes };
const object = (id: string, kind: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const roleObject = (id: string, key: string, grants: Record<string, true>, rule: unknown) =>
  object(id, 'role', key, { name: { en: key }, grants, rules: { [THING]: rule } });
const EDIT = { 'config.edit.workflows': true } as const;
const objects = [
  object(THING, 'record_type', 'x_thing', {
    name: { en: 'Thing' },
    pluralName: { en: 'Things' },
    storage: 'json',
    labelFieldId: F.code,
  }),
  ...Object.entries({ x_code: F.code, x_secret: F.secret }).map(([key, id], i) =>
    object(id, 'field', key, {
      typeId: THING,
      name: { en: key },
      order: i + 1,
      type: 'text',
      indexed: true,
    }),
  ),
  roleObject(R.editor, 'x_editor', EDIT, write),
  roleObject(R.partly, 'x_partly', EDIT, { ...write, fields: { [F.secret]: 'hidden' } }),
  roleObject(R.writer, 'x_writer', {}, write),
];

interface Reply {
  status: number;
  data: {
    code?: string;
    data?: { issues?: { path: string; code: string }[]; reason?: string };
    id?: string;
    version?: number;
    status?: string;
    nextAt?: string | null;
    ok?: boolean;
    items?: ImportScheduleItem[];
  };
  text: string;
}
type Verb = 'list' | 'create' | 'update' | 'pause' | 'resume' | 'remove' | 'runNow';
const CHANGES = ['create', 'update', 'pause', 'resume', 'remove', 'runNow'] as const;

let out: OutsideServer;
let w: SourceWorkspace;
/** A tenant with a connection of its own, for what counts the schedules of a whole tenant. */
let other: SourceWorkspace;
let connectionId: string;
/** Two administrators. */
let anna: Member;
let bert: Member;

const hold = (who: Member, role: string) => setUserRoles(w.ws.db, actor, who.userId, [role]);

const setLimits = (at: SourceWorkspace, limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = $2::jsonb`,
      [at.ws.tenantId, JSON.stringify(limits)],
    ),
  );

/** The engine's clock in these tests. */
const T0 = new Date('2031-05-05T10:00:00.000Z');
let clock = T0;
const pass = (ms: number) => {
  clock = new Date(clock.getTime() + ms);
};
const MINUTE = 60_000;

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace(objects, FEATURES);
  other = await sourceWorkspace(objects, FEATURES);
  // The limit is measured in the other tenant; here every case makes its own schedules.
  await setLimits(w, { 'imports.schedules': 100 });
  anna = w.ws.mover;
  bert = w.ws.members.sales;
  connectionId = await w.connect({ key: `c_${tag()}` });
}, 180_000);
beforeEach(async () => {
  clock = T0;
  setClock(() => clock);
  await hold(anna, R.editor);
  await hold(bert, R.editor);
});
afterEach(() => setClock(null));
afterAll(async () => {
  expect(out.requests).toHaveLength(0);
  await out?.close();
});

/** A new app per call: it reads the roles, the features and the limits as they are now. */
async function call(
  verb: Verb,
  input?: unknown,
  who: { session: { cookie: string } } = anna,
  headers: Record<string, string> = {},
  at: SourceWorkspace = w,
): Promise<Reply> {
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const res = await app.fetch(
    new Request(`https://${at.ws.host}/api/rpc/importSchedules/${verb}`, {
      method: 'POST',
      headers: {
        origin: `https://${at.ws.host}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(input === undefined ? {} : { json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (JSON.parse(text) as { json: Reply['data'] }).json, text };
}

const DAILY = { every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' } as const;
const definition = (over: Record<string, unknown> = {}) => ({
  name: `Nightly ${NAME_WORD}`,
  connectionId,
  operation: 'request',
  input: { method: 'GET', path: `/${PATH_WORD}` },
  rows: { format: 'json', pointer: `/${POINTER_WORD}` },
  mapping: [{ from: '/code', fieldId: F.code }],
  typeId: THING,
  schedule: DAILY,
  ...over,
});
/** A schedule made through the API; its id. */
async function made(over: Record<string, unknown> = {}, who = anna): Promise<string> {
  const id = newId();
  const reply = await call('create', { ...definition(over), id }, who);
  expect(reply.status, reply.text).toBe(200);
  return id;
}

const rowOf = async (id: string, at = w): Promise<Record<string, unknown> | undefined> =>
  (
    await onRows(
      at.ws.tenantId,
      'select * from tenant.import_schedules where tenant_id = $1::uuid and id = $2::uuid',
      [id],
    )
  )[0];
/** The firings of a schedule not done yet, by when they are due. */
const pending = (id: string) =>
  onRows(
    w.ws.tenantId,
    `select o.id::text as id, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = $2 and o.payload->>'scheduleId' = $3
        and o.processed_at is null order by o.available_at`,
    [`job.${IMPORT_SCHEDULES_FIRE_JOB}`, id],
  );
const itemOf = async (id: string, who = anna): Promise<ImportScheduleItem | undefined> =>
  (await call('list', undefined, who)).data.items?.find((i) => i.id === id);

const code = (reply: Reply) => [reply.status, reply.data.code];
const refusedWith = (reply: Reply, issues: unknown, label?: string) => {
  expect(code(reply), `${label} ${reply.text}`).toEqual([422, 'VALIDATION']);
  expect(reply.data.data?.issues, label).toEqual(issues);
};
const conflict = (reply: Reply, reason: string) => {
  expect(code(reply), reply.text).toEqual([409, 'CONFLICT']);
  expect(reply.data.data?.reason).toBe(reason);
};
/** The next daily firing after a time. */
const dailyAfter = (from: Date) => nextRunAt({ kind: 'schedule', ...DAILY }, from).toISOString();

describe('create and list', () => {
  it('F7b-01 a schedule is stored with its owner and its next time, and listed as it was given', async () => {
    const id = newId();
    const given = definition({ matchFieldId: F.code });
    const reply = await call('create', { ...given, id });
    expect(reply.status, reply.text).toBe(200);
    const nextAt = dailyAfter(T0);
    expect(nextAt).toBe('2031-05-06T00:30:00.000Z');
    expect(reply.data).toEqual({ id, version: 1, status: 'active', nextAt });

    expect(await itemOf(id, bert)).toEqual({
      ...given,
      id,
      version: 1,
      status: 'active',
      ownerUserId: anna.userId,
      nextAt,
      lastFiredAt: null,
      lastCode: null,
      runs: [],
    });
    const row = await rowOf(id);
    const connection = await readConnection(w.ws.db, connectionId);
    expect(row?.connection_pin).toBe(connection && connectionPin(connection));
    expect(await pending(id)).toEqual([
      { id: row?.outbox_id, payload: { scheduleId: id, at: nextAt } },
    ]);

    conflict(await call('create', { ...given, id }, bert), 'id_taken');
    expect((await rowOf(id))?.owner_user_id).toBe(anna.userId);
    expect(await pending(id)).toHaveLength(1);
  });

  it('F7b-01 what is no definition is refused by the contract', async () => {
    const wrong: Record<string, unknown>[] = [
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(101) },
      { name: 'a\u0000b' },
      { ownerUserId: bert.userId },
      { status: 'paused' },
      { schedule: { ...DAILY, weekday: 8 } },
      { schedule: { ...DAILY, kind: 'schedule' } },
      { schedule: { ...DAILY, every: 'minute' } },
      { id: newId().toUpperCase() },
    ];
    for (const over of wrong) {
      const reply = await call('create', { id: newId(), ...definition(over) });
      expect(reply.status, JSON.stringify(over)).toBe(400);
    }
  });
});

describe('the judge', () => {
  it('F7b-02 create and update refuse with every issue of the definition and store nothing', async () => {
    const id = await made();
    const cases: [Record<string, unknown>, unknown[]][] = [
      [
        { typeId: newId(), schedule: { ...DAILY, timeZone: 'Mars/Olympus' } },
        [
          { path: 'typeId', code: 'unknown_type' },
          { path: 'schedule', code: 'invalid_schedule' },
        ],
      ],
      [{ connectionId: newId() }, [{ path: 'connectionId', code: 'unknown_connection' }]],
      [{ input: { method: 'DELETE' } }, [{ path: 'operation', code: 'operation_not_allowed' }]],
      [
        { mapping: [{ from: '/code', fieldId: newId() }] },
        [{ path: 'mapping.0.fieldId', code: 'unknown_field' }],
      ],
      ...[
        { every: 'day', minute: 0, timeZone: 'UTC' },
        { every: 'hour', hour: 1, minute: 0, timeZone: 'UTC' },
        { every: 'day', hour: 1, minute: 60, timeZone: 'UTC' },
        { every: 'day', hour: 1, minute: 0.5, timeZone: 'UTC' },
        { every: 'week', hour: 1, minute: 0, timeZone: 'UTC' },
        { every: 'month', monthDay: 31, hour: 1, minute: 0, timeZone: 'UTC' },
      ].map((schedule): [Record<string, unknown>, unknown[]] => [
        { schedule },
        [{ path: 'schedule', code: 'invalid_schedule' }],
      ]),
    ];
    const before = await rowOf(id);
    for (const [over, issues] of cases) {
      const label = JSON.stringify(over);
      const fresh = newId();
      refusedWith(await call('create', { ...definition(over), id: fresh }), issues, label);
      expect(await rowOf(fresh), label).toBeUndefined();
      const changed = { ...definition(over), id, expectedVersion: 1 };
      refusedWith(await call('update', changed), issues, label);
    }
    expect(await rowOf(id)).toEqual(before);
    expect(await pending(id)).toHaveLength(1);
  });

  it('F7b-02 resume judges the stored definition anew, with the rights of now', async () => {
    const id = await made({ mapping: [{ from: '/code', fieldId: F.secret }] });
    expect((await call('pause', { id })).status).toBe(200);
    const paused = await rowOf(id);
    await hold(anna, R.partly);
    const refused = await call('resume', { id, expectedVersion: 2 });
    refusedWith(refused, [{ path: 'mapping.0.fieldId', code: 'unknown_field' }]);
    // A definition a rule of today no longer takes: written past the judge.
    await hold(anna, R.editor);
    const zone = (timeZone: string) =>
      onRows(
        w.ws.tenantId,
        `update tenant.import_schedules set schedule = $3::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [id, JSON.stringify({ ...DAILY, timeZone })],
      );
    await zone('Mars/Olympus');
    refusedWith(await call('resume', { id, expectedVersion: 2 }), [
      { path: 'schedule', code: 'invalid_schedule' },
    ]);
    await zone(DAILY.timeZone);
    expect(await rowOf(id)).toEqual(paused);
    expect(await pending(id)).toEqual([]);
    expect((await call('resume', { id, expectedVersion: 2 })).data.status, 'control').toBe(
      'active',
    );
  });
});

/** An input of each verb for the schedule `id` at version `version`. */
const inputs = (id: string, version = 1): Record<(typeof CHANGES)[number], unknown> => ({
  create: { ...definition(), id: newId() },
  update: { ...definition(), id, expectedVersion: version },
  pause: { id },
  resume: { id, expectedVersion: version },
  remove: { id },
  runNow: { id },
});

describe('who is refused', () => {
  it('F7b-03 no grant, a builder preview, no feature', async () => {
    const id = await made();
    const before = await rowOf(id);
    await hold(bert, R.writer);
    for (const verb of ['list', ...CHANGES] as const) {
      const input = verb === 'list' ? undefined : inputs(id)[verb];
      expect(code(await call(verb, input, bert)), verb).toEqual([403, 'FORBIDDEN']);
    }
    for (const header of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: header };
      expect((await call('list', undefined, anna, headers)).status).toBe(200);
      for (const verb of CHANGES) {
        const reply = await call(verb, inputs(id)[verb], anna, headers);
        expect(code(reply), verb).toEqual([403, 'FORBIDDEN']);
      }
    }
    try {
      await overrideFeatures(w.ws.tenantId, { 'imports.scheduled': false });
      for (const verb of ['list', ...CHANGES] as const) {
        const input = verb === 'list' ? undefined : inputs(id)[verb];
        expect(code(await call(verb, input)), verb).toEqual([404, 'NOT_FOUND']);
      }
    } finally {
      await overrideFeatures(w.ws.tenantId, { 'imports.scheduled': true });
    }
    expect(await rowOf(id)).toEqual(before);
    expect(await pending(id)).toHaveLength(1);
  });

  it('F7b-03 a support session starts nothing in the name of the member it looks at', async () => {
    const id = await made();
    const before = await rowOf(id);
    const session = await signInAs(anna.email, w.ws.host);
    const support = { session };
    expect((await call('list', undefined, support)).status, 'control').toBe(200);
    const token = decodeURIComponent(
      session.cookie.slice(session.cookie.indexOf('=') + 1).split(';')[0] ?? '',
    ).split('.')[0];
    const changed = await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set support_staff_id = $2::uuid, methods = '{support}'
          where token = $1 returning id`,
        [token, newId()],
      ),
    );
    expect(changed).toHaveLength(1);
    for (const verb of ['create', 'update', 'resume', 'runNow'] as const) {
      expect(code(await call(verb, inputs(id)[verb], support)), verb).toEqual([403, 'FORBIDDEN']);
    }
    expect(await rowOf(id)).toEqual(before);
    expect(await pending(id)).toHaveLength(1);
    // It looks, stops and removes: none of them writes as anybody.
    expect((await call('list', undefined, support)).status).toBe(200);
    expect((await call('pause', { id }, support)).data.status).toBe('paused');
    expect((await call('remove', { id }, support)).status).toBe(200);
  });

  it("F7b-03 an unknown id and another tenant's are the same", async () => {
    const theirs = await other.connect({ key: `c_${tag()}` });
    await setUserRoles(other.ws.db, actor, other.ws.mover.userId, [R.editor]);
    const id = newId();
    const reply = await call(
      'create',
      { ...definition({ connectionId: theirs }), id },
      other.ws.mover,
      {},
      other,
    );
    expect(reply.status, reply.text).toBe(200);
    const before = await rowOf(id, other);
    for (const verb of ['update', 'pause', 'resume', 'remove', 'runNow'] as const) {
      const foreign = await call(verb, inputs(id)[verb]);
      expect(code(foreign), verb).toEqual([404, 'NOT_FOUND']);
      expect((await call(verb, inputs(newId())[verb])).data, verb).toEqual(foreign.data);
    }
    expect(await rowOf(id, other)).toEqual(before);
    expect(await itemOf(id)).toBeUndefined();
  });
});

describe('who owns a schedule', () => {
  it('F7b-04 update at the version seen; the caller becomes the owner and answers for all of it', async () => {
    const id = await made({ mapping: [{ from: '/code', fieldId: F.secret }] });
    const before = await rowOf(id);
    const update = (over: Record<string, unknown>, expectedVersion = 1) =>
      call('update', { ...definition(over), id, expectedVersion }, bert);
    conflict(await update({}, 2), 'version');
    conflict(await update({}, 0), 'version');

    // What only Anna may write stays out of Bert's reach, also with a change of the name alone.
    await hold(bert, R.partly);
    const kept = { mapping: [{ from: '/code', fieldId: F.secret }], name: 'Another name' };
    refusedWith(await update(kept), [{ path: 'mapping.0.fieldId', code: 'unknown_field' }]);
    expect(await rowOf(id)).toEqual(before);

    pass(60 * MINUTE);
    const schedule = { every: 'week', weekday: 1, hour: 6, minute: 0, timeZone: 'UTC' } as const;
    const reply = await update({ name: 'Weekly', schedule });
    expect(reply.data).toEqual({
      id,
      version: 2,
      status: 'active',
      nextAt: '2031-05-12T06:00:00.000Z',
    });
    expect(await itemOf(id)).toMatchObject({
      name: 'Weekly',
      schedule,
      ownerUserId: bert.userId,
      mapping: [{ from: '/code', fieldId: F.code }],
      version: 2,
    });
    expect((await pending(id)).map((j) => j.payload)).toEqual([
      { scheduleId: id, at: '2031-05-12T06:00:00.000Z' },
    ]);
    conflict(await call('update', { ...definition(), id, expectedVersion: 1 }), 'version');
  });

  it('F7b-04 an updated schedule that is paused stays paused', async () => {
    const id = await made();
    await call('pause', { id });
    const reply = await call('update', { ...definition({ name: 'n' }), id, expectedVersion: 2 });
    expect(reply.data).toEqual({ id, version: 3, status: 'paused', nextAt: null });
    expect(await pending(id)).toEqual([]);
  });

  it('F7b-04 of two administrators at once one changes the schedule, the other is told', async () => {
    const id = await made();
    const replies = await Promise.all(
      [anna, bert].map((who) =>
        call('update', { ...definition({ name: who.userId }), id, expectedVersion: 1 }, who),
      ),
    );
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const item = await itemOf(id);
    // The definition of the one is never stored with the other as its owner.
    expect(item?.ownerUserId).toBe(item?.name);
    expect(await pending(id)).toHaveLength(1);
  });

  it('F7b-05 pause, resume by another and remove leave no pending job of before', async () => {
    const id = await made();
    const [first] = await pending(id);
    const paused = await call('pause', { id }, bert);
    expect(paused.data).toEqual({ id, version: 2, status: 'paused', nextAt: null });
    expect(await pending(id)).toEqual([]);
    expect(await rowOf(id)).toMatchObject({ next_at: null, outbox_id: null });
    // Again: nothing changes and nobody else owns it.
    expect((await call('pause', { id }, bert)).data).toEqual(paused.data);
    expect(await itemOf(id)).toMatchObject({ version: 2, ownerUserId: anna.userId });

    const pinBefore = (await rowOf(id))?.connection_pin;
    const connection = await readConnection(w.ws.db, connectionId);
    await updateConnection(w.ws.db, actor, {
      id: connectionId,
      expectedVersion: connection?.version as number,
      name: 'Renamed',
    });
    conflict(await call('resume', { id, expectedVersion: 1 }, bert), 'version');
    pass(24 * 60 * MINUTE);
    const resumed = await call('resume', { id, expectedVersion: 2 }, bert);
    const nextAt = dailyAfter(clock);
    expect(resumed.data).toEqual({ id, version: 3, status: 'active', nextAt });
    const row = await rowOf(id);
    const now = await readConnection(w.ws.db, connectionId);
    expect(row?.owner_user_id).toBe(bert.userId);
    expect(row?.connection_pin).toBe(now && connectionPin(now));
    expect(row?.connection_pin).not.toBe(pinBefore);
    const jobs = await pending(id);
    expect(jobs).toEqual([{ id: row?.outbox_id, payload: { scheduleId: id, at: nextAt } }]);
    expect(jobs[0]?.id).not.toBe(first?.id);

    expect((await call('remove', { id })).data).toEqual({ ok: true });
    expect(await rowOf(id)).toBeUndefined();
    expect(await pending(id)).toEqual([]);
    expect(code(await call('remove', { id }))).toEqual([404, 'NOT_FOUND']);
  });
});

describe('a connection changed between the judge and the commit', () => {
  /**
   * Runs `fn` while another transaction holds the connection `id` changed by `sql` and commits only
   * once `fn` waits for it: what `fn` judged is no longer what is there.
   */
  async function whileChanging(id: string, sql: string, fn: () => Promise<Reply>): Promise<Reply> {
    return withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.ws.tenantId]);
      const [backend] = await c.query('select pg_backend_pid() as pid');
      const here = 'where tenant_id = $1::uuid and id = $2::uuid';
      const params = [w.ws.tenantId, id];
      await c.query(`select 1 from tenant.integration_connections ${here} for update`, params);
      await c.query(`${sql} ${here}`, params);
      const reply = fn();
      try {
        await withConn('migrator', 'tenant', async (watch) => {
          const until = Date.now() + 10_000;
          for (;;) {
            const waiting = await watch.query(
              'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
              [Number(backend?.pid)],
            );
            if (waiting.length > 0) return;
            if (Date.now() > until) throw new Error('the change never waited for the connection');
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        });
      } finally {
        await c.query('commit');
      }
      return reply;
    });
  }

  it('F7b-06 CONFLICT, and nothing is stored', async () => {
    const own = await w.connect({ key: `c_${tag()}` });
    const id = await made({ connectionId: own });
    const stopped = await made({ connectionId: own });
    await call('pause', { id: stopped });
    const before = [await rowOf(id), await pending(id), await rowOf(stopped)];
    const change = 'update tenant.integration_connections set version = version + 1';
    const fresh = newId();
    const over = { connectionId: own, name: 'n' };
    const attempts: [string, () => Promise<Reply>][] = [
      ['create', () => call('create', { ...definition(over), id: fresh })],
      ['update', () => call('update', { ...definition(over), id, expectedVersion: 1 }, bert)],
      ['resume', () => call('resume', { id: stopped, expectedVersion: 2 }, bert)],
    ];
    for (const [, attempt] of attempts) {
      conflict(await whileChanging(own, change, attempt), 'connection');
    }
    const gone = 'delete from tenant.integration_connections';
    const last = attempts[1]?.[1] as () => Promise<Reply>;
    conflict(await whileChanging(own, gone, last), 'connection');
    expect(await rowOf(fresh)).toBeUndefined();
    expect(await pending(fresh)).toEqual([]);
    expect([await rowOf(id), await pending(id), await rowOf(stopped)]).toEqual(before);
    expect(await pending(stopped)).toEqual([]);
  });
});

describe('the limits', () => {
  it('F7b-07 ten schedules, paused ones counted; an override; five at once at nine', async () => {
    const who = other.ws.mover;
    await setUserRoles(other.ws.db, actor, who.userId, [R.editor]);
    const theirs = await other.connect({ key: `c_${tag()}` });
    const at = (verb: Verb, input?: unknown) => call(verb, input, who, {}, other);
    const create = (id = newId()) => at('create', { ...definition({ connectionId: theirs }), id });
    const ids = async () => ((await at('list')).data.items ?? []).map((i) => i.id);
    for (const id of await ids()) await at('remove', { id });

    for (let i = 0; i < 9; i += 1) expect((await create()).status).toBe(200);
    const [first] = await ids();
    expect((await at('pause', { id: first })).status).toBe(200);

    const five = await Promise.all(Array.from({ length: 5 }, () => create()));
    expect(five.filter((r) => r.status === 200)).toHaveLength(1);
    for (const reply of five.filter((r) => r.status !== 200)) {
      refusedWith(reply, [{ path: 'id', code: 'limit_reached' }]);
    }
    expect(await ids()).toHaveLength(10);
    refusedWith(await create(), [{ path: 'id', code: 'limit_reached' }]);
    // A create sent twice is told what happened, not that there is no room.
    conflict(await create(first), 'id_taken');

    await setLimits(other, { 'imports.schedules': 11 });
    expect((await create()).status).toBe(200);
    refusedWith(await create(), [{ path: 'id', code: 'limit_reached' }]);
    // A lower limit takes nothing away: what is there can be changed and resumed.
    await setLimits(other, { 'imports.schedules': 2 });
    expect((await at('resume', { id: first, expectedVersion: 2 })).status).toBe(200);
    refusedWith(await create(), [{ path: 'id', code: 'limit_reached' }]);
  }, 60_000);

  it('F7b-08 runNow queues one firing beside the next; six an hour; none of a paused one', async () => {
    const id = await made();
    const [next] = await pending(id);
    const before = await rowOf(id);
    const manual = async () =>
      (await pending(id))
        .map((j) => j.payload as { at: string; manual?: boolean })
        .filter((p) => p.manual);
    expect((await call('runNow', { id }, bert)).data).toEqual({ ok: true });
    expect(await manual()).toEqual([{ scheduleId: id, at: T0.toISOString(), manual: true }]);
    expect((await pending(id)).filter((j) => j.id === next?.id)).toEqual([next]);
    // Whoever asks, it stays the owner's schedule, and an open editor's version stays good.
    expect(await rowOf(id)).toEqual({ ...before, manual_from: T0, manual_count: 1 });

    for (let i = 0; i < 4; i += 1) expect((await call('runNow', { id })).status).toBe(200);
    // One place is left, for one of three at once.
    const three = await Promise.all([anna, bert, anna].map((who) => call('runNow', { id }, who)));
    expect(three.map((r) => r.status).sort()).toEqual([200, 422, 422]);
    const refusal = [{ path: 'id', code: 'rate_limited' }];
    refusedWith(await call('runNow', { id }), refusal);
    pass(60 * MINUTE - 1);
    refusedWith(await call('runNow', { id }), refusal);
    expect(await manual()).toHaveLength(6);
    pass(1);
    expect((await call('runNow', { id })).status).toBe(200);
    expect(await manual()).toHaveLength(7);

    await call('pause', { id });
    refusedWith(await call('runNow', { id }), [{ path: 'id', code: 'paused' }]);
    expect(await manual()).toHaveLength(7);
  });
});

describe('what is written beside it', () => {
  it('F7b-09 one audit row of each verb with ids, version and owner; no definition in it or an event', async () => {
    const id = await made();
    await call('update', { ...definition(), id, expectedVersion: 1 }, bert);
    await call('runNow', { id }, anna);
    await call('pause', { id }, anna);
    await call('resume', { id, expectedVersion: 3 }, anna);
    await call('remove', { id }, bert);
    const rows = await onRows(
      w.ws.tenantId,
      `select a.action, a.actor_user_id::text as by, a.object_kind, a.detail, a::text as whole
         from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_id = $2 order by a.id`,
      [id],
    );
    const detail = (version: number, owner: Member) => ({
      version,
      ownerUserId: owner.userId,
      connectionId,
      typeId: THING,
    });
    expect(rows.map((r) => [r.action, r.by, r.detail])).toEqual([
      ['import_schedule.create', anna.userId, detail(1, anna)],
      ['import_schedule.update', bert.userId, detail(2, bert)],
      ['import_schedule.run_now', anna.userId, detail(2, bert)],
      ['import_schedule.pause', anna.userId, detail(3, bert)],
      ['import_schedule.resume', anna.userId, detail(4, anna)],
      ['import_schedule.remove', bert.userId, detail(4, anna)],
    ]);
    expect(new Set(rows.map((r) => r.object_kind))).toEqual(new Set(['import_schedule']));
    const events = await onRows(
      w.ws.tenantId,
      `select o.topic, o.payload::text as payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.payload->>'scheduleId' = $2`,
      [id],
    );
    expect(events.map((e) => e.topic)).toContain('import_schedule.remove');
    const text = JSON.stringify([rows, events]);
    for (const planted of [NAME_WORD, PATH_WORD, POINTER_WORD, '/code']) {
      expect(text).not.toContain(planted);
    }
  });

  it('F7b-10 the five newest runs of each schedule, without errors, of this tenant alone', async () => {
    const id = await made();
    const quiet = await made();
    const run = async (o: {
      tenantId?: string;
      scheduleId: string | null;
      day: number;
      status?: string;
    }) => {
      const importId = newId();
      const day = `2031-05-${String(o.day).padStart(2, '0')}`;
      await onRows(
        o.tenantId ?? w.ws.tenantId,
        `insert into tenant.imports (tenant_id, id, type_id, mode, status, header, rows, created,
           updated, failed, errors, created_by, created_at, finished_at, schedule_id)
         values ($1::uuid, $2::uuid, $3::uuid, 'create', $4, '["x_code"]', 4, 2, 1, 1, $5::jsonb,
           $6::uuid, $7::timestamptz, $8::timestamptz, $9::uuid)`,
        [
          importId,
          THING,
          o.status ?? 'done',
          JSON.stringify([{ row: 1, code: 'invalid_format', value: CELL_WORD }]),
          anna.userId,
          `${day}T01:00:00Z`,
          o.status === 'running' ? null : `${day}T01:05:00Z`,
          o.scheduleId,
        ],
      );
      return importId;
    };
    const ids: string[] = [];
    // Not in the order of their times.
    for (const day of [3, 1, 7, 2, 6, 4]) ids[day] = await run({ scheduleId: id, day });
    ids[8] = await run({ scheduleId: id, day: 8, status: 'running' });
    await run({ scheduleId: null, day: 9 });
    await run({ scheduleId: newId(), day: 9 });
    // Another tenant's import that names this very schedule.
    const foreign = await run({ tenantId: other.ws.tenantId, scheduleId: id, day: 10 });

    const reply = await call('list', undefined, bert);
    const runs = reply.data.items?.find((i) => i.id === id)?.runs;
    expect(IMPORT_RUNS_LISTED).toBe(5);
    expect(runs?.map((r) => r.importId)).toEqual([8, 7, 6, 4, 3].map((day) => ids[day]));
    expect(runs?.slice(0, 2)).toEqual([
      {
        importId: ids[8],
        status: 'running',
        rows: 4,
        created: 2,
        updated: 1,
        failed: 1,
        createdAt: '2031-05-08T01:00:00.000Z',
        finishedAt: null,
      },
      {
        importId: ids[7],
        status: 'done',
        rows: 4,
        created: 2,
        updated: 1,
        failed: 1,
        createdAt: '2031-05-07T01:00:00.000Z',
        finishedAt: '2031-05-07T01:05:00.000Z',
      },
    ]);
    expect(reply.data.items?.find((i) => i.id === quiet)?.runs).toEqual([]);
    expect(reply.text).not.toContain(CELL_WORD);
    expect(reply.text).not.toContain(foreign);
    expect(reply.text).not.toContain('"errors"');
  });
});
