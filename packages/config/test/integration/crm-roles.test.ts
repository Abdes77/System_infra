// The configuration milestone as one piece (step S036): the CRM template seeded the way
// `pnpm seed:templates` seeds it, a tenant provisioned on a pin of it, and each of its five roles
// resolved through the loader. Runs in one database (`pnpm test`) and in three (`pnpm test:split`).
import { join } from 'node:path';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import type { ConfigDoc, ConfigObject, ResolvedConfig } from '../../src/index.ts';
import { getPublished, loadAccess, resetLoaderCaches } from '../../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith, userActor } from '../contract/helpers.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as {
  id: string;
  key: string;
  doc: ConfigDoc;
};
const objects = crm.doc.objects as ConfigObject[];
const objectOf = (kind: ConfigObject['kind'], key: string, typeId?: string): ConfigObject => {
  const found = objects.find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o.body as { typeId?: string }).typeId === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found;
};
const DEAL = objectOf('record_type', 'deal').id;
const NAME = objectOf('field', 'name', DEAL).id;
const AMOUNT = objectOf('field', 'amount', DEAL).id;
const STAGE = objectOf('field', 'stage', DEAL).id;
const ROLES = {
  admin: objectOf('role', 'admin').id,
  sales: objectOf('role', 'sales').id,
  viewer: objectOf('role', 'viewer').id,
  finance: objectOf('role', 'finance').id,
  purchasing: objectOf('role', 'purchasing').id,
};
type RoleKey = keyof typeof ROLES;
const USERS: Record<RoleKey, string> = {
  admin: newId(),
  sales: newId(),
  viewer: newId(),
  finance: newId(),
  purchasing: newId(),
};
const FEATURES = ['core'];
const seedActor = { userId: null, staffId: null, requestId: 'config-integration-seed' };

let tenant: Tenant;
let version: number;

const accessOf = (role: RoleKey) =>
  loadAccess({
    tenantId: tenant.tenantId,
    user: { id: USERS[role] },
    features: FEATURES,
    roles: createRoleCache(),
  });
const dealOf = (config: ResolvedConfig) => config.recordTypes.find((t) => t.id === DEAL);

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  version = seeded.version;
  tenant = await tenantWith({ schemaVersion: 1, objects: [] }, [{ templateId: crm.id, version }]);
  for (const role of Object.keys(ROLES) as RoleKey[]) {
    await setUserRoles(tenant.db, userActor, USERS[role], [ROLES[role]]);
  }
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('a tenant pinned to the seeded crm template', () => {
  it('is provisioned on the pin of the seeded version', async () => {
    const published = await getPublished(tenant.db);
    expect(published?.version).toBe(1);
    expect(published?.pins).toEqual([{ templateId: crm.id, version }]);
  });

  it('resolves for admin: every record type, every deal field, the customize grant', async () => {
    const { config } = await accessOf('admin');
    expect(config.heldRoleIds).toEqual([ROLES.admin]);
    expect(config.grants.customize).toBe(true);
    expect(config.recordTypes.map((t) => t.key)).toEqual([
      'company',
      'contact',
      'deal',
      'inbox_conversation',
      'inbox_message',
      'interaction',
      'invoice',
      'invoice_line',
      'invoice_tax',
      'lead',
      'note',
      'product',
      'purchase_order',
      'purchase_order_line',
      'purchase_receipt',
      'purchase_receipt_line',
      'quote',
      'quote_line',
      'schedule_booking',
      'task',
    ]);
    const deal = dealOf(config);
    expect(deal?.fields.map((f) => f.id)).toContain(AMOUNT);
    expect(deal?.access).toEqual({
      read: { allow: true },
      create: { allow: true },
      update: { allow: true },
      delete: { allow: true },
    });
  });

  it('resolves for sales: the amount, own-record updates, no customize grant', async () => {
    const { config } = await accessOf('sales');
    expect(config.heldRoleIds).toEqual([ROLES.sales]);
    expect(config.grants.customize).not.toBe(true);
    const deal = dealOf(config);
    expect(deal?.fields.map((f) => f.id)).toContain(AMOUNT);
    expect(deal?.access.read).toEqual({ allow: true });
    expect(deal?.access.update.allow).toBe(true);
    expect(deal?.access.update).toHaveProperty('when');
  });

  it('resolves for viewer: read only, and no deal amount anywhere in the result', async () => {
    const { config, schema } = await accessOf('viewer');
    expect(config.heldRoleIds).toEqual([ROLES.viewer]);
    expect(config.grants.customize).not.toBe(true);
    const deal = dealOf(config);
    expect(deal).toBeDefined();
    expect(deal?.fields.map((f) => f.key)).not.toContain('amount');
    expect(deal?.fields.map((f) => f.id)).toContain(NAME);
    expect(deal?.access).toEqual({
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
    });
    // §5.8: no definition, id or condition of a hidden field in recordTypes; §5.9 keeps page roots as stored.
    expect(JSON.stringify(config.recordTypes)).not.toContain(AMOUNT);
    // The schema the record store takes still has the field: hiding is the policy's job.
    const schemaDeal = schema.types.find((t) => t.id === DEAL);
    expect(schemaDeal?.fields.map((f) => f.id)).toContain(AMOUNT);
  });

  it('resolves for finance (T15IS14): invoices, products and customers, and what is bought', async () => {
    const { config, policy } = await accessOf('finance');
    expect(config.heldRoleIds).toEqual([ROLES.finance]);
    expect(Object.values(config.grants)).not.toContain(true);
    expect(config.recordTypes.map((t) => t.key)).toEqual([
      'company',
      'contact',
      'invoice',
      'invoice_line',
      'invoice_tax',
      'product',
      'purchase_order',
      'purchase_order_line',
      'purchase_receipt',
      'purchase_receipt_line',
    ]);
    const invoice = objectOf('record_type', 'invoice').id;
    // `export` is what the role reads (permissions.md §2.2).
    const allow = { allow: true };
    expect(policy.types[invoice]?.actions).toEqual({ export: allow, post: allow, pay: allow });
    const company = config.recordTypes.find((t) => t.key === 'company');
    expect(company?.access).toEqual({
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
    });
  });

  it('resolves for purchasing (T17OS04): orders, receipts, products and companies, nothing else', async () => {
    const { config, policy } = await accessOf('purchasing');
    expect(config.heldRoleIds).toEqual([ROLES.purchasing]);
    expect(Object.values(config.grants)).not.toContain(true);
    expect(config.recordTypes.map((t) => t.key)).toEqual([
      'company',
      'product',
      'purchase_order',
      'purchase_order_line',
      'purchase_receipt',
      'purchase_receipt_line',
    ]);
    // `post` on the two documents alone; `export` beside it is what the role reads (§2.2).
    const post = { export: { allow: true }, post: { allow: true } };
    for (const { key, id } of config.recordTypes) {
      const document = key === 'purchase_order' || key === 'purchase_receipt';
      expect(policy.types[id]?.actions, key).toEqual(document ? post : undefined);
    }
  });

  it('keeps the amount out of what the viewer reads through the record store', async () => {
    const storeOf = async (role: RoleKey) => {
      const access = await accessOf(role);
      return createRecordStore({
        db: getTenantDb(tenant.tenantId),
        schema: access.schema,
        policy: access.policy,
        actor: { userId: USERS[role], staffId: null, requestId: `config-integration-${role}` },
      });
    };
    const created = await (await storeOf('admin')).create(DEAL, {
      values: {
        [NAME]: 'Big deal',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 125000, currency: 'EUR' },
      },
    });
    expect(created.values[AMOUNT]).toEqual({ amount: 125000, currency: 'EUR' });
    const seen = await (await storeOf('viewer')).get(DEAL, created.id);
    expect(seen?.values[NAME]).toBe('Big deal');
    expect(seen?.values).not.toHaveProperty(AMOUNT);
    const sales = await (await storeOf('sales')).get(DEAL, created.id);
    expect(sales?.values[AMOUNT]).toEqual({ amount: 125000, currency: 'EUR' });
  });
});
