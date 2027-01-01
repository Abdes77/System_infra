// What a portal user writes (T20BS05c; docs/design/part-20.md 4.3, 5.2): `portal.records.create`,
// `.update` and `.remove`, called over HTTP on the portal host as people of two companies of one
// tenant. The portal role changes the account the user stands for, writes the orders of that account
// through the link (`via`) and removes those of its own making; the margin of an order is hidden
// and its state read-only. Each of these cases runs in a tenant of each records layout. Then the
// read-only stage, a tenant that is being moved, and the quota `records.count`: the right first, then
// the limit, whose answer has no number. Tenants of this file only.
import type { ConfigObject } from '@erp/config';
import { effectiveConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type TenantDb, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { withoutChance } from '../without-ids.ts';

const actor = { userId: null, staffId: null, requestId: 'portal-writes-seed' };
const DAY = 86_400_000;
type Body = Record<string, unknown>;
interface Row {
  id: string;
  version: number;
  ownerId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  values: Body;
}
interface Failure {
  code?: string;
  data?: { current?: Row; fields?: string[]; issues?: { path: string; code: string }[] };
}
const en = (text: string) => ({ en: text });

const [ACCOUNT, NAME] = [newId(), newId()];
const [ORDER, NO, NOTE, MARGIN, STATE, CODE, CUSTOMER_REF] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const [MEMO, SUBJECT] = [newId(), newId()];
const [CUSTOMER, READER] = [newId(), newId()];

const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (id: string, typeId: string, key: string, more: Body = {}) =>
  entry(id, 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const when = (left: string, name: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: left }, right: { var: name } },
});
const linked = { allow: true, when: when('id', 'user.portalRecord') };
const throughAccount = { allow: true, via: [{ field: CUSTOMER_REF }] };
const role = (id: string, key: string, rules: Body) =>
  entry(id, 'role', key, { name: en(key), audience: 'portal', grants: {}, rules });
const objects = [
  type(ACCOUNT, 'x_account', NAME),
  field(NAME, ACCOUNT, 'x_name'),
  type(ORDER, 'x_order', NO),
  field(NO, ORDER, 'x_no'),
  field(NOTE, ORDER, 'x_note'),
  field(MARGIN, ORDER, 'x_margin', { type: 'number' }),
  field(STATE, ORDER, 'x_state'),
  field(CODE, ORDER, 'x_code', { unique: true }),
  field(CUSTOMER_REF, ORDER, 'x_customer', { type: 'reference', targetTypeId: ACCOUNT }),
  type(MEMO, 'x_memo', SUBJECT),
  field(SUBJECT, MEMO, 'x_subject'),
  role(CUSTOMER, 'x_customers', {
    [ACCOUNT]: { read: linked, update: linked },
    [ORDER]: {
      read: throughAccount,
      create: throughAccount,
      update: throughAccount,
      delete: { allow: true, when: when('ownerId', 'user.id') },
      fields: { [MARGIN]: 'hidden', [STATE]: 'readonly', [CODE]: 'readonly' },
    },
  }),
  role(READER, 'x_readers', { [ACCOUNT]: { read: linked }, [ORDER]: { read: throughAccount } }),
];

interface Person {
  cookie: string;
  portalUserId: string;
  account: string;
}
interface Base {
  tenant: TestTenant;
  host: string;
  db: TenantDb;
  /** The store of the setup: everything, past every role. */
  system: RecordStore;
}
interface World extends Base {
  ann: Person;
  ben: Person;
}
const made: string[] = [];

/** One statement on a tenant's rows as the migrator; `$1` is the tenant's id. */
const tsql = <R extends Body>(t: TestTenant, text: string, more: unknown[] = []): Promise<R[]> =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(text, [t.tenantId, ...more]);
    await c.query('commit');
    return rows;
  });

async function tenantOf(layout?: Layout): Promise<Base> {
  const tenant = await createTestTenant();
  made.push(tenant.tenantId);
  if (layout) await setRecordStorage(tenant.tenantId, layout);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
  const system = createRecordStore({
    db,
    schema: toSchemaView(effectiveConfig(await loadConfigInput(tenant.tenantId, []))),
    policy: systemPolicy(),
    actor,
  });
  return { tenant, host: portalHostFor(tenant.subdomain), db, system };
}
const seed = async (w: Base, typeId: string, values: Body) =>
  (await w.system.create(typeId, { values: values as never })).id;

/** An account and its portal user, signed in. */
async function person(w: Base, who: string, roleIds = [CUSTOMER]): Promise<Person> {
  const account = await seed(w, ACCOUNT, { [NAME]: `Company of ${who}` });
  const email = `${who}@${w.host}`;
  const { portalUserId } = await seedPortalUser({
    tenantId: w.tenant.tenantId,
    email,
    record: { typeId: ACCOUNT, id: account },
    roleIds,
  });
  return { account, portalUserId, cookie: (await portalSignIn(email, w.host)).cookie };
}

type Layout = 'legacy' | 'split';
const worlds = {} as Record<Layout, World>;
async function build(layout: Layout): Promise<World> {
  const base = await tenantOf(layout);
  return { ...base, ann: await person(base, 'ann'), ben: await person(base, 'ben') };
}

type App = ReturnType<typeof portalApp>;
/** Calls a procedure of the portal; `code` is the error's. */
async function ask(app: App, w: Base, who: Person, procedure: string, input: unknown) {
  const { status, data } = await callAs(
    app,
    { host: w.host, cookie: who.cookie },
    `portal.records.${procedure}`,
    input,
  );
  return { status, data, code: (data as Failure | null)?.code };
}
const app = portalApp();

/** The entries of the audit log about a record: what was done, by whom, in which request. */
const auditOf = (w: Base, recordId: string) =>
  tsql<{ action: string; actor: string | null; request_id: string }>(
    w.tenant,
    `select action, actor_user_id::text as actor, request_id from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and object_id = $2 order by at, action`,
    [recordId],
  );
/** Every live record of a type, past every role. */
const all = async (w: Base, typeId: string): Promise<Row[]> =>
  (await w.system.list({ typeId, limit: 100 })).rows as unknown as Row[];

beforeAll(async () => {
  [worlds.legacy, worlds.split] = await Promise.all([build('legacy'), build('split')]);
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

describe.each<Layout>(['legacy', 'split'])('in the %s layout', (layout) => {
  const world = () => worlds[layout];
  const call = (who: Person, procedure: string, input: Body) =>
    ask(app, world(), who, procedure, input);
  const ok = async (who: Person, procedure: string, input: Body): Promise<Row> => {
    const res = await call(who, procedure, input);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as Row;
  };
  const order = (who: Person, values: Body = {}, more: Body = {}) =>
    ok(who, 'create', {
      typeId: ORDER,
      values: { [NO]: 'An order', [CUSTOMER_REF]: who.account, ...values },
      ...more,
    });
  const stored = (id: string) => world().system.get(ORDER, id) as unknown as Promise<Row | null>;

  it('create: the record, its row and its audit entry are the portal user’s', async () => {
    const w = world();
    const row = await order(w.ann, { [NOTE]: 'Soon, please' });
    const by = w.ann.portalUserId;
    expect(row).toMatchObject({ version: 1, ownerId: by, createdBy: by, updatedBy: by });
    expect(row.values).toMatchObject({ [NO]: 'An order', [CUSTOMER_REF]: w.ann.account });
    expect(await stored(row.id)).toMatchObject({ ownerId: by, createdBy: by, values: row.values });
    expect(await auditOf(w, row.id)).toEqual([
      { action: 'record.create', actor: by, request_id: expect.stringMatching(/^p-/) },
    ]);
  });

  it('create through the link: refused for the record of another company, of none and without one', async () => {
    const w = world();
    const before = (await all(w, ORDER)).length;
    const id = newId();
    const refused: unknown[] = [];
    for (const account of [w.ben.account, null]) {
      const values = { [NO]: 'Not mine', [CUSTOMER_REF]: account };
      refused.push(await call(w.ann, 'create', { typeId: ORDER, id, values }));
    }
    const [other, none] = refused as { status: number; code: string }[];
    expect(other).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(JSON.stringify(other)).not.toContain(w.ben.account);
    expect(none).toEqual(other);
    // An account that never was: refused, and nothing is written either.
    const unknown = { [NO]: 'Nobody', [CUSTOMER_REF]: newId() };
    expect(await call(w.ann, 'create', { typeId: ORDER, id, values: unknown })).toEqual(other);
    expect(await all(w, ORDER)).toHaveLength(before);
    expect(await auditOf(w, id)).toEqual([]);
    // The control: the user of that company writes the same order.
    await order(w.ben, { [NO]: 'Not mine' }, { id });
    // That id again, by a user of the first company: taken, and nothing else of the order is told.
    const again = { [NO]: 'Mine', [CUSTOMER_REF]: w.ann.account };
    const taken = await call(w.ann, 'create', { typeId: ORDER, id, values: again });
    expect([taken.status, taken.code]).toEqual([422, 'VALIDATION']);
    expect((taken.data as Failure).data).toEqual({ issues: [{ path: 'id', code: 'id_taken' }] });
    expect(await stored(id)).toMatchObject({ version: 1, ownerId: w.ben.portalUserId });
  });

  it('a hidden or read-only field and a type without the right are never written', async () => {
    const w = world();
    const sent = { [MARGIN]: 99_001, [STATE]: 'approved' };
    const row = await order(w.ann, sent);
    expect((await stored(row.id))?.values).not.toHaveProperty(MARGIN);
    expect((await stored(row.id))?.values).not.toHaveProperty(STATE);
    const values = { ...sent, [NOTE]: 'Changed' };
    await ok(w.ann, 'update', { typeId: ORDER, id: row.id, expectedVersion: 1, values });
    const after = (await stored(row.id))?.values;
    expect(after).toMatchObject({ [NOTE]: 'Changed' });
    expect(after).not.toHaveProperty(MARGIN);
    expect(after).not.toHaveProperty(STATE);

    // No create of an account; a memo, of which they may do nothing, is as a type that never was.
    const account = await call(w.ann, 'create', { typeId: ACCOUNT, values: { [NAME]: 'New' } });
    expect([account.status, account.code]).toEqual([403, 'FORBIDDEN']);
    const memo = await call(w.ann, 'create', { typeId: MEMO, values: { [SUBJECT]: 'New' } });
    const nothing = await call(w.ann, 'create', { typeId: newId(), values: {} });
    expect([nothing.status, nothing.code]).toEqual([404, 'NOT_FOUND']);
    expect(memo).toEqual(nothing);
    expect(await all(w, ACCOUNT)).toHaveLength(2);
    expect(await all(w, MEMO)).toEqual([]);
  });

  it('a value of a unique field they only read cannot be tried: taken or free, the answer is the same', async () => {
    const w = world();
    const theirs = await seed(w, ORDER, {
      [NO]: 'Of Ben',
      [CODE]: 'TAKEN-1',
      [CUSTOMER_REF]: w.ben.account,
    });
    const mine = await order(w.ann);
    const answers = [];
    for (const code of ['TAKEN-1', 'taken-1', 'FREE-1']) {
      const values = { [NO]: 'Mine', [CODE]: code, [CUSTOMER_REF]: w.ann.account };
      const created = await call(w.ann, 'create', { typeId: ORDER, values });
      const changed = await call(w.ann, 'update', {
        typeId: ORDER,
        id: mine.id,
        expectedVersion: (await stored(mine.id))?.version,
        values: { [CODE]: code },
      });
      // Not whether another record holds it, and not that the field is unique.
      expect(JSON.stringify([created, changed])).not.toMatch(/unique|TAKEN|taken|FREE/);
      expect((await stored(mine.id))?.values).not.toHaveProperty(CODE);
      answers.push([created.status, created.code, changed.status, changed.code]);
    }
    expect(answers).toEqual([answers[0], answers[0], answers[0]]);
    expect((await stored(theirs))?.values).toMatchObject({ [CODE]: 'TAKEN-1' });
  });

  it('update: what they may change, with their id; another company’s record is no record', async () => {
    const w = world();
    const by = w.ann.portalUserId;
    const id = w.ann.account;
    const { version } = (await w.system.get(ACCOUNT, id)) as unknown as Row;
    const values = { [NAME]: 'Company of ann' };
    const input = { typeId: ACCOUNT, id, expectedVersion: version, values };
    expect(await ok(w.ann, 'update', input)).toMatchObject({ version: version + 1, updatedBy: by });
    expect((await auditOf(w, id)).at(-1)).toEqual({
      action: 'record.update',
      actor: by,
      request_id: expect.stringMatching(/^p-/),
    });

    const theirs = await order(w.ben);
    for (const procedure of ['update', 'remove']) {
      const change = (recordId: string) =>
        call(w.ann, procedure, {
          typeId: ORDER,
          id: recordId,
          expectedVersion: 1,
          ...(procedure === 'update' ? { values: { [NOTE]: 'Mine now' } } : {}),
        });
      const res = await change(theirs.id);
      expect([res.status, res.code], procedure).toEqual([404, 'NOT_FOUND']);
      expect(res).toEqual(await change(newId()));
    }
    expect(await stored(theirs.id)).toMatchObject({ version: 1, values: theirs.values });
  });

  it('update: a record is not moved to another company, nor another company’s record to theirs', async () => {
    const w = world();
    const mine = await order(w.ann);
    const theirs = await order(w.ben);
    const move = (id: string, account: string | null) =>
      call(w.ann, 'update', {
        typeId: ORDER,
        id,
        expectedVersion: 1,
        values: { [CUSTOMER_REF]: account },
      });
    for (const account of [w.ben.account, newId(), null]) {
      const res = await move(mine.id, account);
      expect([res.status, res.code], String(account)).toEqual([403, 'FORBIDDEN']);
    }
    expect((await move(theirs.id, w.ann.account)).status).toBe(404);
    expect(await stored(mine.id)).toMatchObject({ version: 1, values: mine.values });
    expect(await stored(theirs.id)).toMatchObject({ version: 1, values: theirs.values });
    expect(await auditOf(w, mine.id)).toHaveLength(1);
  });

  it('a conflict answers the record as they may see it, and writes nothing', async () => {
    const w = world();
    const row = await order(w.ann, { [NOTE]: 'First' });
    await w.system.update(ORDER, row.id, {
      expectedVersion: 1,
      values: { [NOTE]: 'By the office', [MARGIN]: 88_002 },
    });
    const update = await call(w.ann, 'update', {
      typeId: ORDER,
      id: row.id,
      expectedVersion: 1,
      values: { [NOTE]: 'By ann' },
    });
    expect([update.status, update.code]).toEqual([409, 'CONFLICT']);
    const { data } = update.data as Failure;
    expect(data?.current).toMatchObject({ id: row.id, version: 2 });
    expect(data?.current?.values).toMatchObject({ [NOTE]: 'By the office' });
    const remove = await call(w.ann, 'remove', { typeId: ORDER, id: row.id, expectedVersion: 1 });
    expect([remove.status, remove.code]).toEqual([409, 'CONFLICT']);
    for (const res of [update, remove]) {
      expect(withoutChance(JSON.stringify(res.data))).not.toContain('88002');
      expect(JSON.stringify(res.data)).not.toContain(MARGIN);
    }
    expect(await stored(row.id)).toMatchObject({ version: 2, values: { [NOTE]: 'By the office' } });
  });

  it('remove: their own order, and not one the office made for them', async () => {
    const w = world();
    const mine = await order(w.ann);
    const office = await seed(w, ORDER, { [NO]: 'By the office', [CUSTOMER_REF]: w.ann.account });
    const remove = (id: string) => call(w.ann, 'remove', { typeId: ORDER, id, expectedVersion: 1 });
    const refused = await remove(office);
    expect([refused.status, refused.code]).toEqual([403, 'FORBIDDEN']);
    expect(await stored(office)).toMatchObject({ version: 1 });
    const done = await remove(mine.id);
    expect(done).toMatchObject({ status: 200, data: { id: mine.id } });
    expect(await stored(mine.id)).toBeNull();
    expect((await auditOf(w, mine.id)).map((a) => [a.action, a.actor])).toEqual([
      ['record.create', w.ann.portalUserId],
      ['record.delete', w.ann.portalUserId],
    ]);
  });

  it('commandId: each write sent again writes nothing and answers as before', async () => {
    const w = world();
    const before = (await all(w, ORDER)).length;
    const [creating, updating, removing] = [newId(), newId(), newId()];
    const row = await order(w.ann, {}, { commandId: creating });
    expect(await order(w.ann, {}, { commandId: creating })).toEqual(row);
    expect(await all(w, ORDER)).toHaveLength(before + 1);
    const target = { typeId: ORDER, id: row.id };
    const change = {
      ...target,
      expectedVersion: 1,
      values: { [NOTE]: 'Once' },
      commandId: updating,
    };
    const changed = await ok(w.ann, 'update', change);
    expect(changed.version).toBe(2);
    expect(await ok(w.ann, 'update', change)).toEqual(changed);
    // The same command id by the user of another company is not theirs to repeat.
    const other = { typeId: ORDER, values: { [CUSTOMER_REF]: w.ben.account }, commandId: creating };
    expect(JSON.stringify(await call(w.ben, 'create', other))).not.toContain(row.id);
    const gone = { ...target, expectedVersion: 2, commandId: removing };
    expect(await ok(w.ann, 'remove', gone)).toEqual({ id: row.id });
    expect(await ok(w.ann, 'remove', gone)).toEqual({ id: row.id });
    expect((await auditOf(w, row.id)).map((a) => a.action)).toEqual([
      'record.create',
      'record.update',
      'record.delete',
    ]);
  });
});

describe('the read-only stage', () => {
  it('restricted: create, update and remove answer TENANT_READ_ONLY, reads still answer', async () => {
    const w = await tenantOf();
    const ann = await person(w, 'ann');
    const first = portalApp();
    const typeId = ORDER;
    const values = { [CUSTOMER_REF]: ann.account };
    const made = (await ask(first, w, ann, 'create', { typeId, values })).data as Row;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [w.tenant.tenantId, new Date(Date.now() - 15 * DAY)],
      ),
    );
    expect((await platformApi().billing_stage(w.tenant.tenantId)).stage).toBe('restricted');
    // A new app: its tenant state is read fresh.
    const readOnly = portalApp();
    const target = { typeId, id: made.id, expectedVersion: 1 };
    for (const [procedure, input] of [
      ['create', { typeId, values }],
      ['update', { ...target, values: { [NOTE]: 'Late' } }],
      ['remove', target],
    ] as const) {
      const res = await ask(readOnly, w, ann, procedure, input);
      expect([res.status, res.code], procedure).toEqual([402, 'TENANT_READ_ONLY']);
    }
    const read = await ask(readOnly, w, ann, 'get', { typeId, id: made.id });
    expect(read).toMatchObject({ status: 200, data: { id: made.id, version: 1 } });
    expect(await all(w, ORDER)).toHaveLength(1);
  });
});

describe('a tenant that is being moved', () => {
  // The hosting gate of part 30 (2.4), which every write of the member API passes too.
  const setState = (w: Base, state: string | null, movedTo: string | null = null) =>
    withConn('migrator', w.tenant.target, (c) =>
      c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
        w.tenant.tenantId,
        state,
        movedTo,
      ]),
    );

  it('create, update and remove answer TENANT_MOVING and write nothing; reads only while it is read_only', async () => {
    const w = await tenantOf();
    const ann = await person(w, 'ann');
    const report = vi.fn();
    const portal = portalApp({ reportError: report });
    const typeId = ORDER;
    const values = { [CUSTOMER_REF]: ann.account };
    const made = (await ask(portal, w, ann, 'create', { typeId, values })).data as Row;
    const target = { typeId, id: made.id, expectedVersion: 1 };
    const writes = [
      ['create', { typeId, values }],
      ['update', { ...target, values: { [NOTE]: 'Meanwhile' } }],
      ['remove', target],
    ] as const;
    const moving = { status: 503, code: 'TENANT_MOVING' };
    const get = () => ask(portal, w, ann, 'get', { typeId, id: made.id });
    const audited = (await auditOf(w, made.id)).length;

    await setState(w, 'read_only');
    for (const [procedure, input] of writes) {
      expect(await ask(portal, w, ann, procedure, input), procedure).toMatchObject(moving);
    }
    expect(await get()).toMatchObject({ status: 200, data: { version: 1 } });
    for (const [state, movedTo] of [
      ['incoming', null],
      ['restored', null],
      ['moved', 'elsewhere'],
    ] as const) {
      await setState(w, state, movedTo);
      for (const [procedure, input] of [...writes, ['get', { typeId, id: made.id }]] as const) {
        const res = await ask(portal, w, ann, procedure, input);
        expect(res, `${state} ${procedure}`).toMatchObject(moving);
      }
    }
    expect(report).not.toHaveBeenCalled();

    await setState(w, null);
    expect(await all(w, ORDER)).toHaveLength(1);
    expect(await get()).toMatchObject({ status: 200, data: { version: 1 } });
    expect(await auditOf(w, made.id)).toHaveLength(audited);
    const [, update] = writes;
    expect((await ask(portal, w, ann, ...update)).status).toBe(200);
  });
});

describe('the quota records.count', () => {
  /** A tenant at these limits whose records are measured at `records`, with a writer and a reader. */
  async function limited(limits: Record<string, number>, records: number) {
    const w = await tenantOf();
    const people = { ann: await person(w, 'ann'), rob: await person(w, 'rob', [READER]) };
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
        [w.tenant.tenantId, JSON.stringify(limits)],
      ),
    );
    const day = new Date().toISOString().slice(0, 10);
    await platformApi().usage_add([
      { tenantId: w.tenant.tenantId, day, metric: 'records', value: records, set: true },
    ]);
    const written: UsageItem[] = [];
    const usage = async (batch: UsageItem[]) => {
      written.push(...batch);
    };
    const create = (who: Person, typeId = ORDER) =>
      ask(portal, w, who, 'create', { typeId, values: { [CUSTOMER_REF]: who.account } });
    const portal = portalApp({ usage });
    return { w, ...people, create, written };
  }

  it('at the limit: FORBIDDEN without the right, NOT_FOUND for no type, else 402 without a number', async () => {
    const { w, ann, rob, create } = await limited(
      { 'records.count': 7341, 'limits.enforce': 1 },
      7352,
    );
    const without = await create(rob);
    expect([without.status, without.code]).toEqual([403, 'FORBIDDEN']);
    const nothing = await create(ann, newId());
    expect([nothing.status, nothing.code]).toEqual([404, 'NOT_FOUND']);
    const refused = await create(ann);
    expect(refused.status).toBe(402);
    // The whole body: a code, its status and its message; no key, no amount and no limit.
    expect(refused.data).toEqual({
      defined: false,
      code: 'QUOTA_EXCEEDED',
      status: 402,
      message: 'Quota used up',
    });
    expect(await all(w, ORDER)).toEqual([]);
  });

  it('under the limit the create goes through', async () => {
    const { w, ann, create } = await limited({ 'records.count': 7341, 'limits.enforce': 1 }, 7340);
    expect((await create(ann)).status).toBe(200);
    expect(await all(w, ORDER)).toHaveLength(1);
  });

  it('observe: the create goes through and is counted; one that is refused is not', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { w, ann, rob, create, written } = await limited(
      { 'records.count': 3, 'limits.enforce': 0 },
      5,
    );
    const over = () => written.filter((i) => i.metric === 'over.records.count');
    expect((await create(rob)).status).toBe(403);
    expect(over()).toEqual([]);
    expect((await create(ann)).status).toBe(200);
    expect(over()).toEqual([expect.objectContaining({ tenantId: w.tenant.tenantId, value: 1 })]);
    expect(await all(w, ORDER)).toHaveLength(1);
  });
});
