// `access.viewers` (TUI02S10) through the API: who can see one record. One workspace with jobs and
// clients, an admin who does not see everything (a hidden field on each type, one client and one job
// by a condition), one who does, and three members whose roles change by round. Every verdict is
// compared with `access.explain`, and for the admin who sees everything with the member's own
// `records.get`. The pages and the cursor alone: `access-viewers-page.test.ts`.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, loadAccess, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, saveGroup, setGroupMembers, setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessExplanation, readersOf } from '../../src/access-explain.ts';
import { membersNow, type Viewer, viewersPage } from '../../src/access-viewers.ts';
import { addOrganizationMember } from '../../src/auth/index.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, type Workspace } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'access-viewers-test' };
const en = (text: string) => ({ en: text });
const cmp = (op: string, field: string, value: unknown) => ({
  op,
  left: { field },
  right: { value },
});
const when = (root: Record<string, unknown>) => ({ allow: true, when: { v: 1, root } });
const yes = { allow: true };

const JOB = newId();
const JOB_NAME = newId();
const STATE = newId();
const SECRET = newId();
const CLIENT_REF = newId();
const CLIENT = newId();
const CLIENT_NAME = newId();
const RATING = newId();

const object = (id: string, kind: string, key: string, body: Record<string, unknown>) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  object(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
let order = 0;
const field = (id: string, typeId: string, key: string, body: Record<string, unknown>) => {
  order += 10;
  return object(id, 'field', key, { typeId, name: en(key), order, ...body });
};
const roleBody = (key: string, rules: Record<string, unknown>, more = {}) => ({
  name: en(`Role ${key}`),
  grants: {},
  rules,
  ...more,
});

const BOSS = newId();
const ALL = newId();
const OPEN = newId();
const LINKED = newId();
const SECRETIVE = newId();
const COLLEAGUES = newId();
const NEVER = newId();
/** Through a client the member may change, and three answers to whether they may. */
const LINK_ONLY = newId();
const LINK_READS = newId();
const LINK_CHANGES = newId();
const LINK_RATED = newId();
const CHANGES_ACME = newId();

const readsClients = { [CLIENT]: { read: yes } };
const byChange = { read: { allow: true, via: [{ field: CLIENT_REF, action: 'update' }] } };
const rules: Record<string, Record<string, unknown>> = {
  [OPEN]: { [JOB]: { read: when(cmp('eq', STATE, 'open')) } },
  [LINKED]: {
    [JOB]: { read: { allow: true, via: [{ field: CLIENT_REF }] } },
    [CLIENT]: { read: when(cmp('ne', CLIENT_NAME, 'Gone')) },
  },
  [SECRETIVE]: { [JOB]: { read: when(cmp('gt', SECRET, 41.5)) } },
  [COLLEAGUES]: {
    [JOB]: {
      read: when({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] }),
    },
  },
  [NEVER]: { [JOB]: { read: when({ op: 'or', args: [] }) } },
  [LINK_ONLY]: { [JOB]: byChange },
  [LINK_READS]: { [JOB]: byChange, ...readsClients },
  [LINK_CHANGES]: {
    [JOB]: byChange,
    [CLIENT]: { read: yes, update: when(cmp('eq', CLIENT_NAME, 'Acme')) },
  },
  [LINK_RATED]: {
    [JOB]: byChange,
    [CLIENT]: { read: yes, update: when(cmp('gt', RATING, 3)) },
  },
  [CHANGES_ACME]: {
    [CLIENT]: { read: yes, update: when(cmp('eq', CLIENT_NAME, 'Acme')) },
  },
};

const objects = [
  type(CLIENT, 'x_client', CLIENT_NAME),
  field(CLIENT_NAME, CLIENT, 'x_cname', { type: 'text' }),
  field(RATING, CLIENT, 'x_rating', { type: 'number' }),
  type(JOB, 'x_job', JOB_NAME),
  field(JOB_NAME, JOB, 'x_name', { type: 'text' }),
  field(STATE, JOB, 'x_state', { type: 'text' }),
  field(SECRET, JOB, 'x_secret', { type: 'number' }),
  field(CLIENT_REF, JOB, 'x_client_ref', { type: 'reference', targetTypeId: CLIENT }),
  // The admin who does not see all: no sealed job, one client less, no secret, no rating.
  object(
    BOSS,
    'role',
    'x_boss',
    roleBody(
      'x_boss',
      {
        [JOB]: { read: when(cmp('ne', STATE, 'sealed')), fields: { [SECRET]: 'hidden' } },
        [CLIENT]: {
          read: when(cmp('ne', CLIENT_NAME, 'Nobody knows')),
          fields: { [RATING]: 'hidden' },
        },
      },
      { grants: { manageMembers: true, customize: true } },
    ),
  ),
  object(
    ALL,
    'role',
    'x_all',
    roleBody(
      'x_all',
      { [JOB]: { read: yes }, ...readsClients },
      { grants: { manageMembers: true } },
    ),
  ),
  ...Object.entries(rules).map(([id, body], i) =>
    object(id, 'role', `x_role_${i}`, roleBody(`x_role_${i}`, body)),
  ),
];

let ws: Workspace;
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
/** An app of the time before the key was granted. */
const without = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });

const boss = () => ws.members.admin;
const all = () => ws.members.limited;
const ann = () => ws.members.sales;
const ben = () => ws.members.viewer;
const cyd = () => ws.mover;
const jobs = { open: '', acme: '', acme2: '', beta: '', unseen: '', sealed: '' };

interface Page {
  members: Viewer[];
  nextCursor: string | null;
}
interface Refused {
  code: string;
  data?: { issues?: { path: unknown; code: string }[] };
}
const ask = (
  m: { session: { cookie: string } },
  input: Record<string, unknown>,
  headers: Record<string, string> = {},
  on = app,
) =>
  callAs(on, { host: ws.host, cookie: m.session.cookie, headers }, 'access.viewers', {
    typeId: JOB,
    ...input,
  });
async function viewers(m: Member, recordId: string, more = {}): Promise<Page> {
  const res = await ask(m, { recordId, ...more });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Page;
}
const of = (page: Page, m: Member) => {
  const found = page.members.find((x) => x.userId === m.userId);
  if (!found) throw new Error(`${m.email} is not on the page`);
  return { visible: found.visible, roleIds: found.roleIds };
};
/** Whether the member's own request reads the job. */
const reads = async (m: Member, id: string): Promise<boolean> => {
  const { status, data } = await app
    .as(m.session, ws.host)
    .call('records.get', { typeId: JOB, id });
  return status === 200 && data !== null;
};
/** Gives members these roles, for the process's shared caches at once too. */
const hold = async (...given: [Member, string[]][]) => {
  for (const [m, ids] of given) await setUserRoles(ws.db, actor, m.userId, ids);
  resetLoaderCaches();
};
const nameUser = (m: Member, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, m.userId]),
  );

beforeAll(async () => {
  resetLoaderCaches();
  ws = await crmWorkspace('standard', objects);
  await nameUser(boss(), 'Zoe Boss');
  await nameUser(all(), 'yan All');
  await nameUser(ann(), 'ann');
  await nameUser(ben(), 'Ben');
  await nameUser(cyd(), 'Ben');
  await hold([boss(), [BOSS]], [all(), [ALL]], [ann(), []], [ben(), []], [cyd(), []]);
  const group = await saveGroup(ws.db, actor, { key: 'crew', name: en('Crew') });
  await setGroupMembers(ws.db, actor, group.id, [ann().userId, cyd().userId]);

  const { schema } = await loadAccess({
    tenantId: ws.tenantId,
    user: { id: boss().userId },
    features: [],
  });
  const store = createRecordStore({
    db: ws.db,
    schema,
    policy: systemPolicy(),
    actor: { ...actor, userId: cyd().userId },
  });
  const client = async (name: string, rating: number) =>
    (await store.create(CLIENT, { values: { [CLIENT_NAME]: name, [RATING]: rating } })).id;
  const acme = await client('Acme', 1);
  const beta = await client('Beta', 5);
  const gone = await client('Gone', 1);
  const unseen = await client('Nobody knows', 5);
  const job = async (state: string, clientId: string, secret: number) =>
    (
      await store.create(JOB, {
        values: {
          [JOB_NAME]: `${state} job`,
          [STATE]: state,
          [SECRET]: secret,
          [CLIENT_REF]: clientId,
        },
      })
    ).id;
  jobs.open = await job('open', gone, 1);
  jobs.acme = await job('waiting', acme, 1);
  jobs.acme2 = await job('waiting', acme, 42.5);
  jobs.beta = await job('waiting', beta, 1);
  jobs.unseen = await job('waiting', unseen, 1);
  jobs.sealed = await job('sealed', acme, 1);
}, 120_000);
afterAll(() => resetLoaderCaches());

describe('access.viewers', () => {
  it('is not found without the feature key, and forbidden without manageMembers', async () => {
    const input = { recordId: jobs.open };
    expect(await ask(boss(), input, {}, without)).toMatchObject({
      status: 404,
      data: { code: 'NOT_FOUND' },
    });
    await overrideFeatures(ws.tenantId, {
      'access.explain': true,
      'builder.role_preview': true,
    });
    await viewers(boss(), jobs.open);
    // A member without the grant learns nothing, whether the record is there or not.
    const refused = await ask(ann(), input);
    expect(refused).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    expect(await ask(ann(), { recordId: newId() })).toEqual(refused);
    expect(await ask(ann(), { recordId: newId(), cursor: 'x' })).toEqual(refused);
  });

  it('lists the members by name, then id, with the names and addresses of members.list', async () => {
    const page = await viewers(boss(), jobs.open);
    const bens = [ben(), cyd()].map((m) => m.userId).sort();
    expect(page.members.map((m) => m.userId)).toEqual([
      ann().userId,
      ...bens,
      all().userId,
      boss().userId,
    ]);
    expect(page.nextCursor).toBeNull();
    const list = await app.as(boss().session, ws.host).call('members.list');
    const known = (list.data as { members: Viewer[] }).members;
    expect(known).toHaveLength(5);
    for (const { userId, name, email } of known) {
      expect(page.members).toContainEqual(expect.objectContaining({ userId, name, email }));
    }
    expect(Object.keys(page.members[0] ?? {}).sort()).toEqual([
      'email',
      'name',
      'roleIds',
      'userId',
      'visible',
    ]);

    const seen: Viewer[] = [];
    let cursor: string | null = null;
    do {
      const next: Page = await viewers(boss(), jobs.open, {
        limit: 2,
        ...(cursor === null ? {} : { cursor }),
      });
      expect(next.members.length).toBeLessThanOrEqual(2);
      seen.push(...next.members);
      cursor = next.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(page.members);
  });

  it('refuses a cursor it did not give for this record, and a page of more than 20', async () => {
    const { nextCursor } = await viewers(boss(), jobs.open, { limit: 1 });
    const issues = [{ path: 'cursor', code: 'invalid_cursor' }];
    const refused = await ask(boss(), { recordId: jobs.acme, cursor: nextCursor });
    expect([refused.status, (refused.data as Refused).code]).toEqual([422, 'VALIDATION']);
    expect((refused.data as Refused).data?.issues).toEqual(issues);
    expect(await ask(boss(), { recordId: jobs.open, cursor: 'none of ours' })).toEqual(refused);
    // The same for a record the admin cannot see and for none at all.
    expect(await ask(boss(), { recordId: jobs.sealed, cursor: nextCursor })).toEqual(refused);
    expect(await ask(boss(), { recordId: newId(), cursor: nextCursor })).toEqual(refused);
    for (const limit of [0, 21, 1.5]) {
      expect((await ask(boss(), { recordId: jobs.open, limit })).status).not.toBe(200);
    }
  });

  it('does not find a record or type the admin cannot see, although others see it', async () => {
    await hold([ann(), [LINKED]]);
    expect(await reads(ann(), jobs.sealed)).toBe(true);
    const missing = await ask(boss(), { recordId: newId() });
    expect(missing).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    for (const input of [
      { recordId: jobs.sealed },
      { recordId: jobs.open, typeId: newId() },
      { recordId: jobs.open, typeId: CLIENT },
      // The CRM's own type, which the admin's role does not read.
      { recordId: jobs.open, typeId: '0190f300-0000-7000-8000-000000000001' },
    ]) {
      expect(await ask(boss(), input), JSON.stringify(input)).toEqual(missing);
    }
    // The control: who sees the job is told who else does.
    expect(of(await viewers(all(), jobs.sealed), ann())).toEqual({
      visible: true,
      roleIds: [LINKED],
    });
  });

  it('says null and names no role when a hidden field or an unseen record decides', async () => {
    await hold([ann(), [SECRETIVE]], [ben(), [LINKED]], [cyd(), [OPEN, SECRETIVE]]);
    const unknown = { visible: null, roleIds: [] };
    const low = await viewers(boss(), jobs.acme);
    const high = await viewers(boss(), jobs.acme2);
    expect(of(low, ann())).toEqual(unknown);
    // The two jobs differ for the member, and the two answers do not.
    expect([await reads(ann(), jobs.acme), await reads(ann(), jobs.acme2)]).toEqual([false, true]);
    expect(high).toEqual(low);
    // Through a client the admin cannot see.
    expect(await reads(ben(), jobs.unseen)).toBe(true);
    expect(of(await viewers(boss(), jobs.unseen), ben())).toEqual(unknown);
    // What the admin sees of one role is enough; the other is not named.
    expect(of(await viewers(boss(), jobs.open), cyd())).toEqual({ visible: true, roleIds: [OPEN] });
    // The control: who sees everything is told.
    const told = await viewers(all(), jobs.acme2);
    expect(of(told, ann())).toEqual({ visible: true, roleIds: [SECRETIVE] });
    expect(of(await viewers(all(), jobs.acme), ann())).toEqual({ visible: false, roleIds: [] });
    expect(JSON.stringify([low, high])).not.toContain(SECRET);
  });

  it('follows a link that asks for the right to change the linked record', async () => {
    await hold([ann(), [LINK_READS]], [ben(), [LINK_CHANGES]], [cyd(), [LINK_RATED]]);
    const page = await viewers(boss(), jobs.acme);
    // May read the client but not change it; may do both; and decided by what the admin cannot see.
    expect(of(page, ann())).toEqual({ visible: false, roleIds: [] });
    expect(of(page, ben())).toEqual({ visible: true, roleIds: [LINK_CHANGES] });
    expect(of(page, cyd())).toEqual({ visible: null, roleIds: [] });
    // The rating differs between the two clients, and what is said of it does not.
    expect([await reads(cyd(), jobs.acme), await reads(cyd(), jobs.beta)]).toEqual([false, true]);
    const beta = await viewers(boss(), jobs.beta);
    expect(of(beta, cyd())).toEqual({ visible: null, roleIds: [] });
    expect(of(beta, ben())).toEqual({ visible: false, roleIds: [] });
    expect(of(await viewers(all(), jobs.beta), cyd())).toEqual({
      visible: true,
      roleIds: [LINK_RATED],
    });
    // Two roles that give it only together: seen, and no role gives it on its own.
    await hold([ann(), [LINK_ONLY, CHANGES_ACME]]);
    expect(of(await viewers(boss(), jobs.acme), ann())).toEqual({ visible: true, roleIds: [] });
    expect(await reads(ann(), jobs.acme)).toBe(true);
  });

  it('agrees with access.explain and, for who sees everything, with records.get', async () => {
    const rounds: [string[], string[], string[]][] = [
      [[OPEN], [LINKED], [SECRETIVE]],
      [[LINK_ONLY, CHANGES_ACME], [LINK_READS], [LINK_RATED]],
      [[OPEN, SECRETIVE], [LINKED, LINK_RATED], []],
      [[COLLEAGUES], [NEVER, OPEN], [LINKED, SECRETIVE, COLLEAGUES]],
    ];
    const members = [ann(), ben(), cyd(), all(), boss()];
    const seenJobs = [jobs.open, jobs.acme, jobs.acme2, jobs.beta, jobs.unseen];
    const count = { combinations: 0, yes: 0, no: 0, unknown: 0 };
    for (const [forAnn, forBen, forCyd] of rounds) {
      await hold([ann(), forAnn], [ben(), forBen], [cyd(), forCyd]);
      for (const recordId of seenJobs) {
        for (const asker of [boss(), all()]) {
          const page = await viewers(asker, recordId);
          expect(page.members).toHaveLength(members.length);
          for (const m of members) {
            const { status, data } = await app
              .as(asker.session, ws.host)
              .call('access.explain', { userId: m.userId, typeId: JOB, recordId });
            expect(status).toBe(200);
            const e = data as AccessExplanation;
            const given = e.roles.filter(
              (r) => r.actions.find((a) => a.action === 'read')?.holds === true,
            );
            const said = of(page, m);
            const where = `${asker.role} ${m.role} ${recordId}`;
            expect(said, where).toEqual({
              visible: e.record?.visible,
              roleIds: given.map((r) => r.roleId),
            });
            count.combinations += 1;
            if (said.visible === null) count.unknown += 1;
            else if (said.visible) count.yes += 1;
            else count.no += 1;
            if (asker === all() || said.visible !== null) {
              expect(said.visible, where).toBe(await reads(m, recordId));
            }
          }
        }
      }
    }
    // Two askers for each of 100 combinations of member, roles and record.
    expect(count.combinations).toBe(200);
    for (const n of [count.yes, count.no, count.unknown]) expect(n).toBeGreaterThan(5);
  }, 180_000);

  it('a preview header only takes away: no member, role or yes more than without it', async () => {
    await hold([ann(), [OPEN]], [ben(), [LINKED]], [cyd(), [SECRETIVE]]);
    // The draft opens every job to one role and closes them to another, and shows the admin all.
    const draft = await getDraft(ws.db);
    const wider = roleBody('x_wide', { [JOB]: { read: yes } });
    const closed = roleBody('x_closed', {});
    const seesAll = roleBody(
      'x_boss',
      { [JOB]: { read: yes }, ...readsClients },
      { grants: { manageMembers: true, customize: true } },
    );
    await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        { op: 'update', id: OPEN, body: wider },
        { op: 'update', id: LINKED, body: closed },
        { op: 'update', id: BOSS, body: seesAll },
      ] as never,
    });
    const roles = (...ids: string[]) => ({
      'x-config-preview': 'live',
      'x-config-preview-roles': ids.join(','),
    });
    let narrowed = 0;
    for (const recordId of [jobs.open, jobs.acme, jobs.unseen]) {
      const own = await viewers(boss(), recordId);
      // Judged as published, whatever the draft says.
      for (const mode of ['1', 'live']) {
        const res = await ask(boss(), { recordId }, { 'x-config-preview': mode });
        expect(res, mode).toEqual({ status: 200, data: own });
      }
      expect(of(own, cyd())).toEqual({ visible: null, roleIds: [] });
      for (const headers of [BOSS, OPEN, LINKED, SECRETIVE, NEVER].map((id) => roles(id))) {
        const res = await ask(boss(), { recordId }, headers);
        if (res.status === 404) {
          expect(res.data).toMatchObject({ code: 'NOT_FOUND' });
          narrowed += 1;
          continue;
        }
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const page = res.data as Page;
        expect(page.members.map((m) => m.userId)).toEqual(own.members.map((m) => m.userId));
        for (const [i, m] of page.members.entries()) {
          const before = own.members[i] as Viewer;
          if (m.visible !== null) expect(m.visible).toBe(before.visible);
          else if (before.visible !== null) narrowed += 1;
          expect(before.roleIds).toEqual(expect.arrayContaining(m.roleIds));
        }
      }
    }
    expect(narrowed).toBeGreaterThan(0);
    // What the admin cannot see as published stays unseen, as whomever they look.
    const gone = await ask(boss(), { recordId: newId() });
    for (const headers of [{ 'x-config-preview': 'live' }, roles(BOSS), roles(ALL), roles(OPEN)]) {
      expect(await ask(boss(), { recordId: jobs.sealed }, headers)).toEqual(gone);
    }
    // A cursor goes on in another preview: the same members, each judged for the preview asked in.
    const whole = await viewers(boss(), jobs.open);
    const first = await viewers(boss(), jobs.open, { limit: 2 });
    const cursor = first.nextCursor;
    for (const headers of [roles(BOSS), roles(OPEN)]) {
      const all = await ask(boss(), { recordId: jobs.open }, headers);
      const rest = await ask(boss(), { recordId: jobs.open, cursor }, headers);
      expect((all.data as Page).members).toHaveLength(whole.members.length);
      expect(rest.data).toEqual({
        members: (all.data as Page).members.slice(2),
        nextCursor: null,
      });
    }
    const refused = await ask(boss(), { recordId: jobs.open, cursor }, roles(NEVER));
    expect(refused).toEqual(gone);
    // The grant is the asker's own as published.
    expect((await ask(ann(), { recordId: jobs.open }, roles(BOSS))).status).toBe(403);
  }, 60_000);

  it('answers a support session as the member it stands in for', async () => {
    // The clock of `app` stands still; a session of 60 seconds needs one that goes.
    const live = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const asBoss = await supportSession(live, boss().userId, ws);
    expect(await ask({ session: asBoss }, { recordId: jobs.acme }, {}, live)).toEqual({
      status: 200,
      data: await viewers(boss(), jobs.acme),
    });
    expect((await ask({ session: asBoss }, { recordId: jobs.sealed }, {}, live)).status).toBe(404);
    const asAnn = await supportSession(live, ann().userId, ws);
    expect((await ask({ session: asAnn }, { recordId: jobs.acme }, {}, live)).status).toBe(403);
  });

  it('names no role that is refused for too many ids', async () => {
    await hold([ann(), [COLLEAGUES]], [ben(), [OPEN]]);
    // Made by `cyd`, who is in the group of `ann`.
    expect(of(await viewers(boss(), jobs.open), ann())).toEqual({
      visible: true,
      roleIds: [COLLEAGUES],
    });
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.user_group_members (tenant_id, group_id, user_id)
         select $1::uuid, m.group_id, gen_random_uuid()
         from tenant.user_group_members m, generate_series(1, 10001)
         where m.tenant_id = $1::uuid and m.user_id = $2::uuid`,
        [ws.tenantId, ann().userId],
      );
      await c.query('commit');
    });
    resetLoaderCaches();
    const page = await viewers(boss(), jobs.open);
    // None of the ten thousand is a member: they are on no page.
    expect(page.members).toHaveLength(5);
    expect(of(page, ann())).toEqual({ visible: false, roleIds: [] });
    expect(await reads(ann(), jobs.open)).toBe(false);
    expect(of(page, ben())).toEqual({ visible: true, roleIds: [OPEN] });
  });

  // Last: a member is gone afterwards.
  it('leaves out a member who is removed while the call runs, also when they come back', async () => {
    await hold([ben(), [OPEN]], [cyd(), []]);
    const access = await loadAccess({
      tenantId: ws.tenantId,
      user: { id: boss().userId },
      features: [],
    });
    const about = { tenantId: ws.tenantId, typeId: JOB, recordId: jobs.open };
    const store = createRecordStore({
      db: ws.db,
      schema: access.schema,
      policy: access.policy,
      actor: { ...actor, userId: boss().userId },
    });
    const judge = await readersOf({
      ...about,
      db: ws.db,
      features: [],
      requestId: actor.requestId,
      asker: { schema: access.schema, policy: access.policy, store },
    });
    if (judge === null) throw new Error('the admin reads the job');
    const headers = new Headers({ host: ws.host, cookie: boss().session.cookie });
    /** A page during which `m` is removed once they are judged, and `after` runs. */
    const pageWithout = async (m: Member, after: () => Promise<unknown>) => {
      const asked: string[] = [];
      const page = await viewersPage({
        about,
        limit: 20,
        list: () => membersNow(headers, ws.tenantId, boss().userId),
        judge: async (userId) => {
          asked.push(userId);
          const verdict = await judge(userId);
          if (userId === m.userId) {
            // By the admin who sees everything: nobody takes away a role that gives more than theirs.
            const gone = await app
              .as(all().session, ws.host)
              .call('members.remove', { userId: m.userId });
            expect(gone.status, JSON.stringify(gone.data)).toBe(200);
            await after();
          }
          return verdict;
        },
      });
      expect(asked).toContain(m.userId);
      expect(page?.members.map((x) => x.userId)).not.toContain(m.userId);
      expect(page?.members).toHaveLength(4);
      return page;
    };
    // Judged with the role of the old membership; the new one has none.
    await pageWithout(ben(), () => addOrganizationMember(ws.tenantId, ben().userId));
    resetLoaderCaches();
    expect(of(await viewers(boss(), jobs.open), ben())).toEqual({ visible: false, roleIds: [] });

    const page = await pageWithout(cyd(), async () => undefined);
    expect(page).toEqual(await viewers(boss(), jobs.open));
  });
});
