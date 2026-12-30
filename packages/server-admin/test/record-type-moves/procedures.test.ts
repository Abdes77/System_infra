// The seven `recordTypeMoves` procedures through the staff API (TS10SS05; docs/design/part-33.md
// 4.2, Q33.20 to Q33.24): permission, refusals, and each change with its one audit row. `authDb` is
// pointed at a platform database of this file's own (scratch-moves.ts), so the audit rows land
// there too and the settings row of the shared `erp_test` is never written. `getTenantDb` throws
// and counts: no procedure may reach a tenant database.
import { createServer } from 'node:net';
import type { RecordTypeMoveItem } from '@erp/api-contract-admin';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FencingRelay,
  fencingRelay,
} from '../../../server/test/request-path/fencing-relay.ts';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import { type AdminTestOptions, adminTestApp } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from '../staff-roles/scratch.ts';
import {
  createMoveScratch,
  type MoveKey,
  type MoveScratch,
  manyMoves,
  type PlantedMove,
  reportOn,
} from './scratch-moves.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({
  /** The connection variables `authDb` uses when the caller names none. */
  env: undefined as Record<string, string> | undefined,
  tenantCalls: 0,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...[role, env]: Parameters<typeof real.authDb>) => {
      if (!env && !db.env) throw new Error('the scratch platform is not there yet');
      return real.authDb(role, env ?? db.env);
    },
    getTenantDb: () => {
      db.tenantCalls += 1;
      throw new Error('a recordTypeMoves procedure asked for a tenant database');
    },
  };
});

type Row = Record<string, unknown>;
type Request = 'prepare' | 'confirm' | 'cancel' | 'retry';

const OLD = '2026-01-02T00:00:00.123456Z';
const REQUESTS: Request[] = ['prepare', 'confirm', 'cancel', 'retry'];
/** For every request a state that allows it, and one that does not. */
const GOOD = {
  prepare: 'cancelled',
  confirm: 'ready',
  cancel: 'copying',
  retry: 'failed',
} as const;
const WRONG = { prepare: 'copying', confirm: 'copying', cancel: 'moved', retry: 'ready' } as const;
const SETTINGS = { autoSwitch: true, quietFrom: 22, quietTo: 4, maxTablesPerDatabase: 350 };
/** Waits for a lock, on a busy machine. */
const LOCK_TEST_MS = 60_000;

let moves: MoveScratch;
let tenant = '';
const relays: FencingRelay[] = [];

beforeAll(async () => {
  moves = await createMoveScratch('moveproc');
  tenant = moves.tenantIds[0] as string;
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  for (const relay of relays) await relay.stop();
  moves?.scratch.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  db.env = moves.scratch.env;
  clearStaffRoleCache();
  await moves.clear();
});
afterEach(() => {
  db.env = moves.scratch.env;
});

/** A staff member of their own, the app they call and their audit rows. */
function member(roleKey = 'owner', options: Partial<AdminTestOptions> = {}) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    // The errors these tests provoke stay out of the output.
    reportError: () => {},
    ...options,
  });
  return {
    staffId,
    call: (name: string, input?: unknown) => app.call(`recordTypeMoves.${name}`, input),
    /** The raw answer, with its headers. */
    fetch: (name: string, input: unknown) =>
      app.fetch(
        new Request(`https://admin.erp.test/api/rpc/recordTypeMoves/${name}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ json: input }),
        }),
      ),
    audit: () =>
      moves.sql<{ action: string; target: string; detail: { input: Row } }>(
        `select action, target, detail from platform.staff_audit
          where staff_id = $1::uuid order by at, id`,
        [staffId],
      ),
  };
}

async function moveIn(state: PlantedMove['state'] | null, tenantId = tenant): Promise<MoveKey> {
  const key = { tenantId, typeId: newId() };
  if (state) await moves.plant([{ ...key, state, updatedAt: OLD }]);
  return key;
}

const settingsRow = async () =>
  (await moves.sql('select to_jsonb(s) as row from platform.record_type_move_settings s'))[0]
    ?.row as Row;

const issues = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});

/** The variables of the scratch platform with every address at a port nobody listens on. */
async function closedPort(): Promise<Record<string, string>> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return Object.fromEntries(
    Object.entries(moves.scratch.env).map(([name, value]) => {
      const url = new URL(value);
      url.hostname = '127.0.0.1';
      url.port = String(port);
      return [name, url.toString()];
    }),
  );
}

describe('the reads', () => {
  it('list: filters, the default of 50, paging to the end', async () => {
    const planted = manyMoves(130, moves.tenantIds, ['ready', 'copying', 'moved']);
    await moves.plant(planted);
    const owner = member();
    const read = async (input?: unknown) => {
      const res = await owner.call('list', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as { items: RecordTypeMoveItem[]; next: string | null };
    };
    const first = await read({});
    expect(first.items).toHaveLength(50);
    expect(first.next).toEqual(expect.any(String));
    for (const filter of [
      {},
      { states: ['ready'] },
      { states: ['copying', 'moved'] },
      { tenantId: tenant },
      { states: ['ready'], tenantId: tenant.toUpperCase() },
    ] as { states?: string[]; tenantId?: string }[]) {
      const expected = planted.filter(
        (m) =>
          (!filter.states || filter.states.includes(m.state)) &&
          (!filter.tenantId || filter.tenantId.toLowerCase() === m.tenantId),
      );
      expect(expected.length).toBeGreaterThan(0);
      for (const limit of [undefined, 3, 200]) {
        const found: RecordTypeMoveItem[] = [];
        let cursor: string | undefined;
        do {
          const page = await read({ ...filter, limit, cursor });
          expect(page.items.length).toBeLessThanOrEqual(limit ?? 50);
          found.push(...page.items);
          cursor = page.next ?? undefined;
        } while (cursor !== undefined && found.length <= expected.length);
        expect(found.map((item) => item.typeId).sort()).toEqual(
          expected.map((m) => m.typeId).sort(),
        );
        const times = found.map((item) => item.updatedAt);
        expect(times).toEqual([...times].sort().reverse());
      }
    }
    expect(await owner.audit()).toEqual([]);
  });

  it('list: refuses a bad limit, state, id and cursor', async () => {
    const owner = member('owner', { rolePermissions: () => ['recordTypeMoves.read'] });
    // Every refusal comes before any query: no database is there to ask.
    db.env = await closedPort();
    for (const input of [
      { limit: 0 },
      { limit: 201 },
      { limit: 1.5 },
      { states: [] },
      { states: ['done'] },
    ]) {
      expect((await owner.call('list', input)).status, JSON.stringify(input)).toBe(400);
    }
    for (const tenantId of ['x', `${tenant}\n`, `${tenant}0`, '\u0000']) {
      expect(await owner.call('list', { tenantId })).toMatchObject(
        issues('tenantId', 'invalid_id'),
      );
    }
    const wrongTime = Buffer.from(
      JSON.stringify({ u: '2026-02-30T00:00:00.000000Z', t: tenant, y: newId() }),
    ).toString('base64url');
    for (const cursor of ['x', 'not base64url!', wrongTime]) {
      expect(await owner.call('list', { cursor })).toMatchObject(
        issues('cursor', 'invalid_cursor'),
      );
    }
    expect((await owner.call('list', { tenantId: 'x', cursor: 'x' })).data).toMatchObject({
      data: {
        issues: [
          { path: 'tenantId', code: 'invalid_id' },
          { path: 'cursor', code: 'invalid_cursor' },
        ],
      },
    });
  });
});

describe('the changes', () => {
  it('settingsSet writes the row, the staff id and one audit row', async () => {
    const owner = member();
    const set = await owner.call('settingsSet', SETTINGS);
    expect(set).toEqual({
      status: 200,
      data: { ...SETTINGS, updatedAt: expect.any(String), updatedBy: owner.staffId },
    });
    expect(await owner.call('settings')).toEqual(set);
    expect(await settingsRow()).toMatchObject({
      auto_switch: true,
      quiet_from: 22,
      quiet_to: 4,
      max_tables_per_database: 350,
      updated_by: owner.staffId,
    });
    expect(await owner.audit()).toMatchObject([
      {
        action: 'recordTypeMoves.settingsSet',
        target: 'record_type_move_settings',
        detail: { input: SETTINGS },
      },
    ]);
    // Refused by the schema: nothing changes and nothing is logged.
    const before = await settingsRow();
    for (const wrong of [{ quietFrom: 24 }, { quietTo: -1 }, { maxTablesPerDatabase: 0 }]) {
      expect((await owner.call('settingsSet', { ...SETTINGS, ...wrong })).status).toBe(400);
    }
    expect(await settingsRow()).toEqual(before);
    expect(await owner.audit()).toHaveLength(1);
  });

  it('each request answers the item and leaves one audit row', async () => {
    for (const request of REQUESTS) {
      const states = request === 'prepare' ? [GOOD.prepare, null] : [GOOD[request]];
      for (const state of states) {
        const name = `${request} in ${state ?? 'no row'}`;
        const owner = member();
        const key = await moveIn(state);
        const res = await owner.call(request, key);
        expect(res, name).toMatchObject({
          status: 200,
          data: { ...key, tenantName: moves.tenants.get(tenant) },
        });
        const { data: listed } = await owner.call('list', { tenantId: tenant });
        expect((listed as { items: RecordTypeMoveItem[] }).items, name).toContainEqual(res.data);
        const audit = await owner.audit();
        expect(audit, name).toHaveLength(1);
        expect(audit[0], name).toMatchObject({
          action: `recordTypeMoves.${request}`,
          target: `tenant:${tenant}`,
          detail: { input: { typeId: key.typeId } },
        });
        const by = {
          prepare: 'requested_by',
          confirm: 'confirmed_by',
          cancel: 'cancel_requested_by',
          retry: 'retry_requested_by',
        }[request];
        expect(await moves.rowOf(key), name).toMatchObject({ [by]: owner.staffId });
      }
    }
  });

  it('a refused request answers invalid_state and leaves no audit row', async () => {
    const owner = member();
    for (const request of REQUESTS) {
      const states = request === 'prepare' ? [WRONG.prepare] : [WRONG[request], null];
      for (const state of states) {
        const name = `${request} in ${state ?? 'no row'}`;
        const key = await moveIn(state);
        const before = await moves.rowOf(key);
        const res = await owner.call(request, key);
        expect(res.status, name).toBe(422);
        expect((res.data as { data: unknown }).data, name).toEqual({
          issues: [{ path: 'state', code: 'invalid_state' }],
        });
        expect(await moves.rowOf(key), name).toEqual(before);
      }
      // A malformed id is refused before the state is looked at.
      for (const path of ['tenantId', 'typeId'] as const) {
        const input = { tenantId: tenant, typeId: newId(), [path]: 'x' };
        expect(await owner.call(request, input), request).toMatchObject(issues(path, 'invalid_id'));
      }
    }
    expect(await owner.audit()).toEqual([]);
  });

  it('two confirms, prepares and cancels at once leave as many audit rows as successes', async () => {
    for (const [request, expected] of [
      ['confirm', [200, 200]],
      ['cancel', [200, 200]],
      ['prepare', [200, 422]],
    ] as const) {
      const [a, b] = [member(), member()];
      const key = await moveIn(GOOD[request]);
      const answers = await Promise.all([a.call(request, key), b.call(request, key)]);
      expect(answers.map((r) => r.status).sort(), request).toEqual(expected);
      for (const [i, who] of [a, b].entries()) {
        expect(await who.audit(), request).toHaveLength(answers[i]?.status === 200 ? 1 : 0);
      }
    }
    // One after the other: the time and the id of the last one stay.
    const [first, last] = [member(), member()];
    const key = await moveIn('ready');
    expect((await first.call('confirm', key)).status).toBe(200);
    const answer = await last.call('confirm', key);
    expect(await moves.rowOf(key)).toMatchObject({ confirmed_by: last.staffId });
    const { data } = await last.call('list', { tenantId: tenant, states: ['ready'] });
    expect((data as { items: unknown[] }).items).toContainEqual(answer.data);
  });

  it('a failing audit write takes the change back', async () => {
    let failed = 0;
    const owner = member('owner', {
      audit: async () => {
        failed += 1;
        throw new Error('the audit row cannot be written');
      },
    });
    const settings = await settingsRow();
    expect((await owner.call('settingsSet', { ...SETTINGS, quietFrom: 7 })).status).toBe(500);
    expect(await settingsRow()).toEqual(settings);
    for (const request of REQUESTS) {
      const key = await moveIn(GOOD[request]);
      const before = await moves.rowOf(key);
      expect((await owner.call(request, key)).status, request).toBe(500);
      expect(await moves.rowOf(key), request).toEqual(before);
    }
    const fresh = await moveIn(null);
    expect((await owner.call('prepare', fresh)).status).toBe(500);
    expect(await moves.rowOf(fresh)).toBeUndefined();
    expect(failed).toBe(6);
    expect(await owner.audit()).toEqual([]);
  });

  it('prepare for an unknown tenant is NOT_FOUND', async () => {
    const owner = member();
    const notFound = { status: 404, data: { code: 'NOT_FOUND' } };
    const key = { tenantId: newId(), typeId: newId() };
    expect(await owner.call('prepare', key)).toMatchObject(notFound);
    expect(await moves.rowOf(key)).toBeUndefined();
    // And so is each request for a tenant that is closed.
    const closed = moves.tenantIds[19] as string;
    const status = 'update platform.tenants set status = $2 where id = $1::uuid';
    await moves.sql(status, [closed, 'closed']);
    try {
      for (const request of REQUESTS) {
        const planted = await moveIn(GOOD[request], closed);
        const before = await moves.rowOf(planted);
        expect(await owner.call(request, planted), request).toMatchObject(notFound);
        expect(await moves.rowOf(planted), request).toEqual(before);
      }
    } finally {
      await moves.sql(status, [closed, 'active']);
    }
    expect(await owner.audit()).toEqual([]);
  });

  it('no procedure calls getTenantDb', async () => {
    const owner = member();
    const calls: [string, unknown][] = [
      ['list', {}],
      ['settings', undefined],
      ['settingsSet', SETTINGS],
    ];
    for (const request of REQUESTS) calls.push([request, await moveIn(GOOD[request])]);
    db.tenantCalls = 0;
    for (const [name, input] of calls) {
      expect((await owner.call(name, input)).status, name).toBe(200);
    }
    expect(db.tenantCalls).toBe(0);
    // The count would have seen a call.
    expect(() => getTenantDb(tenant)).toThrow(/tenant database/);
    expect(db.tenantCalls).toBe(1);
  });
});

describe('the permissions', () => {
  it('support reads and is refused the five changes with no audit row; no permission, no answer', async () => {
    const settings = await settingsRow();
    const keys = await Promise.all(REQUESTS.map((request) => moveIn(GOOD[request])));
    const rows = () => Promise.all(keys.map((key) => moves.rowOf(key)));
    const before = await rows();
    const changes: [string, unknown][] = [
      ['settingsSet', SETTINGS],
      ...REQUESTS.map((request, i): [string, unknown] => [request, keys[i]]),
    ];
    const reads: [string, unknown][] = [
      ['list', {}],
      ['settings', undefined],
    ];
    // The role as the migrations left it in `staff.roles`.
    const support = member('support');
    for (const [name, input] of reads) {
      expect((await support.call(name, input)).status, name).toBe(200);
    }
    const refused = { status: 403, data: { code: 'FORBIDDEN' } };
    for (const [name, input] of changes) {
      expect(await support.call(name, input), name).toMatchObject(refused);
    }
    const nobody = member('nobody', { rolePermissions: () => ['tenants.read', 'tenants.write'] });
    for (const [name, input] of [...reads, ...changes]) {
      expect(await nobody.call(name, input), name).toMatchObject(refused);
    }
    const signedOut = member('owner', { session: null });
    for (const [name, input] of [...reads, ...changes]) {
      expect((await signedOut.call(name, input)).status, name).toBe(401);
    }
    expect(await rows()).toEqual(before);
    expect(await settingsRow()).toEqual(settings);
    for (const who of [support, nobody, signedOut]) expect(await who.audit()).toEqual([]);
  });
});

describe('held rows, many calls and lost connections', () => {
  it(
    'a row held by an open report ends in an error and list still answers',
    async () => {
      const owner = member();
      const key = await moveIn('ready');
      const before = await moves.rowOf(key);
      await moves.holding(
        'client',
        (conn) => reportOn(conn, tenant, [{ typeId: key.typeId, state: 'ready' }]),
        async (held) => {
          const confirms = Array.from({ length: 5 }, () => owner.call('confirm', key));
          const list = owner.call('list', {});
          for (const res of await Promise.all(confirms)) {
            expect(res).toMatchObject({ status: 500, data: { code: 'INTERNAL_SERVER_ERROR' } });
            expect(JSON.stringify(res.data)).not.toMatch(/lock|record_type/i);
          }
          expect((await list).status).toBe(200);
          expect((await owner.call('list', {})).status).toBe(200);
          await held.end('rollback');
        },
      );
      expect(await moves.rowOf(key)).toEqual(before);
      expect(await owner.audit()).toEqual([]);
      expect((await owner.call('confirm', key)).status).toBe(200);
      expect(await owner.audit()).toHaveLength(1);

      // The settings row the same.
      const settings = await settingsRow();
      const other = member();
      await moves.holding(
        'admin',
        (conn) => conn.query('select 1 from platform.record_type_move_settings for update'),
        async () => expect((await other.call('settingsSet', SETTINGS)).status).toBe(500),
      );
      expect(await settingsRow()).toEqual(settings);
      expect(await other.audit()).toEqual([]);
      expect((await other.call('settingsSet', SETTINGS)).status).toBe(200);
    },
    LOCK_TEST_MS,
  );

  it('eight changes at once are all answered', async () => {
    const owner = member();
    const fresh = Array.from({ length: 8 }, () => ({ tenantId: tenant, typeId: newId() }));
    const prepared = await Promise.all(fresh.map((key) => owner.call('prepare', key)));
    expect(prepared.map((r) => r.status)).toEqual(Array(8).fill(200));
    const ready = await Promise.all(fresh.map(() => moveIn('ready')));
    const confirmed = await Promise.all(ready.map((key) => owner.call('confirm', key)));
    expect(confirmed.map((r) => r.status)).toEqual(Array(8).fill(200));
    const actions = (await owner.audit()).map((row) => row.action).sort();
    expect(actions).toEqual([
      ...Array(8).fill('recordTypeMoves.confirm'),
      ...Array(8).fill('recordTypeMoves.prepare'),
    ]);
  });

  it('empty strings and upper-case ids', async () => {
    const owner = member();
    await moveIn('ready');
    // Never read as "not given", which would answer the first page of every tenant.
    expect(await owner.call('list', { cursor: '' })).toMatchObject(
      issues('cursor', 'invalid_cursor'),
    );
    expect(await owner.call('list', { tenantId: '' })).toMatchObject(
      issues('tenantId', 'invalid_id'),
    );
    for (const request of REQUESTS) {
      expect(await owner.call(request, { tenantId: '', typeId: newId() }), request).toMatchObject(
        issues('tenantId', 'invalid_id'),
      );
      expect(await owner.call(request, { tenantId: tenant, typeId: '' }), request).toMatchObject(
        issues('typeId', 'invalid_id'),
      );
    }
    await moves.clear();
    const key = { tenantId: tenant, typeId: newId() };
    const upper = { tenantId: tenant.toUpperCase(), typeId: key.typeId.toUpperCase() };
    expect(upper).not.toEqual(key);
    expect(await owner.call('prepare', upper)).toMatchObject({ status: 200, data: key });
    expect(await owner.call('cancel', key)).toMatchObject({ status: 200, data: key });
    expect(await moves.sql('select type_id::text as id from platform.record_type_moves')).toEqual([
      { id: key.typeId },
    ]);
    expect((await owner.audit()).map((row) => row.target)).toEqual([
      `tenant:${tenant}`,
      `tenant:${tenant}`,
    ]);
  });

  it(
    'a lost connection is 500 inside a change and 503 before it',
    async () => {
      // The permissions come from the test, so the handler is what meets the database.
      const owner = member('owner', {
        rolePermissions: () => ['recordTypeMoves.read', 'recordTypeMoves.manage'],
      });
      const key = await moveIn('ready');
      const before = await moves.rowOf(key);
      const settings = await settingsRow();
      /** `authDb` over a relay that ends the connection at the statement `lost` names. */
      const losing = async (lost: string) => {
        const relay = await fencingRelay('admin', (text) => text.includes(lost));
        relays.push(relay);
        const through = Object.entries(relay.env).map(([name, value]) => {
          const url = new URL(value);
          url.pathname = `/${moves.scratch.name}`;
          return [name, url.toString()];
        });
        db.env = { ...moves.scratch.env, ...Object.fromEntries(through) };
        return relay;
      };
      const inside = async (name: string, input: unknown) => {
        const res = await owner.fetch(name, input);
        const text = await res.text();
        expect(res.status, `${name}: ${text}`).toBe(500);
        expect(res.headers.get('retry-after')).toBeNull();
        expect(text).not.toMatch(/postgres|127\.0\.0\.1|fenced|record_type/i);
      };
      const outside = async (name: string, input: unknown) => {
        const res = await owner.fetch(name, input);
        const text = await res.text();
        expect(res.status, `${name}: ${text}`).toBe(503);
        expect(res.headers.get('retry-after')).toBe('60');
        expect(text).not.toMatch(/postgres|127\.0\.0\.1|ECONN|fenced|record_type/i);
      };

      // Lost at the change itself, and at its audit row, when the change is written already.
      for (const lost of ['record_type_move', 'staff_audit']) {
        const relay = await losing(lost);
        await inside('confirm', key);
        await inside('settingsSet', SETTINGS);
        expect(relay.ended(), lost).toBe(2);
      }
      // A read is no change: it may be tried again.
      await losing('record_type_move');
      await outside('list', {});
      await outside('settings', undefined);
      // No connection at all: nothing began.
      db.env = await closedPort();
      await outside('list', {});
      await outside('confirm', key);
      await outside('settingsSet', SETTINGS);

      db.env = moves.scratch.env;
      expect(await moves.rowOf(key)).toEqual(before);
      expect(await settingsRow()).toEqual(settings);
      expect(await owner.audit()).toEqual([]);
      expect((await owner.call('confirm', key)).status).toBe(200);
    },
    LOCK_TEST_MS,
  );
});
