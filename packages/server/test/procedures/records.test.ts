// The record procedures (step S040): each procedure once per role of a seeded CRM tenant, the
// hidden field, the version rule, and a role change reaching the API within 60 s. The tenant is
// the CRM template plus a role of its own; enforcement is the record store's, so these tests
// look at what the API answers, never at how.
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { QueryLimitError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mapped } from '../../src/procedures/records.ts';
import { testApp } from '../../src/testing.ts';
import { withoutChance } from '../without-ids.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

interface Row {
  id: string;
  typeId: string;
  ownerId: string | null;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  status: number;
  data?: {
    current?: Row;
    issues?: { path: string; code: string }[];
    code?: string;
    typeId?: string;
    field?: string;
  };
}

let ws: Workspace;
let clock = 0;
const roles = createRoleCache({ now: () => clock });
const app = testApp({ roles });
const as = (m: Member) => app.as(m.session, ws.host);
const money = (amount: number) => ({ amount, currency: 'EUR' });
const deal = (name: string, amount = 1000) => ({
  [NAME]: name,
  [STAGE]: 'lead',
  [AMOUNT]: money(amount),
});

beforeAll(async () => {
  ws = await crmWorkspace();
});
afterAll(() => roles.clear());

const create = async (m: Member, values: Record<string, unknown>) => {
  const res = await answer<Row>(as(m).call('records.create', { typeId: DEAL, values }));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

describe('the record procedures, once per role', () => {
  let adminDeal: Row;
  let salesDeal: Row;

  it('create: admin, sales and limited may; viewer is forbidden', async () => {
    adminDeal = await create(ws.members.admin, deal('Admin deal', 5000));
    expect(adminDeal).toMatchObject({ typeId: DEAL, version: 1, ownerId: ws.members.admin.userId });
    expect(adminDeal.values[AMOUNT]).toEqual(money(5000));
    salesDeal = await create(ws.members.sales, deal('Sales deal', 700));
    expect(salesDeal.ownerId).toBe(ws.members.sales.userId);
    const limited = await create(ws.members.limited, { [NAME]: 'Limited deal', [STAGE]: 'lead' });
    expect(limited.version).toBe(1);

    const denied = await answer<Failure>(
      as(ws.members.viewer).call('records.create', { typeId: DEAL, values: deal('No') }),
    );
    expect(denied.status).toBe(403);
    expect(denied.data.code).toBe('FORBIDDEN');
  });

  it('create: an unknown type is not found and a bad value is a validation error', async () => {
    const unknown = await answer<Failure>(
      as(ws.members.admin).call('records.create', {
        typeId: '0190f300-0000-7000-8000-00000000ffff',
        values: {},
      }),
    );
    expect(unknown.status).toBe(404);
    const bad = await answer<Failure>(
      as(ws.members.admin).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'x', [STAGE]: 'nonsense' },
      }),
    );
    expect(bad.status).toBe(422);
    expect(bad.data.code).toBe('VALIDATION');
    expect(bad.data.data?.issues?.map((i) => i.path)).toContain(STAGE);
  });

  for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
    it(`list, get, totals and labels answer the ${role}`, async () => {
      const m = ws.members[role];
      const list = await answer<{ rows: Row[]; nextCursor: string | null }>(
        as(m).call('records.list', { typeId: DEAL, sort: [{ field: 'createdAt', dir: 'asc' }] }),
      );
      expect(list.status).toBe(200);
      const ids = list.data.rows.map((r) => r.id);
      expect(ids).toContain(adminDeal.id);
      expect(ids).toContain(salesDeal.id);
      const sees = role === 'admin' || role === 'sales';
      for (const row of list.data.rows.filter((r) => [adminDeal.id, salesDeal.id].includes(r.id))) {
        expect(AMOUNT in row.values, role).toBe(sees);
      }

      const got = await answer<Row | null>(
        as(m).call('records.get', { typeId: DEAL, id: adminDeal.id }),
      );
      expect(got.data?.values[NAME]).toBe('Admin deal');
      expect(AMOUNT in (got.data?.values ?? {})).toBe(sees);
      const missing = await answer<Row | null>(
        as(m).call('records.get', { typeId: DEAL, id: '0190f300-0000-7000-8000-00000000ffff' }),
      );
      expect(missing).toEqual({ status: 200, data: null });

      const totals = await answer<{ groups: { key: unknown; values: unknown[] }[] }>(
        as(m).call('records.totals', {
          typeId: DEAL,
          groupBy: { field: STAGE },
          measures: [{ fn: 'count' }],
        }),
      );
      expect(totals.status).toBe(200);
      expect(totals.data.groups.find((g) => g.key === 'lead')?.values[0]).toBeGreaterThanOrEqual(2);

      const labels = await answer<Record<string, string>>(
        as(m).call('records.labels', { typeId: DEAL, ids: [adminDeal.id, salesDeal.id] }),
      );
      expect(labels.data).toEqual({ [adminDeal.id]: 'Admin deal', [salesDeal.id]: 'Sales deal' });
    });
  }

  it('totals of a measure over a hidden field are refused', async () => {
    const sum = { typeId: DEAL, measures: [{ fn: 'sum', field: AMOUNT }] };
    const seen = await answer<{ groups: unknown[] }>(
      as(ws.members.admin).call('records.totals', sum),
    );
    expect(seen.status).toBe(200);
    expect((await as(ws.members.viewer).call('records.totals', sum)).status).toBe(422);
  });

  it('update: the version rises; sales may change only own records; viewer may not at all', async () => {
    const changed = await answer<Row>(
      as(ws.members.admin).call('records.update', {
        typeId: DEAL,
        id: adminDeal.id,
        expectedVersion: adminDeal.version,
        values: { [PROBABILITY]: 40 },
      }),
    );
    expect(changed.status).toBe(200);
    expect(changed.data).toMatchObject({ version: 2, values: { [PROBABILITY]: 40 } });
    adminDeal = changed.data;

    const own = await answer<Row>(
      as(ws.members.sales).call('records.update', {
        typeId: DEAL,
        id: salesDeal.id,
        expectedVersion: salesDeal.version,
        values: { [STAGE]: 'qualified' },
      }),
    );
    expect(own.status).toBe(200);
    expect(own.data.values[STAGE]).toBe('qualified');
    salesDeal = own.data;

    const others = await answer<Failure>(
      as(ws.members.sales).call('records.update', {
        typeId: DEAL,
        id: adminDeal.id,
        expectedVersion: adminDeal.version,
        values: { [STAGE]: 'won' },
      }),
    );
    expect(others.status).toBe(403);
    const viewer = await answer<Failure>(
      as(ws.members.viewer).call('records.update', {
        typeId: DEAL,
        id: salesDeal.id,
        expectedVersion: salesDeal.version,
        values: { [STAGE]: 'won' },
      }),
    );
    expect(viewer.status).toBe(403);
  });

  it('remove: the owner of a record may; sales may not remove another one; viewer may not', async () => {
    const viewer = await answer<Failure>(
      as(ws.members.viewer).call('records.remove', {
        typeId: DEAL,
        id: salesDeal.id,
        expectedVersion: salesDeal.version,
      }),
    );
    expect(viewer.status).toBe(403);
    const others = await answer<Failure>(
      as(ws.members.sales).call('records.remove', {
        typeId: DEAL,
        id: adminDeal.id,
        expectedVersion: adminDeal.version,
      }),
    );
    expect(others.status).toBe(403);

    const own = await answer<{ id: string }>(
      as(ws.members.sales).call('records.remove', {
        typeId: DEAL,
        id: salesDeal.id,
        expectedVersion: salesDeal.version,
      }),
    );
    expect(own).toEqual({ status: 200, data: { id: salesDeal.id } });
    const gone = await answer<Row | null>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: salesDeal.id }),
    );
    expect(gone.data).toBeNull();
    const again = await answer<Failure>(
      as(ws.members.admin).call('records.remove', {
        typeId: DEAL,
        id: salesDeal.id,
        expectedVersion: salesDeal.version + 1,
      }),
    );
    expect(again.status).toBe(404);
    const removed = await answer<{ id: string }>(
      as(ws.members.admin).call('records.remove', {
        typeId: DEAL,
        id: adminDeal.id,
        expectedVersion: adminDeal.version,
      }),
    );
    expect(removed.status).toBe(200);
  });
});

describe('a hidden field', () => {
  let secret: Row;
  beforeAll(async () => {
    secret = await create(ws.members.admin, deal('Hidden amount', 987654));
  });

  it('is absent from records.list', async () => {
    const res = await answer<{ rows: Row[] }>(
      as(ws.members.viewer).call('records.list', { typeId: DEAL }),
    );
    const row = res.data.rows.find((r) => r.id === secret.id);
    expect(row?.values[NAME]).toBe('Hidden amount');
    expect(JSON.stringify(res.data)).not.toContain('987654');
    expect(JSON.stringify(res.data)).not.toContain(AMOUNT);
  });

  it('cannot be filtered on or sorted on', async () => {
    const filter = {
      v: 1,
      root: { op: 'gt', left: { field: AMOUNT }, right: { value: money(1) } },
    };
    const filtered = await answer<Failure>(
      as(ws.members.limited).call('records.list', { typeId: DEAL, filter }),
    );
    expect(filtered.status).toBe(422);
    expect(filtered.data.code).toBe('VALIDATION');
    const sorted = await answer<Failure>(
      as(ws.members.viewer).call('records.list', {
        typeId: DEAL,
        sort: [{ field: AMOUNT, dir: 'desc' }],
      }),
    );
    expect(sorted.status).toBe(422);
    // Whoever may see the field can do both.
    const allowed = await answer<{ rows: Row[] }>(
      as(ws.members.admin).call('records.list', {
        typeId: DEAL,
        filter,
        sort: [{ field: AMOUNT, dir: 'desc' }],
      }),
    );
    expect(allowed.status).toBe(200);
    expect(allowed.data.rows[0]?.id).toBe(secret.id);
  });

  it('is absent from a CONFLICT reply, which carries the row as the caller may see it', async () => {
    const limited = ws.members.limited;
    const first = await answer<Row>(
      as(limited).call('records.update', {
        typeId: DEAL,
        id: secret.id,
        expectedVersion: secret.version,
        values: { [PROBABILITY]: 10 },
      }),
    );
    expect(first.status).toBe(200);
    expect(AMOUNT in first.data.values).toBe(false);
    const stale = await answer<Failure>(
      as(limited).call('records.update', {
        typeId: DEAL,
        id: secret.id,
        expectedVersion: secret.version,
        values: { [PROBABILITY]: 20 },
      }),
    );
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe('CONFLICT');
    expect(stale.data.data?.current).toMatchObject({ id: secret.id, version: 2 });
    expect(stale.data.data?.current?.values[NAME]).toBe('Hidden amount');
    expect(JSON.stringify(stale.data)).not.toContain('987654');
    expect(JSON.stringify(stale.data)).not.toContain(AMOUNT);
  });

  it('is dropped from what a writer without access submits', async () => {
    const res = await answer<Row>(
      as(ws.members.limited).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Sneaky', [STAGE]: 'lead', [AMOUNT]: money(5) },
      }),
    );
    expect(res.status).toBe(200);
    const asAdmin = await answer<Row | null>(
      as(ws.members.admin).call('records.get', { typeId: DEAL, id: res.data.id }),
    );
    expect(asAdmin.data?.values).not.toHaveProperty(AMOUNT);
  });
});

describe('versions', () => {
  it('two updates with the same expectedVersion give one success and one CONFLICT', async () => {
    const row = await create(ws.members.admin, deal('Race'));
    const attempt = (probability: number) =>
      answer<Row & Failure>(
        as(ws.members.admin).call('records.update', {
          typeId: DEAL,
          id: row.id,
          expectedVersion: row.version,
          values: { [PROBABILITY]: probability },
        }),
      );
    const results = await Promise.all([attempt(10), attempt(20)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const won = results.find((r) => r.status === 200) as Answer200;
    const lost = results.find((r) => r.status === 409) as Answer409;
    expect(won.data.version).toBe(2);
    expect(lost.data.code).toBe('CONFLICT');
    expect(lost.data.data?.current).toMatchObject({ id: row.id, version: 2 });
    expect(lost.data.data?.current?.values[PROBABILITY]).toBe(won.data.values[PROBABILITY]);
  });
});
type Answer200 = { status: number; data: Row };
type Answer409 = { status: number; data: Failure };

describe('a role change', () => {
  it('reaches the API within 60 s of fake time and changes permissionsVersion', async () => {
    const m = ws.mover;
    const meOf = async () =>
      (
        await answer<{ permissionsVersion: number; grants: { customize: boolean } }>(
          as(m).call('me.get'),
        )
      ).data;
    const before = await meOf();
    expect(before.grants.customize).toBe(false);
    const attempt = () =>
      as(m).call('records.create', { typeId: DEAL, values: deal('By the mover') });
    expect((await attempt()).status).toBe(403);

    await setUserRoles(ws.db, { userId: null, staffId: null, requestId: 'role-change' }, m.userId, [
      ROLE_IDS.admin,
    ]);
    // Role assignments are cached for 30 s: the old rights still hold a moment later.
    clock += 10_000;
    expect((await attempt()).status).toBe(403);
    clock += 50_000;
    expect((await attempt()).status).toBe(200);
    const after = await meOf();
    expect(after.grants.customize).toBe(true);
    expect(after.permissionsVersion).not.toBe(before.permissionsVersion);

    // Back to a viewer: the rights and the version return.
    await setUserRoles(ws.db, { userId: null, staffId: null, requestId: 'role-change' }, m.userId, [
      ROLE_IDS.viewer,
    ]);
    clock += 60_000;
    expect((await attempt()).status).toBe(403);
    expect((await meOf()).permissionsVersion).toBe(before.permissionsVersion);
  });
});

describe('the guard on a large record type (records.md §6.13)', () => {
  /** Sets the live count of deals as the job `records.counts` writes it; `null` removes it. */
  const setDealCount = (count: number | null) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(`delete from tenant.record_counts where type_id = $1::uuid`, [DEAL]);
      if (count !== null) {
        await c.query(
          `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
           values ($1::uuid, $2::uuid, $3::bigint, now())`,
          [ws.tenantId, DEAL, String(count)],
        );
      }
      await c.query('commit');
    });
  const byName = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'x' } } };

  afterAll(() => setDealCount(null));

  it('answers 422 QUERY_LIMIT with code, typeId and field, the same for every role, and no count', async () => {
    await setDealCount(60_000);
    const answers: Failure[] = [];
    for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
      const res = await answer<Failure>(
        as(ws.members[role]).call('records.list', { typeId: DEAL, filter: byName }),
      );
      expect(res.status, role).toBe(422);
      expect(res.data.code, role).toBe('QUERY_LIMIT');
      expect(res.data.data, role).toEqual({
        code: 'FILTER_NOT_INDEXED',
        typeId: DEAL,
        field: NAME,
      });
      expect(withoutChance(JSON.stringify(res.data))).not.toMatch(/60[,.]?000/);
      answers.push(res.data);
    }
    for (const a of answers) expect(a).toEqual(answers[0]);
  });

  it('leaves lists on system fields and totals answering at that count', async () => {
    await setDealCount(60_000);
    const plain = await answer<{ rows: Row[] }>(
      as(ws.members.admin).call('records.list', {
        typeId: DEAL,
        sort: [{ field: 'createdAt', dir: 'asc' }],
      }),
    );
    expect(plain.status).toBe(200);
    const totals = await answer<{ groups: unknown[] }>(
      as(ws.members.admin).call('records.totals', {
        typeId: DEAL,
        filter: byName,
        measures: [{ fn: 'count' }],
      }),
    );
    expect(totals.status).toBe(200);
    expect(totals.data.groups).toEqual([{ key: null, values: [0] }]);
  });

  it('carries the notice on a guarded list that finished, from 25,000', async () => {
    await setDealCount(30_000);
    const res = await answer<{ rows: Row[]; notice?: unknown }>(
      as(ws.members.viewer).call('records.list', { typeId: DEAL, filter: byName }),
    );
    expect(res.status).toBe(200);
    expect(res.data.notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [NAME] });
  });

  it('maps QUERY_TOO_SLOW without a field to data without one', async () => {
    const raised: unknown[] = [];
    const errors = {
      QUERY_LIMIT: (options?: { data?: unknown }) => {
        raised.push(options?.data);
        return new Error('QUERY_LIMIT');
      },
    };
    await expect(
      mapped(errors, () => Promise.reject(new QueryLimitError('QUERY_TOO_SLOW', DEAL))),
    ).rejects.toThrow('QUERY_LIMIT');
    await expect(
      mapped(errors, () =>
        Promise.reject(new QueryLimitError('FILTER_INDEX_FILLING', DEAL, STAGE)),
      ),
    ).rejects.toThrow('QUERY_LIMIT');
    expect(raised).toEqual([
      { code: 'QUERY_TOO_SLOW', typeId: DEAL },
      { code: 'FILTER_INDEX_FILLING', typeId: DEAL, field: STAGE },
    ]);
    expect(Object.keys(raised[0] as object)).toEqual(['code', 'typeId']);
  });
});
