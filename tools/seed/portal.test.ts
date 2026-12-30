// The demonstration portal (TUI23S04), made in two workspaces of this file as `pnpm seed:portal`
// makes it in nordic and globex: a second run writes nothing, and Anna's role reads what her
// company has and nothing of Bo's, asked through the record store under the role.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ConfigDoc } from '../../packages/config/src/index.ts';
import { commitVersion, loadPortalAccess } from '../../packages/config/src/server/index.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { createRecordStore, type RecordStore } from '../../packages/records/src/index.ts';
import { effectivePolicy, type SchemaView } from '../../packages/records/src/model/index.ts';
import { seedTenant } from '../../packages/server/src/testing.ts';
import { tenantRows } from '../../packages/server/test/portal/link-rows.ts';
import {
  PORTAL_FIRST_CUSTOMER,
  PORTAL_PEOPLE,
  PORTAL_SEED_FEATURES,
  portalSeed,
  STAFF_PAGE_TITLE,
  seedPortal,
} from './portal.mjs';
import { readTemplate, seedTemplate, templatesDir } from './templates.mjs';

const actor = { userId: null, staffId: null, requestId: 'portal-seed-test' };
const companies = {
  nordic: { tenantId: '', ownerId: '' },
  globex: { tenantId: '', ownerId: '' },
};
let first: Record<string, string>[] = [];
let second: Record<string, string>[] = [];

const rows = async () => [
  await tenantRows(companies.nordic.tenantId),
  await tenantRows(companies.globex.tenantId),
];

beforeAll(async () => {
  const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
  const template = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  const admin = crm.doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
  for (const name of ['nordic', 'globex'] as const) {
    const mark = Math.random().toString(36).slice(2, 8);
    const email = `admin-${mark}@portal-seed.test`;
    const tenant = await seedTenant({
      subdomain: `${name}${mark}`,
      plan: 'standard',
      users: [email],
    });
    companies[name] = { tenantId: tenant.tenantId, ownerId: tenant.users[email] as string };
    const db = getTenantDb(tenant.tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId: crm.id, version: template.version }],
      doc: { schemaVersion: crm.doc.schemaVersion, objects: [] },
    });
    await setUserRoles(db, actor, companies[name].ownerId, [admin?.id as string]);
  }
  await seedPortal(companies);
  first = await rows();
  await seedPortal(companies);
  second = await rows();
}, 120_000);

/** The access of a person of nordic, as the portal builds it from their row. */
function portalAccess(person: keyof typeof PORTAL_PEOPLE) {
  const id = portalSeed.nordic;
  const customer = PORTAL_PEOPLE[person].customer;
  return loadPortalAccess({
    tenantId: companies.nordic.tenantId,
    portalUser: {
      id: id[person],
      recordId: customer === null ? null : id[customer],
      roleIds: customer === null ? [] : [id.x_customer],
    },
    features: PORTAL_SEED_FEATURES,
  });
}

/** The record store of a person of nordic, under their role. */
async function portalStore(
  person: keyof typeof PORTAL_PEOPLE,
): Promise<{ store: RecordStore; schema: SchemaView }> {
  const access = await portalAccess(person);
  const store = createRecordStore({
    db: getTenantDb(companies.nordic.tenantId),
    schema: access.schema,
    policy: effectivePolicy(access.policy, access.schema),
    actor: { userId: portalSeed.nordic[person], staffId: null, requestId: 'portal-seed-test' },
    actorOrgUnitId: null,
  });
  return { store, schema: access.schema };
}

/** The ids of the rows of a type a store lists; none for a type it may not read. */
async function listed(store: RecordStore, typeId: string): Promise<string[]> {
  const found = await store.list({ typeId, limit: 200 }).catch((error: unknown) => {
    if ((error as Error).name === 'ForbiddenError') return { rows: [] };
    throw error;
  });
  return found.rows.map((r) => r.id).sort();
}

describe('seed:portal', () => {
  it('writes nothing a second time', () => {
    expect(first.map((t) => Object.keys(t).length > 20)).toEqual([true, true]);
    expect(second).toEqual(first);
  });

  it('gives nordic three people and globex nobody, and the portal only to nordic', async () => {
    const [nordic, globex] = first as [Record<string, string>, Record<string, string>];
    for (const { email } of Object.values(PORTAL_PEOPLE)) {
      expect(nordic.portal_users).toContain(email);
      expect(globex.portal_users).not.toContain(email);
    }
    expect(globex.portal_users).toBe('');
    expect(globex.portal_settings).toBe('');
    expect(nordic.portal_settings).not.toBe('');
    expect(PORTAL_FIRST_CUSTOMER).toEqual({ nordic: 'alpha', globex: 'gamma' });
  });

  it('gives nordic one ticket with a clean, a waiting and a blocked file', async () => {
    const id = portalSeed.nordic;
    const files = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [companies.nordic.tenantId]);
      const found = await c.query<{ id: string; status: string; record: string; gone: boolean }>(
        `select id::text as id, status, record_id::text as record, deleted_at is not null as gone
           from tenant.file_objects where tenant_id = $1::uuid order by id`,
        [companies.nordic.tenantId],
      );
      await c.query('commit');
      return found;
    });
    expect(Object.fromEntries(files.map((f) => [f.id, [f.status, f.record, f.gone]]))).toEqual({
      [id.file_clean]: ['clean', id.alpha_ticket, false],
      [id.file_waiting]: ['scanning', id.alpha_ticket, false],
      [id.file_blocked]: ['infected', id.alpha_ticket, true],
    });
  });

  it('lets Anna read her company, its quotes and tickets, and nothing of Bo', async () => {
    const id = portalSeed.nordic;
    const { store } = await portalStore('anna');
    expect(await listed(store, id.company)).toEqual([id.alpha]);
    expect(await listed(store, id.contact)).toEqual([id.alpha_contact]);
    expect(await listed(store, id.quote)).toEqual([id.alpha_quote, id.alpha_quote_2].sort());
    expect(await listed(store, id.quote_line)).toEqual(
      [id.alpha_line_1, id.alpha_line_2, id.alpha_line_3].sort(),
    );
    expect(await listed(store, id.x_ticket)).toEqual([id.alpha_ticket]);
    expect(await listed(store, id.deal)).toEqual([]);
    for (const [type, record] of [
      [id.company, id.beta],
      [id.quote, id.beta_quote],
      [id.quote_line, id.beta_line_1],
      [id.x_ticket, id.beta_ticket],
    ] as const) {
      expect(await store.get(type, record), record).toBeNull();
    }
    const bo = await portalStore('bo');
    expect(await listed(bo.store, id.quote)).toEqual([id.beta_quote]);
    expect(await listed(bo.store, id.x_ticket)).toEqual([id.beta_ticket]);
  });

  it('keeps the calculated total of a quote for Anna and no internal note of her ticket', async () => {
    const id = portalSeed.nordic;
    const { store, schema } = await portalStore('anna');
    // The value is written by the worker, which `pnpm test:portal` sees; here: it is hers to read.
    const total = schema.types
      .find((t) => t.id === id.quote)
      ?.fields.find((f) => f.key === 'total');
    expect(total?.computed?.stored).toBe(true);
    const access = await portalAccess('anna');
    expect(access.policy.types[id.quote]?.hidden).not.toContain(total?.id);
    expect(
      access.config.recordTypes.find((t) => t.id === id.quote)?.fields.map((f) => f.id),
    ).toContain(total?.id);
    const line = await store.get(id.quote_line, id.alpha_line_1);
    expect(Object.values(line?.values ?? {})).toContainEqual({ amount: 840000, currency: 'EUR' });
    const ticket = await store.get(id.x_ticket, id.alpha_ticket);
    expect(ticket?.values[id.x_status]).toBe('open');
    expect(ticket?.values[id.x_files]).toEqual([id.file_clean, id.file_waiting, id.file_blocked]);
    expect(Object.keys(ticket?.values ?? {})).not.toContain(id.x_internal_note);
    expect(access.policy.types[id.x_ticket]?.hidden).toContain(id.x_internal_note);
    expect(JSON.stringify(ticket)).not.toContain('finance');
    // Her own ticket is hers to change.
    expect(ticket?.createdBy).toBe(id.anna);
  });

  it('gives a person without a role nothing', async () => {
    const id = portalSeed.nordic;
    const { store } = await portalStore('nils');
    for (const type of [id.company, id.quote, id.x_ticket]) {
      expect(await listed(store, type), type).toEqual([]);
    }
  });

  it('keeps the page for members from a customer and opens the others to them', async () => {
    const id = portalSeed.nordic;
    const access = await portalAccess('anna');
    expect(access.config.pages.map((p) => p.id).sort()).toEqual(
      [
        id.x_portal_home,
        id.x_portal_quote,
        id.x_portal_tickets,
        id.x_portal_ticket,
        id.x_portal_ticket_new,
      ].sort(),
    );
    expect(JSON.stringify(access.config)).not.toContain(STAFF_PAGE_TITLE);
    const menu = JSON.stringify(access.config.navigation);
    expect(menu).toContain(id.x_portal_home);
    expect(menu).toContain(id.x_portal_tickets);
  });

  it('keeps a ticket of Anna with her company, whatever she writes into it', async () => {
    const id = portalSeed.nordic;
    const { store } = await portalStore('anna');
    const ticket = await store.get(id.x_ticket, id.alpha_ticket);
    const expectedVersion = ticket?.version as number;
    await expect(
      store.update(id.x_ticket, id.alpha_ticket, {
        expectedVersion,
        values: { [id.x_company]: id.beta },
      }),
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    const { store: bo } = await portalStore('bo');
    expect(await listed(bo, id.x_ticket)).toEqual([id.beta_ticket]);
    // What is hers to change, she changes.
    const saved = await store.update(id.x_ticket, id.alpha_ticket, {
      expectedVersion,
      values: { [id.x_text]: 'Does it arrive this week?' },
    });
    expect(saved.values[id.x_text]).toBe('Does it arrive this week?');
  });

  // Last: it takes Anna's ticket away.
  it('runs again after Anna deleted her ticket, and leaves it deleted', async () => {
    const id = portalSeed.nordic;
    const { store } = await portalStore('anna');
    const ticket = await store.get(id.x_ticket, id.alpha_ticket);
    await store.remove(id.x_ticket, id.alpha_ticket, {
      expectedVersion: ticket?.version as number,
    });
    const before = await rows();
    await seedPortal(companies);
    expect(await rows()).toEqual(before);
    expect(await store.get(id.x_ticket, id.alpha_ticket)).toBeNull();
  });
});
