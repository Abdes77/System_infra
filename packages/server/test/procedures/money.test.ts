// `money.context` and `money.entities.*` (step T14ES05, docs/design/part-14.md 4.3): each procedure
// end to end through `testApp`: its answer, one refusal of the rules each, the feature
// `money.entities` off (NOT_FOUND), the grant `customize` missing (FORBIDDEN), and the money
// context of a workspace without a default entity. The rules themselves are tested with the
// server module (test/money/entities.test.ts); here they are seen as the client sees them.

import { withConn } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

interface Entity {
  id: string;
  code: string;
  name: string;
  legalName: string;
  country: string | null;
  vatNumber: string;
  address: Record<string, string>;
  baseCurrency: string;
  isDefault: boolean;
  archivedAt: string | null;
  version: number;
}
interface Context {
  entities: Record<string, unknown>[];
  defaultEntityId: string | null;
  baseCurrency: string;
  currencies: string[];
}
interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}

/** The number of entities not archived the override allows the tenant. */
const ENTITY_LIMIT = 8;

const app = testApp();
/** `money.entities` on, with the limit above. */
let on: Workspace;
/** `money.entities` off (the key is in no plan), and no entity at first. */
let off: Workspace;

/** Turns `money.entities` on for a tenant with a limit, before the tenant's first call. */
async function grant(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'money.entities',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1, '{"money.entities": true}'::jsonb, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"money.entities": true}'::jsonb,
             limits = coalesce(platform.tenant_overrides.limits, '{}'::jsonb) || excluded.limits`,
      [tenantId, JSON.stringify(limits)],
    );
  });
}

beforeAll(async () => {
  [on, off] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await grant(on.tenantId, { 'money.entities': ENTITY_LIMIT });
}, 180_000);

const call = <T = unknown>(ws: Workspace, m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const admin = (path: string, input?: unknown) => call<Entity>(on, on.members.admin, path, input);
const issuesOf = (r: { data: unknown }) => (r.data as Refusal).data?.issues ?? [];
let counter = 0;
const code = () => {
  counter += 1;
  return `E${Date.now().toString(36).toUpperCase().slice(-5)}${counter}`;
};
async function created(extra: Record<string, unknown> = {}): Promise<Entity> {
  const res = await admin('money.entities.create', {
    code: code(),
    name: 'Entity',
    baseCurrency: 'EUR',
    ...extra,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

describe('money.context', () => {
  it('without a default entity: no entities, USD, the usable currencies', async () => {
    const res = await call<Context>(off, off.members.viewer, 'money.context');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      entities: [],
      defaultEntityId: null,
      baseCurrency: 'USD',
      currencies: ['USD'],
    });
  });

  it('a plain member reads the default entity and the names, never a tax number or address', async () => {
    const first = await created({
      name: 'Head office',
      baseCurrency: 'SEK',
      vatNumber: 'SE 5560-0000.01',
      address: { line1: 'Storgatan 1', city: 'Stockholm' },
      timeZone: 'Europe/Stockholm',
      fiscalYearStartMonth: 7,
    });
    expect(first.isDefault).toBe(true);
    const res = await call<Context>(on, on.members.sales, 'money.context');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.defaultEntityId).toBe(first.id);
    expect(res.data.baseCurrency).toBe('SEK');
    expect(res.data.currencies[0]).toBe('SEK');
    expect(res.data.entities).toContainEqual({
      id: first.id,
      code: first.code,
      name: 'Head office',
      baseCurrency: 'SEK',
      timeZone: 'Europe/Stockholm',
      fiscalYearStartMonth: 7,
      isDefault: true,
      archived: false,
    });
    const text = JSON.stringify(res.data);
    for (const hidden of ['SE556000001', 'Storgatan', 'vatNumber', 'address', 'legalName']) {
      expect(text).not.toContain(hidden);
    }
  });

  it('an entity with an empty name is named after the workspace', async () => {
    await ensureDefaultEntity(
      off.db,
      { userId: null, staffId: null, requestId: 'money-test' },
      {
        name: '',
      },
    );
    const [tenant] = await withConn('migrator', 'platform', (c) =>
      c.query('select name from platform.tenants where id = $1::uuid', [off.tenantId]),
    );
    const res = await call<Context>(off, off.members.viewer, 'money.context');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.defaultEntityId).not.toBeNull();
    expect(res.data.entities).toEqual([
      expect.objectContaining({ name: String(tenant?.name), isDefault: true }),
    ]);
  });
});

describe('money.entities.*', () => {
  it('list answers every entity and the limit', async () => {
    const made = await created({ legalName: 'Listed AB' });
    const res = await call<{ entities: Entity[]; limit: number }>(
      on,
      on.members.admin,
      'money.entities.list',
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.limit).toBe(ENTITY_LIMIT);
    expect(res.data.entities).toContainEqual(made);
  });

  it('create answers the full entity; a taken code is CONFLICT code_taken', async () => {
    const made = await created({ country: 'SE', vatNumber: 'SE-123.456' });
    expect(made).toMatchObject({ country: 'SE', vatNumber: 'SE123456', version: 1 });
    const again = await admin('money.entities.create', {
      code: made.code,
      name: 'Twin',
      baseCurrency: 'EUR',
    });
    expect(again.status).toBe(409);
    expect((again.data as unknown as Refusal).data?.reason).toBe('code_taken');
  });

  it('create refuses an unknown currency and an extra key', async () => {
    const unknown = await admin('money.entities.create', {
      code: code(),
      name: 'X',
      baseCurrency: 'QQQ',
    });
    expect(unknown.status).toBe(422);
    expect(issuesOf(unknown)).toContainEqual({ path: 'baseCurrency', code: 'unknown_currency' });
    const extra = await admin('money.entities.create', {
      code: code(),
      name: 'X',
      baseCurrency: 'EUR',
      isDefault: true,
    });
    expect([400, 422]).toContain(extra.status);
  });

  it('update changes the patch members; a stale version is CONFLICT version', async () => {
    const made = await created();
    const res = await admin('money.entities.update', {
      id: made.id,
      expectedVersion: made.version,
      patch: { name: 'Renamed', address: { city: 'Lund' } },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ name: 'Renamed', address: { city: 'Lund' }, version: 2 });
    const stale = await admin('money.entities.update', {
      id: made.id,
      expectedVersion: made.version,
      patch: { name: 'Again' },
    });
    expect(stale.status).toBe(409);
    expect((stale.data as unknown as Refusal).data?.reason).toBe('version');
  });

  it('setArchived archives and restores; the default entity is not archived', async () => {
    const made = await created();
    const archived = await admin('money.entities.setArchived', { id: made.id, archived: true });
    expect(archived.status, JSON.stringify(archived.data)).toBe(200);
    expect(archived.data.archivedAt).not.toBeNull();
    const restored = await admin('money.entities.setArchived', { id: made.id, archived: false });
    expect(restored.status).toBe(200);
    expect(restored.data.archivedAt).toBeNull();
    const ctx = await call<Context>(on, on.members.admin, 'money.context');
    const fallback = ctx.data.defaultEntityId as string;
    const refused = await admin('money.entities.setArchived', { id: fallback, archived: true });
    expect(refused.status).toBe(422);
    expect(issuesOf(refused)).toContainEqual({ path: 'id', code: 'is_default' });
  });

  it('setDefault moves the default; an unknown id is NOT_FOUND', async () => {
    const before = await call<Context>(on, on.members.admin, 'money.context');
    const archivedOne = await created();
    await admin('money.entities.setArchived', { id: archivedOne.id, archived: true });
    const made = await created({ baseCurrency: 'NOK' });
    const res = await admin('money.entities.setDefault', { id: made.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.isDefault).toBe(true);
    const after = await call<Context>(on, on.members.viewer, 'money.context');
    expect(after.data.defaultEntityId).toBe(made.id);
    expect(after.data.baseCurrency).toBe('NOK');
    const old = after.data.entities.find((e) => e.id === before.data.defaultEntityId);
    expect(old?.isDefault).toBe(false);
    const missing = await admin('money.entities.setDefault', {
      id: '00000000-0000-4000-8000-000000000000',
    });
    expect(missing.status).toBe(404);
    const archived = await admin('money.entities.setDefault', { id: archivedOne.id });
    expect(archived.status).toBe(422);
    expect(issuesOf(archived)).toContainEqual({ path: 'id', code: 'archived' });
  });

  it('create beyond the limit of the tenant is VALIDATION too_many', async () => {
    const list = await call<{ entities: Entity[] }>(on, on.members.admin, 'money.entities.list');
    const live = list.data.entities.filter((e) => e.archivedAt === null).length;
    for (let i = live; i < ENTITY_LIMIT; i += 1) await created();
    const over = await admin('money.entities.create', {
      code: code(),
      name: 'One too many',
      baseCurrency: 'EUR',
    });
    expect(over.status).toBe(422);
    expect(issuesOf(over)).toContainEqual({ path: 'entities', code: 'too_many' });
  });
});

describe('who may call them', () => {
  const paths: [string, unknown][] = [
    ['money.entities.list', undefined],
    ['money.entities.create', { code: 'NOPE', name: 'No', baseCurrency: 'EUR' }],
    [
      'money.entities.update',
      { id: '00000000-0000-4000-8000-000000000000', expectedVersion: 1, patch: { name: 'No' } },
    ],
    ['money.entities.setArchived', { id: '00000000-0000-4000-8000-000000000000', archived: true }],
    ['money.entities.setDefault', { id: '00000000-0000-4000-8000-000000000000' }],
  ];

  it.each(paths)('%s without customize is FORBIDDEN', async (path, input) => {
    for (const m of [on.members.sales, on.members.viewer]) {
      const res = await call(on, m, path, input);
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
    }
  });

  it.each(paths)(
    '%s with money.entities off is NOT_FOUND, for an admin too',
    async (path, input) => {
      for (const m of [off.members.admin, off.members.sales]) {
        const res = await call(off, m, path, input);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(404);
      }
    },
  );

  it('money.context answers every member, with or without money.entities', async () => {
    for (const ws of [on, off]) {
      for (const m of Object.values(ws.members)) {
        expect((await call(ws, m, 'money.context')).status, m.role).toBe(200);
      }
    }
  });
});

// `money.currencies.*` and `money.rates.*` (step T14ES06): each procedure end to end, one
// refusal of the rules each, the feature `money.currencies` off (NOT_FOUND) and the grant
// `customize` missing (FORBIDDEN) for the admin procedures; `money.currencies.list` is open to every
// member. The rules themselves are tested with the server modules (test/money/currencies.test.ts,
// test/money/manual-rates.test.ts).
describe('money.currencies.* and money.rates.*', () => {
  /** `money.currencies` on; no entity at first. */
  let cur: Workspace;
  beforeAll(async () => {
    cur = await crmWorkspace();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        'money.currencies',
      ]);
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, '{"money.currencies": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || '{"money.currencies": true}'::jsonb`,
        [cur.tenantId],
      );
    });
  }, 180_000);

  interface Rate {
    rateType: string;
    base: string;
    quote: string;
    day: string;
    rate: string;
    note: string;
    createdBy: string | null;
    updatedAt: string;
  }
  const asAdmin = <T = unknown>(path: string, input?: unknown) =>
    call<T>(cur, cur.members.admin, path, input);

  it('currencies.list answers every member; set stores the list and answers both lists', async () => {
    for (const m of Object.values(cur.members)) {
      const res = await call(cur, m, 'money.currencies.list');
      expect(res.status, m.role).toBe(200);
      expect(res.data).toEqual({ enabled: [], usable: ['USD'] });
    }
    const set = await asAdmin('money.currencies.set', { codes: ['SEK', 'EUR'] });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect(set.data).toEqual({ enabled: ['SEK', 'EUR'], usable: ['SEK', 'EUR'] });
    const read = await call(cur, cur.members.viewer, 'money.currencies.list');
    expect(read.data).toEqual({ enabled: ['SEK', 'EUR'], usable: ['SEK', 'EUR'] });
    const context = await call<Context>(cur, cur.members.viewer, 'money.context');
    expect(context.data.currencies).toEqual(['SEK', 'EUR']);
  });

  it('currencies.set refuses an unknown code and a repeat (VALIDATION)', async () => {
    const res = await asAdmin('money.currencies.set', { codes: ['EUR', 'QQQ', 'EUR'] });
    expect(res.status).toBe(422);
    expect(issuesOf(res)).toEqual([
      { path: 'codes.1', code: 'unknown_currency' },
      { path: 'codes.2', code: 'duplicate' },
    ]);
  });

  it('rates.set answers the stored rate, normalized; a rate sent as a number is refused', async () => {
    const res = await asAdmin<Rate>('money.rates.set', {
      base: 'USD',
      quote: 'SEK',
      day: '2026-02-02',
      rate: '10.50',
      note: 'bank',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({
      rateType: 'spot',
      base: 'USD',
      quote: 'SEK',
      day: '2026-02-02',
      rate: '10.5',
      note: 'bank',
      createdBy: cur.members.admin.userId,
    });
    const number = await asAdmin('money.rates.set', {
      base: 'USD',
      quote: 'SEK',
      day: '2026-02-02',
      rate: 10.5,
    });
    expect([400, 422]).toContain(number.status);
    const same = await asAdmin('money.rates.set', {
      base: 'USD',
      quote: 'USD',
      day: '2026-02-02',
      rate: '1',
    });
    expect(same.status).toBe(422);
    expect(issuesOf(same)).toEqual([{ path: 'quote', code: 'same_currency' }]);
  });

  it('rates.list pages newest day first; a tampered cursor is VALIDATION', async () => {
    for (const day of ['2025-01-01', '2025-01-02', '2025-01-03']) {
      const res = await asAdmin('money.rates.set', { base: 'EUR', quote: 'NOK', day, rate: '11' });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    const first = await asAdmin<{ rates: Rate[]; nextCursor: string | null }>('money.rates.list', {
      base: 'EUR',
      limit: 2,
    });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(first.data.rates.map((r) => r.day)).toEqual(['2025-01-03', '2025-01-02']);
    expect(first.data.nextCursor).not.toBeNull();
    const second = await asAdmin<{ rates: Rate[]; nextCursor: string | null }>('money.rates.list', {
      base: 'EUR',
      limit: 2,
      cursor: first.data.nextCursor,
    });
    expect(second.data.rates.map((r) => r.day)).toEqual(['2025-01-01']);
    expect(second.data.nextCursor).toBeNull();
    const all = await asAdmin<{ rates: Rate[] }>('money.rates.list');
    expect(all.status).toBe(200);
    expect(all.data.rates.length).toBeGreaterThanOrEqual(4);
    const tampered = await asAdmin('money.rates.list', { cursor: `${first.data.nextCursor}x` });
    expect(tampered.status).toBe(422);
    expect(issuesOf(tampered)).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    const tooMany = await asAdmin('money.rates.list', { limit: 201 });
    expect(tooMany.status).toBe(422);
  });

  it('rates.remove answers the four keys; a second remove is NOT_FOUND', async () => {
    const key = { rateType: 'budget', base: 'USD', quote: 'NOK', day: '2026-06-30' };
    expect((await asAdmin('money.rates.set', { ...key, rate: '10' })).status).toBe(200);
    const removed = await asAdmin('money.rates.remove', key);
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toEqual(key);
    const again = await asAdmin('money.rates.remove', key);
    expect(again.status).toBe(404);
    expect((again.data as Refusal).code).toBe('NOT_FOUND');
  });

  // `money.rates.table` (step T14ES08): the day is explicit and the rates are manual rates of that
  // day only, so no reference rate another run left in `erp_test` changes the answer (a manual
  // rate of the day wins over the reference rate of the same day).
  it('rates.table answers every member: the shape and the manual rows of the day', async () => {
    const day = '2020-01-06';
    expect((await asAdmin('money.currencies.set', { codes: ['USD', 'SEK', 'NOK'] })).status).toBe(
      200,
    );
    for (const quote of ['SEK', 'NOK']) {
      const set = await asAdmin('money.rates.set', { base: 'USD', quote, day, rate: '10' });
      expect(set.status, JSON.stringify(set.data)).toBe(200);
    }
    interface Table {
      base: string;
      day: string;
      rateType: string;
      rates: Record<string, { rate: string; day: string; source: string; stale: boolean }>;
      missing: string[];
    }
    for (const m of Object.values(cur.members)) {
      const res = await call<Table>(cur, m, 'money.rates.table', { base: 'USD', day });
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
      expect(res.data.base).toBe('USD');
      expect(res.data.day).toBe(day);
      expect(res.data.rateType).toBe('spot');
      expect(Object.keys(res.data.rates).sort()).toEqual(['NOK', 'SEK']);
      for (const code of ['SEK', 'NOK']) {
        expect(res.data.rates[code], code).toEqual({
          rate: '0.1',
          day,
          source: 'manual',
          stale: false,
        });
      }
      expect(res.data.missing).toEqual([]);
    }
  });

  it('rates.table refuses an unknown base, a bad day and a bad rate type (VALIDATION)', async () => {
    const res = await asAdmin('money.rates.table', {
      base: 'QQQ',
      day: '2026-02-30',
      rateType: 'Spot!',
    });
    expect(res.status).toBe(422);
    expect(issuesOf(res)).toEqual([
      { path: 'base', code: 'unknown_currency' },
      { path: 'day', code: 'invalid_value' },
      { path: 'rateType', code: 'invalid_rate_type' },
    ]);
    // A client cannot set anything but the three members (no `deps`).
    const extra = await asAdmin('money.rates.table', { base: 'USD', deps: {} });
    expect(extra.status).toBe(400);
  });

  const adminPaths: [string, unknown][] = [
    ['money.currencies.set', { codes: ['EUR'] }],
    ['money.rates.list', undefined],
    ['money.rates.set', { base: 'USD', quote: 'SEK', day: '2026-01-01', rate: '1' }],
    ['money.rates.remove', { base: 'USD', quote: 'SEK', day: '2026-01-01' }],
  ];

  it.each(adminPaths)('%s without customize is FORBIDDEN', async (path, input) => {
    for (const m of [cur.members.sales, cur.members.viewer]) {
      const res = await call(cur, m, path, input);
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
    }
  });

  it.each([
    ...adminPaths,
    ['money.currencies.list', undefined] as [string, unknown],
    ['money.rates.table', undefined] as [string, unknown],
  ])('%s with money.currencies off is NOT_FOUND, for an admin too', async (path, input) => {
    for (const m of [off.members.admin, off.members.sales]) {
      const res = await call(off, m, path, input);
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(404);
    }
  });
});
