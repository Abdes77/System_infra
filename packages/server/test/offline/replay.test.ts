// The queue of a device against the real server (T21CS12a, docs/design/part-21.md 2.12, 2.17, 5.2
// cases T21C 5, 6, 12, 13 and the work flow; permissions §4, §5.6; Q21.51, Q21.54): the runtime's own
// binding, engine and working sets, imported by relative path, on fake-indexeddb, send to this
// server through `runtime-api.ts`. What reached the server is read from its audit, the versions of
// its records and its command log, never from the device alone.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../runtime/test/device/fake-idb.ts';
import { createRuntimeQueryClient } from '../../../runtime/src/data/cache.ts';
import { createFeedAnswers } from '../../../runtime/src/data/feed.ts';
import { ME_KEY } from '../../../runtime/src/data/keys.ts';
import type { ListData } from '../../../runtime/src/data/optimistic.ts';
import { listOptions } from '../../../runtime/src/data/queries.ts';
import { overlayList } from '../../../runtime/src/offline/overlay.ts';
import type { QueueChange } from '../../../runtime/src/offline/types.ts';
import {
  type OfflineBinding,
  type StartOfflineOptions,
  startOffline,
} from '../../../runtime/src/offline-app/binding.ts';
import {
  enrollDevice,
  loadGrant,
  unwrapDeviceKey,
} from '../../../runtime/src/offline-app/grant.ts';
import { idbQueueStorage } from '../../../runtime/src/offline-app/idb-queue.ts';
import { wipeOnSignOut } from '../../../runtime/src/offline-app/wipe.ts';
import { createWorkingSets } from '../../../runtime/src/offline-app/workset.ts';
import { rawKey } from '../../../runtime/test/device/fake-idb.ts';
import { FakeChannel, FakeLocks, fakeConnection } from '../../../runtime/test/tabs-fakes.ts';
import { addOrganizationMember } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { type Browser, runtimeApi } from './runtime-api.ts';
import { DEVICE_COPY_FEATURE, grantOffline, OFFLINE_FEATURE, rpc, tenantRows } from './support.ts';

// ---------- the tenants ----------

const all = { allow: true };
const role = (id: string, key: string, rules: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [DEAL]: rules } },
  }) as unknown as ConfigObject;
/** Everything with deals; the same without the right to update; the same with the amount read-only. */
const FIELD_WORK = '0190f300-0000-7000-8000-000000002101';
const NO_UPDATE = '0190f300-0000-7000-8000-000000002102';
const AMOUNT_READONLY = '0190f300-0000-7000-8000-000000002103';
/** A type of the tenant's own with defaults, a computed field and a rule. */
const TASK = '0190f300-0000-7000-8000-000000002200';
const [TASK_NAME, NOTE, HOURS, COST] = [1, 2, 3, 4].map(
  (n) => `0190f300-0000-7000-8000-00000000220${n}`,
) as [string, string, string, string];
const HOURS_RULE = '0190f300-0000-7000-8000-000000002209';
const taskField = (id: string, key: string, order: number, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: TASK, name: { en: key }, order, ...body },
  }) as unknown as ConfigObject;
const TASK_TYPE = [
  {
    id: TASK,
    kind: 'record_type',
    key: 'x_task',
    rev: 1,
    body: {
      name: { en: 'Task' },
      pluralName: { en: 'Tasks' },
      storage: 'json',
      labelFieldId: TASK_NAME,
      rules: [{ id: HOURS_RULE, check: 'x_hours < 100', message: { en: 'Too many hours' } }],
    },
  } as unknown as ConfigObject,
  taskField(TASK_NAME, 'x_name', 1, { type: 'text' }),
  taskField(NOTE, 'x_note', 2, { type: 'text', defaultValue: { formula: '"about " & x_name' } }),
  taskField(HOURS, 'x_hours', 3, { type: 'number', defaultValue: { formula: '8' } }),
  taskField(COST, 'x_cost', 4, { type: 'number', computed: { formula: 'x_hours * 50' } }),
];
const ROLES = [
  ...TASK_TYPE,
  {
    id: FIELD_WORK,
    kind: 'role',
    key: 'x_field_work',
    rev: 1,
    body: {
      name: { en: 'x_field_work' },
      grants: {},
      rules: {
        [DEAL]: { read: all, create: all, update: all, delete: all },
        [TASK]: { read: all, create: all, update: all },
      },
    },
  } as unknown as ConfigObject,
  role(NO_UPDATE, 'x_no_update', { read: all, create: all, delete: all }),
  role(AMOUNT_READONLY, 'x_amount_readonly', {
    read: all,
    create: all,
    update: all,
    delete: all,
    fields: { [AMOUNT]: 'readonly' },
  }),
];

const seedActor = { userId: null, staffId: null, requestId: 'offline-replay-test' };
// Role assignments are read again on every request, so a changed role counts at once.
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let a: Workspace;
/** A second tenant, in which the worker is a member too. */
let b: Workspace;
/** Whose device it is, and who signs in on it or changes records meanwhile: both may do all. */
let worker: Member;
let colleague: Member;
let workerInB: { cookie: string };

const rolesOf = (...ids: string[]) => setUserRoles(a.db, seedActor, worker.userId, ids);

beforeAll(async () => {
  [a, b] = await Promise.all([crmWorkspace('standard', ROLES), crmWorkspace('standard', ROLES)]);
  worker = a.mover;
  colleague = a.members.admin;
  const features = [OFFLINE_FEATURE, DEVICE_COPY_FEATURE, 'changes.feed'];
  await Promise.all([a, b].map((w) => grantOffline(w.tenantId, features)));
  for (const w of [a, b]) {
    const { session } = w.members.admin;
    const settings = { allowed: true, maxDays: 3, roleIds: null };
    const set = { typeId: DEAL, filter: null, maxRows: 100 };
    expect((await rpc(app, session, w.host, 'offline.settingsSet', settings)).status).toBe(200);
    expect((await rpc(app, session, w.host, 'offline.workingSetSet', set)).status).toBe(200);
  }
  await addOrganizationMember(b.tenantId, worker.userId);
  await setUserRoles(b.db, seedActor, worker.userId, [ROLE_IDS.admin]);
  workerInB = await signInAs(worker.email, b.host);
}, 120_000);

// ---------- what the server holds ----------

const money = (amount: number) => ({ amount, currency: 'EUR' });
const deal = (name: string, amount = 1000): Values => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: money(amount),
});

/** A record call of the colleague, straight to the server. */
async function byColleague<T = RecordRow>(procedure: string, input: object): Promise<T> {
  const { status, data } = await rpc<T>(app, colleague.session, a.host, procedure, input);
  expect(status, JSON.stringify(data)).toBe(200);
  return data;
}
const made = (name: string) => byColleague('records.create', { typeId: DEAL, values: deal(name) });
const onServer = (id: string) => byColleague<RecordRow | null>('records.get', { typeId: DEAL, id });

interface Audited {
  action: string;
  object_id: string;
  actor_user_id: string;
  detail: { changes?: Record<string, unknown> } | null;
}
/** The record changes in the audit of `w` about the records `ids`, oldest first. */
const audited = (w: Workspace, ids: string[]) =>
  tenantRows<Audited>(
    w.tenantId,
    `select action, object_id, actor_user_id::text as actor_user_id, detail
       from tenant.audit_log
      where action like 'record.%' and object_id = any($1::text[]) order by at, id`,
    [ids],
  );
/** What the server wrote under `commands`: `<command> <action> <user>` of each, once per write. */
async function written(w: Workspace, commands: string[]): Promise<string[]> {
  const rows = await tenantRows<{ command_id: string; action: string; actor: string }>(
    w.tenantId,
    `select command_id::text as command_id, action, actor_user_id::text as actor
       from tenant.record_versions where command_id = any($1::uuid[])
      order by at, record_id, version`,
    [commands],
  );
  return rows.map((r) => `${r.command_id} ${r.action} ${r.actor}`);
}
/** How many of `commands` the server remembers, as anybody's. */
const claimed = async (w: Workspace, commands: string[]) =>
  (
    await tenantRows<{ n: number }>(
      w.tenantId,
      'select count(*)::int as n from tenant.command_log where command_id = any($1::uuid[])',
      [commands],
    )
  )[0]?.n;

// ---------- the browser ----------

let browser: Browser;
let wire: ReturnType<typeof runtimeApi>;
let opened: { stop(): Promise<unknown> }[];

const soon = (check: () => unknown, what: string) =>
  vi.waitUntil(check, { timeout: 10_000, interval: 5 }).catch(() => {
    throw new Error(`never: ${what}`);
  });

type Me = { user: { id: string }; tenant: { id: string } } & Record<string, unknown>;
const askMe = () => wire.api.me.get() as unknown as Promise<Me>;

/** Enrols whoever is signed in on this browser, through the server. */
async function enrolled() {
  const me = await askMe();
  const profile = { tenantId: me.tenant.id, userId: me.user.id };
  await enrollDevice(wire.api, 'Test phone', me as never, rawKey().raw);
  return { me, profile, name: `${profile.tenantId}:${profile.userId}` };
}
type Device = Awaited<ReturnType<typeof enrolled>>;

/** A tab with offline use for the profile of `device`, whose page still holds that user's `me`. */
async function openTab(
  { me, profile, name }: Device,
  state: 'online' | 'offline',
  over: Partial<StartOfflineOptions> = {},
) {
  const connection = fakeConnection(state);
  const client = createRuntimeQueryClient();
  client.setQueryData(ME_KEY, me);
  const onAuth = vi.fn();
  const { api } = wire;
  const binding = await startOffline({
    api,
    client: () => client,
    connection,
    profile,
    offlineKey: (await loadGrant(name))?.key as CryptoKey,
    locks: new FakeLocks(),
    channel: new FakeChannel(`erp.offline.${name}`),
    onAuth,
    onRefresh: () => {},
    ...over,
  });
  opened.push({
    stop: async () => {
      await binding.stop();
      client.clear();
    },
  });
  const { submit } = binding.writes as NonNullable<OfflineBinding['writes']>;
  return { binding, connection, client, onAuth, submit };
}

/** The stored queue, read outside every tab. */
async function stored({ name }: Device) {
  const key = (await loadGrant(name))?.key as CryptoKey;
  return idbQueueStorage({ profile: name, key }).load();
}

const create = (recordId: string, values: Values): QueueChange => ({
  kind: 'create',
  typeId: DEAL,
  recordId,
  values,
});
const update = ({ id, version }: RecordRow, values: Values): QueueChange => ({
  kind: 'update',
  typeId: DEAL,
  recordId: id,
  base: version,
  values,
});
const remove = ({ id, version }: RecordRow): QueueChange => ({
  kind: 'remove',
  typeId: DEAL,
  recordId: id,
  base: version,
});

beforeEach(async () => {
  browser = { host: a.host, session: worker.session };
  wire = runtimeApi(app, browser);
  opened = [];
  FakeChannel.open.clear();
  await rolesOf(FIELD_WORK);
});

afterEach(async () => {
  for (const tab of opened) await tab.stop();
  await wipeOnSignOut();
});

// ---------------------------------------------------------------------------------------------

describe('whose queue it is', () => {
  /** The worker's changes, made without a connection; the tab is closed after them. */
  async function left() {
    const [one, two] = await Promise.all([made('to change'), made('to remove')]);
    const device = await enrolled();
    const tab = await openTab(device, 'offline');
    const id = newId();
    for (const change of [create(id, deal('new')), update(one, { [NAME]: 'x' }), remove(two)]) {
      expect(await tab.submit(change)).toMatchObject({ kind: 'queued' });
    }
    const commands = tab.binding.queue.items().map((item) => item.commandId);
    await tab.binding.stop();
    wire.calls.length = 0;
    return { device, commands, ids: [id, one.id, two.id], before: await stored(device) };
  }

  it.each<[string, () => Browser, () => Workspace]>([
    [
      "T21C 5: A's queue under the session of another user of the tenant",
      () => ({ host: a.host, session: colleague.session }),
      () => a,
    ],
    [
      "T21C 6: A's queue under A's own session in another tenant",
      () => ({ host: b.host, session: workerInB }),
      () => b,
    ],
  ])(
    '%s: no request reaches records.*, the audit holds nothing of it; A sends it once',
    async (_title, who, where) => {
      const { device, commands, ids, before } = await left();
      expect(commands).toHaveLength(3);
      const audit = await audited(a, ids);

      // They sign in; the page of A, with A's `me` in its cache, has a connection.
      Object.assign(browser, who());
      const tab = await openTab(device, 'online');
      const asked = () => wire.calls.filter((call) => call.procedure === 'me.get').length;
      await soon(() => asked() > 0, 'the server said who the session is');
      // A change made now waits as well: it is answered once the server's word was heard.
      const late = create(newId(), deal('late'));
      expect(await tab.submit(late)).toMatchObject({ kind: 'queued' });
      const sofar = asked();
      tab.connection.set('offline');
      tab.connection.set('online');
      await soon(() => asked() > sofar, 'the server was asked again');
      expect(await tab.submit(update({ id: ids[0] } as RecordRow, {}))).toMatchObject({
        kind: 'queued',
      });
      await tab.binding.stop();
      expect(wire.recordCalls()).toEqual([]);
      expect(tab.onAuth).not.toHaveBeenCalled();
      expect((await stored(device)).slice(0, 3)).toEqual(before);

      // Their own offline use on this browser sends their own change and nothing else.
      const theirs = await enrolled();
      const own = newId();
      const theirTab = await openTab(theirs, 'online');
      expect(await theirTab.submit(create(own, deal('theirs')))).toMatchObject({ kind: 'applied' });
      await theirTab.binding.stop();
      expect(wire.recordCalls().map((call) => call.input.id)).toEqual([own]);
      for (const w of [a, b]) {
        expect(await written(w, commands)).toEqual([]);
        expect(await claimed(w, commands)).toBe(0);
      }
      expect(await audited(a, ids)).toEqual(audit);
      expect((await audited(where(), [own])).map((r) => [r.action, r.actor_user_id])).toEqual([
        ['record.create', theirs.profile.userId],
      ]);
      expect(await audited(b, ids)).toEqual([]);

      // A signs in again.
      Object.assign(browser, { host: a.host, session: worker.session });
      const again = await openTab(device, 'online');
      await soon(() => again.binding.queue.items().length === 0, 'A sent the queue');
      expect((await written(a, commands)).sort()).toEqual(
        ['create', 'update', 'delete']
          .map((what, i) => `${commands[i]} ${what} ${worker.userId}`)
          .sort(),
      );
    },
    20_000,
  );
});

describe('rights that changed meanwhile', () => {
  it('T21C 12: an update whose right was removed is refused with FORBIDDEN and nothing is written', async () => {
    const row = await made('as it was');
    const device = await enrolled();
    const tab = await openTab(device, 'offline');
    await tab.submit(update(row, { [NAME]: 'mine' }));
    await rolesOf(NO_UPDATE);
    tab.connection.set('online');
    await soon(() => tab.binding.queue.counts().attention === 1, 'the update needs attention');
    const [item] = tab.binding.queue.items();
    expect(item).toMatchObject({ state: 'refused', problem: { code: 'FORBIDDEN' } });
    const commands = [item?.commandId as string];
    expect(wire.recordCalls().map((c) => [c.procedure, c.status])).toEqual([
      ['records.update', 403],
    ]);
    expect(await onServer(row.id)).toEqual(row);
    expect((await audited(a, [row.id])).map((r) => r.action)).toEqual(['record.create']);
    expect(await written(a, commands)).toEqual([]);
    expect(await claimed(a, commands)).toBe(0);
    // It stays on the device as refused and is not tried again by itself.
    tab.connection.set('offline');
    tab.connection.set('online');
    expect(await tab.submit(create(newId(), deal('another')))).toMatchObject({ kind: 'applied' });
    expect(wire.recordCalls().filter((c) => c.procedure === 'records.update')).toHaveLength(1);
    expect((await stored(device)).map((i) => [i.commandId, i.state])).toEqual([
      [commands[0], 'refused'],
    ]);

    // The right is back: "Send again" sends the same command, which left no claim.
    await rolesOf(FIELD_WORK);
    await tab.binding.queue.retry(item?.seq as number);
    await soon(() => tab.binding.queue.items().length === 0, 'the update was sent again');
    expect(await written(a, commands)).toEqual([`${commands[0]} update ${worker.userId}`]);
  }, 20_000);

  it('T21C 12: a queued value of a field that became read-only is dropped, never written (permissions 4.1)', async () => {
    const row = await made('as it was');
    const tab = await openTab(await enrolled(), 'offline');
    const id = newId();
    await tab.submit(update(row, { [NAME]: 'mine', [AMOUNT]: money(999_999) }));
    await tab.submit(create(id, deal('new', 999_999)));
    const commands = tab.binding.queue.items().map((item) => item.commandId);
    await rolesOf(AMOUNT_READONLY);
    tab.connection.set('online');
    await soon(() => tab.binding.queue.items().length === 0, 'both were sent');
    // The values were sent; the server let the read-only one go and wrote the rest.
    expect(JSON.stringify(wire.recordCalls())).toContain('999999');
    expect(wire.recordCalls().map((c) => c.status)).toEqual([200, 200]);
    expect((await onServer(row.id))?.values).toEqual({ ...row.values, [NAME]: 'mine' });
    const { [AMOUNT]: _amount, ...rest } = deal('new');
    const values = (await onServer(id))?.values ?? {};
    expect(values).toMatchObject(rest);
    expect(values[AMOUNT] ?? null).toBeNull();
    expect(await written(a, commands)).toHaveLength(2);
    const entries = (await audited(a, [row.id, id])).slice(1);
    expect(entries.map((entry) => entry.action).sort()).toEqual(['record.create', 'record.update']);
    expect(JSON.stringify(entries)).not.toContain('999999');
    expect(JSON.stringify(entries)).toContain('mine');
  }, 20_000);
});

describe('a lost answer', () => {
  it('T21C 13: a create whose answer is lost is sent again: one record, one audit row with its command id', async () => {
    const tab = await openTab(await enrolled(), 'online');
    const id = newId();
    wire.loseAnswerOf('records.create');
    expect(await tab.submit(create(id, deal('once')))).toMatchObject({ kind: 'queued' });
    // The server has it, the device does not know.
    expect(await onServer(id)).not.toBeNull();
    const [item] = tab.binding.queue.items();
    const commandId = item?.commandId as string;
    expect(tab.connection.state()).toBe('offline');
    tab.connection.set('online');
    await soon(() => tab.binding.queue.items().length === 0, 'it was sent again');

    const sent = wire.recordCalls();
    expect(sent.map((c) => [c.procedure, c.status])).toEqual([
      ['records.create', 200],
      ['records.create', 200],
    ]);
    expect(sent[1]?.input).toEqual(sent[0]?.input);
    expect(sent[0]?.input).toMatchObject({ id, commandId });
    const { rows } = await byColleague<{ rows: RecordRow[] }>('records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'once' } } },
    });
    expect(rows.map((r) => [r.id, r.version])).toEqual([[id, 1]]);
    expect(await written(a, [commandId])).toEqual([`${commandId} create ${worker.userId}`]);
    expect((await audited(a, [id])).map((r) => [r.action, r.actor_user_id])).toEqual([
      ['record.create', worker.userId],
    ]);
    expect(await claimed(a, [commandId])).toBe(1);
  }, 20_000);
});

describe('defaults, computed values and rules of a record made without a connection', () => {
  const inTasks = (recordId: string, values: ValuesPatch): QueueChange => ({
    kind: 'create',
    typeId: TASK,
    recordId,
    values,
  });
  const edit = (recordId: string, values: ValuesPatch): QueueChange => ({
    kind: 'update',
    typeId: TASK,
    recordId,
    base: 1,
    values,
  });
  const online = (values: ValuesPatch) =>
    wire.api.records.create({ typeId: TASK, id: newId(), values });

  it('are saved as if it had been made with one, cleared defaults included', async () => {
    // What the form sends with a connection, and the same reached in one or more saves without one.
    const cases: { whole: ValuesPatch; steps: ValuesPatch[]; stored: Values }[] = [
      {
        whole: { [TASK_NAME]: 'one' },
        steps: [{ [TASK_NAME]: 'one' }],
        stored: { [TASK_NAME]: 'one', [NOTE]: 'about one', [HOURS]: 8, [COST]: 400 },
      },
      {
        whole: { [TASK_NAME]: 'two', [NOTE]: null },
        steps: [{ [TASK_NAME]: 'two', [NOTE]: null }],
        stored: { [TASK_NAME]: 'two', [HOURS]: 8, [COST]: 400 },
      },
      {
        whole: { [TASK_NAME]: 'three', [NOTE]: null, [HOURS]: 3 },
        steps: [
          { [TASK_NAME]: 'three', [NOTE]: 'typed', [HOURS]: 2 },
          { [NOTE]: null },
          { [HOURS]: 3 },
        ],
        stored: { [TASK_NAME]: 'three', [HOURS]: 3, [COST]: 150 },
      },
    ];
    const tab = await openTab(await enrolled(), 'offline');
    const ids: string[] = [];
    for (const { steps } of cases) {
      const id = newId();
      ids.push(id);
      const [first = {}, ...later] = steps;
      await tab.submit(inTasks(id, first));
      for (const step of later) await tab.submit(edit(id, step));
    }
    expect(tab.binding.queue.items()).toHaveLength(cases.length);
    tab.connection.set('online');
    await soon(() => tab.binding.queue.items().length === 0, 'all were sent');
    for (const [i, { whole, stored }] of cases.entries()) {
      const sent = await wire.api.records.get({ typeId: TASK, id: ids[i] as string });
      expect(sent?.version).toBe(1);
      expect(sent?.values).toEqual(stored);
      expect(sent?.values).toEqual((await online(whole)).values);
    }
  }, 20_000);

  it('a rule refuses it with the same issue, which stays with the change and names the rule', async () => {
    const values = { [TASK_NAME]: 'long', [HOURS]: 100 };
    const refusal = (await online(values).catch((error: unknown) => error)) as {
      code: string;
      data: { issues: unknown[] };
    };
    expect(refusal.code).toBe('VALIDATION');
    expect(refusal.data.issues).toEqual([
      expect.objectContaining({ code: 'rule_failed', ruleId: HOURS_RULE }),
    ]);
    const device = await enrolled();
    const tab = await openTab(device, 'offline');
    await tab.submit(inTasks(newId(), values));
    tab.connection.set('online');
    await soon(() => tab.binding.queue.counts().attention === 1, 'it needs attention');
    const [item] = await stored(device);
    expect(item).toMatchObject({ state: 'refused', problem: { code: 'VALIDATION' } });
    expect(item?.problem?.issues).toEqual([
      expect.objectContaining({ code: 'rule_failed', ruleId: HOURS_RULE }),
    ]);
  }, 20_000);
});

describe('a day of work without a connection', () => {
  it('T21C work: lists come from the working set, each change is sent once on reconnect, a clash waits as a conflict', async () => {
    const rows = await Promise.all(['w1 clash', 'w2 merge', 'w3 gone', 'w4 as is'].map(made));
    const [clash, merge, gone, asIs] = rows as [RecordRow, RecordRow, RecordRow, RecordRow];
    const device = await enrolled();
    const deviceKey = (await unwrapDeviceKey(device.name)) as CryptoKey;
    const { api } = wire;
    const config = await rpc<{ config: { recordTypes: { id: string }[] } }>(
      app,
      worker.session,
      a.host,
      'config.resolved',
    );
    const { recordTypes } = config.data.config;
    const tab = await openTab(device, 'online', {
      recordTypes: () => recordTypes as never,
      workingSets: createWorkingSets({ api, profile: device.name, deviceKey, now: Date.now }),
      policy: () => api.offline.policy(),
    });
    const { binding, client, connection, submit } = tab;
    await binding.syncNow();
    const { cursor } = await api.changes.since({ cursor: null });

    // ---- the connection goes ----
    connection.set('offline');
    wire.calls.length = 0;
    const names = rows.map((row) => ({ value: row.values[NAME] as string }));
    const query: Parameters<typeof listOptions>[2] = {
      typeId: DEAL,
      sort: [{ field: NAME, dir: 'asc' }],
      filter: { v: 1, root: { op: 'in', left: { field: NAME }, right: names } },
    };
    /** The list as the screen shows it: what the device answers, under the waiting changes. */
    async function shown() {
      const type = binding.source.type(DEAL);
      const options = listOptions(api, a.tenantId, query, binding);
      const data = (await client.fetchInfiniteQuery({ ...options, staleTime: 0 })) as ListData;
      const over = overlayList(
        data,
        query,
        binding.pending(),
        binding.source.scope(),
        type as never,
      );
      return over.pages.flatMap((p) => p.rows.map((r) => r.values[NAME]));
    }
    expect(await shown()).toEqual(['w1 clash', 'w2 merge', 'w3 gone', 'w4 as is']);
    const id = newId();
    const changes = [
      create(id, deal('w4 as is', 5)),
      update(clash, { [NAME]: 'w1 mine' }),
      update(merge, { [NAME]: 'w2 mine' }),
      remove(gone),
    ];
    for (const change of changes) expect(await submit(change)).toMatchObject({ kind: 'queued' });
    expect(await shown()).toEqual(['w1 mine', 'w2 mine', 'w4 as is', 'w4 as is']);
    const items = binding.queue.items();
    const commands = items.map((item) => item.commandId);
    expect(items.map((item) => [item.kind, item.state])).toEqual([
      ['create', 'pending'],
      ['update', 'pending'],
      ['update', 'pending'],
      ['remove', 'pending'],
    ]);
    // Without a connection nothing was asked.
    expect(wire.calls).toEqual([]);

    // ---- a colleague works on ----
    const write = (row: RecordRow, values: Values) =>
      byColleague('records.update', { typeId: DEAL, id: row.id, expectedVersion: 1, values });
    await write(clash, { [NAME]: 'w1 colleague' });
    await write(merge, { [STAGE]: 'qualified' });
    await write(asIs, { [AMOUNT]: money(7) });

    // ---- the connection returns ----
    connection.set('online');
    await soon(
      () => binding.queue.items().length === 1 && binding.queue.counts().attention === 1,
      'all but the clash were sent',
    );
    const [left] = binding.queue.items();
    expect(left).toMatchObject({
      state: 'conflict',
      commandId: commands[1],
      values: { [NAME]: 'w1 mine' },
      problem: {
        code: 'CONFLICT',
        fields: [NAME],
        current: { id: clash.id, version: 2, values: { [NAME]: 'w1 colleague' } },
      },
    });
    const sent = wire.recordCalls();
    expect(sent.map((c) => c.input.commandId).sort()).toEqual([...commands].sort());
    expect((await written(a, commands)).sort()).toEqual(
      [
        `${commands[0]} create ${worker.userId}`,
        `${commands[2]} update ${worker.userId}`,
        `${commands[3]} delete ${worker.userId}`,
      ].sort(),
    );
    expect((await onServer(id))?.values).toMatchObject(deal('w4 as is', 5));
    expect((await onServer(clash.id))?.values[NAME]).toBe('w1 colleague');
    expect((await onServer(merge.id))?.values).toMatchObject({
      [NAME]: 'w2 mine',
      [STAGE]: 'qualified',
    });
    expect(await onServer(gone.id)).toBeNull();

    // The feed names what changed; the working set follows it.
    const answers = createFeedAnswers({ client, tenantId: a.tenantId, onVersions: () => {} });
    answers.handle(await api.changes.since({ cursor }));
    answers.stop();
    await vi.waitFor(
      async () => {
        const kept = new Map((await binding.source.workingSet(DEAL))?.map((r) => [r.id, r]));
        expect(kept.get(asIs.id)?.values[AMOUNT]).toEqual(money(7));
        expect(kept.get(id)?.version).toBe(1);
        expect(kept.get(merge.id)?.version).toBe(3);
      },
      { timeout: 10_000, interval: 20 },
    );
    // A removal the feed cannot name comes with the next download or re-check.
    await binding.syncNow();
    expect((await binding.source.workingSet(DEAL))?.some((r) => r.id === gone.id)).toBe(false);

    // The clash is the user's to decide: another reconnect, or a new start, sends it no more.
    connection.set('offline');
    connection.set('online');
    expect(await submit(create(newId(), deal('w5')))).toMatchObject({ kind: 'applied' });
    await binding.stop();
    const next = await openTab(device, 'online');
    expect(await next.submit(create(newId(), deal('w6')))).toMatchObject({ kind: 'applied' });
    expect(wire.recordCalls().filter((c) => c.input.commandId === commands[1])).toHaveLength(1);
    expect((await stored(device)).map((i) => [i.commandId, i.state])).toEqual([
      [commands[1], 'conflict'],
    ]);
    // And its value stays on screen.
    expect(next.binding.pending().get(DEAL)?.patches.get(clash.id)).toEqual({ [NAME]: 'w1 mine' });
  }, 30_000);
});
