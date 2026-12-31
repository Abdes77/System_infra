// A move that closes the workspace while its members change (TS6DS14a, point 1; REQUIREMENTS section 9;
// design part 30, 2.4). The sign-in library writes in the platform's database and the row of the change
// is in the tenant's: whatever moment the window comes at, either it waits for the change and its row, or
// nothing changed at all. The window is the one of a move (`setHosting` of @erp/db, which takes the
// tenant's lock alone first), started at three seams of each change:
//   early:  the library has not yet changed anything and still reads;
//   before: right before its change;   after: right after it, before the row is committed.
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setHosting } from '../../../db/src/copy/hosting.ts';
import {
  addOrganizationMember,
  createAuth,
  findOrCreateUser,
  isMember,
} from '../../src/auth/index.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { addMembership } from '../../src/sso/membership.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { post, unique } from '../auth/support.ts';
import { clientOf, type Directory, directoryWorkspace, patchOf, USER } from '../scim/support.ts';
import { rows, sql, userOf } from '../sso/support.ts';

/** What a test does at a statement of the library's store, by the function it calls. */
interface StoreSeams {
  before?: (statement: string) => Promise<void>;
  /** Behind its commit, for one inside a transaction of the store. */
  after?: (statement: string) => Promise<void>;
}
const store = vi.hoisted(() => ({ seams: {} as StoreSeams }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const authDb: typeof real.authDb = (...args) => {
    const db = real.authDb(...args);
    return {
      async query(text, params) {
        await store.seams.before?.(text);
        const found = await db.query(text, params);
        await store.seams.after?.(text);
        return found as never;
      },
      async transaction(fn) {
        const ran: string[] = [];
        const result = await db.transaction((tx) =>
          fn({
            async query(text, params) {
              await store.seams.before?.(text);
              ran.push(text);
              return (await tx.query(text, params)) as never;
            },
          }),
        );
        for (const text of ran) await store.seams.after?.(text);
        return result;
      },
    };
  };
  return { ...real, authDb };
});

type Seam = 'early' | 'before' | 'after';
type Model = 'member' | 'invitation' | 'organization';

const reported: unknown[] = [];
const app = testApp({ reportError: (error) => void reported.push(error) });
const directory = clientOf(app);
const auth = createAuth();
let w: Directory;

beforeAll(async () => {
  w = await directoryWorkspace();
}, 60_000);

const lane = <T>(fn: (c: Parameters<typeof setHosting>[0]) => Promise<T>) =>
  withConn('migrator', 'tenant', fn);
const open = () => lane((c) => setHosting(c, w.tenantId, null));

afterEach(async () => {
  store.seams = {};
  vi.restoreAllMocks();
  await open();
  reported.length = 0;
});

/** Whether somebody waits for a lock of the tenant's hosting state in this database. */
const isWaitedFor = () =>
  lane(async (c) => {
    const found = await c.query(
      `select 1 from pg_locks l where l.locktype = 'advisory' and not l.granted
          and l.database = (select oid from pg_database where datname = current_database())
          and ((l.classid::bigint << 32) | l.objid::bigint)
              = hashtextextended('erp:hosting:' || $1::text, 0)`,
      [w.tenantId],
    );
    return found.length > 0;
  });

/** The window: closes the workspace for writes; what happened, in order, goes to `log`. */
interface Window {
  log: string[];
  closed: Promise<void>;
}
/** Starts it, and goes on once it is closed or waits for a write of the tenant. */
async function startWindow(window: Window): Promise<void> {
  let settled = false;
  window.closed = lane((c) => setHosting(c, w.tenantId, 'read_only')).then(() => {
    settled = true;
    window.log.push('closed');
  });
  await vi.waitFor(async () => expect(settled || (await isWaitedFor())).toBe(true), {
    timeout: 3000,
    interval: 10,
  });
}

const changes = (model: Model) => new RegExp(`\\bauth_${model}_(insert|update|delete)\\b`);
const reads = (model: Model) => new RegExp(`\\bauth_${model}_(get|list|count)\\b`);

/** Lets the window come at the seam of the next change of `model` in the library's store. */
function windowAt(seam: Seam, model: Model, read: Model): Window {
  const window: Window = { log: [], closed: Promise.resolve() };
  let started = false;
  const start = async () => {
    if (started) return;
    started = true;
    await startWindow(window);
  };
  const isChange = (text: string) => changes(model).test(text);
  store.seams = {
    async before(text) {
      if (seam === 'before' && isChange(text)) await start();
    },
    async after(text) {
      if (isChange(text)) window.log.push('changed');
      const at = seam === 'after' ? isChange(text) : seam === 'early' && reads(read).test(text);
      if (at) await start();
    },
  };
  return window;
}

/** The people and invitations of the workspace, and every row of its logs of such a change. */
async function all() {
  const kept = async (table: string) =>
    sql(
      `select to_jsonb(t) - 'created_at' as row from auth.${table} t
        where organization_id = $1::uuid order by id`,
      [w.tenantId],
    );
  return { members: await kept('member'), invitations: await kept('invitation') };
}
const LOGGED = `select action, object_id as id, actor_user_id::text as by, request_id,
    detail from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) l
  where tenant_id = $1::uuid and object_kind in ('member', 'invitation')`;
const SENT = `select topic as action, payload ->> 'id' as id
    from (select tenant_id, id as at, topic, payload from tenant.outbox
          union all select tenant_id, id, topic, payload from tenant.outbox_v2) o
  where tenant_id = $1::uuid and (topic like 'member.%' or topic like 'invitation.%')`;
type Logged = { action: string; id: string };
const logged = async () => ({
  rows: (await rows<Logged>(w, LOGGED)).map(({ action, id }) => `${action} ${id}`).sort(),
  events: (await rows<Logged>(w, SENT)).map(({ action, id }) => `${action} ${id}`).sort(),
});
type Log = Awaited<ReturnType<typeof logged>>;
const added = (before: Log, after: Log): Log => {
  const rest = (from: string[], known: string[]) => {
    const left = [...known];
    return from.filter((x) => {
      const at = left.indexOf(x);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  };
  return { rows: rest(after.rows, before.rows), events: rest(after.events, before.events) };
};

const memberId = async (userId: string) =>
  (
    await sql<{ id: string }>(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [w.tenantId, userId],
    )
  )[0]?.id ?? '';
const call = (path: string, input: unknown) =>
  app.fetch(
    new Request(`https://${w.host}/api/rpc/${path.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${w.host}`,
        cookie: w.members.admin.session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
async function invited(email = `${unique('inv')}@example.test`) {
  const res = await call('members.invite', { email, roleIds: [] });
  expect(res.status, await res.clone().text()).toBe(200);
  return { email, id: ((await res.json()) as { json: { id: string } }).json.id };
}
/** A member who joined by an invitation of the workspace. */
async function joined(): Promise<{ email: string; userId: string; session: TestSession }> {
  const email = `${unique('m')}@example.test`;
  const userId = await findOrCreateUser(email);
  await addOrganizationMember(w.tenantId, userId);
  return { email, userId, session: await signInAs(email, w.host) };
}
const api = (name: string) => {
  const endpoint = auth.api[name];
  if (!endpoint) throw new Error(`no ${name}`);
  return endpoint;
};
const serverCall = (name: string, session: TestSession, body: object) =>
  api(name)({ headers: new Headers({ cookie: session.cookie, host: w.host }), body });

/** A way in which members or invitations change. */
interface Place {
  model: Model;
  /** What the library reads last before its change; the window of `early` comes behind it. */
  read?: Model;
  /** Prepares it; the change itself, and the rows it must have (an id, or told by what it made). */
  prepare(): Promise<{ change(): Promise<unknown>; rows(): Promise<string[]> }>;
}
const lastInvitation = async (email: string) =>
  (
    await sql<{ id: string }>(
      'select id::text from auth.invitation where organization_id = $1::uuid and email = $2',
      [w.tenantId, email],
    )
  )[0]?.id;

const PLACES: Record<string, Place> = {
  'members.invite': {
    model: 'invitation',
    read: 'organization',
    async prepare() {
      const email = `${unique('new')}@example.test`;
      return {
        change: () => call('members.invite', { email, roleIds: [] }),
        rows: async () => [`invitation.create ${await lastInvitation(email)}`],
      };
    },
  },
  'members.revokeInvitation': {
    model: 'invitation',
    read: 'organization',
    async prepare() {
      const { id } = await invited();
      return {
        change: () => call('members.revokeInvitation', { invitationId: id }),
        rows: async () => [`invitation.cancel ${id}`],
      };
    },
  },
  'members.remove, the membership': {
    model: 'member',
    read: 'organization',
    async prepare() {
      const { userId } = await joined();
      const id = await memberId(userId);
      return {
        change: () => call('members.remove', { userId }),
        rows: async () => [`member.remove ${id}`],
      };
    },
  },
  leaving: {
    model: 'member',
    read: 'member',
    async prepare() {
      const { userId, session } = await joined();
      const id = await memberId(userId);
      return {
        change: () => serverCall('leaveOrganization', session, { organizationId: w.tenantId }),
        rows: async () => [`member.remove ${id}`],
      };
    },
  },
  'an accepted invitation': {
    model: 'member',
    read: 'organization',
    async prepare() {
      const { id, email } = await invited();
      const { cookie, userId } = await signInAs(email, w.host);
      const body = { invitationId: id };
      return {
        change: () => app.fetch(post(w.host, '/organization/accept-invitation', body, cookie)),
        rows: async () => [`invitation.accept ${id}`, `member.add ${await memberId(userId)}`],
      };
    },
  },
  'a rejected invitation': {
    model: 'invitation',
    read: 'organization',
    async prepare() {
      const { id, email } = await invited();
      const session = await signInAs(email, w.host);
      return {
        change: () => serverCall('rejectInvitation', session, { invitationId: id }),
        rows: async () => [`invitation.reject ${id}`],
      };
    },
  },
  'a first single sign-on, whose open invitation is closed with it': {
    model: 'member',
    read: 'organization',
    async prepare() {
      const { id, email } = await invited();
      const userId = await findOrCreateUser(email);
      const seats = { limit: 1000, email };
      return {
        change: () => addMembership(w.tenantId, userId, undefined, undefined, seats),
        rows: async () => [`invitation.cancel ${id}`, `member.add ${await memberId(userId)}`],
      };
    },
  },
  'a person the directory makes': {
    model: 'member',
    read: 'organization',
    async prepare() {
      const userName = `${unique('u')}@${w.domain}`;
      const body = { schemas: [USER], userName, active: true };
      return {
        change: () => directory.send(w, 'POST', '/Users', body),
        rows: async () => [`member.add ${await memberId(String((await userOf(userName))?.id))}`],
      };
    },
  },
  'a person the directory takes out': {
    model: 'member',
    read: 'member',
    async prepare() {
      const { id: at, userId } = await directory.person(w);
      const id = await memberId(userId);
      const off = patchOf({ op: 'replace', path: 'active', value: false });
      return {
        change: () => directory.send(w, 'PATCH', `/Users/${at}`, off),
        rows: async () => [`member.remove ${id}`],
      };
    },
  },
};

/** What the caller was told: the status, or `moving` for a refusal of the workspace's database. */
async function told(change: () => Promise<unknown>): Promise<string> {
  try {
    const answer = await change();
    if (!(answer instanceof Response)) return 'done';
    const text = await answer.text();
    if (answer.status === 503 && text.includes('TENANT_MOVING')) return 'moving';
    return answer.ok ? 'done' : `${answer.status}`;
  } catch (error) {
    return hostingRefusal(error) ? 'moving' : 'failed';
  }
}

describe.each(Object.entries(PLACES))('%s', (_name, { model, read = model, prepare }) => {
  it('refused before the library changed anything: nothing changed, and done afterwards', async () => {
    const { change, rows: expected } = await prepare();
    const before = { store: await all(), log: await logged() };
    const window = windowAt('early', model, read);
    expect(await told(change)).toBe('moving');
    await window.closed;
    expect(window.log).toEqual(['closed']);
    store.seams = {};
    expect(await all()).toEqual(before.store);
    // The note of a removal by the directory is about a user, no change of a member.
    expect(added(before.log, await logged())).toEqual({ rows: [], events: [] });
    expect(reported).toEqual([]);

    await open();
    expect(await told(change)).toBe('done');
    const want = (await expected()).sort();
    expect(added(before.log, await logged())).toEqual({ rows: want, events: want });
  });

  it.each(['before', 'after'] as const)(
    'a window that comes %s the change of the library waits for it and its row',
    async (seam) => {
      const { change, rows: expected } = await prepare();
      const before = await logged();
      const window = windowAt(seam, model, read);
      await told(change);
      await window.closed;
      expect(window.log).toEqual(['changed', 'closed']);
      store.seams = {};
      const want = (await expected()).sort();
      expect(added(before, await logged())).toEqual({ rows: want, events: want });
    },
  );
});

describe('members.remove of somebody with an open invitation', () => {
  it.each(['before', 'after'] as const)(
    'a window %s its cancellation: it has its row, and asking again ends the removal',
    async (seam) => {
      const { userId, email } = await joined();
      const id = await memberId(userId);
      // The library invites no member: made here as by another way in.
      await sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
         values (gen_random_uuid(), $1::uuid, $2, 'member', 'pending', now() + interval '1 day', $3::uuid)`,
        [w.tenantId, email, w.members.admin.userId],
      );
      const invitation = await lastInvitation(email);
      const before = await logged();
      const window = windowAt(seam, 'invitation', 'invitation');
      expect(await told(() => call('members.remove', { userId }))).toBe('moving');
      await window.closed;
      expect(window.log).toEqual(['changed', 'closed']);
      store.seams = {};
      const cancelled = [`invitation.cancel ${invitation}`];
      expect(added(before, await logged())).toEqual({ rows: cancelled, events: cancelled });
      expect(await isMember(w.tenantId, userId)).toBe(true);
      await open();
      expect(await told(() => call('members.remove', { userId }))).toBe('done');
      const both = [...cancelled, `member.remove ${id}`];
      expect(added(before, await logged())).toEqual({ rows: both, events: both });
    },
  );
});

describe('when the tenant cannot commit after the library has changed', () => {
  /** Ends the workspace's own transaction once the library has changed `model`. */
  function lostAfter(model: Model): void {
    let done = false;
    store.seams = {
      async after(text) {
        if (done || !changes(model).test(text)) return;
        done = true;
        const ended = await withConn('client', 'tenant', (c) =>
          c.query(
            `select pg_terminate_backend(l.pid) as ended from pg_locks l
              where l.locktype = 'advisory' and l.granted
                and l.database = (select oid from pg_database where datname = current_database())
                and ((l.classid::bigint << 32) | l.objid::bigint)
                    = hashtextextended('erp:hosting:' || $1::text, 0)`,
            [w.tenantId],
          ),
        );
        expect(ended).toEqual([{ ended: true }]);
      },
    };
  }
  const statusOf = async (id: string | undefined) =>
    (
      await sql<{ status: string }>('select status from auth.invitation where id = $1::uuid', [id])
    )[0]?.status;

  it('an invitation made or cancelled is put back, and the failure is told and reported', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const email = `${unique('lost')}@example.test`;
    const before = await logged();
    lostAfter('invitation');
    expect(await told(() => call('members.invite', { email, roleIds: [] }))).toBe('500');
    store.seams = {};
    expect(await statusOf(await lastInvitation(email))).toBe('canceled');
    expect(added(before, await logged())).toEqual({ rows: [], events: [] });

    const { id } = await invited();
    const then = await logged();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    lostAfter('invitation');
    expect(await told(() => call('members.revokeInvitation', { invitationId: id }))).toBe('500');
    store.seams = {};
    expect(await statusOf(id)).toBe('pending');
    expect(added(then, await logged())).toEqual({ rows: [], events: [] });
    expect(reported).toHaveLength(2);
    expect((await call('members.revokeInvitation', { invitationId: id })).status).toBe(200);
  });
});

it('a call the library refuses leaves no transaction of the workspace open', async () => {
  const { userId } = await joined();
  // A member already: refused behind the library's reads. And a full workspace, behind our own hook.
  await expect(addOrganizationMember(w.tenantId, userId)).rejects.toThrow();
  const other = await findOrCreateUser(`${unique('o')}@example.test`);
  store.seams = {
    async before(text) {
      if (changes('member').test(text)) throw new Error('no room');
    },
  };
  await expect(addOrganizationMember(w.tenantId, other)).rejects.toThrow('no room');
  const started = performance.now();
  await lane((c) => setHosting(c, w.tenantId, 'read_only'));
  expect(performance.now() - started).toBeLessThan(900);
  expect(await isMember(w.tenantId, other)).toBe(false);
  await getTenantDb(w.tenantId).read(async () => {});
});

it('the rows of an acceptance keep their order, their actor and what they say', async () => {
  const { id, email } = await invited();
  const { cookie, userId } = await signInAs(email, w.host);
  const request = post(w.host, '/organization/accept-invitation', { invitationId: id }, cookie);
  expect((await app.fetch(request)).status).toBe(200);
  const member = await memberId(userId);
  const found = await rows(
    w,
    `${LOGGED} and object_id = any($2) and action <> 'invitation.create' order by id`,
    [[id, member]],
  );
  expect(found.map(({ request_id: _, ...row }) => row)).toEqual([
    { action: 'invitation.accept', id, by: userId, detail: { email } },
    { action: 'member.add', id: member, by: userId, detail: { userId } },
  ]);
});
