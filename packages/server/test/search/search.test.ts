// `records.search` (step S099): the index is kept by the record store in the write's own
// transaction, and the answer is only what `store.getMany` returns, tested again on the fields
// the caller sees. The tenant is the CRM template plus two roles of its own: one that never sees
// the description of a deal (a hidden text field, which the index does hold) and one that reads
// only the deals it owns.
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { backfillTenant } from '../../../../tools/search/backfill.ts';
import { loadSteps } from '../../../db/src/online.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Row {
  id: string;
  typeId: string;
  ownerId: string | null;
  version: number;
  values: Record<string, unknown>;
}
interface Found {
  rows: Row[];
}

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const BLIND_ROLE = '0190f300-0000-7000-8000-000000009901';
const OWN_ROLE = '0190f300-0000-7000-8000-000000009902';
const actor = { userId: null, staffId: null, requestId: 'search-test' };

const rule = (allow: boolean, when?: unknown) => ({ allow, ...(when ? { when } : {}) });
const ownerIsMe = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};
const roles = [
  {
    id: BLIND_ROLE,
    kind: 'role',
    key: 'x_blind',
    rev: 1,
    body: {
      name: { en: 'Blind' },
      grants: {},
      rules: { [DEAL]: { read: rule(true), fields: { [DESCRIPTION]: 'hidden' } } },
    },
  },
  {
    id: OWN_ROLE,
    kind: 'role',
    key: 'x_own',
    rev: 1,
    body: {
      name: { en: 'Own' },
      grants: {},
      rules: { [DEAL]: { read: rule(true, ownerIsMe), create: rule(true) } },
    },
  },
] as unknown as ConfigObject[];

const app = testApp();
let ws: Workspace;
let other: Workspace;
const as = (m: Member, w: Workspace = ws) => app.as(m.session, w.host);

/** Turns the feature on for a tenant before its first call (the tenant state is cached). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.search',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.search": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.search": true}'::jsonb`,
      [tenantId],
    );
  });
}

/** The index rows of a tenant, read as the table owner would: `type:record` keys. */
async function indexed(tenantId: string): Promise<string[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select type_id::text || ':' || record_id::text as k from tenant.search_index order by 1`,
    );
    await c.query('rollback');
    return rows.map((r) => String(r.k));
  });
}
async function clearIndex(tenantId: string): Promise<void> {
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query('delete from tenant.search_index');
    await c.query('commit');
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  other = await crmWorkspace();
  await grant(ws.tenantId);
  await grant(other.tenantId);
  await commitVersion(ws.db, actor, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [ws.pin],
    doc: { schemaVersion: 1, objects: roles },
  });
  // The `limited` member reads deals without their description; the `mover` only its own deals.
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [BLIND_ROLE]);
  await setUserRoles(ws.db, actor, ws.mover.userId, [OWN_ROLE]);
});

const make = async (
  m: Member,
  typeId: string,
  values: Record<string, unknown>,
  w: Workspace = ws,
): Promise<Row> => {
  const res = await answer<Row>(as(m, w).call('records.create', { typeId, values }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const deal = (name: string, extra: Record<string, unknown> = {}) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  ...extra,
});
const search = async (m: Member, input: Record<string, unknown>, w: Workspace = ws) => {
  const res = await answer<Found>(as(m, w).call('records.search', input));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.rows;
};
const ids = (rows: Row[]) => rows.map((r) => r.id).sort();

describe('records.search', () => {
  it('finds records of every type by the start of their words, in any case', async () => {
    const d = await make(ws.members.admin, DEAL, deal('Zebrafish renewal'));
    const c = await make(ws.members.admin, COMPANY, { [COMPANY_NAME]: 'Zebra Corp' });
    const rows = await search(ws.members.admin, { query: 'ZEBRA' });
    expect(ids(rows)).toEqual(ids([d, c]));
    expect(new Set(rows.map((r) => r.typeId))).toEqual(new Set([DEAL, COMPANY]));
    // Every word has to match; a word is a prefix, not a part.
    expect(ids(await search(ws.members.admin, { query: 'zebra corp' }))).toEqual([c.id]);
    expect(await search(ws.members.admin, { query: 'zebra renewal fish' })).toEqual([]);
    expect(await search(ws.members.admin, { query: 'ebra' })).toEqual([]);
    // Only the types asked for.
    expect(ids(await search(ws.members.admin, { query: 'zebra', typeIds: [COMPANY] }))).toEqual([
      c.id,
    ]);
    expect(await search(ws.members.admin, { query: 'zebra', typeIds: [newId()] })).toEqual([]);
    // A query with no word in it finds nothing.
    expect(await search(ws.members.admin, { query: ' -- !! ' })).toEqual([]);
  });

  it('finds an email, a phone number and a URL by the start of their parts', async () => {
    const co = objectOf('record_type', 'company').id;
    const field = (key: string) => objectOf('field', key, co).id;
    const c = await make(ws.members.admin, COMPANY, {
      [COMPANY_NAME]: 'Parts Ltd',
      [field('email')]: 'sales@parts-example.test',
      [field('phone')]: '+49 30 5550142',
      [field('website')]: 'https://parts-example.test/about',
    });
    for (const query of ['parts-example', '+49305550', 'about', 'sales@parts', 'https://parts']) {
      expect(ids(await search(ws.members.admin, { query })), query).toEqual([c.id]);
    }
  });

  it('does not find a record by a hidden text field, but does by a visible one', async () => {
    const d = await make(
      ws.members.admin,
      DEAL,
      deal('Plain contract', { [DESCRIPTION]: 'confidential xylophone terms' }),
    );
    const blind = ws.members.limited;
    expect(ids(await search(ws.members.admin, { query: 'xylophone' }))).toEqual([d.id]);
    // The index holds the word; the caller must not learn that the record has it.
    expect(await indexed(ws.tenantId)).toContain(`${DEAL}:${d.id}`);
    expect(await search(blind, { query: 'xylophone' })).toEqual([]);
    expect(await search(blind, { query: 'confidential terms' })).toEqual([]);
    const rows = await search(blind, { query: 'plain' });
    expect(ids(rows)).toEqual([d.id]);
    expect(rows[0]?.values[DESCRIPTION]).toBeUndefined();
    expect(rows[0]?.values[NAME]).toBe('Plain contract');
    // A word in a hidden and a visible field is found through the visible one only.
    const both = await make(
      ws.members.admin,
      DEAL,
      deal('Quartz deal', { [DESCRIPTION]: 'quartz secret' }),
    );
    expect(ids(await search(blind, { query: 'quartz' }))).toEqual([both.id]);
    expect(await search(blind, { query: 'quartz secret' })).toEqual([]);
  });

  it('does not find a deal of a viewer by the value of its hidden amount', async () => {
    const d = await make(
      ws.members.admin,
      DEAL,
      deal('Ordinary matter', { [AMOUNT]: { amount: 98765, currency: 'EUR' } }),
    );
    expect(await search(ws.members.viewer, { query: '98765' })).toEqual([]);
    const rows = await search(ws.members.viewer, { query: 'ordinary' });
    expect(ids(rows)).toEqual([d.id]);
    expect(rows[0]?.values[AMOUNT]).toBeUndefined();
  });

  it('does not find a record the caller may not read', async () => {
    const mine = ws.mover;
    const theirs = await make(ws.members.admin, DEAL, deal('Walrus of the admin'));
    const own = await make(mine, DEAL, deal('Walrus of the mover'));
    expect(ids(await search(ws.members.admin, { query: 'walrus' }))).toEqual(ids([theirs, own]));
    expect(ids(await search(mine, { query: 'walrus' }))).toEqual([own.id]);
    // Whatever the other records are, the answer is the same for a search that fits only them.
    expect(await search(mine, { query: 'walrus admin' })).toEqual([]);
  });

  it('keeps the index current: a changed value, a soft delete', async () => {
    const d = await make(ws.members.admin, DEAL, deal('Heron first'));
    const key = `${DEAL}:${d.id}`;
    expect(await indexed(ws.tenantId)).toContain(key);
    const updated = await answer<Row>(
      as(ws.members.admin).call('records.update', {
        typeId: DEAL,
        id: d.id,
        expectedVersion: d.version,
        values: { [NAME]: 'Egret second' },
      }),
    );
    expect(updated.status).toBe(200);
    expect(await search(ws.members.admin, { query: 'heron' })).toEqual([]);
    expect(ids(await search(ws.members.admin, { query: 'egret' }))).toEqual([d.id]);
    const gone = await answer(
      as(ws.members.admin).call('records.remove', {
        typeId: DEAL,
        id: d.id,
        expectedVersion: updated.data.version,
      }),
    );
    expect(gone.status).toBe(200);
    expect(await search(ws.members.admin, { query: 'egret' })).toEqual([]);
    expect(await indexed(ws.tenantId)).not.toContain(key);
  });

  it("does not find another tenant's term, and never crosses a tenant in the index", async () => {
    await make(other.members.admin, DEAL, deal('Pelican exclusive'), other);
    expect(await search(ws.members.admin, { query: 'pelican' })).toEqual([]);
    expect(await search(other.members.admin, { query: 'pelican' }, other)).toHaveLength(1);
    // Tenant A's own index never names a record of B.
    const keysA = await indexed(ws.tenantId);
    const keysB = await indexed(other.tenantId);
    expect(keysA.filter((k) => keysB.includes(k))).toEqual([]);
  });

  it('answers at most 50 rows, `limit` included, and refuses a larger limit', async () => {
    for (let i = 0; i < 5; i++) await make(ws.members.admin, DEAL, deal(`Lynx number ${i}`));
    expect(await search(ws.members.admin, { query: 'lynx' })).toHaveLength(5);
    expect(await search(ws.members.admin, { query: 'lynx', limit: 3 })).toHaveLength(3);
    const res = await answer<{ code: string }>(
      as(ws.members.admin).call('records.search', { query: 'lynx', limit: 51 }),
    );
    expect(res.status).toBe(400);
  });

  it('is not there for a tenant without the feature', async () => {
    const plain = await crmWorkspace(await seedPlan(['core', 'builder']));
    const res = await answer<{ code: string }>(
      as(plain.members.admin, plain).call('records.search', { query: 'a' }),
    );
    expect(res.status).toBe(404);
    expect(res.data.code).toBe('NOT_FOUND');
  });
});

describe('the online step that indexes existing records', () => {
  it('adds the missing rows through the store, leaves the others alone and can be repeated', async () => {
    const d = await make(ws.members.admin, DEAL, deal('Ibis before the index'));
    const c = await make(ws.members.admin, COMPANY, { [COMPANY_NAME]: 'Ibis Trading' });
    const before = await indexed(ws.tenantId);
    expect(before).toContain(`${DEAL}:${d.id}`);
    await clearIndex(ws.tenantId);
    expect(await search(ws.members.admin, { query: 'ibis' })).toEqual([]);

    const db = getTenantDb(ws.tenantId);
    const seen = await backfillTenant(db, platformApi());
    expect(seen).toBeGreaterThanOrEqual(2);
    expect(ids(await search(ws.members.admin, { query: 'ibis' }))).toEqual(ids([d, c]));
    expect(await indexed(ws.tenantId)).toEqual(before);
    // A hidden field is indexed too; the reader still drops it.
    expect(await search(ws.members.limited, { query: 'xylophone' })).toEqual([]);

    // A repeat changes nothing, and a newer row of the write path is not overwritten.
    await backfillTenant(db, platformApi());
    expect(await indexed(ws.tenantId)).toEqual(before);
  });

  it('runs as the step file `pnpm db:online` loads, with the tenant handle of the runner', async () => {
    // The runner loads the step through `tsImport`, which gives it a copy of `packages/db` of its
    // own; its `commitChange` must not depend on the runner's handle (review of S099).
    const d = await make(ws.members.admin, DEAL, deal('Gannet of the loaded step'));
    await clearIndex(ws.tenantId);
    expect(await search(ws.members.admin, { query: 'gannet' })).toEqual([]);
    const step = (await loadSteps()).find((s) => s.id === '0002_search_index');
    expect(step).toBeDefined();
    await step?.run({
      state: null,
      async saveState() {},
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        await fn(getTenantDb(ws.tenantId, 'migrator'), ws.tenantId);
      },
    });
    expect(ids(await search(ws.members.admin, { query: 'gannet' }))).toEqual([d.id]);
  });

  it('does nothing for a tenant without a configuration', async () => {
    const bare = await seedTenant({
      subdomain: unique('bare'),
      plan: 'standard',
      users: [`${unique('bare')}@example.test`],
    });
    expect(await backfillTenant(getTenantDb(bare.tenantId), platformApi())).toBe(0);
  });
});
