// `access.explain` (T12DS08; design part 12, 2.15) through the API: one workspace with two record
// types, an admin who does not see everything (a hidden field on each type, a job and a client by a
// condition), and members whose roles allow a record by a condition, a tag rule beside a link rule,
// a role variable, a field the admin cannot see and a broken condition. Every verdict is compared
// with what the member's own request gets.
import type { ConfigObject } from '@erp/config';
import { loadAccess, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import { createRoleCache, saveGroup, setGroupMembers, setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessExplanation, loadSubject, type RoleExplain } from '../../src/access-explain.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'access-explain-test' };
const en = (text: string) => ({ en: text });
const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const eq = (field: string, value: unknown) => ({ op: 'eq', left: { field }, right: { value } });
const ne = (field: string, value: unknown) => ({ op: 'ne', left: { field }, right: { value } });
const gt = (field: string, value: number) => ({ op: 'gt', left: { field }, right: { value } });

const JOB = newId();
const JOB_NAME = newId();
const STATE = newId();
const PRICE = newId();
const DOUBLE = newId();
const NOTE = newId();
const SECRET = newId();
const CLIENT_REF = newId();
/** A person the admin cannot see. */
const UNSEEN_USER = newId();
const PARENT = newId();
const CLIENT = newId();
const CLIENT_NAME = newId();
const RATING = newId();
const CLIENT_NOTE = newId();
const SITE = newId();
const SITE_NAME = newId();
const SCORE = newId();
const SITE_REF = newId();
/** A field no type has: a condition over it does not compile. */
const DROPPED = newId();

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
const role = (id: string, key: string, body: Record<string, unknown>) =>
  object(id, 'role', key, { name: en(`Role ${key}`), grants: {}, ...body });

const BOSS = newId();
const OPEN = newId();
const LINKED = newId();
const GROUPS = newId();
const SECRETIVE = newId();
const RATED = newId();
const BROKEN = newId();
const BROKEN_CLIENTS = newId();
const PARENTS = newId();
const TWO_WAYS = newId();
const SCORED = newId();
const VIA_ONLY = newId();
const CLIENTS_ONLY = newId();
const GRANTED = newId();
const NEVER = newId();
const HALF_SHOWN = newId();
const LINK_NEVER = newId();
const CHANGES = newId();
/** A link the admin cannot see. */
const HIDDEN_REF = newId();
const yes = { allow: true };

const VISIBLE_CLIENT = newId();
const HIDDEN_CLIENT = newId();

const objects = [
  type(CLIENT, 'x_client', CLIENT_NAME),
  field(CLIENT_NAME, CLIENT, 'x_cname', { type: 'text' }),
  field(RATING, CLIENT, 'x_rating', { type: 'number' }),
  field(CLIENT_NOTE, CLIENT, 'x_cnote', { type: 'text' }),
  type(SITE, 'x_site', SITE_NAME),
  field(SITE_NAME, SITE, 'x_sname', { type: 'text' }),
  field(SCORE, SITE, 'x_score', { type: 'number' }),
  type(JOB, 'x_job', JOB_NAME),
  field(JOB_NAME, JOB, 'x_name', { type: 'text' }),
  field(STATE, JOB, 'x_state', { type: 'text' }),
  field(PRICE, JOB, 'x_price', { type: 'number', tags: ['financial'] }),
  field(DOUBLE, JOB, 'x_double', { type: 'number', computed: { formula: 'x_price * 2' } }),
  field(NOTE, JOB, 'x_note', { type: 'text' }),
  field(SECRET, JOB, 'x_secret', { type: 'number', tags: ['secret'] }),
  field(UNSEEN_USER, JOB, 'x_unseen', { type: 'user' }),
  field(CLIENT_REF, JOB, 'x_client', { type: 'reference', targetTypeId: CLIENT }),
  field(PARENT, JOB, 'x_parent', { type: 'reference', targetTypeId: JOB }),
  field(SITE_REF, JOB, 'x_site_ref', { type: 'reference', targetTypeId: SITE }),
  field(HIDDEN_REF, JOB, 'x_hidden_ref', { type: 'reference', targetTypeId: SITE }),
  // The admin: every job but the sealed ones, every client but one, no secret and no rating.
  role(BOSS, 'x_boss', {
    grants: { manageMembers: true },
    rules: {
      [JOB]: {
        read: { allow: true, when: expr(ne(STATE, 'sealed')) },
        create: yes,
        update: yes,
        fields: { [SECRET]: 'hidden', [UNSEEN_USER]: 'hidden', [HIDDEN_REF]: 'hidden' },
      },
      [CLIENT]: {
        read: { allow: true, when: expr(ne(CLIENT_NAME, 'Nobody knows')) },
        fields: { [RATING]: 'hidden' },
      },
      [SITE]: { read: yes, fields: { [SCORE]: 'hidden' } },
    },
  }),
  // The open jobs, the notes hidden, nothing exported.
  role(OPEN, 'x_open', {
    rules: {
      [JOB]: {
        read: { allow: true, when: expr(eq(STATE, 'open')) },
        update: yes,
        actions: { export: { allow: false }, approve: yes },
        fields: { [NOTE]: 'hidden', [SECRET]: 'hidden' },
      },
    },
  }),
  // The jobs of clients the member sees, nothing financial; the secret is hidden by its tag.
  role(LINKED, 'x_linked', {
    tagRules: { financial: 'hidden', secret: 'hidden' },
    rules: {
      [JOB]: { read: { allow: true, via: [{ field: CLIENT_REF }] } },
      [CLIENT]: { read: { allow: true, when: expr(ne(CLIENT_NAME, 'Gone')) } },
    },
  }),
  // A role variable beside a nested condition, and two client ids.
  role(GROUPS, 'x_groups', {
    rules: {
      [JOB]: {
        read: {
          allow: true,
          when: expr({
            op: 'or',
            args: [
              { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
              { op: 'not', arg: { op: 'and', args: [ne(STATE, 'open'), ne(STATE, 'done')] } },
            ],
          }),
        },
        update: {
          allow: true,
          when: expr({
            op: 'in',
            left: { field: CLIENT_REF },
            right: [{ value: VISIBLE_CLIENT }, { value: HIDDEN_CLIENT }],
          }),
        },
        // `user.groups` stands beside a field the admin cannot see, and only there.
        delete: {
          allow: true,
          when: expr({
            op: 'or',
            args: [
              { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
              { op: 'in', left: { field: UNSEEN_USER }, right: [{ var: 'user.groups' }] },
            ],
          }),
        },
      },
    },
  }),
  // Decided by a field the admin cannot see.
  role(SECRETIVE, 'x_secretive', {
    rules: { [JOB]: { read: { allow: true, when: expr(gt(SECRET, 41.5)) }, update: yes } },
  }),
  // Through clients read by a field the admin cannot see.
  role(RATED, 'x_rated', {
    rules: {
      [JOB]: { read: { allow: true, via: [{ field: CLIENT_REF }] } },
      [CLIENT]: { read: { allow: true, when: expr(gt(RATING, 3)) } },
    },
  }),
  // The jobs below a job the member sees.
  role(PARENTS, 'x_parents', {
    rules: { [JOB]: { read: { allow: true, via: [{ field: PARENT }] } } },
  }),
  // The jobs of the clients above, or of the main site.
  role(TWO_WAYS, 'x_two_ways', {
    rules: {
      [JOB]: { read: { allow: true, via: [{ field: CLIENT_REF }, { field: SITE_REF }] } },
      [CLIENT]: { read: { allow: true, when: expr(ne(CLIENT_NAME, 'Gone')) } },
      [SITE]: { read: { allow: true, when: expr(eq(SITE_NAME, 'Main')) } },
    },
  }),
  // Sites by a score the admin cannot see.
  role(SCORED, 'x_scored', {
    rules: { [SITE]: { read: { allow: true, when: expr(gt(SCORE, 3)) } } },
  }),
  // One half of a link rule each.
  role(VIA_ONLY, 'x_via_only', {
    rules: { [JOB]: { read: { allow: true, via: [{ field: CLIENT_REF }] } } },
  }),
  role(CLIENTS_ONLY, 'x_clients_only', {
    rules: { [CLIENT]: { read: { allow: true, when: expr(ne(CLIENT_NAME, 'Gone')) } } },
  }),
  // Rights in the workspace; `customize` stands for its `config.*` keys.
  role(GRANTED, 'x_granted', {
    grants: { customize: true, manageMembers: false },
    rules: {},
  }),
  // Rules that hold on no record, and one whose only comparison does not decide.
  role(NEVER, 'x_never', {
    grants: { manageMembers: true },
    rules: { [JOB]: { read: { allow: true, when: expr({ op: 'or', args: [] }) } } },
  }),
  role(LINK_NEVER, 'x_link_never', {
    rules: {
      [JOB]: {
        read: { allow: true, when: expr({ op: 'or', args: [] }), via: [{ field: CLIENT_REF }] },
      },
      [CLIENT]: { read: yes },
    },
  }),
  role(HALF_SHOWN, 'x_half_shown', {
    rules: {
      [JOB]: {
        read: {
          allow: true,
          when: expr({ op: 'and', args: [eq(STATE, 'open'), { op: 'or', args: [] }] }),
        },
      },
    },
  }),
  // Through a client the member may change, and through a site by a link the admin cannot see.
  role(CHANGES, 'x_changes', {
    rules: {
      [JOB]: {
        read: {
          allow: true,
          via: [
            { field: CLIENT_REF, action: 'update' },
            { field: SITE_REF },
            { field: HIDDEN_REF, action: 'update' },
          ],
        },
      },
      [CLIENT]: { read: yes, update: { allow: true, when: expr(eq(CLIENT_NAME, 'Acme')) } },
      [SITE]: { read: yes, update: yes },
    },
  }),
  role(BROKEN, 'x_broken', {
    rules: { [JOB]: { read: { allow: true, when: expr(eq(NOTE, 'broken below')) } } },
  }),
  role(BROKEN_CLIENTS, 'x_broken_clients', {
    rules: { [CLIENT]: { read: { allow: true, when: expr(eq(CLIENT_NOTE, 'broken below')) } } },
  }),
];

let ws: Workspace;
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
/** An app of the time before the key was granted. */
const without = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });

const boss = () => ws.members.admin;
/** Open jobs, and jobs through clients. */
const worker = () => ws.members.sales;
/** Decided by the secret field, or by a client's rating. */
const quiet = () => ws.members.viewer;
/** By a role variable. */
const grouped = () => ws.members.limited;
/** Open jobs beside a broken condition. */
const unlucky = () => ws.mover;

const jobs = {
  open: '',
  linked: '',
  none: '',
  sealed: '',
  nobody: '',
  child: '',
  secret: '',
  high: '',
  low: '',
};

interface Failure {
  code: string;
}
const ask = (m: Member, input: Record<string, unknown>, on = app) =>
  answer<AccessExplanation & Failure>(on.as(m.session, ws.host).call('access.explain', input));
async function explain(m: Member, input: Record<string, unknown> = {}): Promise<AccessExplanation> {
  const res = await ask(boss(), { userId: m.userId, typeId: JOB, ...input });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}
const refusedWith = async (res: Promise<{ status: number; data: Failure }>) => {
  const { status, data } = await res;
  return [status, data.code];
};
const actionOf = (r: RoleExplain, action: string) => {
  const found = r.actions.find((a) => a.action === action);
  if (!found) throw new Error(`no action ${action}`);
  return found;
};
const roleOf = (e: AccessExplanation, id: string): RoleExplain => {
  const found = e.roles.find((r) => r.roleId === id);
  if (!found) throw new Error(`no role ${id}`);
  return found;
};
/** Whether the member's own request reads the job. */
const reads = async (m: Member, id: string): Promise<boolean> => {
  const { status, data } = await app
    .as(m.session, ws.host)
    .call('records.get', { typeId: JOB, id });
  return status === 200 && data !== null;
};

/** Gives the member these roles, for the process's shared caches at once too. */
const hold = async (m: Member, ids: string[]) => {
  await setUserRoles(ws.db, actor, m.userId, ids);
  resetLoaderCaches();
};

/** As the table owner, inside the tenant. */
const inTenant = (sql: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });

beforeAll(async () => {
  resetLoaderCaches();
  ws = await crmWorkspace('standard', objects);
  // What the publish check never lets through, but an older stored version may hold: the
  // conditions of the roles `x_broken` and `x_broken_clients` name a field no type has any more.
  await inTenant(
    `update tenant.config_versions
     set doc = replace(replace(doc::text, $1, $2), $4, $2)::jsonb where tenant_id = $3::uuid`,
    [
      JSON.stringify({ field: NOTE }).replace(':', ': '),
      JSON.stringify({ field: DROPPED }).replace(':', ': '),
      ws.tenantId,
      JSON.stringify({ field: CLIENT_NOTE }).replace(':', ': '),
    ],
  );
  const give = (m: Member, ids: string[]) => setUserRoles(ws.db, actor, m.userId, ids);
  await give(boss(), [BOSS]);
  await give(worker(), [OPEN, LINKED]);
  await give(quiet(), [SECRETIVE, RATED]);
  await give(grouped(), [GROUPS]);
  await give(unlucky(), [OPEN, BROKEN]);
  const group = await saveGroup(ws.db, actor, { key: 'crew', name: en('Crew') });
  await setGroupMembers(ws.db, actor, group.id, [grouped().userId, worker().userId]);

  const { schema } = await loadAccess({
    tenantId: ws.tenantId,
    user: { id: boss().userId },
    features: [],
  });
  const store = createRecordStore({
    db: ws.db,
    schema,
    policy: systemPolicy(),
    actor: { ...actor, userId: boss().userId },
  });
  const client = (id: string, name: string, rating: number) =>
    store.create(CLIENT, { id, values: { [CLIENT_NAME]: name, [RATING]: rating } });
  await client(VISIBLE_CLIENT, 'Acme', 5);
  await client(HIDDEN_CLIENT, 'Nobody knows', 5);
  const gone = (await client(newId(), 'Gone', 1)).id;
  const site = async (score: number) =>
    (await store.create(SITE, { values: { [SITE_NAME]: 'Other', [SCORE]: score } })).id;
  const job = async (
    state: string,
    clientId: string,
    secret: number,
    parent?: string,
    siteId?: string,
  ) =>
    (
      await store.create(JOB, {
        values: {
          [JOB_NAME]: `${state} job`,
          [STATE]: state,
          [PRICE]: 100,
          [NOTE]: 'a note',
          [SECRET]: secret,
          [CLIENT_REF]: clientId,
          ...(parent ? { [PARENT]: parent } : {}),
          ...(siteId ? { [SITE_REF]: siteId } : {}),
        },
      })
    ).id;
  jobs.open = await job('open', gone, 42.5);
  jobs.linked = await job('waiting', VISIBLE_CLIENT, 1);
  jobs.secret = await job('waiting', VISIBLE_CLIENT, 42.5);
  jobs.none = await job('waiting', gone, 1);
  jobs.nobody = await job('waiting', HIDDEN_CLIENT, 1);
  jobs.child = await job('waiting', gone, 1, jobs.open);
  jobs.high = await job('waiting', VISIBLE_CLIENT, 1, undefined, await site(5));
  jobs.low = await job('waiting', VISIBLE_CLIENT, 1, undefined, await site(1));
  jobs.sealed = await job('sealed', VISIBLE_CLIENT, 42.5);
}, 120_000);
afterAll(() => resetLoaderCaches());

describe('access.explain', () => {
  it('is not found without the feature key, and forbidden without manageMembers', async () => {
    const input = { userId: worker().userId, typeId: JOB };
    expect(await refusedWith(ask(boss(), input, without))).toEqual([404, 'NOT_FOUND']);
    await overrideFeatures(ws.tenantId, { 'access.explain': true });
    expect((await ask(boss(), input)).status).toBe(200);
    expect(await refusedWith(ask(worker(), input))).toEqual([403, 'FORBIDDEN']);
    expect(await refusedWith(ask(worker(), { ...input, userId: boss().userId }))).toEqual([
      403,
      'FORBIDDEN',
    ]);
  });

  it('explains a type per role and in total: actions, conditions, links, export, hidden fields', async () => {
    const e = await explain(worker());
    expect(e.record).toBeUndefined();
    expect(e.roles.map((r) => r.roleId)).toEqual([OPEN, LINKED].sort());
    const open = roleOf(e, OPEN);
    const linked = roleOf(e, LINKED);
    expect([open.key, open.name]).toEqual(['x_open', en('Role x_open')]);
    expect(open.actions.map((a) => a.action)).toEqual([
      'read',
      'create',
      'update',
      'delete',
      'approve',
      'export',
    ]);
    const isOpen = { path: '', field: STATE, op: 'eq', values: [{ value: 'open' }] };
    expect(actionOf(open, 'read')).toEqual({
      action: 'read',
      allow: true,
      condition: 'lines',
      conditions: [isOpen],
      holds: null,
      branches: [],
    });
    expect(open.actions.filter((a) => a.allow).map((a) => a.action)).toEqual([
      'read',
      'update',
      'approve',
    ]);
    // Export is refused by one role and follows the read rule of the other.
    expect(actionOf(open, 'export')).toMatchObject({ allow: false, conditions: [] });
    const link = [{ field: CLIENT_REF, holds: null }];
    expect(actionOf(linked, 'read')).toMatchObject({ allow: true, conditions: [], branches: link });
    expect(actionOf(linked, 'export')).toMatchObject({ allow: true, branches: link });

    expect(e.total.roleId).toBeNull();
    expect(e.total).not.toHaveProperty('key');
    expect(e.total.actions.filter((a) => a.allow).map((a) => a.action)).toEqual([
      'read',
      'update',
      'approve',
      'export',
    ]);
    expect(actionOf(e.total, 'read')).toMatchObject({ holds: null, branches: link });
    expect(actionOf(e.total, 'read').conditions).toMatchObject([{ field: STATE, op: 'eq' }]);
    expect(actionOf(e.total, 'export').conditions).toEqual([]);
    for (const r of [...e.roles, e.total]) expect(r.refusals).toEqual([]);

    // The note by the role's own entry, the price by its tag, the computed field by its input; the
    // secret, which the admin cannot see, as an entry without a name, a reason or a tag.
    expect(open.hidden).toEqual([{ field: NOTE, reason: 'explicit' }, { field: null }]);
    expect(linked.hidden).toEqual([
      { field: PRICE, reason: 'tag', tag: 'financial' },
      { field: DOUBLE, reason: 'formula' },
      { field: null },
    ]);
    // Together only what both roles hide.
    expect(e.total.hidden).toEqual([{ field: null }]);
    expect(JSON.stringify(e)).not.toContain(SECRET);
  });

  it('says through which role a record is visible, as the member’s own request does', async () => {
    const byCondition = await explain(worker(), { recordId: jobs.open });
    expect(actionOf(roleOf(byCondition, OPEN), 'read').holds).toBe(true);
    expect(actionOf(roleOf(byCondition, LINKED), 'read')).toMatchObject({
      holds: false,
      branches: [{ field: CLIENT_REF, holds: false }],
    });
    const byLink = await explain(worker(), { recordId: jobs.linked });
    expect(actionOf(roleOf(byLink, OPEN), 'read').holds).toBe(false);
    // `update` is allowed without a condition, but a record needs `read` too.
    expect(actionOf(roleOf(byLink, OPEN), 'update')).toMatchObject({ allow: true, holds: false });
    expect(actionOf(roleOf(byLink, LINKED), 'read')).toMatchObject({
      holds: true,
      branches: [{ field: CLIENT_REF, holds: true }],
    });
    // Together: read by the one role, updated by the other.
    expect(actionOf(byLink.total, 'update').holds).toBe(true);
    expect(actionOf(byLink.total, 'export').holds).toBe(true);
    expect(actionOf(byCondition.total, 'export').holds).toBe(false);
    expect(actionOf(byLink.total, 'delete').holds).toBe(false);
    const byNone = await explain(worker(), { recordId: jobs.none });

    for (const [e, id, visible] of [
      [byCondition, jobs.open, true],
      [byLink, jobs.linked, true],
      [byNone, jobs.none, false],
    ] as const) {
      expect(e.record?.visible).toBe(visible);
      expect(actionOf(e.total, 'read').holds).toBe(visible);
      expect(await reads(worker(), id)).toBe(visible);
    }
    expect(byNone.record?.fields).toEqual([]);
    expect(byLink.record?.fields).toEqual([
      ...[JOB_NAME, STATE, PRICE, DOUBLE, NOTE, CLIENT_REF, PARENT, SITE_REF].map((f) => ({
        field: f,
        visible: true,
      })),
      // The person is shown to the member, the secret is not; the admin sees neither.
      { field: null, visible: true },
      { field: null, visible: false },
    ]);
  });

  it('fieldId limits the fields; a field the admin cannot see is not found, like an unknown one', async () => {
    const e = await explain(worker(), { recordId: jobs.linked, fieldId: PRICE });
    expect(e.record?.fields).toEqual([{ field: PRICE, visible: true }]);
    expect(roleOf(e, OPEN).hidden).toEqual([]);
    expect(roleOf(e, LINKED).hidden).toEqual([{ field: PRICE, reason: 'tag', tag: 'financial' }]);
    expect(e.total.hidden).toEqual([]);
    const input = { userId: worker().userId, typeId: JOB };
    const unseen = await ask(boss(), { ...input, fieldId: SECRET });
    expect([unseen.status, unseen.data.code]).toEqual([404, 'NOT_FOUND']);
    expect(await ask(boss(), { ...input, fieldId: newId() })).toEqual(unseen);
    expect(await ask(boss(), { ...input, fieldId: CLIENT_NAME })).toEqual(unseen);
  });

  it('shows a nested condition with its places, a role variable with its size, never its ids', async () => {
    const e = await explain(grouped(), { recordId: jobs.none });
    const held = roleOf(e, GROUPS);
    const state = (path: string, value: string) => ({
      path,
      field: STATE,
      op: 'ne',
      values: [{ value }],
    });
    expect(actionOf(held, 'read')).toMatchObject({
      allow: true,
      holds: false,
      conditions: [
        { path: 'or.0', field: 'ownerId', op: 'in', values: [{ var: 'user.colleagues' }] },
        state('or.1.not.and.0', 'open'),
        state('or.1.not.and.1', 'done'),
      ],
    });
    // `delete` reads a field the admin cannot see, beside which `user.groups` stands: not named.
    expect(actionOf(held, 'delete')).toMatchObject({
      conditions: [{ path: 'or.0' }, { path: 'or.1', field: null, op: 'in', values: null }],
    });
    // The member and the one other member of their group.
    expect(held.variables).toEqual([{ name: 'user.colleagues', size: 2 }]);
    expect(e.total.variables).toEqual(held.variables);
    // Of the two clients in the condition the admin sees one: the other is no id in the answer.
    expect(actionOf(held, 'update').conditions).toEqual([
      {
        path: '',
        field: CLIENT_REF,
        op: 'in',
        values: [{ value: VISIBLE_CLIENT }, { value: null }],
      },
    ]);
    const text = JSON.stringify(e);
    for (const id of [
      HIDDEN_CLIENT,
      SECRET,
      UNSEEN_USER,
      'user.groups',
      worker().userId,
      grouped().userId,
    ]) {
      expect(text).not.toContain(id);
    }
    expect(await reads(grouped(), jobs.none)).toBe(false);
    expect((await explain(grouped(), { recordId: jobs.open })).record?.visible).toBe(true);
  });

  it('neither names a field the admin cannot see nor gives its value away', async () => {
    for (const id of [jobs.open, jobs.none]) {
      const e = await explain(quiet(), { recordId: id });
      const held = roleOf(e, SECRETIVE);
      expect(actionOf(held, 'read')).toEqual({
        action: 'read',
        allow: true,
        condition: 'lines',
        conditions: [{ path: '', field: null, op: 'gt', values: null }],
        holds: null,
        branches: [],
      });
      // `update` has no condition of its own, but it needs the read rule.
      expect(actionOf(held, 'update')).toMatchObject({ allow: true, conditions: [], holds: null });
      // The client is read by its rating, which the admin cannot see either.
      expect(actionOf(roleOf(e, RATED), 'read')).toMatchObject({
        allow: true,
        holds: null,
        branches: [{ field: CLIENT_REF, holds: null }],
      });
      expect(actionOf(e.total, 'read').holds).toBeNull();
      expect(e.record?.visible).toBeNull();
      const text = JSON.stringify(e);
      for (const word of [SECRET, RATING, '41.5', '42.5']) expect(text).not.toContain(word);
    }
    // The two jobs differ for the member, and the two answers do not.
    expect([await reads(quiet(), jobs.open), await reads(quiet(), jobs.none)]).toEqual([
      true,
      false,
    ]);
    expect(await explain(quiet(), { recordId: jobs.open })).toEqual(
      await explain(quiet(), { recordId: jobs.none }),
    );
  });

  it('does not say whether the member sees a linked record the admin cannot see', async () => {
    const e = await explain(worker(), { recordId: jobs.nobody });
    expect(actionOf(roleOf(e, OPEN), 'read').holds).toBe(false);
    expect(actionOf(roleOf(e, LINKED), 'read')).toMatchObject({
      holds: null,
      branches: [{ field: CLIENT_REF, holds: null }],
    });
    expect(e.record?.visible).toBeNull();
  });

  it('names a refused condition, and the total it breaks', async () => {
    const e = await explain(unlucky(), { recordId: jobs.open });
    const broken = roleOf(e, BROKEN);
    expect(actionOf(broken, 'read')).toEqual({
      action: 'read',
      allow: false,
      condition: 'lines',
      conditions: [{ path: '', field: null, op: 'eq', values: null }],
      holds: false,
      branches: [],
    });
    expect(broken.refusals).toEqual([{ action: 'read', code: 'condition_broken' }]);
    expect(actionOf(roleOf(e, OPEN), 'read').holds).toBe(true);
    expect(roleOf(e, OPEN).refusals).toEqual([]);
    // The store checks the union as one condition: the broken part takes the good one with it.
    expect(actionOf(e.total, 'read')).toMatchObject({ allow: false, holds: false });
    expect(e.total.refusals).toEqual([{ action: 'read', code: 'condition_broken' }]);
    expect(e.record).toEqual({ visible: false, fields: [] });
    expect(await reads(unlucky(), jobs.open)).toBe(false);
  });

  it('all roles together may allow what none does alone, or what one proves', async () => {
    // A link to the member's own type: read by the other role, so true only together.
    await hold(unlucky(), [OPEN, PARENTS]);
    const child = await explain(unlucky(), { recordId: jobs.child });
    expect(actionOf(roleOf(child, PARENTS), 'read')).toMatchObject({
      holds: false,
      branches: [{ field: PARENT, holds: false }],
    });
    expect(actionOf(roleOf(child, OPEN), 'read').holds).toBe(false);
    expect(actionOf(child.total, 'read')).toMatchObject({
      holds: true,
      branches: [{ field: PARENT, holds: true }],
    });
    expect(child.record?.visible).toBe(true);
    expect(await reads(unlucky(), jobs.child)).toBe(true);

    // What the admin sees of one role decides; without it the hidden field would, so no answer.
    await hold(unlucky(), [OPEN, SECRETIVE]);
    const open = await explain(unlucky(), { recordId: jobs.open });
    expect(actionOf(roleOf(open, SECRETIVE), 'read').holds).toBeNull();
    expect([actionOf(open.total, 'read').holds, open.record?.visible]).toEqual([true, true]);
    // Two conditions, and two roles without one: each condition under the role's place.
    expect(actionOf(open.total, 'read').conditions.map((c) => [c.path, c.field])).toEqual(
      [
        [OPEN, STATE],
        [SECRETIVE, null],
      ]
        .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1))
        .map(([, f], i) => [`or.${i}`, f]),
    );
    expect(actionOf(open.total, 'update')).toMatchObject({ conditions: [], holds: true });
    const waiting = await explain(unlucky(), { recordId: jobs.none });
    expect([actionOf(waiting.total, 'read').holds, waiting.record?.visible]).toEqual([null, null]);

    // A member without a role for the type, and one without any role.
    await hold(unlucky(), []);
    const none = await explain(unlucky(), { recordId: jobs.open });
    expect(none.roles).toEqual([]);
    expect(none.total.actions.every((a) => !a.allow && a.holds === false)).toBe(true);
    expect(none.record).toEqual({ visible: false, fields: [] });
  });

  it('takes no role as proof when another breaks the read rule of the linked type', async () => {
    // Alone the link allows the job. Together the broken condition takes the clients away.
    await hold(unlucky(), [LINKED, BROKEN_CLIENTS]);
    const e = await explain(unlucky(), { recordId: jobs.linked });
    expect(actionOf(roleOf(e, LINKED), 'read').holds).toBe(true);
    expect([actionOf(e.total, 'read').holds, e.record?.visible]).toEqual([null, null]);
    expect(await reads(unlucky(), jobs.linked)).toBe(false);

    // What is left to decide is the secret, which the admin cannot see: the two jobs differ for
    // the member, and the two answers do not.
    await hold(unlucky(), [LINKED, BROKEN_CLIENTS, SECRETIVE]);
    expect([await reads(unlucky(), jobs.secret), await reads(unlucky(), jobs.linked)]).toEqual([
      true,
      false,
    ]);
    const secret = await explain(unlucky(), { recordId: jobs.secret });
    expect([actionOf(secret.total, 'read').holds, secret.record?.visible]).toEqual([null, null]);
    expect(secret).toEqual(await explain(unlucky(), { recordId: jobs.linked }));
  });

  it('takes no more of a role as proof than what the admin sees of it', async () => {
    // Alone the role allows both jobs through the client, and neither through the site. Together
    // the broken condition takes the clients away, and the sites are read by their score too,
    // which the admin cannot see: the two jobs differ for the member, and the answers do not.
    await hold(unlucky(), [TWO_WAYS, BROKEN_CLIENTS, SCORED]);
    expect([await reads(unlucky(), jobs.high), await reads(unlucky(), jobs.low)]).toEqual([
      true,
      false,
    ]);
    const high = await explain(unlucky(), { recordId: jobs.high });
    expect(actionOf(roleOf(high, TWO_WAYS), 'read')).toMatchObject({
      holds: true,
      branches: [
        { field: CLIENT_REF, holds: true },
        { field: SITE_REF, holds: false },
      ],
    });
    expect([actionOf(high.total, 'read').holds, high.record?.visible]).toEqual([null, null]);
    expect(high).toEqual(await explain(unlucky(), { recordId: jobs.low }));
  });

  it('allows nothing on a record in total when the read rule of all roles together is refused', async () => {
    // Alone the role updates and exports the open job. The broken condition refuses the read
    // rule as a whole, and without `read` no action holds on a record.
    await hold(unlucky(), [OPEN, BROKEN]);
    const e = await explain(unlucky(), { recordId: jobs.open });
    expect(actionOf(roleOf(e, OPEN), 'update').holds).toBe(true);
    expect(actionOf(e.total, 'update')).toMatchObject({ allow: true, holds: false });
    expect(e.total.actions.every((a) => a.holds === false)).toBe(true);
    const updated = await app.as(unlucky().session, ws.host).call('records.update', {
      typeId: JOB,
      id: jobs.open,
      expectedVersion: 1,
      values: { [JOB_NAME]: 'renamed' },
    });
    expect(updated.status).not.toBe(200);
  });

  it('is null only when what the admin cannot see decides', async () => {
    // Read by the one role, updated by the other, whose own read rule the admin cannot see.
    await hold(unlucky(), [LINKED, SECRETIVE]);
    const split = await explain(unlucky(), { recordId: jobs.linked });
    expect(actionOf(roleOf(split, SECRETIVE), 'update').holds).toBeNull();
    expect(actionOf(split.total, 'read').holds).toBe(true);
    expect(actionOf(split.total, 'update').holds).toBe(true);
    // No role alone allows the job; two together do, whatever the third says.
    await hold(unlucky(), [VIA_ONLY, CLIENTS_ONLY, SECRETIVE]);
    const joined = await explain(unlucky(), { recordId: jobs.linked });
    expect(actionOf(roleOf(joined, VIA_ONLY), 'read').holds).toBe(false);
    expect(actionOf(joined.total, 'read')).toMatchObject({
      holds: true,
      branches: [{ field: CLIENT_REF, holds: true }],
    });
    expect(joined.record?.visible).toBe(true);
    expect(await reads(unlucky(), jobs.linked)).toBe(true);
    // Through a client the member does not see only the hidden secret is left to decide.
    const none = await explain(unlucky(), { recordId: jobs.none });
    expect([actionOf(none.total, 'read').holds, none.record?.visible]).toEqual([null, null]);
  });

  it('says which role gives a right in the workspace, whatever type is asked about', async () => {
    const config = [
      'config.edit.data',
      'config.edit.pages',
      'config.edit.roles',
      'config.edit.workflows',
      'config.publish',
      'customize',
    ];
    await hold(unlucky(), [GRANTED, NEVER, OPEN]);
    for (const input of [{}, { recordId: jobs.open }, { typeId: CLIENT }]) {
      const e = await explain(unlucky(), input);
      expect(roleOf(e, GRANTED).grants).toEqual(config);
      expect(roleOf(e, NEVER).grants).toEqual(['manageMembers']);
      expect(roleOf(e, OPEN).grants).toEqual([]);
      expect(e.total.grants).toEqual([...config, 'manageMembers']);
    }
    // The same as the member's own rights.
    const me = await app.as(unlucky().session, ws.host).call('me.get');
    const { grants } = me.data as { grants: Record<string, boolean> };
    const held = Object.keys(grants).filter((key) => grants[key]);
    expect(held.sort()).toEqual([...config, 'manageMembers']);
    await hold(unlucky(), []);
    expect((await explain(unlucky())).total.grants).toEqual([]);
  });

  it('says whether the lines shown are all that limits an action', async () => {
    await hold(unlucky(), [OPEN, NEVER]);
    const e = await explain(unlucky(), { recordId: jobs.open });
    expect(actionOf(roleOf(e, OPEN), 'update').condition).toBe('none');
    expect(actionOf(roleOf(e, OPEN), 'delete').condition).toBe('none');
    // The rule holds on no record and there is nothing to show for it: never a plain yes.
    expect(actionOf(roleOf(e, NEVER), 'read')).toMatchObject({
      allow: true,
      condition: 'other',
      conditions: [],
      holds: false,
    });
    expect(actionOf(e.total, 'read').condition).toBe('other');
    expect(actionOf(e.total, 'update').condition).toBe('none');
    await hold(unlucky(), [HALF_SHOWN]);
    const half = await explain(unlucky(), { recordId: jobs.open });
    for (const r of [roleOf(half, HALF_SHOWN), half.total]) {
      expect(actionOf(r, 'read')).toMatchObject({
        condition: 'other',
        conditions: [{ path: 'and.0', field: STATE }],
        holds: false,
      });
    }
    // A condition that never holds beside a link: the link alone would read as a yes.
    await hold(unlucky(), [LINK_NEVER]);
    const never = await explain(unlucky(), { recordId: jobs.linked });
    for (const r of [roleOf(never, LINK_NEVER), never.total]) {
      expect(actionOf(r, 'read')).toMatchObject({
        condition: 'other',
        holds: false,
        branches: [{ field: CLIENT_REF, holds: false }],
      });
    }
    await hold(unlucky(), [OPEN, LINKED]);
    const both = await explain(unlucky());
    expect(actionOf(roleOf(both, LINKED), 'read').condition).toBe('lines');
    expect(actionOf(both.total, 'read').condition).toBe('lines');
  });

  it('says that a link asks for the right to change the linked record, where the admin sees it', async () => {
    await hold(unlucky(), [CHANGES]);
    const e = await explain(unlucky(), { recordId: jobs.linked });
    for (const r of [roleOf(e, CHANGES), e.total]) {
      expect(actionOf(r, 'read').condition).toBe('lines');
      expect(actionOf(r, 'read').branches).toEqual([
        { field: CLIENT_REF, holds: true, action: 'update' },
        { field: SITE_REF, holds: false },
        { field: null, holds: null },
      ]);
    }
    expect(JSON.stringify(e)).not.toContain(HIDDEN_REF);
    const gone = await explain(unlucky(), { recordId: jobs.none });
    expect(actionOf(gone.total, 'read').branches[0]).toEqual({
      field: CLIENT_REF,
      holds: false,
      action: 'update',
    });
  });

  it('names a role variable of too many ids', async () => {
    await inTenant(
      `insert into tenant.user_group_members (tenant_id, group_id, user_id)
       select $1::uuid, m.group_id, gen_random_uuid()
       from tenant.user_group_members m, generate_series(1, 10001)
       where m.tenant_id = $1::uuid and m.user_id = $2::uuid`,
      [ws.tenantId, grouped().userId],
    );
    resetLoaderCaches();
    const e = await explain(grouped(), { recordId: jobs.open });
    for (const r of [roleOf(e, GROUPS), e.total]) {
      expect(r.refusals).toEqual([
        { action: 'read', code: 'too_many_ids' },
        { action: 'delete', code: 'too_many_ids' },
      ]);
      expect(r.variables).toEqual([{ name: 'user.colleagues', size: 10_001 }]);
      expect(r.hidden).toEqual([]);
    }
    expect(e.record?.visible).toBe(false);
  });

  it('does not find a record, type or user the admin cannot see', async () => {
    const input = { userId: worker().userId, typeId: JOB };
    const missing = await ask(boss(), { ...input, recordId: newId() });
    expect([missing.status, missing.data.code]).toEqual([404, 'NOT_FOUND']);
    for (const other of [
      // A record that exists, and that the member sees, but the admin does not.
      { ...input, recordId: jobs.sealed },
      { ...input, typeId: newId() },
      // The CRM's own type, which the admin's role does not read.
      { ...input, typeId: '0190f300-0000-7000-8000-000000000001' },
      { ...input, userId: newId() },
      { ...input, userId: worker().userId.toUpperCase() },
    ]) {
      expect(await ask(boss(), other), JSON.stringify(other)).toEqual(missing);
    }
    expect(await reads(worker(), jobs.sealed)).toBe(true);
  });

  it('answers from exactly the policy loadAccess gives the member', async () => {
    await hold(unlucky(), [OPEN, BROKEN]);
    const features = ['core', 'access.explain'];
    for (const m of [worker(), quiet(), grouped(), unlucky()]) {
      const access = await loadAccess({ tenantId: ws.tenantId, user: { id: m.userId }, features });
      const subject = await loadSubject(ws.tenantId, m.userId, features);
      expect(subject.access.policy).toEqual(access.policy);
      expect(subject.access.attributes).toEqual(access.attributes);
      // The roles alone come from the same roles and the same member: together they are the total.
      expect(
        buildAccessPolicy(
          subject.roles.map((r) => r.role),
          subject.member,
        ),
      ).toEqual(access.policy);
      expect(subject.roles.length).toBeGreaterThan(0);
      for (const r of subject.roles) {
        expect(r.policy).toEqual(buildAccessPolicy([r.role], subject.member));
      }
    }
  });
});
