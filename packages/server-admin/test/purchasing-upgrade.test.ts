// The CRM upgrade that brings purchasing (step T17OS11; design part 17; spec Q17.29): a tenant on the
// CRM version before track T17O, with changes and records of its own, is moved to the new version by
// staff through `upgrades.*` and keeps everything. The first describe is one story on one tenant, in
// the order staff meet it: plan, apply, the feature still off, the feature on with an order drafted,
// placed and received, the upgrade a second time. The second is a tenant whose stored document holds
// the bare key `is_supplier`, which no builder writes: nothing is applied until it is renamed.
//
// "The version before" is the template without the objects of `purchasing-objects.ts` (T17OS04), which
// is what track T15I left; invoices and products are in both versions. The template is the test's own,
// so the shared `crm` template other files seed is untouched. The pages of purchasing are not built
// yet (`autobuild/UI_DEFERRED.md`): nothing here looks for them.
import { join } from 'node:path';
import { contract, procedurePaths } from '@erp/api-contract';
import {
  type ConfigDoc,
  type ConfigObject,
  DRAFT_OPS_MAX,
  effectiveConfig,
  stackIssues,
} from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getPublished,
  loadConfigInput,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { seedTenant, signInAs, type TestSession, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import {
  purchasingIds,
  withoutPurchasing,
} from '../../config/test/templates/purchasing-objects.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

// ---------- the template before and after ----------

const after: ConfigDoc = readTemplate(join(templatesDir, 'crm')).doc;
const before = withoutPurchasing(after);
const NEW = purchasingIds(after);
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const idOf = (kind: string, key: string, typeId?: string): string => {
  const found = after.objects.find(
    (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
  );
  if (!found) throw new Error(`the CRM template has no ${kind} ${key}`);
  return found.id;
};
const COMPANY = idOf('record_type', 'company');
const PRODUCT = idOf('record_type', 'product');
const INVOICE = idOf('record_type', 'invoice');
const INVOICE_LINE = idOf('record_type', 'invoice_line');
const [ORDER, ORDER_LINE, RECEIPT, RECEIPT_LINE] = NEW.types as [string, string, string, string];
const ROLE = { admin: idOf('role', 'admin'), viewer: idOf('role', 'viewer') };
const isNew = (o: ConfigObject): boolean =>
  [...NEW.types, ...NEW.fields, NEW.role].includes(o.id) || NEW.types.includes(typeIdOf(o) ?? '');

type Rules = Record<string, Record<string, unknown>>;
const bodyIn = (doc: ConfigDoc, id: string): Record<string, unknown> => {
  const found = doc.objects.find((o) => o.id === id);
  if (!found) throw new Error(`no object ${id}`);
  return found.body as Record<string, unknown>;
};
const rulesIn = (doc: ConfigDoc, id: string): Rules => bodyIn(doc, id).rules as Rules;

/** Values by field key of the template, as the API takes them. */
const valuesOf = (typeId: string, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [idOf('field', key, typeId), value]),
  );
const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const en = (text: string) => ({ en: text });

// ---------- staff ----------

const staff = staffApp();
let owner: StaffTestSession;
let templateId = '';

interface Item {
  id: string;
  kind: string;
  key: string;
  change: string;
  units?: { unit: string; status: string; take: string }[];
}
interface Outcome {
  tenantId: string;
  ok: boolean;
  code?: string;
  issues?: { path: string; code: string }[];
  items?: Item[];
}
interface Answer {
  status: number;
  data: unknown;
}
const ok = async <T>(answer: Promise<Answer>, label: string): Promise<T> => {
  const { status, data } = await answer;
  expect(status, `${label} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
};
const staffCall = <T>(name: string, input: unknown): Promise<T> =>
  ok<T>(staff.call(name, input, owner.cookie), name);

/** `upgrades.plan` or `upgrades.apply` of one tenant to version 2. */
async function upgrade(name: 'plan' | 'apply', tenantId: string): Promise<Outcome> {
  const { results } = await staffCall<{ results: Outcome[] }>(`upgrades.${name}`, {
    tenantIds: [tenantId],
    target: { templateId, version: 2 },
  });
  expect(results.map((r) => r.tenantId)).toEqual([tenantId]);
  resetLoaderCaches();
  return results[0] as Outcome;
}

// ---------- a tenant ----------

const actor = { userId: null, staffId: null, requestId: 'purchasing-upgrade-test' };
const tenants: string[] = [];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Member {
  userId: string;
  call: (path: string, input?: unknown) => Promise<Answer>;
}
interface Customer {
  tenantId: string;
  member: Record<string, Member>;
}

/** An organization on version 1 with one signed-in member per entry of `roles`; the first owns it. */
async function customer(
  storage: 1 | 2,
  doc: ConfigDoc['objects'],
  roles: Record<string, string>,
): Promise<Customer> {
  const mark = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const email = (name: string) => `${name}.${mark}@example.test`;
  const seeded = await seedTenant({
    subdomain: `pur${mark}`,
    plan: 'standard',
    users: Object.keys(roles).map(email),
  });
  tenants.push(seeded.tenantId);
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: after.schemaVersion, objects: doc },
    storage,
  });
  const member: Customer['member'] = {};
  for (const [name, role] of Object.entries(roles)) {
    const userId = seeded.users[email(name)] as string;
    await setUserRoles(db, actor, userId, [role]);
    const session: TestSession = await signInAs(email(name), seeded.host);
    // An app of its own for each call: what staff or an admin changed counts at once.
    const call: Member['call'] = (path, input) =>
      testApp({ roles: createRoleCache({ ttlMs: 0 }) })
        .as(session, seeded.host)
        .call(path, input);
    member[name] = { userId, call };
  }
  return { tenantId: seeded.tenantId, member };
}

/** Statements in a tenant as the owner of the tables. */
const asOwner = <T = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows as T[];
  });

/** Every stored record of the tenant, whole, as the database writes it down, with its history. */
async function storedRecords(tenantId: string): Promise<Record<string, string[]>> {
  const { records } = await recordTablesOf(getTenantDb(tenantId));
  const tables = {
    records,
    invoices: 'tenant.rt_invoice',
    invoiceLines: 'tenant.rt_invoice_line',
    history: 'tenant.record_versions',
  };
  const out: Record<string, string[]> = {};
  for (const [name, table] of Object.entries(tables)) {
    const text = `select r::text as row from ${table} r where r.tenant_id = $1::uuid order by 1`;
    out[name] = (await asOwner<{ row: string }>(tenantId, text, [tenantId])).map((r) => r.row);
  }
  return out;
}

/** The live objects of the tenant, by id, without what an override says of the layer below. */
async function live(tenantId: string): Promise<Map<string, unknown>> {
  const { objects } = effectiveConfig(await loadConfigInput(tenantId));
  return new Map(objects.map((o) => [o.id, { kind: o.kind, key: o.key, body: o.body }]));
}
const issuesOf = async (tenantId: string) => {
  const { layers, doc } = await loadConfigInput(tenantId);
  return stackIssues({ layers, doc });
};

async function create(
  by: Member,
  typeId: string,
  values: Record<string, unknown>,
): Promise<string> {
  const row = await ok<Row>(by.call('records.create', { typeId, values }), 'records.create');
  return row.id;
}
const get = async (by: Member, typeId: string, id: string): Promise<Row> => {
  const row = await ok<Row | null>(by.call('records.get', { typeId, id }), 'records.get');
  if (row === null) throw new Error(`no record ${id}`);
  return row;
};
async function change(
  by: Member,
  typeId: string,
  id: string,
  values: Record<string, unknown>,
): Promise<void> {
  const { version } = await get(by, typeId, id);
  const input = { typeId, id, expectedVersion: version, values };
  await ok(by.call('records.update', input), 'records.update');
}

const ownField = (
  id: string,
  typeId: string,
  key: string,
  name: string,
  type: 'text' | 'number' | 'boolean' = 'text',
) => ({
  id,
  kind: 'field' as const,
  key,
  body: { typeId, type, name: en(name), order: 900 },
});

beforeAll(async () => {
  owner = await signInStaff('owner');
  const key = `purup_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  templateId = (await staffCall<{ id: string }>('templates.create', { key, name: key })).id;
  let draftRev = 0;
  const empty: ConfigDoc = { schemaVersion: after.schemaVersion, objects: [] };
  for (const [n, [from, to]] of [[empty, before] as const, [before, after] as const].entries()) {
    const ops = opsBetween(from, to);
    for (let at = 0; at < ops.length; at += DRAFT_OPS_MAX) {
      const some = ops.slice(at, at + DRAFT_OPS_MAX);
      await staffCall('templates.draftApply', { templateId, draftRev, ops: some });
      draftRev += 1;
    }
    expect(await staffCall('templates.publish', { templateId })).toMatchObject({ version: n + 1 });
  }
}, 60_000);

afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

it('"before" is a sound CRM template with invoices and products, without anything of purchasing', () => {
  const layer = { templateId: newId(), version: 1, doc: before };
  expect(stackIssues({ layers: [layer], doc: { schemaVersion: 1, objects: [] } })).toEqual([]);
  const text = JSON.stringify(before);
  for (const o of after.objects.filter(isNew)) expect(text, o.key).not.toContain(o.id);
  // The words of the brief: the rule on the currency of a supplier has no id a filter would name.
  expect(text).not.toMatch(/supplier_currency|is_supplier|purchase_price|default_supplier/);
  for (const id of [COMPANY, PRODUCT, INVOICE, INVOICE_LINE]) {
    expect(before.objects.some((o) => o.id === id)).toBe(true);
  }
});

describe('a tenant on the CRM version before purchasing moves to the new one', () => {
  const OWN = { region: newId(), shelf: newId(), page: newId(), nav: newId() };
  const INDUSTRY = idOf('field', 'industry', COMPANY);
  const CODE = idOf('field', 'code', PRODUCT);
  const WEBSITE = idOf('field', 'website', COMPANY);
  let c: Customer;
  let admin: Member;
  let clerk: Member;
  const id = { company: '', supplier: '', product: '', invoice: '', line: '', entity: '' };
  /** What the tenant had before staff touched it. */
  let config: Map<string, unknown>;
  let records: Record<string, string[]>;
  let read: Row[];
  let order = '';
  let receipt = '';

  /** Staff turn a feature on or off for the tenant, on the staff page of its features and limits. */
  const turn = async (key: string, enabled: boolean) => {
    await staffCall('overrides.setFeature', { tenantId: c.tenantId, key, enabled });
  };
  const everyRecord = () =>
    Promise.all([
      get(admin, COMPANY, id.company),
      get(admin, COMPANY, id.supplier),
      get(admin, PRODUCT, id.product),
      get(admin, INVOICE, id.invoice),
      get(admin, INVOICE_LINE, id.line),
    ]);
  /** Every procedure of `purchasing.*` answers an admin what one of a feature that is off answers. */
  const expectNoPurchasing = async (of: { order: string; receipt: string }) => {
    const commandId = newId();
    const inputs: Record<string, unknown> = {
      'purchasing.orders.calculate': { id: of.order },
      'purchasing.orders.place': { id: of.order, expectedVersion: 1, commandId },
      'purchasing.orders.close': { id: of.order, commandId },
      'purchasing.orders.cancel': { id: of.order, commandId },
      'purchasing.receipts.fromOrder': { orderId: of.order, commandId },
      'purchasing.receipts.post': { id: of.receipt, expectedVersion: 1, commandId },
      'purchasing.receipts.reverse': { id: of.receipt, commandId },
    };
    const paths = procedurePaths(contract).filter((path) => path.startsWith('purchasing.'));
    expect(Object.keys(inputs).sort()).toEqual([...paths].sort());
    const off = await admin.call(paths[0] as string, inputs[paths[0] as string]);
    for (const path of paths) {
      const answer = await admin.call(path, inputs[path]);
      expect(answer, path).toEqual(off);
      expect(answer, path).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    }
  };

  beforeAll(async () => {
    c = await customer(2, [], { admin: ROLE.admin, clerk: ROLE.viewer });
    ({ admin, clerk } = c.member as Record<'admin' | 'clerk', Member>);
    for (const key of ['invoicing.core', 'money.entities']) await turn(key, true);
    const db = getTenantDb(c.tenantId);
    const viewer = rulesIn(before, ROLE.viewer);
    const root = { id: newId(), type: 'text', v: 1, settings: { text: en('Our own page') } };
    const draft = await applyDraftOps(db, actor, {
      expectedRev: 0,
      ops: [
        { op: 'add', object: ownField(OWN.region, COMPANY, 'x_region', 'Region') },
        { op: 'add', object: ownField(OWN.shelf, PRODUCT, 'x_shelf', 'Shelf', 'number') },
        {
          op: 'add',
          object: {
            id: OWN.page,
            kind: 'page',
            key: 'x_own_page',
            body: { title: en('Our own page'), params: [], vars: [], root },
          },
        },
        {
          op: 'add',
          object: {
            id: OWN.nav,
            kind: 'nav_item',
            key: 'x_nav_own',
            body: { label: en('Our own page'), order: 900, pageId: OWN.page },
          },
        },
        { op: 'update', id: INDUSTRY, body: { ...bodyIn(before, INDUSTRY), name: en('Branch') } },
        { op: 'update', id: CODE, body: { ...bodyIn(before, CODE), name: en('Article') } },
        // A rule of its own in a role the upgrade changes too: a viewer sees no website.
        {
          op: 'update',
          id: ROLE.viewer,
          body: {
            ...bodyIn(before, ROLE.viewer),
            rules: {
              ...viewer,
              [COMPANY]: { ...viewer[COMPANY], fields: { [WEBSITE]: 'hidden' } },
            },
          },
        },
      ] as never,
    });
    await publish(db, actor, { baseVersion: 1, expectedRev: draft.rev });
    resetLoaderCaches();

    const entity = { code: 'MAIN', name: 'Own AB', baseCurrency: 'SEK', country: 'SE' };
    const { id: made } = await ok<{ id: string }>(
      admin.call('money.entities.create', entity),
      'money.entities.create',
    );
    id.entity = made;
    const company = (name: string, region: string) =>
      create(admin, COMPANY, {
        ...valuesOf(COMPANY, {
          name,
          website: 'https://buyer.example.test',
          industry: 'technology',
          size: 's11_50',
          country: 'SE',
          vat_number: 'SE556677889901',
        }),
        [OWN.region]: region,
      });
    id.company = await company('Buyer AB', 'North');
    id.supplier = await company('Paper Mill AB', 'South');
    id.product = await create(admin, PRODUCT, {
      ...valuesOf(PRODUCT, {
        name: 'Paper',
        code: 'P-1',
        unit: 'C62',
        kind: 'goods',
        unit_price: SEK(19_900),
      }),
      [OWN.shelf]: 7,
    });
    id.invoice = await create(
      admin,
      INVOICE,
      valuesOf(INVOICE, {
        legal_entity: id.entity,
        customer: id.company,
        issue_date: '2026-06-15',
      }),
    );
    id.line = await create(
      admin,
      INVOICE_LINE,
      valuesOf(INVOICE_LINE, {
        invoice: id.invoice,
        position: 1,
        product: id.product,
        description: 'Paper',
        quantity: 3,
        unit_price: SEK(19_900),
      }),
    );

    expect(await issuesOf(c.tenantId)).toEqual([]);
    config = await live(c.tenantId);
    records = await storedRecords(c.tenantId);
    read = await everyRecord();
    expect(records.records?.length).toBeGreaterThanOrEqual(3);
    expect(records.invoices).toHaveLength(1);
    expect(records.history?.length).toBeGreaterThanOrEqual(5);
  }, 60_000);

  it('plans it without an issue: only what the template gained or changed is named', async () => {
    const plan = await upgrade('plan', c.tenantId);
    expect(plan).toMatchObject({ ok: true, issues: [] });
    const items = plan.items ?? [];
    const ids = (of: { id: string }[]) => of.map((o) => o.id).sort();
    expect(ids(items.filter((i) => i.change === 'added'))).toEqual(
      ids(after.objects.filter(isNew)),
    );
    const others = items.filter((i) => i.change !== 'added');
    expect(others.map((i) => [i.kind, i.key, i.change]).sort()).toEqual([
      ['record_type', 'company', 'changed'],
      ['role', 'admin', 'changed'],
      ['role', 'finance', 'changed'],
      ['role', 'viewer', 'merged'],
    ]);
    const both = others.flatMap((i) => i.units ?? []).filter((u) => u.status === 'both');
    expect(both, 'nothing to choose').toEqual([]);
    // The plan writes nothing.
    expect(await live(c.tenantId)).toEqual(config);
  });

  /** The whole configuration: the template's new version, and every own change on it. */
  async function expectUpgraded(): Promise<void> {
    expect(await issuesOf(c.tenantId)).toEqual([]);
    const now = await live(c.tenantId);
    const want = new Map<string, unknown>(
      after.objects.map((o) => [o.id, { kind: o.kind, key: o.key, body: o.body }]),
    );
    // The own objects and the two changed labels, which the new version did not touch.
    for (const own of [...Object.values(OWN), INDUSTRY, CODE]) want.set(own, config.get(own));
    const mine = config.get(ROLE.viewer) as { body: { rules: Rules } };
    want.set(ROLE.viewer, {
      kind: 'role',
      key: 'viewer',
      body: {
        ...bodyIn(after, ROLE.viewer),
        rules: { ...rulesIn(after, ROLE.viewer), [COMPANY]: mine.body.rules[COMPANY] },
      },
    });
    expect([...now.keys()].sort()).toEqual([...want.keys()].sort());
    for (const [objectId, wanted] of want) expect(now.get(objectId), objectId).toEqual(wanted);
  }

  it('applies: the types, the fields and the role arrive, and all the tenant had is as it was', async () => {
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect((await getPublished(getTenantDb(c.tenantId)))?.pins).toEqual([
      { templateId, version: 2 },
    ]);
    await expectUpgraded();
    const now = await live(c.tenantId);
    expect(now.get(INDUSTRY)).toMatchObject({ body: { name: en('Branch') } });
    expect(now.get(CODE)).toMatchObject({ body: { name: en('Article') } });
    for (const objectId of [...NEW.types, ...NEW.fields, NEW.role, OWN.page]) {
      expect(now.has(objectId), objectId).toBe(true);
    }
    // No record was written: not a value, a version, a time or a row of its history.
    expect(await storedRecords(c.tenantId)).toEqual(records);
    expect(await everyRecord()).toEqual(read);
  });

  it('keeps the own rule of a viewer, who gets the new types to read', async () => {
    const seen = await get(clerk, COMPANY, id.company);
    expect(seen.values).toMatchObject({ [OWN.region]: 'North' });
    expect(seen.values).not.toHaveProperty(WEBSITE);
    const list = await ok<{ rows: Row[] }>(
      clerk.call('records.list', { typeId: ORDER }),
      'records.list',
    );
    expect(list.rows).toEqual([]);
  });

  it('answers NOT_FOUND to every procedure of purchasing while the feature is off', async () => {
    await expectNoPurchasing({ order: newId(), receipt: newId() });
  });

  it('with the feature on, a member with the new role drafts an order, places it and receives it', async () => {
    await turn('purchasing.orders', true);
    await ok(
      admin.call('members.setRoles', { userId: clerk.userId, roleIds: [NEW.role] }),
      'members.setRoles',
    );
    // Nobody is a supplier by the upgrade: the admin says who is one.
    await change(admin, COMPANY, id.supplier, valuesOf(COMPANY, { is_supplier: true }));
    order = await create(
      clerk,
      ORDER,
      valuesOf(ORDER, {
        legal_entity: id.entity,
        supplier: id.supplier,
        order_date: '2026-06-15',
        currency: 'SEK',
      }),
    );
    for (const [n, [quantity, amount]] of [
      [3, 12_500],
      [2, 4_000],
    ].entries()) {
      await create(
        clerk,
        ORDER_LINE,
        valuesOf(ORDER_LINE, {
          order,
          position: n + 1,
          product: id.product,
          description: `Line ${n + 1}`,
          quantity,
          unit_price: SEK(amount as number),
        }),
      );
    }
    // 3 × 125.00 + 2 × 40.00.
    const total = SEK(45_500);
    const figures = await ok<{ netTotal: unknown; issues: unknown[] }>(
      clerk.call('purchasing.orders.calculate', { id: order }),
      'orders.calculate',
    );
    expect(figures).toMatchObject({ netTotal: total, issues: [] });
    const placed = await ok<Row>(
      clerk.call('purchasing.orders.place', {
        id: order,
        expectedVersion: (await get(clerk, ORDER, order)).version,
        commandId: newId(),
        expectedTotal: total,
      }),
      'orders.place',
    );
    expect(placed.values).toMatchObject(
      valuesOf(ORDER, { status: 'posted', net_total: total, receipt_state: 'none' }),
    );

    ({ id: receipt } = await ok<{ id: string }>(
      clerk.call('purchasing.receipts.fromOrder', { orderId: order, commandId: newId() }),
      'receipts.fromOrder',
    ));
    const received = await ok<Row>(
      clerk.call('purchasing.receipts.post', {
        id: receipt,
        expectedVersion: (await get(clerk, RECEIPT, receipt)).version,
        commandId: newId(),
      }),
      'receipts.post',
    );
    expect(received.values).toMatchObject(valuesOf(RECEIPT, { status: 'posted', order }));
    expect((await get(clerk, ORDER, order)).values).toMatchObject(
      valuesOf(ORDER, { receipt_state: 'full' }),
    );

    // The counters of each order line against the lines of its one posted receipt.
    const lines = await asOwner(
      c.tenantId,
      `select l.quantity::float8 as ordered, l.received_quantity::float8 as received,
              l.open_quantity::float8 as open, l.cancelled_quantity::float8 as cancelled,
              (select sum(r.quantity) from tenant.rt_purchase_receipt_line r
                where r.order_line_id = l.id and r.receipt_id = $2::uuid)::float8 as counted
         from tenant.rt_purchase_order_line l where l.order_id = $1::uuid order by l.position`,
      [order, receipt],
    );
    expect(lines).toEqual([
      { ordered: 3, received: 3, open: 0, cancelled: 0, counted: 3 },
      { ordered: 2, received: 2, open: 0, cancelled: 0, counted: 2 },
    ]);
    const rows = await clerk.call('records.list', { typeId: RECEIPT_LINE });
    expect((rows.data as { rows: Row[] }).rows).toHaveLength(2);
  }, 30_000);

  // An id nobody has is NOT_FOUND with the feature on too, so the proof needs documents that are there.
  it('answers NOT_FOUND for what is there too, as soon as the feature is off again', async () => {
    await turn('purchasing.orders', false);
    await expectNoPurchasing({ order, receipt });
    await turn('purchasing.orders', true);
    await ok(clerk.call('purchasing.orders.calculate', { id: order }), 'orders.calculate');
  });

  it('a second time, the upgrade changes nothing and says that the version is not newer', async () => {
    const db = getTenantDb(c.tenantId);
    const published = await getPublished(db);
    const now = await storedRecords(c.tenantId);
    for (const name of ['plan', 'apply'] as const) {
      const outcome = await upgrade(name, c.tenantId);
      expect(outcome, name).toMatchObject({ ok: false, code: 'CONFIG_FORMAT' });
      expect(JSON.stringify(outcome), name).toContain('not_newer');
    }
    expect(await getPublished(db)).toEqual(published);
    await expectUpgraded();
    expect(await storedRecords(c.tenantId)).toEqual(now);
  });
});

describe('a tenant whose own field on the company holds the key `is_supplier`', () => {
  const FIELD = newId();
  const IS_SUPPLIER = idOf('field', 'is_supplier', COMPANY);
  let c: Customer;
  let keeper: Member;
  let company = '';

  /** Writes the key into the stored document by hand; a builder only takes keys that start with `x_`. */
  async function rename(key: 'is_supplier' | 'x_is_supplier'): Promise<void> {
    const published = await getPublished(getTenantDb(c.tenantId));
    if (!published) throw new Error('nothing is published');
    const objects = published.doc.objects.map((o) => (o.id === FIELD ? { ...o, key } : o));
    await asOwner(
      c.tenantId,
      'update tenant.config_versions set doc = $2::jsonb where tenant_id = $1::uuid and version = $3',
      [c.tenantId, JSON.stringify({ ...published.doc, objects }), published.version],
    );
    resetLoaderCaches();
  }

  beforeAll(async () => {
    const allow = { allow: true };
    const all = { read: allow, create: allow, update: allow, delete: allow };
    const role = newId();
    const objects = [
      { ...ownField(FIELD, COMPANY, 'x_is_supplier', 'We buy from them', 'boolean'), rev: 1 },
      {
        id: role,
        kind: 'role',
        key: 'x_keeper',
        rev: 1,
        body: { name: en('Keeper'), grants: {}, rules: { [COMPANY]: all } },
      },
    ] as ConfigObject[];
    c = await customer(1, objects, { keeper: role });
    keeper = c.member.keeper as Member;
    company = await create(keeper, COMPANY, {
      ...valuesOf(COMPANY, { name: 'Paper Mill AB' }),
      [FIELD]: true,
    });
    await rename('is_supplier');
  }, 60_000);

  it('is refused duplicate_key and nothing is applied; renamed, it goes through with every value', async () => {
    const db = getTenantDb(c.tenantId);
    const records = await storedRecords(c.tenantId);
    const [stored, had] = [await getPublished(db), await live(c.tenantId)];
    // Of two objects with one key the younger id is named: the tenant's, made by this run.
    const clash = ['duplicate_key', 'reserved_key'].map((code) => ({
      path: `objects.${FIELD}`,
      code,
    }));
    expect((await upgrade('plan', c.tenantId)).issues).toEqual(clash);
    const refused = await upgrade('apply', c.tenantId);
    expect(refused).toMatchObject({ ok: false, code: 'VALIDATION', issues: clash });
    expect(await getPublished(db)).toEqual(stored);
    expect(await live(c.tenantId)).toEqual(had);
    expect((await live(c.tenantId)).has(ORDER)).toBe(false);
    expect(await storedRecords(c.tenantId)).toEqual(records);

    await rename('x_is_supplier');
    expect(await upgrade('plan', c.tenantId)).toMatchObject({ ok: true, issues: [] });
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect(await issuesOf(c.tenantId)).toEqual([]);
    const now = await live(c.tenantId);
    expect(now.has(ORDER)).toBe(true);
    // Both stand side by side: the own field with its value, the template's empty.
    expect(now.get(FIELD)).toEqual({ ...(had.get(FIELD) as object), key: 'x_is_supplier' });
    expect(now.get(IS_SUPPLIER)).toMatchObject({ key: 'is_supplier' });
    expect(await storedRecords(c.tenantId)).toEqual(records);
    const { values } = await get(keeper, COMPANY, company);
    expect(values).toMatchObject({ [FIELD]: true });
    expect(values[IS_SUPPLIER] ?? null).toBeNull();
  });
});
