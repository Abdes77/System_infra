// The CRM upgrade that brings products and invoices (step T15IS15; design part 15; spec Q15.72): a
// tenant on the CRM version before track T15I, with changes, a type and records of its own, is moved
// to the new version by staff through `upgrades.*` and keeps everything. The first describe is one
// story on one tenant, in the order staff meet it: plan, apply, roll back, apply again, switch the
// feature on, assign the role `finance`, post and pay an invoice, roll back with that invoice there
// and apply again. The second is a tenant on storage 1 that changed the company and the role
// `admin`, which it therefore holds as a whole: it gets the types, and not the new rules of those
// two until an admin adds them. The third is a tenant whose stored document holds the bare keys
// `product`, `country` and `vat_number`, which no builder writes: nothing is applied until they are
// renamed. The fourth is a tenant that has invoices and not yet the place of a service (T15IS16b).
// The fifth has a role of its own that hides what carries the tag `financial`, which the amounts of
// the new types do (T15IS17).
// "The version before" is the template as it is without the objects of this file's own list. The
// template is the test's own, so the shared `crm` template other files seed is untouched.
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
  getDraft,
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
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { ensureFeatures } from './overrides/support.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

// ---------- the template before and after ----------

const after = readTemplate(join(templatesDir, 'crm')).doc;
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const idOf = (doc: ConfigDoc, kind: string, key: string, typeId?: string): string => {
  const found = doc.objects.find(
    (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
  );
  if (!found) throw new Error(`the CRM template has no ${kind} ${key}`);
  return found.id;
};
const COMPANY = idOf(after, 'record_type', 'company');
const DEAL = idOf(after, 'record_type', 'deal');
const QUOTE = idOf(after, 'record_type', 'quote');
const INVOICE = idOf(after, 'record_type', 'invoice');
const LINE = idOf(after, 'record_type', 'invoice_line');
const PRODUCT = idOf(after, 'record_type', 'product');
const NEW_TYPES = [PRODUCT, INVOICE, LINE, idOf(after, 'record_type', 'invoice_tax')];
const FINANCE = idOf(after, 'role', 'finance');
const COMPANY_FIELDS = [
  'vat_number',
  'registration_number',
  'country',
  'billing_address',
  'billing_email',
  'peppol_id',
  'payment_terms_days',
].map((key) => idOf(after, 'field', key, COMPANY));
const ROLE = {
  admin: idOf(after, 'role', 'admin'),
  sales: idOf(after, 'role', 'sales'),
  viewer: idOf(after, 'role', 'viewer'),
};
const isNew = (o: ConfigObject): boolean =>
  [...NEW_TYPES, ...COMPANY_FIELDS, FINANCE].includes(o.id) ||
  NEW_TYPES.includes(typeIdOf(o) ?? '');

type Rules = Record<string, Record<string, unknown>>;
const rulesOf = (o: ConfigObject | undefined): Rules =>
  (o?.body as { rules: Rules } | undefined)?.rules ?? {};

const before: ConfigDoc = {
  ...after,
  objects: after.objects
    .filter((o) => !isNew(o))
    .map((o) => {
      if (o.id === COMPANY) {
        const { rules: _country, ...body } = o.body as Record<string, unknown>;
        return { ...o, body } as unknown as ConfigObject;
      }
      if (o.kind !== 'role') return o;
      const rules = Object.fromEntries(
        Object.entries(rulesOf(o)).filter(([typeId]) => !NEW_TYPES.includes(typeId)),
      );
      return { ...o, body: { ...o.body, rules } } as ConfigObject;
    }),
};

/** Values by field key of the template, as the API takes them. */
const valuesOf = (typeId: string, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [idOf(after, 'field', key, typeId), value]),
  );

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
async function upgrade(
  name: 'plan' | 'apply',
  tenantId: string,
  from = templateId,
): Promise<Outcome> {
  const { results } = await staffCall<{ results: Outcome[] }>(`upgrades.${name}`, {
    tenantIds: [tenantId],
    target: { templateId: from, version: 2 },
  });
  expect(results.map((r) => r.tenantId)).toEqual([tenantId]);
  resetLoaderCaches();
  return results[0] as Outcome;
}
async function rollBack(tenantId: string): Promise<void> {
  const { pins } = await staffCall<{ pins: unknown }>('upgrades.rollback', { tenantId });
  expect(pins).toEqual([{ templateId, version: 1 }]);
  resetLoaderCaches();
}

// ---------- a tenant ----------

const actor = { userId: null, staffId: null, requestId: 'invoicing-upgrade-test' };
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
  from = templateId,
): Promise<Customer> {
  const mark = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const email = (name: string) => `${name}.${mark}@example.test`;
  const seeded = await seedTenant({
    subdomain: `inv${mark}`,
    plan: 'standard',
    users: Object.keys(roles).map(email),
  });
  tenants.push(seeded.tenantId);
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: from, version: 1 }],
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

/** Every stored record of the tenant, whole, as the database writes it down. */
async function storedRecords(tenantId: string): Promise<string[]> {
  const { records } = await recordTablesOf(getTenantDb(tenantId));
  const rows = await asOwner<{ row: string }>(
    tenantId,
    `select r::text as row from ${records} r order by r.id`,
  );
  return rows.map((r) => r.row);
}
const DOCUMENT_TABLES = ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax', 'invoicing_payments'];
const storedDocuments = async (tenantId: string) =>
  Object.fromEntries(
    await Promise.all(
      DOCUMENT_TABLES.map(async (table) => [
        table,
        (
          await asOwner<{ row: string }>(
            tenantId,
            `select r::text as row from tenant.${table} r order by r.id`,
          )
        ).map((r) => r.row),
      ]),
    ),
  ) as Record<string, string[]>;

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
const get = (by: Member, typeId: string, id: string): Promise<Row | null> =>
  ok<Row | null>(by.call('records.get', { typeId, id }), 'records.get');
async function change(
  by: Member,
  typeId: string,
  id: string,
  values: Record<string, unknown>,
): Promise<Answer> {
  const { version } = (await get(by, typeId, id)) as Row;
  return by.call('records.update', { typeId, id, expectedVersion: version, values });
}

const en = (text: string) => ({ en: text });
const ownField = (id: string, typeId: string, key: string, name: string, order = 900) => ({
  id,
  kind: 'field' as const,
  key,
  body: { typeId, type: 'text' as const, name: en(name), order },
});

/** A template of the test's own whose versions 1, 2 and so on are `docs`; answers its id. */
async function published(...docs: ConfigDoc[]): Promise<string> {
  const key = `invup_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const { id } = await staffCall<{ id: string }>('templates.create', { key, name: key });
  let draftRev = 0;
  let from: ConfigDoc = { schemaVersion: after.schemaVersion, objects: [] };
  for (const [n, to] of docs.entries()) {
    const ops = opsBetween(from, to);
    for (let at = 0; at < ops.length; at += DRAFT_OPS_MAX) {
      const some = ops.slice(at, at + DRAFT_OPS_MAX);
      await staffCall('templates.draftApply', { templateId: id, draftRev, ops: some });
      draftRev += 1;
    }
    const answer = await staffCall('templates.publish', { templateId: id });
    expect(answer).toMatchObject({ version: n + 1 });
    from = to;
  }
  return id;
}

beforeAll(async () => {
  // No file may count on another having put these rows there first (T15US06).
  await ensureFeatures('invoicing.core', 'finance.tax', 'money.entities', 'money.packs');
  owner = await signInStaff('owner');
  templateId = await published(before, after);
}, 60_000);

afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

it('"before" is a sound CRM template without anything of invoices', () => {
  const layer = { templateId: newId(), version: 1, doc: before };
  expect(stackIssues({ layers: [layer], doc: { schemaVersion: 1, objects: [] } })).toEqual([]);
  const text = JSON.stringify(before);
  for (const o of after.objects.filter(isNew)) expect(text, o.key).not.toContain(o.id);
});

describe('a tenant on the CRM version before invoices moves to the new one', () => {
  const OWN = {
    region: newId(),
    country: newId(),
    vat: newId(),
    type: newId(),
    typeName: newId(),
    role: newId(),
    page: newId(),
    nav: newId(),
  };
  const INDUSTRY = idOf(before, 'field', 'industry', COMPANY);
  let c: Customer;
  let admin: Member;
  let sales: Member;
  let clerk: Member;
  const id = { company: '', plain: '', deal: '', quote: '', own: '' };
  /** What the tenant had before staff touched it. */
  let config: Map<string, unknown>;
  let records: string[];
  let shown: { pages: unknown; navigation: unknown }[];
  let invoice = '';
  let payment = '';
  let legalEntity = '';

  const screens = async (by: Member) => {
    const answer = await ok<{ config: { pages: unknown; navigation: unknown } }>(
      by.call('config.resolved'),
      'config.resolved',
    );
    const { pages, navigation } = answer.config;
    return { pages, navigation };
  };
  const everyScreen = () => Promise.all([admin, sales, clerk].map(screens));
  /** Staff turn a feature on or off for the tenant, on the staff page of its features and limits. */
  const turn = async (key: string, enabled: boolean) => {
    await staffCall('overrides.setFeature', { tenantId: c.tenantId, key, enabled });
  };
  const post = async (by: Member, documentId: string): Promise<Answer> => {
    const { version } = (await get(admin, INVOICE, documentId)) as Row;
    const input = { id: documentId, expectedVersion: version, commandId: newId() };
    return by.call('invoicing.documents.post', input);
  };
  /** Every procedure of `invoicing.*` answers an admin what one of a feature that is off answers. */
  const expectNoInvoicing = async (of: { invoice: string; payment: string; entity: string }) => {
    const commandId = newId();
    const inputs: Record<string, unknown> = {
      'invoicing.documents.calculate': { id: of.invoice },
      'invoicing.documents.post': { id: of.invoice, expectedVersion: 1, commandId },
      'invoicing.documents.credit': { id: of.invoice, commandId },
      'invoicing.payments.list': { documentId: of.invoice },
      'invoicing.payments.record': {
        documentId: of.invoice,
        paidOn: '2026-06-20',
        amount: { amount: 1, currency: 'SEK' },
        method: 'bank',
        commandId,
      },
      'invoicing.payments.void': { id: of.payment, reason: 'wrong' },
      'invoicing.settings.get': { legalEntityId: of.entity },
      'invoicing.settings.set': { legalEntityId: of.entity, patch: {} },
    };
    const paths = procedurePaths(contract).filter((path) => path.startsWith('invoicing.'));
    expect(Object.keys(inputs).sort()).toEqual([...paths].sort());
    const off = await admin.call('invoicing.settings.get', inputs['invoicing.settings.get']);
    for (const path of paths) {
      const answer = await admin.call(path, inputs[path]);
      expect(answer, path).toEqual(off);
      expect(answer, path).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    }
  };
  const value = (row: Row | null, key: string) => row?.values[idOf(after, 'field', key, INVOICE)];

  beforeAll(async () => {
    c = await customer(2, [], {
      admin: ROLE.admin,
      sales: ROLE.sales,
      clerk: ROLE.viewer,
    });
    ({ admin, sales, clerk } = c.member as Record<'admin' | 'sales' | 'clerk', Member>);
    const db = getTenantDb(c.tenantId);
    const bodyOf = (objectId: string) =>
      before.objects.find((o) => o.id === objectId)?.body as Record<string, unknown>;
    const salesRules = (bodyOf(ROLE.sales) as { rules: Rules }).rules;
    const allow = { allow: true };
    const root = { id: newId(), type: 'text', v: 1, settings: { text: en('Our own page') } };
    const type = { name: en('Product'), pluralName: en('Products'), storage: 'json' };
    const own = [
      ownField(OWN.region, COMPANY, 'x_region', 'Region'),
      ownField(OWN.country, COMPANY, 'x_country', 'Country', 901),
      ownField(OWN.vat, COMPANY, 'x_vat_number', 'VAT number', 902),
      { id: OWN.type, kind: 'record_type', key: 'x_product', body: type },
      ownField(OWN.typeName, OWN.type, 'x_name', 'Name'),
      {
        id: OWN.role,
        kind: 'role',
        key: 'x_storage',
        body: {
          name: en('Storage'),
          grants: {},
          rules: { [OWN.type]: { read: allow, create: allow, update: allow } },
        },
      },
      {
        id: OWN.page,
        kind: 'page',
        key: 'x_own_page',
        body: { title: en('Our own page'), params: [], vars: [], root },
      },
      {
        id: OWN.nav,
        kind: 'nav_item',
        key: 'x_nav_own',
        body: { label: en('Our own page'), order: 900, pageId: OWN.page },
      },
    ].map((object) => ({ op: 'add', object }));
    const draft = await applyDraftOps(db, actor, {
      expectedRev: 0,
      ops: [
        ...own,
        // Changed labels: of a field, and of the type the upgrade gives a rule.
        { op: 'update', id: INDUSTRY, body: { ...bodyOf(INDUSTRY), name: en('Branch') } },
        { op: 'update', id: COMPANY, body: { ...bodyOf(COMPANY), name: en('Customer') } },
        // `sales` may change every company and delete none; the rules on the own type are new.
        {
          op: 'update',
          id: ROLE.sales,
          body: {
            ...bodyOf(ROLE.sales),
            rules: {
              ...salesRules,
              [COMPANY]: { ...salesRules[COMPANY], update: allow, delete: { allow: false } },
              [OWN.type]: { read: allow },
            },
          },
        },
        {
          op: 'update',
          id: ROLE.admin,
          body: {
            ...bodyOf(ROLE.admin),
            rules: {
              ...(bodyOf(ROLE.admin) as { rules: Rules }).rules,
              [OWN.type]: { read: allow, create: allow, update: allow, delete: allow },
            },
          },
        },
      ] as never,
    });
    await publish(db, actor, { baseVersion: 1, expectedRev: draft.rev });
    resetLoaderCaches();

    id.company = await create(admin, COMPANY, {
      ...valuesOf(COMPANY, { name: 'Buyer AB' }),
      [OWN.region]: 'North',
      [OWN.country]: 'Sweden',
      [OWN.vat]: 'SE556677889901',
    });
    id.plain = await create(admin, COMPANY, valuesOf(COMPANY, { name: 'No country AB' }));
    id.own = await create(admin, OWN.type, { [OWN.typeName]: 'Shelf' });
    id.deal = await create(sales, DEAL, {
      ...valuesOf(DEAL, {
        name: 'A deal',
        company: id.company,
        amount: { amount: 120_000, currency: 'SEK' },
        stage: 'lead',
      }),
    });
    id.quote = await create(sales, QUOTE, valuesOf(QUOTE, { number: 'Q-1', deal: id.deal }));

    expect(await issuesOf(c.tenantId)).toEqual([]);
    config = await live(c.tenantId);
    records = await storedRecords(c.tenantId);
    shown = await everyScreen();
    expect(records.length).toBeGreaterThanOrEqual(5);
  }, 60_000);

  it('plans it without an issue: only what the template gained or changed is named', async () => {
    const plan = await upgrade('plan', c.tenantId);
    expect(plan).toMatchObject({ ok: true, issues: [] });
    const items = plan.items ?? [];
    const added = items.filter((i) => i.change === 'added').map((i) => i.id);
    expect(added.sort()).toEqual(
      after.objects
        .filter(isNew)
        .map((o) => o.id)
        .sort(),
    );
    // Three objects both sides changed, in different places: the tenant's units and the template's.
    const others = items.filter((i) => i.change !== 'added');
    expect(others.map((i) => [i.kind, i.key, i.change]).sort()).toEqual([
      ['record_type', 'company', 'merged'],
      ['role', 'admin', 'merged'],
      ['role', 'sales', 'merged'],
      ['role', 'viewer', 'changed'],
    ]);
    const both = others.flatMap((i) => i.units ?? []).filter((u) => u.status === 'both');
    expect(both, 'nothing to choose').toEqual([]);
    // The plan writes nothing.
    expect(await live(c.tenantId)).toEqual(config);
  });

  /** Point 1: what holds after each upgrade, whatever came before it. */
  async function expectUpgraded(): Promise<void> {
    expect(await issuesOf(c.tenantId)).toEqual([]);
    const now = await live(c.tenantId);
    for (const o of after.objects.filter(isNew)) {
      expect(now.get(o.id), o.key).toEqual({ kind: o.kind, key: o.key, body: o.body });
    }
    // Everything the tenant had is there as it was, but for the rules the template added.
    const template = (objectId: string) => after.objects.find((o) => o.id === objectId);
    for (const [objectId, was] of config) {
      const { kind, key, body } = was as { kind: string; key: string; body: { rules?: Rules } };
      const want =
        objectId === COMPANY
          ? { ...body, rules: rulesOf(template(COMPANY)) }
          : template(objectId)?.kind === 'role'
            ? {
                ...body,
                rules: {
                  ...body.rules,
                  ...Object.fromEntries(
                    NEW_TYPES.map((typeId) => [typeId, rulesOf(template(objectId))[typeId]]),
                  ),
                },
              }
            : body;
      expect(now.get(objectId), key).toEqual({ kind, key, body: want });
    }
    expect(now.size).toBe(config.size + after.objects.filter(isNew).length);
  }

  it('applies: the types and the role arrive, and what the tenant had is as it was', async () => {
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect((await getPublished(getTenantDb(c.tenantId)))?.pins).toEqual([
      { templateId, version: 2 },
    ]);
    await expectUpgraded();
    expect(await storedRecords(c.tenantId)).toEqual(records);
    expect((await live(c.tenantId)).get(COMPANY)).toMatchObject({ body: { name: en('Customer') } });
  });

  it('copies nothing: the own country, VAT number and type stay beside the new, empty ones', async () => {
    const row = (await get(admin, COMPANY, id.company)) as Row;
    expect(row.values).toMatchObject({
      [OWN.region]: 'North',
      [OWN.country]: 'Sweden',
      [OWN.vat]: 'SE556677889901',
    });
    for (const field of COMPANY_FIELDS) expect(row.values[field] ?? null, field).toBeNull();
    expect(await get(admin, OWN.type, id.own)).toMatchObject({
      values: { [OWN.typeName]: 'Shelf' },
    });
    const { rows } = await ok<{ rows: Row[] }>(
      admin.call('records.list', { typeId: PRODUCT }),
      'records.list',
    );
    expect(rows).toEqual([]);
  });

  it('shows nobody anything new, and every procedure of invoices is NOT_FOUND', async () => {
    const now = await everyScreen();
    expect(now).toEqual(shown);
    for (const typeId of NEW_TYPES) expect(JSON.stringify(now)).not.toContain(typeId);
    await expectNoInvoicing({ invoice: newId(), payment: newId(), entity: newId() });
  });

  it('saves a company without a country as before, and refuses one that is no code', async () => {
    const named = await change(admin, COMPANY, id.plain, valuesOf(COMPANY, { name: 'Renamed AB' }));
    expect(named.status, JSON.stringify(named.data)).toBe(200);
    // `sales` keeps its own rule: it may change a company of another, and delete none.
    const bySales = await change(sales, COMPANY, id.plain, valuesOf(COMPANY, { name: 'Plain AB' }));
    expect(bySales.status, JSON.stringify(bySales.data)).toBe(200);
    const gone = await sales.call('records.remove', {
      typeId: COMPANY,
      id: id.plain,
      expectedVersion: (bySales.data as Row).version,
    });
    expect(gone.status).toBe(403);
    const wrong = await change(admin, COMPANY, id.plain, valuesOf(COMPANY, { country: 'Sweden' }));
    expect(wrong.status).toBe(422);
    records = await storedRecords(c.tenantId);
  });

  it('rolls back before any invoice: the tenant is as before, and the upgrade can come again', async () => {
    await rollBack(c.tenantId);
    expect(await live(c.tenantId)).toEqual(config);
    expect(await issuesOf(c.tenantId)).toEqual([]);
    expect(await everyScreen()).toEqual(shown);
    expect(await storedRecords(c.tenantId)).toEqual(records);
    const named = await change(sales, COMPANY, id.plain, valuesOf(COMPANY, { name: 'Again AB' }));
    expect(named.status, JSON.stringify(named.data)).toBe(200);
    records = await storedRecords(c.tenantId);

    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    await expectUpgraded();
    expect(await storedRecords(c.tenantId)).toEqual(records);
  });

  it('lets nobody post before `finance` is assigned, but an admin; then an invoice is posted and paid', async () => {
    for (const key of ['invoicing.core', 'money.entities', 'money.packs']) await turn(key, true);
    const entity = await ok<{ id: string }>(
      admin.call('money.entities.create', {
        code: 'MAIN',
        name: 'Seller AB',
        baseCurrency: 'SEK',
        country: 'SE',
        vatNumber: 'SE556677889901',
      }),
      'money.entities.create',
    );
    legalEntity = entity.id;
    await ok(admin.call('money.packs.apply', { legalEntityId: entity.id }), 'money.packs.apply');
    // The admin fills the new field: nothing did it for them.
    const filled = await change(admin, COMPANY, id.company, valuesOf(COMPANY, { country: 'SE' }));
    expect(filled.status, JSON.stringify(filled.data)).toBe(200);

    const draft = async (by: Member) => {
      const made = await create(
        by,
        INVOICE,
        valuesOf(INVOICE, {
          legal_entity: entity.id,
          customer: id.company,
          issue_date: '2026-06-15',
        }),
      );
      for (const [n, amount] of [3_333, 10_001].entries()) {
        await create(
          by,
          LINE,
          valuesOf(LINE, {
            invoice: made,
            position: n + 1,
            description: `Line ${n + 1}`,
            quantity: 3,
            unit_price: { amount, currency: 'SEK' },
          }),
        );
      }
      return made;
    };
    const first = await draft(sales);
    for (const [name, by] of Object.entries({ sales, clerk })) {
      const refused = await post(by, first);
      expect(refused, name).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    const byAdmin = await post(admin, first);
    expect(byAdmin.status, JSON.stringify(byAdmin.data)).toBe(200);

    await ok(
      admin.call('members.setRoles', { userId: clerk.userId, roleIds: [ROLE.viewer, FINANCE] }),
      'members.setRoles',
    );
    invoice = await draft(clerk);
    const posted = await post(clerk, invoice);
    expect(posted.status, JSON.stringify(posted.data)).toBe(200);
    const row = await get(admin, INVOICE, invoice);
    expect(value(row, 'status')).toBe('posted');
    expect(value(row, 'number')).toEqual(expect.any(String));
    // Net 3 × 33.33 + 3 × 100.01 = 400.02, and 25 per cent of it.
    expect(value(row, 'total')).toEqual({ amount: 50_003, currency: 'SEK' });

    // KI2 on this posting: the lines, the tax rows and the header say the same in base currency.
    const [balance] = await asOwner<Record<string, string>>(
      c.tenantId,
      `select (select sum(net_base) from tenant.rt_invoice_line where invoice_id = i.id)::text as lines,
              (select sum(taxable_base) from tenant.rt_invoice_tax where invoice_id = i.id)::text as taxable,
              (select sum(tax_base) from tenant.rt_invoice_tax where invoice_id = i.id)::text as tax,
              net_total_base::text as net, tax_total_base::text as tax_total, total_base::text as total
         from tenant.rt_invoice i where id = $1::uuid`,
      [invoice],
    );
    expect(balance).toEqual({
      lines: '40002',
      taxable: '40002',
      net: '40002',
      tax: '10001',
      tax_total: '10001',
      total: '50003',
    });

    const recorded = await ok<{ id: string }>(
      clerk.call('invoicing.payments.record', {
        documentId: invoice,
        paidOn: '2026-06-20',
        amount: { amount: 50_003, currency: 'SEK' },
        method: 'bank',
        commandId: newId(),
      }),
      'invoicing.payments.record',
    );
    payment = recorded.id;
    expect(value(await get(admin, INVOICE, invoice), 'payment_state')).toBe('paid');
  });

  // An id nobody has is NOT_FOUND with the feature on too, so the proof needs an invoice, a payment
  // and a legal entity that are there.
  it('answers NOT_FOUND for what is there too, as soon as `invoicing.core` is off', async () => {
    const documents = await storedDocuments(c.tenantId);
    await turn('invoicing.core', false);
    await expectNoInvoicing({ invoice, payment, entity: legalEntity });
    expect(await storedDocuments(c.tenantId)).toEqual(documents);
    await turn('invoicing.core', true);
    await ok(admin.call('invoicing.settings.get', { legalEntityId: legalEntity }), 'settings.get');
  });

  it('rolls back with a posted invoice there: the document is kept out of sight, and is whole after the next upgrade', async () => {
    const documents = await storedDocuments(c.tenantId);
    const seen = await get(admin, INVOICE, invoice);
    expect(documents.rt_invoice).toHaveLength(2);
    expect(documents.invoicing_payments).toHaveLength(1);
    records = await storedRecords(c.tenantId);

    await rollBack(c.tenantId);
    expect(await live(c.tenantId)).toEqual(config);
    expect(await storedDocuments(c.tenantId)).toEqual(documents);
    expect(await storedRecords(c.tenantId)).toEqual(records);
    const [calculated, paid] = await Promise.all([
      admin.call('invoicing.documents.calculate', { id: invoice }),
      admin.call('invoicing.payments.list', { documentId: invoice }),
    ]);
    for (const answer of [calculated, paid]) expect(answer).toMatchObject({ status: 404 });

    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    await expectUpgraded();
    expect(await storedDocuments(c.tenantId)).toEqual(documents);
    expect(await get(admin, INVOICE, invoice)).toEqual(seen);
    // The role the clerk was given counts again too.
    const { payments } = await ok<{ payments: unknown[] }>(
      clerk.call('invoicing.payments.list', { documentId: invoice }),
      'invoicing.payments.list',
    );
    expect(payments).toHaveLength(1);
  });
});

describe('a tenant on storage 1 that changed the company and the role `admin`', () => {
  let c: Customer;
  let admin: Member;

  const liveBody = async (objectId: string) =>
    ((await live(c.tenantId)).get(objectId) as { body: Record<string, unknown> }).body;
  /** What an admin does in the builder: whole bodies, then publish. */
  async function change(bodies: Record<string, Record<string, unknown>>, baseVersion: number) {
    const db = getTenantDb(c.tenantId);
    const ops = Object.entries(bodies).map(([id, body]) => ({ op: 'update', id, body }));
    const expectedRev = (await getDraft(db))?.rev as number;
    const draft = await applyDraftOps(db, actor, { expectedRev, ops: ops as never });
    await publish(db, actor, { baseVersion, expectedRev: draft.rev });
    resetLoaderCaches();
  }

  beforeAll(async () => {
    c = await customer(1, [], { admin: ROLE.admin });
    admin = c.member.admin as Member;
    await change(
      {
        [COMPANY]: { ...(await liveBody(COMPANY)), name: en('Customer') },
        [ROLE.admin]: { ...(await liveBody(ROLE.admin)), name: en('Boss') },
      },
      1,
    );
    expect(await issuesOf(c.tenantId)).toEqual([]);
  }, 60_000);

  it('keeps both as they are, without their new rules, until an admin adds them', async () => {
    const own = [await liveBody(COMPANY), await liveBody(ROLE.admin)];
    const plan = await upgrade('plan', c.tenantId);
    expect(plan).toMatchObject({ ok: true, issues: [] });
    const kept = (plan.items ?? []).filter((i) => i.change === 'kept');
    expect(kept.map((i) => i.id).sort()).toEqual([COMPANY, ROLE.admin].sort());
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect(await issuesOf(c.tenantId)).toEqual([]);
    expect([await liveBody(COMPANY), await liveBody(ROLE.admin)]).toEqual(own);
    expect((await live(c.tenantId)).has(INVOICE)).toBe(true);

    // The admin may not make a product, and no rule of the company holds a country to its form.
    const product = valuesOf(PRODUCT, { name: 'Shelf' });
    const refused = await admin.call('records.create', { typeId: PRODUCT, values: product });
    expect(refused).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    await create(admin, COMPANY, valuesOf(COMPANY, { name: 'Buyer AB', country: 'Sweden' }));

    const added = (objectId: string, typeIds: string[]) => {
      const rules = rulesOf(after.objects.find((o) => o.id === objectId));
      return Object.fromEntries(typeIds.map((typeId) => [typeId, rules[typeId]]));
    };
    const adminRole = (await liveBody(ROLE.admin)) as { rules: Rules };
    const company = after.objects.find((o) => o.id === COMPANY);
    await change(
      {
        [COMPANY]: { ...(await liveBody(COMPANY)), rules: rulesOf(company) },
        [ROLE.admin]: {
          ...adminRole,
          rules: { ...adminRole.rules, ...added(ROLE.admin, NEW_TYPES) },
        },
      },
      (await getPublished(getTenantDb(c.tenantId)))?.version as number,
    );
    await create(admin, PRODUCT, product);
    const wrong = await admin.call('records.create', {
      typeId: COMPANY,
      values: valuesOf(COMPANY, { name: 'Other AB', country: 'Sweden' }),
    });
    expect(wrong.status).toBe(422);
  });
});

describe('a tenant whose stored document holds the bare keys of the new objects', () => {
  const TYPE = newId();
  const NAME = newId();
  const COUNTRY = newId();
  const VAT = newId();
  const KEYS = { [TYPE]: 'product', [COUNTRY]: 'country', [VAT]: 'vat_number' };
  let c: Customer;
  let company = '';
  let own = '';

  /** Writes the keys into the stored document by hand; `prefix` as a builder would have had them. */
  async function rename(prefix: '' | 'x_'): Promise<void> {
    const published = await getPublished(getTenantDb(c.tenantId));
    if (!published) throw new Error('nothing is published');
    const objects = published.doc.objects.map((o) =>
      o.id in KEYS ? { ...o, key: `${prefix}${KEYS[o.id]}` } : o,
    );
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
      { ...ownField(COUNTRY, COMPANY, 'x_country', 'Country'), rev: 1 },
      { ...ownField(VAT, COMPANY, 'x_vat_number', 'VAT number'), rev: 1 },
      {
        id: TYPE,
        kind: 'record_type',
        key: 'x_product',
        rev: 1,
        body: { name: en('Product'), pluralName: en('Products'), storage: 'json' },
      },
      { ...ownField(NAME, TYPE, 'x_name', 'Name'), rev: 1 },
      {
        id: role,
        kind: 'role',
        key: 'x_keeper',
        rev: 1,
        body: { name: en('Keeper'), grants: {}, rules: { [COMPANY]: all, [TYPE]: all } },
      },
    ] as ConfigObject[];
    c = await customer(1, objects, { keeper: role });
    const keeper = c.member.keeper as Member;
    company = await create(keeper, COMPANY, {
      ...valuesOf(COMPANY, { name: 'Buyer AB' }),
      [COUNTRY]: 'Sweden',
      [VAT]: 'SE556677889901',
    });
    own = await create(keeper, TYPE, { [NAME]: 'Shelf' });
    await rename('');
  }, 60_000);

  it('is refused duplicate_key and nothing is applied; renamed, it goes through with every value', async () => {
    const keeper = c.member.keeper as Member;
    const records = await storedRecords(c.tenantId);
    const db = getTenantDb(c.tenantId);
    const stored = await getPublished(db);
    const clash = Object.keys(KEYS)
      .sort()
      .flatMap((objectId) => [
        { path: `objects.${objectId}`, code: 'duplicate_key' },
        { path: `objects.${objectId}`, code: 'reserved_key' },
      ]);
    expect((await upgrade('plan', c.tenantId)).issues).toEqual(clash);
    const refused = await upgrade('apply', c.tenantId);
    expect(refused).toMatchObject({ ok: false, code: 'VALIDATION', issues: clash });
    expect(await getPublished(db)).toEqual(stored);
    expect((await live(c.tenantId)).has(INVOICE)).toBe(false);

    await rename('x_');
    expect(await upgrade('plan', c.tenantId)).toMatchObject({ ok: true, issues: [] });
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect(await issuesOf(c.tenantId)).toEqual([]);
    expect((await live(c.tenantId)).has(INVOICE)).toBe(true);
    expect(await storedRecords(c.tenantId)).toEqual(records);
    expect((await get(keeper, COMPANY, company))?.values).toMatchObject({
      [COUNTRY]: 'Sweden',
      [VAT]: 'SE556677889901',
    });
    expect((await get(keeper, TYPE, own))?.values).toMatchObject({ [NAME]: 'Shelf' });
  });
});

// The place of a service came to the template after invoices did (step T15IS16b).
describe('a tenant on the CRM version with invoices and without the place of a service', () => {
  const PLACES = [PRODUCT, LINE].map((typeId) => idOf(after, 'field', 'service_place', typeId));
  const between: ConfigDoc = {
    ...after,
    objects: after.objects.filter((o) => !PLACES.includes(o.id)),
  };
  let from = '';
  let c: Customer;
  let admin: Member;
  const id = { entity: '', app: '', posted: '', draft: '' };
  /** An invoice to a German consumer with an hour of the service, 100.00 SEK; answers its id. */
  const draft = async () => {
    const buyer = { buyer_name: 'Erika Mustermann', buyer_country: 'DE' };
    const header = { legal_entity: id.entity, issue_date: '2026-06-15', ...buyer };
    const made = await create(admin, INVOICE, valuesOf(INVOICE, header));
    const line = {
      invoice: made,
      product: id.app,
      description: 'App',
      quantity: 1,
      unit_price: { amount: 10_000, currency: 'SEK' },
    };
    await create(admin, LINE, valuesOf(LINE, line));
    return made;
  };
  const post = async (documentId: string) => {
    const { version } = (await get(admin, INVOICE, documentId)) as Row;
    const input = { id: documentId, expectedVersion: version, commandId: newId() };
    const row = await ok<Row>(admin.call('invoicing.documents.post', input), 'post');
    return row.values[idOf(after, 'field', 'total', INVOICE)];
  };
  const placeOf = async (documentId: string) =>
    (
      await asOwner<{ service_place: string; posted_tax_code: string | null }>(
        c.tenantId,
        `select service_place, posted_tax_code from tenant.rt_invoice_line
          where invoice_id = $1::uuid`,
        [documentId],
      )
    )[0];

  beforeAll(async () => {
    from = await published(between, after);
    c = await customer(2, [], { admin: ROLE.admin }, from);
    admin = c.member.admin as Member;
    for (const key of ['invoicing.core', 'finance.tax', 'money.entities', 'money.packs']) {
      await staffCall('overrides.setFeature', { tenantId: c.tenantId, key, enabled: true });
    }
    const seller = { code: 'MAIN', name: 'Seller AB', baseCurrency: 'SEK', country: 'SE' };
    const made = admin.call('money.entities.create', { ...seller, vatNumber: 'SE556677889901' });
    id.entity = (await ok<{ id: string }>(made, 'money.entities.create')).id;
    await ok(admin.call('money.packs.apply', { legalEntityId: id.entity }), 'money.packs.apply');
    const shop = { country: 'SE', scheme: 'oss', validFrom: '2026-01-01' };
    await ok(
      admin.call('finance.tax.registrations.create', { legalEntityId: id.entity, ...shop }),
      'finance.tax.registrations.create',
    );
    id.app = await create(admin, PRODUCT, valuesOf(PRODUCT, { name: 'App', kind: 'service' }));
  }, 60_000);

  it('is sound, posts as before, every service in the seller`s country, and is refused nothing', async () => {
    const layer = { templateId: newId(), version: 1, doc: between };
    expect(stackIssues({ layers: [layer], doc: { schemaVersion: 1, objects: [] } })).toEqual([]);
    id.posted = await draft();
    // 25 % of 100.00, though the company has a one-stop shop registration.
    expect(await post(id.posted)).toEqual({ amount: 12_500, currency: 'SEK' });
    expect(await placeOf(id.posted)).toEqual({ service_place: 'supplier', posted_tax_code: 'S25' });
    id.draft = await draft();
  });

  it('gets both fields by the upgrade; what is posted stays, and a draft follows its product', async () => {
    const plan = await upgrade('plan', c.tenantId, from);
    expect(plan).toMatchObject({ ok: true, issues: [] });
    expect((plan.items ?? []).map((i) => [i.id, i.change]).sort()).toEqual(
      PLACES.map((field) => [field, 'added']).sort(),
    );
    const documents = await storedDocuments(c.tenantId);
    expect(await upgrade('apply', c.tenantId, from)).toMatchObject({ ok: true });
    expect(await issuesOf(c.tenantId)).toEqual([]);
    expect(await storedDocuments(c.tenantId)).toEqual(documents);

    const calculated = () =>
      ok<{ total: number }>(
        admin.call('invoicing.documents.calculate', { id: id.draft }),
        'invoicing.documents.calculate',
      );
    // Nobody has said anything yet: as before.
    expect((await calculated()).total).toBe(12_500);
    const said = valuesOf(PRODUCT, { service_place: 'customer' });
    expect((await change(admin, PRODUCT, id.app, said)).status).toBe(200);
    // 19 %, the German rate.
    expect((await calculated()).total).toBe(11_900);
    expect(await post(id.draft)).toEqual({ amount: 11_900, currency: 'SEK' });
    expect(await placeOf(id.draft)).toEqual({
      service_place: 'customer',
      posted_tax_code: 'OSS_DE_STD',
    });
    expect(await placeOf(id.posted)).toEqual({ service_place: 'supplier', posted_tax_code: 'S25' });
  });
});

describe('a tenant whose own role hides the tag `financial`', () => {
  const OWN = { type: newId(), name: newId(), cost: newId(), role: newId(), twice: newId() };
  const AMOUNTS = after.objects.filter(
    (o) => typeIdOf(o) === INVOICE && (o.body as { tags?: string[] }).tags?.includes('financial'),
  );
  const allow = { allow: true };
  const roleBody = (types: string[]) => ({
    name: en('Storage'),
    grants: {},
    tagRules: { financial: 'hidden' },
    rules: Object.fromEntries(types.map((typeId) => [typeId, { read: allow }])),
  });
  let c: Customer;
  let admin: Member;
  let keeper: Member;

  async function change(ops: unknown[], baseVersion: number): Promise<void> {
    const db = getTenantDb(c.tenantId);
    const expectedRev = (await getDraft(db))?.rev ?? 0;
    const draft = await applyDraftOps(db, actor, { expectedRev, ops: ops as never });
    await publish(db, actor, { baseVersion, expectedRev: draft.rev });
    resetLoaderCaches();
  }

  beforeAll(async () => {
    c = await customer(2, [], { admin: ROLE.admin, keeper: ROLE.viewer });
    ({ admin, keeper } = c.member as Record<'admin' | 'keeper', Member>);
    const cost = { typeId: OWN.type, type: 'number', name: en('Cost'), order: 910 };
    const type = { name: en('Shelf'), pluralName: en('Shelves'), storage: 'json' };
    await change(
      [
        { id: OWN.type, kind: 'record_type', key: 'x_shelf', body: type },
        ownField(OWN.name, OWN.type, 'x_name', 'Name'),
        { id: OWN.cost, kind: 'field', key: 'x_cost', body: { ...cost, tags: ['financial'] } },
        { id: OWN.role, kind: 'role', key: 'x_storage', body: roleBody([OWN.type, COMPANY]) },
      ].map((object) => ({ op: 'add', object })),
      1,
    );
    await setUserRoles(getTenantDb(c.tenantId), actor, keeper.userId, [OWN.role]);
  }, 60_000);

  it('has nothing to choose, keeps its fields, and once given the invoice shows that role no amount, nor a formula over one', async () => {
    expect(AMOUNTS).toHaveLength(9);
    const own = [OWN.type, OWN.name, OWN.cost, OWN.role];
    const bodies = async () => {
      const now = await live(c.tenantId);
      return own.map((objectId) => now.get(objectId));
    };
    const before = await bodies();
    const plan = await upgrade('plan', c.tenantId);
    expect(plan).toMatchObject({ ok: true, issues: [] });
    const items = plan.items ?? [];
    expect(items.flatMap((i) => i.units ?? []).filter((u) => u.status === 'both')).toEqual([]);
    expect(items.filter((i) => own.includes(i.id) && i.change !== 'kept')).toEqual([]);
    expect(await upgrade('apply', c.tenantId)).toMatchObject({ ok: true });
    expect(await issuesOf(c.tenantId)).toEqual([]);
    expect(await bodies()).toEqual(before);

    const twice = {
      ...{ typeId: INVOICE, type: 'number', name: en('Twice'), order: 910 },
      computed: { formula: 'AMOUNT(total) * 2' },
    };
    await change(
      [
        { op: 'add', object: { id: OWN.twice, kind: 'field', key: 'x_twice', body: twice } },
        { op: 'update', id: OWN.role, body: roleBody([OWN.type, COMPANY, INVOICE]) },
      ],
      (await getPublished(getTenantDb(c.tenantId)))?.version as number,
    );
    for (const key of ['invoicing.core', 'money.entities', 'money.packs']) {
      await staffCall('overrides.setFeature', { tenantId: c.tenantId, key, enabled: true });
    }
    const entity = await ok<{ id: string }>(
      admin.call('money.entities.create', {
        ...{ code: 'MAIN', name: 'Seller AB', baseCurrency: 'SEK', country: 'SE' },
        vatNumber: 'SE556677889901',
      }),
      'money.entities.create',
    );
    await ok(admin.call('money.packs.apply', { legalEntityId: entity.id }), 'money.packs.apply');
    const id = await create(
      admin,
      INVOICE,
      valuesOf(INVOICE, {
        ...{ legal_entity: entity.id, buyer_name: 'Kim Berg', issue_date: '2026-06-15' },
      }),
    );
    await create(
      admin,
      LINE,
      valuesOf(LINE, {
        ...{ invoice: id, description: 'Work', quantity: 1 },
        unit_price: { amount: 10_000, currency: 'SEK' },
      }),
    );
    const { version } = (await get(admin, INVOICE, id)) as Row;
    const input = { id, expectedVersion: version, commandId: newId() };
    await ok(admin.call('invoicing.documents.post', input), 'invoicing.documents.post');

    const hidden = [...AMOUNTS.map((o) => o.id), OWN.twice];
    const whole = (await get(admin, INVOICE, id)) as Row;
    expect(Object.keys(whole.values)).toEqual(expect.arrayContaining(hidden));
    // `AMOUNT` counts in whole kronor: twice 125.00.
    expect(whole.values[OWN.twice]).toBe(250);
    const cut = (await get(keeper, INVOICE, id)) as Row;
    expect(cut.values).toMatchObject(valuesOf(INVOICE, { buyer_name: 'Kim Berg' }));
    for (const field of hidden) expect(cut.values).not.toHaveProperty(field);
  }, 60_000);
});
