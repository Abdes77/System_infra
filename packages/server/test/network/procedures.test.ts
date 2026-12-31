// `signin.networkGet` and `signin.networkSet` (Q12.68 to Q12.70; step T12FS05): saving and
// reading the allow-list, every refusal (nothing written), that no save locks the caller out, who
// may save, what stays open while the plan does not hold the feature (J-3), and a form opened on a list that has
// since been replaced.
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { cookieOf, sql } from '../auth/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket } from '../workspace/support.ts';
import {
  callFrom,
  randomNetwork,
  setNetworkPolicy,
  storedNetworkPolicy,
  type TestNetwork,
} from './support.ts';

afterAll(removeSupportStaff);

const KEY = 'signin.network';
const net: TestNetwork = randomNetwork();
const { inside, outside, range } = net;

type Session = Pick<TestSession, 'cookie'>;
interface Saved {
  cidrs: string[];
  version: number;
}

/** A workspace with the key, its members signed in and no list yet. */
async function workspace(): Promise<Workspace> {
  const w = await crmWorkspace();
  await grantTenantFeature(w.tenantId, KEY);
  return w;
}

const adminOf = (w: Workspace): Session => w.members.admin.session;

/** The two procedures on a workspace's host, by default as its admin from inside. */
function on(app: TestApp, w: Workspace) {
  const sent = (session: Session, from: string | null) => ({ session, from });
  return {
    get: (session: Session = adminOf(w), from: string | null = inside) =>
      callFrom(app, w.host, 'signin.networkGet', sent(session, from)),
    set: (
      cidrs: unknown,
      version?: number,
      session: Session = adminOf(w),
      from: string | null = inside,
    ) => callFrom(app, w.host, 'signin.networkSet', sent(session, from), { cidrs, version }),
    /** Any other procedure of a member: what the list lets through. */
    me: (from: string | null, session: Session = adminOf(w)) =>
      callFrom(app, w.host, 'me.get', sent(session, from)),
  };
}

type Api = ReturnType<typeof on>;
type Answered = Awaited<ReturnType<Api['get']>>;

const outputOf = <T>(answer: Answered): T => {
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return answer.data as T;
};

/** The status, code and data of a refusal. */
const refusalOf = (answer: Answered) => ({
  status: answer.status,
  code: answer.code,
  data: (answer.data as { data?: unknown }).data,
});

const invalid = (...issues: [string, string][]) => ({
  status: 422,
  code: 'VALIDATION',
  data: { issues: issues.map(([path, code]) => ({ path, code })) },
});
const conflict = { status: 409, code: 'CONFLICT', data: { reason: 'version' } };

/** Statements on the workspace's own tables, as the migrator inside the tenant. */
async function tenantRows(w: Workspace, text: string) {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    w.tenantId,
  ]);
  const id = String(found?.database_id ?? 'main');
  return withConn('migrator', id === 'main' ? 'tenant' : `tenant:${id}`, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = await c.query(text, [w.tenantId]);
    await c.query('commit');
    return rows;
  });
}

const rowOf = async (w: Workspace) =>
  (
    await tenantRows(
      w,
      `select cidrs, version, updated_by::text from tenant.network_policy
        where tenant_id = $1::uuid`,
    )
  )[0] ?? null;

/** Every audit row and event a save has written, oldest first. */
async function written(w: Workspace) {
  const audit = await tenantRows(
    w,
    `select actor_user_id::text, object_kind, object_id, detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'signin.network_set' order by at, id`,
  );
  const events = await tenantRows(
    w,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'signin.network_changed' order by created_at, id`,
  );
  return { audit, events: events.map((e) => e.payload) };
}

/** A support session of a staff member acting as the workspace's admin. */
async function supportSession(app: TestApp, w: Workspace): Promise<Session> {
  const token = await handoffTicket('support', w.members.admin.userId, w.tenantId);
  const res = await app.as(null, w.host).get(`/api/handoff/redeem?token=${token}`);
  expect(res.status).toBe(302);
  return { cookie: cookieOf(res) };
}

const app = testApp();

describe('signin.networkGet and signin.networkSet', () => {
  it('T12F save 1: set, get, set again with the version, empty', async () => {
    const w = await workspace();
    const api = on(app, w);
    expect(outputOf(await api.get())).toEqual({
      cidrs: [],
      version: 0,
      active: false,
      editable: true,
      address: inside,
    });

    const first = outputOf<Saved>(
      await api.set([` ${range} `, '2001:DB8:0:0::/32', range, '203.0.113.7/32']),
    );
    const list = [range, '2001:db8::/32', '203.0.113.7/32'];
    expect(first.cidrs).toEqual(list);
    expect(Number.isInteger(first.version)).toBe(true);
    expect(first.version).toBeGreaterThanOrEqual(1);
    expect(first.version).toBeLessThanOrEqual(1_000_000_000);
    const admin = w.members.admin.userId;
    expect(await rowOf(w)).toEqual({ cidrs: list, version: first.version, updated_by: admin });
    expect(outputOf(await api.get())).toEqual({
      ...first,
      active: true,
      editable: true,
      address: inside,
    });

    const second = outputOf<Saved>(await api.set([range], first.version));
    expect(second).toEqual({ cidrs: [range], version: first.version + 1 });
    expect(await rowOf(w)).toMatchObject(second);

    const empty = outputOf<Saved>(await api.set([], second.version));
    expect(empty).toEqual({ cidrs: [], version: 0 });
    expect(await rowOf(w)).toBeNull();
    expect(outputOf(await api.get())).toMatchObject({ cidrs: [], version: 0 });
    // The next request sees it at once: nothing is restricted any more.
    expect((await api.me(outside)).status).toBe(200);

    const trail = await written(w);
    const row = (old: string[], next: string[]) => ({
      actor_user_id: admin,
      object_kind: 'network_policy',
      object_id: w.tenantId,
      detail: { old, new: next },
    });
    expect(trail.audit).toEqual([row([], list), row(list, [range]), row([range], [])]);
    expect(trail.events).toEqual([
      { version: first.version },
      { version: second.version },
      { version: 0 },
    ]);

    // Emptying a list that is not there writes nothing.
    expect(outputOf(await api.set([]))).toEqual({ cidrs: [], version: 0 });
    expect(await written(w)).toEqual(trail);
    // A later list does not start where the first one did.
    const later = outputOf<Saved>(await api.set([range]));
    expect(later.version).not.toBe(first.version);
  });

  it('T12F save 2: every refusal has its code and path and writes nothing', async () => {
    const w = await workspace();
    const api = on(app, w);
    const many = (count: number) => [
      range,
      ...Array.from({ length: count - 1 }, (_, i) => `10.0.${i}.0/24`),
    ];
    const nothingWritten = async () => {
      expect(await rowOf(w)).toBeNull();
      expect(await written(w)).toEqual({ audit: [], events: [] });
    };

    expect(refusalOf(await api.set([range], 5))).toEqual(conflict);
    expect(refusalOf(await api.set(many(51)))).toEqual(invalid(['cidrs', 'too_many_ranges']));
    // Counted before any entry is read.
    expect(refusalOf(await api.set(Array(51).fill('nonsense')))).toEqual(
      invalid(['cidrs', 'too_many_ranges']),
    );
    const wrong = [
      range,
      '203.0.113.7',
      '10.0.0.1/8',
      '::ffff:10.0.0.0/104',
      'fe80::%eth0/10',
      '[2001:db8::]/32',
      '10.0.0.0/33',
      '',
    ];
    expect(refusalOf(await api.set(wrong))).toEqual(
      invalid(
        ...wrong.slice(1).map((_, i): [string, string] => [`cidrs.${i + 1}`, 'invalid_cidr']),
      ),
    );
    // What is no list of texts never reaches the handler.
    for (const input of [undefined, range, [1]]) {
      expect((await api.set(input)).status, JSON.stringify(input)).toBe(400);
    }
    await nothingWritten();

    const fifty = outputOf<Saved>(await api.set(many(50)));
    expect(fifty.cidrs).toHaveLength(50);
    const trail = await written(w);
    // No version (no list yet) and another version than the stored one are both stale.
    for (const version of [undefined, 0, fifty.version + 1, fifty.version - 1]) {
      expect(refusalOf(await api.set([range], version)), String(version)).toEqual(conflict);
    }
    expect(refusalOf(await api.set(many(51), fifty.version))).toEqual(
      invalid(['cidrs', 'too_many_ranges']),
    );
    expect(await rowOf(w)).toMatchObject(fifty);
    expect(await written(w)).toEqual(trail);
  });

  it('T12F save 2: of two saves with one version one wins', async () => {
    const w = await workspace();
    const api = on(app, w);
    /** Both saves at once; the list of the one that won. */
    const race = async (version: number | undefined): Promise<Saved> => {
      const lists = [[range], [range, '203.0.113.0/24']];
      const answers = await Promise.all(lists.map((list) => api.set(list, version)));
      expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
      const lost = answers.find((a) => a.status === 409) as Answered;
      expect(refusalOf(lost)).toEqual(conflict);
      const won = outputOf<Saved>(answers.find((a) => a.status === 200) as Answered);
      expect(await rowOf(w)).toMatchObject(won);
      return won;
    };
    // Without a row, and with one.
    const first = await race(undefined);
    await race(first.version);
    expect((await written(w)).audit).toHaveLength(2);
  });

  it('T12F save 3: nobody saves a list that shuts them out', async () => {
    const w = await workspace();
    const api = on(app, w);
    const lockOut = invalid(['cidrs', 'would_lock_out']);
    const admin = adminOf(w);
    // Warm: "no list" is cached, and any address is answered.
    expect((await api.me(outside)).status).toBe(200);

    expect(refusalOf(await api.set(['203.0.113.0/24']))).toEqual(lockOut);
    expect(refusalOf(await api.set([range], undefined, admin, outside))).toEqual(lockOut);
    // Without an address, or with one that cannot be read, no list holds the caller.
    for (const from of [null, 'unknown']) {
      for (const list of [[range], ['0.0.0.0/0', '::/0']]) {
        expect(refusalOf(await api.set(list, undefined, admin, from)), String(from)).toEqual(
          lockOut,
        );
      }
    }
    // The other family holds nobody of this one.
    expect(refusalOf(await api.set(['::/0']))).toEqual(lockOut);
    expect(await rowOf(w)).toBeNull();
    expect((await written(w)).audit).toEqual([]);
    expect((await api.me(outside)).status).toBe(200);

    const saved = outputOf<Saved>(await api.set([range]));
    // The same app, its cache warm: the next request from outside is refused at once.
    expect(await api.me(outside)).toMatchObject({ status: 403, code: 'NETWORK_NOT_ALLOWED' });
    expect((await api.me(inside)).status).toBe(200);
    // Nor is the stored list replaced by one that shuts the caller out.
    expect(refusalOf(await api.set(['203.0.113.0/24'], saved.version))).toEqual(lockOut);
    expect(await rowOf(w)).toMatchObject(saved);
  });

  it('T12F save 4: only an admin with a fresh sign-in of their own saves', async () => {
    const w = await workspace();
    const api = on(app, w);
    const nothingWritten = async () => {
      expect(await rowOf(w)).toBeNull();
      expect(await written(w)).toEqual({ audit: [], events: [] });
    };

    const member = w.members.sales.session;
    expect(await api.get(member)).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(await api.set([range], undefined, member)).toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    const stale = await signInAs(w.members.admin.email, w.host);
    await sql(
      `update auth.session set authenticated_at = now() - interval '16 minutes'
        where user_id = $1::uuid
          and authenticated_at = (select max(authenticated_at) from auth.session
                                   where user_id = $1::uuid)`,
      [w.members.admin.userId],
    );
    const fresh = { status: 403, code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } };
    expect(refusalOf(await api.set([range], undefined, stale))).toEqual(fresh);
    // Asked before the version: a stale sign-in learns nothing about the list.
    expect(refusalOf(await api.set([range], 7, stale))).toEqual(fresh);
    // Reading needs no fresh sign-in.
    expect((await api.get(stale)).status).toBe(200);

    const support = await supportSession(app, w);
    for (const version of [undefined, 7]) {
      expect(await api.set([range], version, support)).toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
    }
    expect((await api.get(support)).status).toBe(200);
    await nothingWritten();
    // Control: the admin's own fresh sign-in saves.
    expect((await api.set([range])).status).toBe(200);
  });

  it('T12F save 5: the key off and no list: the procedures are not there', async () => {
    const w = await crmWorkspace();
    const api = on(testApp(), w);
    const notFound = { status: 404, code: 'NOT_FOUND' };
    expect(await api.get()).toMatchObject(notFound);
    expect(await api.set([range])).toMatchObject(notFound);
    expect(await api.set([])).toMatchObject(notFound);
    const support = await supportSession(app, w);
    expect(await api.set([range], undefined, support)).toMatchObject(notFound);
    expect(await rowOf(w)).toBeNull();
    expect(await written(w)).toEqual({ audit: [], events: [] });
  });

  it('J-3: the key off and a kept list: it holds, is read and emptied, and is no longer edited', async () => {
    const w = await workspace();
    await setNetworkPolicy(w.tenantId, [range]);
    /** Staff or the plan take the key: a new app reads the tenant's features anew. */
    const switched = async (held: boolean) => {
      await overrideFeatures(w.tenantId, { [KEY]: held });
      return on(testApp(), w);
    };

    const api = await switched(false);
    const kept = outputOf<Saved>(await api.get());
    expect(kept).toEqual({
      cidrs: [range],
      version: expect.any(Number),
      active: true,
      editable: false,
      address: inside,
    });
    const locked = invalid(['cidrs', 'editing_locked']);
    expect(refusalOf(await api.set([range, '10.0.0.0/8'], kept.version))).toEqual(locked);
    expect(refusalOf(await api.set(['nonsense'], kept.version))).toEqual(locked);
    expect(await rowOf(w)).toMatchObject({ cidrs: [range], version: kept.version });
    // Emptying needs the grant, a fresh sign-in and the version, as with the key.
    expect(refusalOf(await api.set([], kept.version + 1))).toEqual(conflict);
    expect((await api.set([], kept.version, w.members.sales.session)).status).toBe(403);
    expect(outputOf(await api.set([], kept.version))).toEqual({ cidrs: [], version: 0 });
    expect(await storedNetworkPolicy(w.tenantId)).toBeNull();
    // Nothing is kept now, so without the key there is nothing to read.
    expect(await api.get()).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const back = await switched(true);
    expect((await back.me(outside)).status).toBe(200);
    expect(outputOf(await back.get())).toMatchObject({ active: false, editable: true });
  });

  it('J-3: a support session empties a list, with a reason the workspace reads, and saves none', async () => {
    for (const held of [true, false]) {
      const w = await workspace();
      await setNetworkPolicy(w.tenantId, [range]);
      await overrideFeatures(w.tenantId, { [KEY]: held });
      const fresh = testApp();
      const support = await supportSession(fresh, w);
      const as = (cidrs: string[], version: number, reason?: string) =>
        callFrom(
          fresh,
          w.host,
          'signin.networkSet',
          { session: support, from: outside },
          { cidrs, version, ...(reason === undefined ? {} : { reason }) },
        );
      // From outside the list: support is exempt from it.
      const kept = outputOf<Saved>(await on(fresh, w).get(support, outside));
      expect((await as([range, '10.0.0.0/8'], kept.version, 'Office moved')).code).toBe(
        'FORBIDDEN',
      );
      for (const reason of [undefined, ' ']) {
        expect(refusalOf(await as([], kept.version, reason))).toEqual(
          invalid(['reason', 'required']),
        );
      }
      expect(await rowOf(w)).toMatchObject({ cidrs: [range] });
      expect(outputOf(await as([], kept.version, ' Office moved '))).toEqual({
        cidrs: [],
        version: 0,
      });
      expect((await on(fresh, w).me(outside)).status).toBe(200);
      const [row] = await tenantRows(
        w,
        `select actor_staff_id::text as staff, detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'signin.network_set'`,
      );
      expect(row).toEqual({
        staff: expect.any(String),
        detail: { old: [range], new: [], reason: 'Office moved' },
      });
    }
  });

  it('J-3: a read-only or shut workspace may empty its list and saves none', async () => {
    const w = await workspace();
    const overdue = (days: number | null) =>
      sql(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [w.tenantId, days],
      );
    for (const [days, code] of [
      [15, 'TENANT_READ_ONLY'],
      [31, 'TENANT_LOCKED'],
    ] as const) {
      await setNetworkPolicy(w.tenantId, [range]);
      await overdue(days);
      const api = on(testApp(), w);
      const kept = outputOf<Saved>(await api.get());
      expect((await api.set([range, '10.0.0.0/8'], kept.version)).code).toBe(code);
      expect(outputOf(await api.set([], kept.version))).toEqual({ cidrs: [], version: 0 });
    }
  });

  it('T12F save 6: a form opened on a list that was emptied and replaced overwrites nothing', async () => {
    const w = await workspace();
    const api = on(app, w);
    // Three browsers of the admin, one after the other: the codes go to one address.
    const browser = () => signInAs(w.members.admin.email, w.host);
    const a = await browser();
    const b = await browser();
    const c = await browser();
    const first = outputOf<Saved>(await api.set([range]));
    const opened = outputOf<Saved>(await api.get(a));
    expect(opened.version).toBe(first.version);
    expect((await api.set([], opened.version, b)).status).toBe(200);
    const theirs = outputOf<Saved>(await api.set([range, '203.0.113.0/24'], undefined, c));
    expect(theirs.version).not.toBe(opened.version);
    expect(refusalOf(await api.set([range], opened.version, a))).toEqual(conflict);
    expect(await rowOf(w)).toMatchObject(theirs);
  });
});
