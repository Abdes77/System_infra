// The configuration loader (step S034): a published configuration is usable through the record
// store at once, a new record type needs no database change, role changes show after the 30 s of
// the role cache and not before, and a draft is read only by a preview, which draws its pages: the
// schema and the policy stay the published ones, and a read-only preview refuses every write.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type FieldTypeKey, type RecordStore } from '@erp/records';
import type { Expr } from '@erp/records/expr';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  ConfigConflictReason,
  DraftOp,
  FieldBody,
  RecordTypeBody,
  RoleBody,
} from '../../src/index.ts';
import {
  applyDraftOps,
  getDraft,
  loadAccess,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import {
  CRM,
  docOf,
  id,
  publishFixtures,
  purgeTenants,
  type Tenant,
  tenantWith,
  userActor,
} from '../contract/helpers.ts';

const COMPANY = id('101');
const DEAL = id('102');
const ADMIN = id('501');
const SALES = id('502');
const FEATURES = ['core'];
/** The preview of a holder of `config.publish` with live actions: the whole draft, writable. */
const FULL = { stack: 'full', readOnly: false } as const;
const allow = { allow: true } as const;
const everything = { read: allow, create: allow, update: allow, delete: allow };

const eq = (field: string, value: string | number | boolean): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

/** The draft of a tenant after `ops`, published; returns the version. */
async function publishOps(t: Tenant, ops: DraftOp[], note = 'test'): Promise<number> {
  const draft = await getDraft(t.db);
  if (!draft) throw new Error('not provisioned');
  const after = await applyDraftOps(t.db, userActor, { expectedRev: draft.rev, ops });
  const info = await publish(t.db, userActor, {
    baseVersion: after.baseVersion,
    expectedRev: after.rev,
    note,
  });
  return info.version;
}
const addField = (fieldId: string, key: string, body: FieldBody): DraftOp => ({
  op: 'add',
  object: { id: fieldId, kind: 'field', key, body },
});
const adminRole = (): RoleBody => {
  const entry = docOf('crm-template-v1').objects.find((o) => o.id === ADMIN);
  return (entry as { body: RoleBody }).body;
};

async function storeFor(tenant: Tenant, userId: string, roles = createRoleCache()) {
  const access = await loadAccess({
    tenantId: tenant.tenantId,
    user: { id: userId },
    features: FEATURES,
    roles,
  });
  const store = createRecordStore({
    db: getTenantDb(tenant.tenantId),
    schema: access.schema,
    policy: access.policy,
    actor: { userId, staffId: null, requestId: 'loader-test' },
  });
  return { access, store };
}

beforeAll(async () => {
  await publishFixtures('crm-template-v1');
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('a field of each type added by a published draft', () => {
  const user = newId();
  const optionIds = [newId(), newId(), newId()];
  const fieldIds = {} as Record<string, string>;
  let tenant: Tenant;
  let store: RecordStore;

  const TYPES: FieldTypeKey[] = [
    'text',
    'longText',
    'number',
    'money',
    'date',
    'dateTime',
    'boolean',
    'choice',
    'multiChoice',
    'reference',
    'user',
    'email',
    'phone',
    'url',
  ];
  const body = (type: FieldTypeKey, order: number): FieldBody => ({
    typeId: DEAL,
    type,
    name: { en: `Extra ${type}` },
    order,
    ...(type === 'choice' || type === 'multiChoice'
      ? { options: optionIds.map((oid, i) => ({ id: oid, label: { en: `Option ${i}` } })) }
      : {}),
    ...(type === 'reference' ? { targetTypeId: COMPANY } : {}),
  });

  beforeAll(async () => {
    tenant = await tenantWith(docOf('tenant-empty'));
    await setUserRoles(tenant.db, userActor, user, [ADMIN]);
    const ops = TYPES.map((type, i) => {
      fieldIds[type] = newId();
      return addField(fieldIds[type] as string, `x_${type.toLowerCase()}`, body(type, 100 + i));
    });
    await publishOps(tenant, ops);
    resetLoaderCaches();
    store = (await storeFor(tenant, user)).store;
  });

  const f = (type: string): string => fieldIds[type] as string;

  it('the schema and the configuration have the new fields', async () => {
    const { access } = await storeFor(tenant, user);
    const deal = access.schema.types.find((t) => t.id === DEAL);
    for (const type of TYPES) {
      expect(deal?.fields.find((x) => x.id === f(type))?.type, type).toBe(type);
    }
    const resolved = access.config.recordTypes.find((t) => t.id === DEAL);
    expect(resolved?.fields.map((x) => x.id)).toEqual(
      expect.arrayContaining(TYPES.map((t) => f(t))),
    );
  });

  it('creates, filters, sorts and totals on them through the store', async () => {
    const company = await store.create(COMPANY, { values: { [id('201')]: 'Acme' } });
    const make = (title: string, n: number, cents: number, extra: Record<string, never> = {}) =>
      store.create(DEAL, {
        values: {
          [id('202')]: title,
          [f('text')]: `text ${title}`,
          [f('longText')]: `long ${title}`,
          [f('number')]: n,
          [f('money')]: { amount: cents, currency: 'EUR' },
          [f('date')]: `2026-0${n}-15`,
          [f('dateTime')]: `2026-0${n}-15T10:00:00Z`,
          [f('boolean')]: n % 2 === 0,
          [f('choice')]: optionIds[n % 3] as string,
          [f('multiChoice')]: [optionIds[0] as string, optionIds[n % 3] as string].filter(
            (x, i, all) => all.indexOf(x) === i,
          ),
          [f('reference')]: company.id,
          [f('user')]: user,
          [f('email')]: `d${n}@example.com`,
          [f('phone')]: `+1555000${n}`,
          [f('url')]: `https://example.com/${n}`,
          ...extra,
        },
      });
    const [one, two, three] = [
      await make('one', 1, 1000),
      await make('two', 2, 2500),
      await make('three', 3, 400),
    ];
    expect(one?.values[f('number')]).toBe(1);
    expect(two?.values[f('money')]).toEqual({ amount: 2500, currency: 'EUR' });

    const ids = (r: { rows: { id: string }[] }) => r.rows.map((x) => x.id);
    const byNumber = await store.list({
      typeId: DEAL,
      sort: [{ field: f('number'), dir: 'desc' }],
    });
    expect(ids(byNumber)).toEqual([three?.id, two?.id, one?.id]);
    expect(ids(await store.list({ typeId: DEAL, filter: eq(f('text'), 'text two') }))).toEqual([
      two?.id,
    ]);
    expect(ids(await store.list({ typeId: DEAL, filter: eq(f('boolean'), true) }))).toEqual([
      two?.id,
    ]);
    expect(
      ids(await store.list({ typeId: DEAL, filter: eq(f('email'), 'd3@example.com') })),
    ).toEqual([three?.id]);
    const multi: Expr = {
      v: 1,
      root: {
        op: 'hasAll',
        left: { field: f('multiChoice') },
        right: [{ value: optionIds[2] as string }],
      },
    };
    expect(ids(await store.list({ typeId: DEAL, filter: multi }))).toEqual([two?.id]);
    const byMoney = await store.list({
      typeId: DEAL,
      sort: [{ field: f('money'), dir: 'asc' }],
    });
    expect(ids(byMoney)).toEqual([three?.id, one?.id, two?.id]);

    const totals = await store.totals({
      typeId: DEAL,
      measures: [
        { fn: 'count' },
        { fn: 'sum', field: f('number') },
        { fn: 'sum', field: f('money') },
      ],
    });
    expect(totals.groups).toEqual([
      { key: null, values: [3, 6, [{ currency: 'EUR', amount: 3900 }]] },
    ]);
    const grouped = await store.totals({
      typeId: DEAL,
      groupBy: { field: f('boolean') },
      measures: [{ fn: 'sum', field: f('number') }],
    });
    expect(grouped.groups.map((g) => [g.key, g.values[0]])).toEqual(
      expect.arrayContaining([
        [true, 2],
        [false, 4],
      ]),
    );
  });
});

describe('a new record type', () => {
  it('takes records at once, with no database change', async () => {
    const user = newId();
    const tenant = await tenantWith(docOf('tenant-empty'));
    await setUserRoles(tenant.db, userActor, user, [ADMIN]);
    const before = await storeFor(tenant, user);
    expect(before.access.schema.types.map((t) => t.key)).toEqual(['company', 'deal']);

    const typeId = newId();
    const nameId = newId();
    const dueId = newId();
    const type: RecordTypeBody = {
      name: { en: 'Task' },
      pluralName: { en: 'Tasks' },
      storage: 'json',
      labelFieldId: nameId,
    };
    const role = adminRole();
    await publishOps(tenant, [
      { op: 'add', object: { id: typeId, kind: 'record_type', key: 'x_task', body: type } },
      addField(nameId, 'x_name', { typeId, type: 'text', name: { en: 'Name' }, order: 1 }),
      addField(dueId, 'x_due', { typeId, type: 'date', name: { en: 'Due' }, order: 2 }),
      {
        op: 'update',
        id: ADMIN,
        body: { ...role, rules: { ...role.rules, [typeId]: everything } },
      },
    ]);

    const after = await storeFor(tenant, user);
    expect(after.access.schema.types.map((t) => t.key)).toEqual(['company', 'deal', 'x_task']);
    expect(after.access.config.recordTypes.map((t) => t.key)).toEqual([
      'company',
      'deal',
      'x_task',
    ]);
    const task = await after.store.create(typeId, {
      values: { [nameId]: 'Write tests', [dueId]: '2026-12-24' },
    });
    expect(task.values).toEqual({ [nameId]: 'Write tests', [dueId]: '2026-12-24' });
    const listed = await after.store.list({ typeId, filter: eq(nameId, 'Write tests') });
    expect(listed.rows.map((r) => r.id)).toEqual([task.id]);
    expect(await after.store.labels(typeId, [task.id])).toEqual({ [task.id]: 'Write tests' });
  });
});

describe('role assignments', () => {
  it('a change shows after 30 s on the injected clock and not before', async () => {
    const user = newId();
    const tenant = await tenantWith(docOf('tenant-empty'));
    let clock = 1_000_000;
    const roles = createRoleCache({ now: () => clock });
    await setUserRoles(tenant.db, userActor, user, [SALES]);
    const load = () =>
      loadAccess({ tenantId: tenant.tenantId, user: { id: user }, features: FEATURES, roles });

    const first = await load();
    expect(first.config.heldRoleIds).toEqual([SALES]);
    expect(first.policy.types[COMPANY]?.create.allow).toBe(false);
    expect(first.config.grants.customize).toBe(false);

    await setUserRoles(tenant.db, userActor, user, [ADMIN]);
    clock += 29_999;
    const stale = await load();
    expect(stale.config.heldRoleIds).toEqual([SALES]);
    expect(stale.policy).toEqual(first.policy);

    clock += 1;
    const fresh = await load();
    expect(fresh.config.heldRoleIds).toEqual([ADMIN]);
    expect(fresh.policy.types[COMPANY]?.create.allow).toBe(true);
    expect(fresh.config.grants.customize).toBe(true);
  });

  it('nobody signed in holds no role and is allowed nothing', async () => {
    const tenant = await tenantWith(docOf('tenant-empty'));
    const access = await loadAccess({
      tenantId: tenant.tenantId,
      user: { id: null },
      features: FEATURES,
    });
    expect(access.config.recordTypes).toEqual([]);
    expect(access.config.heldRoleIds).toEqual([]);
    expect(access.schema.types.map((t) => t.key)).toEqual(['company', 'deal']);
  });
});

describe('what is loaded and kept', () => {
  it('keeps the published input per version and loads the next one after a publish', async () => {
    const tenant = await tenantWith(docOf('tenant-empty'));
    const first = await loadConfigInput(tenant.tenantId);
    expect(first).toMatchObject({
      version: 1,
      draft: false,
      pins: [{ templateId: CRM, version: 1 }],
    });
    expect(await loadConfigInput(tenant.tenantId)).toBe(first);
    const other = await tenantWith(docOf('tenant-empty'));
    expect((await loadConfigInput(other.tenantId)).layers[0]).toBe(first.layers[0]);

    const fieldId = newId();
    const version = await publishOps(tenant, [
      addField(fieldId, 'x_more', { typeId: DEAL, type: 'text', name: { en: 'More' }, order: 90 }),
    ]);
    const next = await loadConfigInput(tenant.tenantId);
    expect(next.version).toBe(version);
    expect(next).not.toBe(first);
    expect(next.layers[0]).toBe(first.layers[0]);
  });

  it('a draft is read only by a preview', async () => {
    const user = newId();
    const tenant = await tenantWith(docOf('tenant-empty'));
    await setUserRoles(tenant.db, userActor, user, [ADMIN]);
    const fieldId = newId();
    const draft = await getDraft(tenant.db);
    await applyDraftOps(tenant.db, userActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        addField(fieldId, 'x_draft', { typeId: DEAL, type: 'text', name: { en: 'D' }, order: 91 }),
      ],
    });
    const has = (a: Awaited<ReturnType<typeof loadAccess>>) =>
      a.schema.types.find((t) => t.id === DEAL)?.fields.some((x) => x.id === fieldId);
    const roles = createRoleCache();
    const base = { tenantId: tenant.tenantId, user: { id: user }, features: FEATURES, roles };
    expect(has(await loadAccess(base))).toBe(false);
    // The preview's stack is the draft; its schema and its record types stay the published ones.
    const previewed = await loadAccess({ ...base, preview: FULL });
    expect(has(previewed)).toBe(false);
    expect(JSON.stringify(previewed.config.recordTypes)).not.toContain(fieldId);
    // Only what is drawn has the field, marked; a request without a preview has no such answer.
    const marked = previewed.drawn?.recordTypes.flatMap((t) =>
      t.fields.filter((f) => f.unpublished),
    );
    expect(marked?.map((f) => f.id)).toEqual([fieldId]);
    expect((await loadAccess(base)).drawn).toBeUndefined();
    const stack = await loadConfigInput(tenant.tenantId, { preview: FULL });
    expect(stack.draft).toBe(true);
    expect(JSON.stringify(stack.doc)).toContain(fieldId);
    expect((await loadConfigInput(tenant.tenantId)).draft).toBe(false);
    // the stored published input did not take the draft
    expect(has(await loadAccess(base))).toBe(false);
  });

  it('a preview with no open draft is the published version', async () => {
    const tenant = await tenantWith(docOf('tenant-empty'));
    const published = await loadConfigInput(tenant.tenantId);
    expect(await loadConfigInput(tenant.tenantId, { preview: FULL })).toBe(published);
    for (const stack of ['full', 'pages'] as const) {
      const preview = { stack, readOnly: true };
      expect(await loadConfigInput(tenant.tenantId, { preview })).toBe(published);
    }
  });

  it('a pages preview takes only the pages of the draft; a read-only one refuses writes', async () => {
    const user = newId();
    const tenant = await tenantWith(docOf('tenant-empty'));
    await setUserRoles(tenant.db, userActor, user, [ADMIN]);
    const fieldId = newId();
    const pageId = newId();
    const draft = await getDraft(tenant.db);
    await applyDraftOps(tenant.db, userActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        addField(fieldId, 'x_draft', { typeId: DEAL, type: 'text', name: { en: 'D' }, order: 92 }),
        {
          op: 'add',
          object: {
            id: pageId,
            kind: 'page',
            key: 'x_draft_page',
            body: {
              title: { en: 'Draft page' },
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hi' } } },
            },
          },
        },
      ],
    });
    const roles = createRoleCache();
    const base = { tenantId: tenant.tenantId, user: { id: user }, features: FEATURES, roles };
    const pages = await loadAccess({ ...base, preview: { stack: 'pages', readOnly: false } });
    expect(pages.config.pages.some((p) => p.id === pageId)).toBe(true);
    const deal = pages.schema.types.find((t) => t.id === DEAL);
    expect(deal?.fields.some((x) => x.id === fieldId)).toBe(false);
    const loaded = await loadConfigInput(tenant.tenantId, {
      preview: { stack: 'pages', readOnly: true },
    });
    expect(loaded.version).toBe((await loadConfigInput(tenant.tenantId)).version);
    expect(loaded.draft).toBe(true);

    const own = await loadAccess(base);
    const readOnly = await loadAccess({ ...base, preview: { stack: 'full', readOnly: true } });
    for (const [typeId, policy] of Object.entries(readOnly.policy.types)) {
      expect(policy.read, typeId).toEqual(own.policy.types[typeId]?.read);
      for (const action of ['create', 'update', 'delete'] as const) {
        expect(policy[action], `${typeId} ${action}`).toEqual({ allow: false });
      }
    }
    expect(own.policy.types[DEAL]?.create.allow).toBe(true);
    expect(readOnly.config.pages.some((p) => p.id === pageId)).toBe(true);
    expect(readOnly.schema).toEqual(own.schema);
    expect(
      readOnly.schema.types.find((t) => t.id === DEAL)?.fields.some((x) => x.id === fieldId),
    ).toBe(false);
  });

  it('a tenant without a configuration is refused', async () => {
    const tenant = await tenantWith(null);
    const reason: ConfigConflictReason = 'not_provisioned';
    await expect(loadConfigInput(tenant.tenantId)).rejects.toMatchObject({ reason });
    await expect(
      loadAccess({ tenantId: tenant.tenantId, user: { id: null }, features: [] }),
    ).rejects.toMatchObject({ reason });
    await expect(loadConfigInput(tenant.tenantId, { preview: FULL })).rejects.toMatchObject({
      reason,
    });
  });
});
