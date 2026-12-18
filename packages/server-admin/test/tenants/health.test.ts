// `tenants.list` and health (step T11DS04b, docs/design/part-11.md 4.4): the `health` filter for
// each state, with other filters, both sorts and a second page by cursor; the `health` field of a
// tenant with and without a snapshot; a closed tenant's snapshot never counts for the filter; the
// permission. Other test files make tenants at the same time, so every call searches this file's
// own name token.
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const token = `hl${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const app = staffApp();

interface Summary {
  id: string;
  name: string;
  status: string;
  health?: { state: string; reasons: Record<string, unknown>[] } | null;
}
interface Page {
  tenants: Summary[];
  total: number;
  nextCursor: string | null;
}

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

type State = 'ok' | 'watch' | 'bad';
const made: string[] = [];
const ids: Record<string, string> = {};

/** A tenant named `<token> <label>`, created at the given time, with a snapshot when `state` is given. */
async function seed(
  label: string,
  createdAt: string,
  state: State | null,
  opts: { status?: 'active' | 'closed'; reasons?: unknown[] } = {},
): Promise<void> {
  const tenant = await createTestTenant({ status: opts.status ?? 'active' });
  made.push(tenant.tenantId);
  ids[label] = tenant.tenantId;
  await sql(
    `update platform.tenants set name = $2, created_at = $3::timestamptz where id = $1::uuid`,
    [tenant.tenantId, `${token} ${label}`, createdAt],
  );
  if (state) {
    await sql(
      `insert into platform.tenant_health (tenant_id, refreshed_at, state, reasons)
       values ($1::uuid, now(), $2, $3::jsonb)`,
      [tenant.tenantId, state, JSON.stringify(opts.reasons ?? [])],
    );
  }
}

describe('tenants.list health', () => {
  let owner: StaffTestSession;
  const list = async (input: Record<string, unknown>, cookie?: string): Promise<Page> => {
    const res = await app.call('tenants.list', { search: token, ...input }, cookie ?? owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Page;
  };
  const idsOf = (page: Page): string[] => page.tenants.map((t) => t.id);
  const set = (...labels: string[]): string[] => labels.map((l) => ids[l] as string).sort();

  beforeAll(async () => {
    owner = await signInStaff('owner');
    await seed('ok-1', '2022-01-01 00:00:00+00', 'ok');
    await seed('ok-2', '2022-01-02 00:00:00+00', 'ok');
    await seed('watch-1', '2022-01-03 00:00:00+00', 'watch', {
      reasons: [{ code: 'inactive', value: 20, limit: 14 }],
    });
    await seed('watch-2', '2022-01-04 00:00:00+00', 'watch', {
      reasons: [{ code: 'near_limit', metric: 'seats', value: 9, limit: 10, secret: 'x' }],
    });
    await seed('bad-c', '2022-01-05 00:00:00+00', 'bad', {
      reasons: [{ code: 'errors_high', value: 60 }],
    });
    await seed('bad-a', '2022-01-06 00:00:00+00', 'bad', { reasons: [{ code: 'jobs_failing' }] });
    await seed('bad-b', '2022-01-07 00:00:00+00', 'bad', { reasons: [{ code: 'unreadable' }] });
    await seed('none', '2022-01-08 00:00:00+00', null);
    await seed('closed-bad', '2022-01-09 00:00:00+00', 'bad', {
      status: 'closed',
      reasons: [{ code: 'errors_high', value: 99 }],
    });
  }, 60_000);

  afterAll(async () => {
    for (const id of made) await purgeTenant(id);
  });

  it('filters by each state over this file’s tenants', async () => {
    const all = await list({});
    expect(all.total).toBe(9);
    for (const [state, labels] of [
      ['ok', ['ok-1', 'ok-2']],
      ['watch', ['watch-1', 'watch-2']],
      ['bad', ['bad-a', 'bad-b', 'bad-c']],
    ] as const) {
      const page = await list({ health: state });
      expect(idsOf(page).sort(), state).toEqual(set(...labels));
      expect(page.total, state).toBe(labels.length);
      expect(page.nextCursor).toBeNull();
      for (const t of page.tenants) expect(t.health?.state).toBe(state);
    }
  });

  it('combines with the other filters and both sorts, page 2 by cursor', async () => {
    for (const sort of ['created_desc', 'name_asc'] as const) {
      const first = await list({
        health: 'bad',
        sort,
        limit: 2,
        status: 'active',
        databaseId: 'main',
      });
      expect(first.tenants).toHaveLength(2);
      expect(first.total).toBe(3);
      expect(first.nextCursor).not.toBeNull();
      const second = await list({
        health: 'bad',
        sort,
        limit: 2,
        status: 'active',
        databaseId: 'main',
        cursor: first.nextCursor as string,
      });
      expect(second.tenants).toHaveLength(1);
      expect(second.nextCursor).toBeNull();
      const walked = [...first.tenants, ...second.tenants].map((t) => t.id);
      expect(new Set(walked).size).toBe(3);
      expect([...walked].sort()).toEqual(set('bad-a', 'bad-b', 'bad-c'));
      const order =
        sort === 'created_desc' ? ['bad-b', 'bad-a', 'bad-c'] : ['bad-a', 'bad-b', 'bad-c'];
      expect(walked).toEqual(order.map((l) => ids[l]));
    }
  });

  it('narrows with search, plan and region filters and never widens', async () => {
    const byName = await list({ health: 'bad', search: `${token} bad-a` });
    expect(idsOf(byName)).toEqual([ids['bad-a']]);
    expect(byName.total).toBe(1);
    const wrongPlan = await list({ health: 'bad', planKey: `no-such-plan-${token}` });
    expect(wrongPlan).toEqual({ tenants: [], total: 0, nextCursor: null });
    const wrongRegion = await list({ health: 'watch', region: `no-such-region-${token}` });
    expect(wrongRegion.tenants).toEqual([]);
    // Every row of a filtered page is a row the unfiltered list shows too.
    const all = new Set(idsOf(await list({ limit: 200 })));
    for (const state of ['ok', 'watch', 'bad'] as const) {
      for (const id of idsOf(await list({ health: state }))) expect(all.has(id)).toBe(true);
    }
  });

  it('gives the field with codes and numbers only, and null without a snapshot', async () => {
    const page = await list({ limit: 200 });
    const by = new Map(page.tenants.map((t) => [t.id, t]));
    expect(by.get(ids['none'] as string)?.health).toBeNull();
    expect(by.get(ids['ok-1'] as string)?.health).toEqual({ state: 'ok', reasons: [] });
    expect(by.get(ids['watch-1'] as string)?.health).toEqual({
      state: 'watch',
      reasons: [{ code: 'inactive', value: 20, limit: 14 }],
    });
    // A key outside code, metric, value and limit is not passed on.
    expect(by.get(ids['watch-2'] as string)?.health).toEqual({
      state: 'watch',
      reasons: [{ code: 'near_limit', metric: 'seats', value: 9, limit: 10 }],
    });
  });

  it('does not count a closed tenant’s snapshot in the filter, and shows it in a closed list', async () => {
    const bad = await list({ health: 'bad' });
    expect(idsOf(bad)).not.toContain(ids['closed-bad']);
    const closedWithFilter = await list({ health: 'bad', status: 'closed' });
    expect(closedWithFilter).toEqual({ tenants: [], total: 0, nextCursor: null });
    const closed = await list({ status: 'closed' });
    expect(closed.tenants).toHaveLength(1);
    expect(closed.tenants[0]?.id).toBe(ids['closed-bad']);
    expect(closed.tenants[0]?.health).toEqual({
      state: 'bad',
      reasons: [{ code: 'errors_high', value: 99 }],
    });
  });

  it('answers support (tenants.read) with the field and refuses a session without it', async () => {
    const support = await signInStaff('support');
    const page = await list({ health: 'watch' }, support.cookie);
    expect(idsOf(page).sort()).toEqual(set('watch-1', 'watch-2'));
    expect(page.tenants[0]?.health?.state).toBe('watch');

    const denied = adminTestApp({
      session: { staffId: newId(), roleKey: 'custom', secondFactor: true as const },
      rolePermissions: () => ['fleet.read'],
    });
    const res = await denied.call('tenants.list', { search: token, health: 'bad' });
    expect(res.status).toBe(403);
    expect(res.data).toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });
});
