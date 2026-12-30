// @vitest-environment node
// What is kept and for how long (Q41.1119, step TADSS22a): "everything ever spent" never shrinks,
// and nothing goes that could be sent once more.
import { readdirSync, readFileSync } from 'node:fs';
import { getTenantDb, type Json, type TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { lockAccounts } from '../../src/advertising/accounts/rows.ts';
import { clearOld } from '../../src/advertising/core/keep.ts';
import { lockSettings } from '../../src/advertising/core/settings.ts';
import { accountSpent } from '../../src/advertising/sync/figures-store.ts';
import { MANAGED, put, putAccount } from './figures-setup.ts';
import { audits, inTx, NOBODY, NOW, purgeAll, seeded, tenant } from './limits/setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

afterAll(purgeAll);

// NOW is 10 February 2027: 25 months before it is 10 January 2025, 90 days before it 12 November 2026.
const OLD = '2025-01-09T23:59:59Z';
const KEPT = '2025-01-10T00:00:00Z';
const clear = (db: TenantDb, now = NOW) => clearOld(db, NOBODY, { now });

async function count(db: TenantDb, table: string, where = 'true'): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::integer as n from tenant.${table} where tenant_id = $1::uuid and ${where}`,
      [tx.tenantId],
    ),
  );
  return row?.n as number;
}
async function ids(db: TenantDb, table: string): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(`select id from tenant.${table} where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]),
  );
  return rows.map(({ id }) => id).sort();
}
type Line = { account: string; day: string; level: string; id: string; spend: number };
/** Many figures in one statement. */
const putFigures = (db: TenantDb, lines: Line[]) =>
  inTx(db, (tx) =>
    tx.query(
      `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id, spend_minor,
                                       impressions, clicks, platform_leads, read_at)
       select $1::uuid, p.account, p.day, p.level, p.id, p.spend, 0, 0, 0, $3::timestamptz
         from jsonb_to_recordset($2::jsonb)
           as p(account uuid, day date, level text, id text, spend bigint)`,
      [tx.tenantId, JSON.stringify(lines), NOW],
    ),
  );
/** Per account the archive and, for each day, the account's figure or else the campaigns' sum. */
async function everSpent(db: TenantDb): Promise<Record<string, number>> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; spent: string }>(
      `select a.id, (a.spent_archived_minor + coalesce((
                select sum(coalesce(d.account, d.campaigns, 0)) from (
                  select sum(spend_minor) filter (where level = 'account') as account,
                         sum(spend_minor) filter (where level = 'campaign') as campaigns
                    from tenant.ads_figures f
                   where f.tenant_id = a.tenant_id and f.account_id = a.id group by day) d), 0)
              )::text as spent
         from tenant.ads_accounts a where a.tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.id, Number(r.spent)]));
}

describe('clearing old figures', () => {
  it('keeps the sum of archive and rows at every slice, also when it is stopped between two', async () => {
    const db = await tenant();
    const accounts = [
      (await putAccount(db)).id,
      (await putAccount(db, { platform: 'meta', spent_archived_minor: 77 })).id,
    ];
    const next = seeded(22);
    const lines: Line[] = [];
    for (const [n, account] of accounts.entries()) {
      for (let day = 1; day <= 12; day += 1) {
        const line = { account, day: `2025-01-${String(day).padStart(2, '0')}` };
        for (let c = 0; c < 130; c += 1) {
          for (const level of ['campaign', 'ad']) {
            lines.push({ ...line, level, id: `c${c}`, spend: next(1_000) });
          }
        }
        // The first account has its own row on every other day only: higher than its campaigns.
        if (n === 1 || day % 2 === 0) {
          lines.push({ ...line, level: 'account', id: 'own', spend: 200_000 + next(1_000) });
        }
      }
    }
    await putFigures(db, lines);
    const all = lines.length;
    const old = lines.filter(({ day }) => day < '2025-01-10').length;
    const before = await everSpent(db);
    let gone = 0;
    let slices = 0;
    for (let more = true; more; ) {
      // Each call is a transaction of its own: whoever stops here, stops between two slices.
      ({ more } = await clear(db));
      slices += 1;
      expect(await everSpent(db)).toEqual(before);
      const left = await count(db, 'ads_figures');
      expect(all - left - gone).toBeLessThanOrEqual(1_000);
      gone = all - left;
    }
    expect(slices).toBe(Math.floor(old / 1_000) + 1);
    expect(gone).toBe(old);
    expect(await count(db, 'ads_figures', `day < '2025-01-10'`)).toBe(0);
    // Nothing left to do: nothing is written.
    const written = await audits(db, 'advertising.keep');
    expect(written).toHaveLength(slices);
    expect(await clear(db)).toEqual({ more: false });
    expect(await audits(db, 'advertising.keep')).toHaveLength(slices);
  });

  it('two at once archive each day once', async () => {
    const db = await tenant();
    const { id: account } = await putAccount(db);
    await putFigures(
      db,
      Array.from({ length: 30 }, (_, n) => ({
        account,
        day: `2024-01-${String(n + 1).padStart(2, '0')}`,
        level: 'account',
        id: 'own',
        spend: 100,
      })),
    );
    await Promise.all([clear(db), clear(db), clear(db)]);
    expect(await count(db, 'ads_figures')).toBe(0);
    expect(await everSpent(db)).toEqual({ [account]: 3_000 });
  });

  it('runs as erp_client: the staff role may not delete', async () => {
    const db = await tenant();
    const { id: account } = await putAccount(db);
    await putFigures(db, [{ account, day: '2024-01-01', level: 'account', id: 'own', spend: 9 }]);
    await expect(clear(getTenantDb(db.tenantId, 'admin'))).rejects.toThrow(/permission denied/);
    expect(await count(db, 'ads_figures')).toBe(1);
    await clear(getTenantDb(db.tenantId, 'client'));
    expect(await count(db, 'ads_figures')).toBe(0);
    expect(await everSpent(db)).toEqual({ [account]: 9 });
  });

  it('touches no other tenant', async () => {
    const [db, other] = [await tenant(), await tenant()];
    const { id: account } = await putAccount(other);
    await putFigures(other, [
      { account, day: '2024-01-01', level: 'account', id: 'own', spend: 9 },
    ]);
    await put(other, 'ads_reads', { updated_at: OLD });
    expect(await clear(db)).toEqual({ more: false });
    expect([await count(other, 'ads_figures'), await count(other, 'ads_reads')]).toEqual([1, 1]);
  });
});

describe("clearing old days of the platforms' fees", () => {
  const days = async (db: TenantDb) =>
    (
      await db.read((tx) =>
        tx.query<{ day: string }>(
          `select day::text as day from tenant.ads_platform_fee_days where tenant_id = $1::uuid
            order by day`,
          [tx.tenantId],
        ),
      )
    ).map(({ day }) => day);

  it('takes a day 25 months old, and counts it nowhere in the money spent', async () => {
    const [db, other] = [await tenant(), await tenant()];
    const { id: account_id } = await putAccount(db, { spent_archived_minor: 77 });
    const { id: foreign } = await putAccount(other);
    // 26 months, a day too old, the first day that is kept, 24 months.
    for (const day of ['2024-12-10', '2025-01-09', '2025-01-10', '2025-02-10']) {
      await put(db, 'ads_platform_fee_days', { account_id, day });
    }
    await put(db, 'ads_platform_fee_days', { account_id, day: '2024-12-10', country: 'TR' });
    await put(other, 'ads_platform_fee_days', { account_id: foreign, day: '2024-12-10' });
    expect(await clear(db)).toEqual({ more: false });
    expect(await days(db)).toEqual(['2025-01-10', '2025-02-10']);
    expect(await days(other)).toEqual(['2024-12-10']);
    expect(await everSpent(db)).toEqual({ [account_id]: 77 });
    const [audit] = await audits<Record<string, number>>(db, 'advertising.keep');
    expect(audit?.detail).toEqual({
      figures: 0,
      feeDays: 3,
      changes: 0,
      reads: 0,
      plans: 0,
      versions: 0,
    });
    // Nothing left to do: nothing is written.
    expect(await clear(db)).toEqual({ more: false });
    expect(await audits(db, 'advertising.keep')).toHaveLength(1);
  });

  it('shares a slice with the figures, the oldest days first', async () => {
    const db = await tenant();
    const { id: account } = await putAccount(db);
    await putFigures(
      db,
      Array.from({ length: 600 }, (_, n) => ({
        account,
        day: '2024-01-01',
        level: 'ad',
        id: `a${n}`,
        spend: 1,
      })),
    );
    await inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_platform_fee_days (tenant_id, account_id, day, country, spend_minor,
                                                   known, rate_ppm, fee_minor, currency, read_at)
         select $1::uuid, $2::uuid, '2022-12-31'::date + n, 'AT', 1, true, 0, 0, 'USD', now()
           from generate_series(1, 700) n`,
        [tx.tenantId, account],
      ),
    );
    expect(await clear(db)).toEqual({ more: true });
    expect([await count(db, 'ads_figures'), (await days(db)).length]).toEqual([0, 300]);
    expect((await days(db))[0]).toBe('2024-02-05');
    expect(await clear(db)).toEqual({ more: false });
    expect(await days(db)).toEqual([]);
  });

  it('waits for the lock of the account that who writes a day holds', async () => {
    const db = await tenant();
    const { id: account_id } = await putAccount(db);
    await put(db, 'ads_platform_fee_days', { account_id, day: '2024-12-10' });
    let clearing: Promise<{ more: boolean }> | undefined;
    await inTx(db, async (tx) => {
      await lockAccounts(tx, [account_id]);
      clearing = clear(db);
      // Long enough for a cleaning that does not wait to be done.
      await tx.query('select pg_sleep(0.3)');
      await tx.query(
        `update tenant.ads_platform_fee_days set day = '2027-01-01' where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
    });
    expect(await clearing).toEqual({ more: false });
    expect(await days(db)).toEqual(['2027-01-01']);
  });

  it('runs as erp_client: the staff role may not delete', async () => {
    const db = await tenant();
    const { id: account_id } = await putAccount(db);
    await put(db, 'ads_platform_fee_days', { account_id, day: '2024-12-10' });
    await expect(clear(getTenantDb(db.tenantId, 'admin'))).rejects.toThrow(/permission denied/);
    expect(await days(db)).toHaveLength(1);
  });
});

describe('clearing old changes', () => {
  const sent = { attempt: 1, sent_at: OLD, first_sent_at: OLD };
  const applied = { state: 'applied', ...sent };
  const create = (kind: string, action: Record<string, Json> = {}) => ({
    ...applied,
    action: { kind, planKey: 'c1', marker: 'abcdefghijkl', ...action },
  });

  it('leaves what is in flight, not ended, too young, of a plan that runs, or of a living object', async () => {
    const db = await tenant();
    const { id: account_id } = await putAccount(db);
    const object = (external_id: string, status: string, over: Record<string, Json> = {}) =>
      put(db, 'ads_objects', { account_id, external_id, status, ...over });
    const change = async (over: Record<string, Json>) =>
      (await put(db, 'ads_changes', { account_id, updated_at: OLD, ...over })).id as string;
    const plan = async (status: string) =>
      (await put(db, 'ads_plans', { status, running_version: status === 'draft' ? null : 1 }))
        .id as string;
    const [running, draft, ended] = [
      await plan('running'),
      await plan('draft'),
      await plan('ended'),
    ];
    await object('gone', 'removed');
    await object('lives', 'paused');
    // Another kind of object with the id of a campaign that no list showed.
    await object('an ad', 'removed', { kind: 'ad' });
    const group = { kind: 'ad_group', plan_id: ended };
    await object('g1', 'removed', { ...group, plan_key: 'c1/g1' });
    await object('g2', 'removed', { ...group, plan_key: 'c1/g2' });
    await object('g2b', 'active', { ...group, plan_key: 'c1/g2' });

    const kept = [
      await change({ state: 'sending', ...sent }),
      await change({ state: 'unknown', ...sent }),
      await change({ state: 'unknown', ...sent, partial: true }),
      await change({ state: 'ready', ...sent, partial: true }),
      await change({ state: 'ready' }),
      await change({ state: 'proposed' }),
      await change({ state: 'waiting', wait_reason: 'funds' }),
      await change({ ...applied, updated_at: KEPT }),
      await change({ ...applied, plan_id: running }),
      await change({ state: 'refused', plan_id: draft }),
      await change({ ...create('create_campaign'), external_id: 'lives' }),
      await change({ ...create('create_campaign'), external_id: 'lives', plan_id: ended }),
      await change({ ...create('create_campaign'), external_id: 'nobody saw it' }),
      await change({ ...create('create_campaign'), external_id: 'an ad' }),
      await change({ ...create('create_campaign') }),
      await change({ ...create('create_campaign'), external_id: 'gone', plan_id: running }),
      await change({
        ...create('create_keywords', { parentKey: 'c1/g2' }),
        plan_id: ended,
      }),
    ];
    // Old, ended, and nothing of it left.
    await change(applied);
    await change({ ...applied, plan_id: ended });
    await change({ state: 'failed', error: { code: 'invalid' } });
    await change({ state: 'refused' });
    await change({ state: 'cancelled', cancel_reason: 'stopped' });
    await change({ state: 'failed', action: { kind: 'create_campaign' } });
    await change({ ...create('create_campaign'), external_id: 'gone', plan_id: ended });
    await change({ ...create('create_keywords', { parentKey: 'c1/g1' }), plan_id: ended });

    expect(await clear(db)).toEqual({ more: false });
    expect(await ids(db, 'ads_changes')).toEqual([...kept].sort());
    const [audit] = await audits<Record<string, number>>(db, 'advertising.keep');
    expect(audit?.detail).toMatchObject({ changes: 8, plans: 0, versions: 0 });
  });

  it('waits for the lock of the tenant: what comes back to life meanwhile keeps its change', async () => {
    const db = await tenant();
    const { id: account_id } = await putAccount(db);
    await put(db, 'ads_objects', { account_id, external_id: 'c1', status: 'removed' });
    const over = { account_id, updated_at: OLD, external_id: 'c1', ...create('create_campaign') };
    await put(db, 'ads_changes', over);
    let clearing: Promise<{ more: boolean }> | undefined;
    await inTx(db, async (tx) => {
      await lockSettings(tx);
      await tx.query(`update tenant.ads_objects set status = 'active' where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]);
      clearing = clear(db);
      // Long enough for a cleaning that does not wait to be done.
      await tx.query('select pg_sleep(0.3)');
    });
    expect(await clearing).toEqual({ more: false });
    expect(await count(db, 'ads_changes')).toBe(1);
  });
});

describe('clearing old plans and readings', () => {
  it('takes a plan 25 months after its end with all its versions, and no other', async () => {
    const db = await tenant();
    const plan = async (over: Record<string, Json>, versions: number) => {
      const row = { current_version: versions, updated_at: OLD, ...over };
      const id = (await put(db, 'ads_plans', row)).id as string;
      await inTx(db, (tx) =>
        tx.query(
          `insert into tenant.ads_plan_versions
             (tenant_id, plan_id, version, plan, hash, source, problems, facts, created_at)
           select $1::uuid, $2::uuid, n, '{}', repeat('a', 64), 'ai', '[]', '{}', $4::timestamptz
             from generate_series(1, $3::integer) n`,
          [tx.tenantId, id, versions, OLD],
        ),
      );
      return id;
    };
    const kept = [
      await plan({ status: 'ended', updated_at: KEPT }, 2),
      await plan({ status: 'running', running_version: 1 }, 3),
      await plan({}, 1),
    ];
    // The second does not fit beside the first, the third is larger than a slice.
    for (const versions of [600, 600, 1_050]) await plan({ status: 'ended' }, versions);
    let slices = 0;
    for (let more = true; more; slices += 1) {
      ({ more } = await clear(db));
      const orphans = `not exists (select 1 from tenant.ads_plans p
        where p.tenant_id = ads_plan_versions.tenant_id and p.id = plan_id)`;
      expect(await count(db, 'ads_plan_versions', orphans)).toBe(0);
    }
    // The third was more than full, so one call more finds nothing.
    expect(slices).toBe(4);
    expect(await ids(db, 'ads_plans')).toEqual([...kept].sort());
    expect(await count(db, 'ads_plan_versions')).toBe(6);
  });

  it('takes a reading 90 days after its last step', async () => {
    const db = await tenant();
    await put(db, 'ads_reads', { updated_at: '2026-11-11T23:59:59Z', cursor: { page: 'x' } });
    await put(db, 'ads_reads', { updated_at: '2026-11-12T00:00:00Z', kind: 'daily' });
    expect(await clear(db)).toEqual({ more: false });
    expect(await count(db, 'ads_reads')).toBe(1);
    expect(await count(db, 'ads_reads', `kind = 'daily'`)).toBe(1);
  });
});

describe('what an account ever spent', () => {
  const days = (account: string, from: number, to: number, spend = 100, level = 'account') =>
    Array.from({ length: to - from + 1 }, (_, n) => ({
      account,
      day: `2027-02-${String(from + n).padStart(2, '0')}`,
      level,
      id: 'own',
      spend,
    }));
  const active = { ...MANAGED, first_active_at: '2027-02-03T08:00:00Z' };

  it('is the archive and the rows of the account, never its campaigns', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { ...active, spent_archived_minor: 0 });
    await putFigures(db, [...days(id, 3, 10), ...days(id, 3, 10, 5_000, 'campaign')]);
    expect(await accountSpent(db, id, NOW)).toBe(800);
    expect(await inTx(db, (tx) => accountSpent(tx, id, NOW))).toBe(800);
    // The other tenant does not find it.
    expect(await accountSpent(await tenant(), id, NOW)).toBeNull();
  });

  it('is null when a day since the first one is missing; a row of 0 is a row', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, active);
    // Active, and nobody read yet.
    expect(await accountSpent(db, id, NOW)).toBeNull();
    expect(await accountSpent(db, id, '2027-02-03T09:00:00Z')).toBeNull();
    await putFigures(db, [...days(id, 4, 6), ...days(id, 8, 9), ...days(id, 7, 7, 1, 'campaign')]);
    expect(await accountSpent(db, id, NOW)).toBeNull();
    await putFigures(db, days(id, 7, 7, 0));
    // The 3rd is missing still.
    expect(await accountSpent(db, id, NOW)).toBeNull();
    await putFigures(db, days(id, 3, 3));
    // Today is not over: its row may be missing, yesterday's not.
    expect(await accountSpent(db, id, NOW)).toBe(600);
    expect(await accountSpent(db, id, '2027-02-11T00:00:00Z')).toBeNull();
  });

  it('is null while a campaign spent on a day without a row of the account, today too', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, active);
    await putFigures(db, [...days(id, 3, 9), ...days(id, 10, 10, 5, 'campaign')]);
    expect(await accountSpent(db, id, NOW)).toBeNull();
    await putFigures(db, days(id, 10, 10));
    expect(await accountSpent(db, id, NOW)).toBe(800);
  });

  it('never leaves out an old day that waits to be cleared, also between two slices', async () => {
    const db = await tenant();
    const { id: account } = await putAccount(db, {
      ...MANAGED,
      spent_archived_minor: 50,
      first_active_at: '2025-01-08T08:00:00Z',
    });
    // The 8th has campaigns only, more than a slice of them.
    await putFigures(
      db,
      Array.from({ length: 1_200 }, (_, n) => ({
        account,
        day: '2025-01-08',
        level: 'campaign',
        id: `c${n}`,
        spend: 1,
      })),
    );
    await inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id, spend_minor,
                                         impressions, clicks, platform_leads, read_at)
         select $1::uuid, $2::uuid, '2025-01-09'::date + n, 'account', 'own', 1, 0, 0, 0, now()
           from generate_series(0, '2027-02-09'::date - '2025-01-09'::date) n`,
        [tx.tenantId, account],
      ),
    );
    const all = (await everSpent(db))[account];
    expect(await accountSpent(db, account, NOW)).toBeNull();
    expect(await clear(db)).toEqual({ more: true });
    // A part of the 8th is in the archive.
    expect(await accountSpent(db, account, NOW)).toBeNull();
    expect(await clear(db)).toEqual({ more: false });
    expect(await accountSpent(db, account, NOW)).toBe(all);
  });

  it('is 0 without a campaign, and ends with a closed account', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, MANAGED);
    expect(await accountSpent(db, id, NOW)).toBe(0);
    await putFigures(db, days(id, 1, 2, 0));
    expect(await accountSpent(db, id, NOW)).toBe(0);
    // What a connected account spent before it was read is not known.
    expect(await accountSpent(db, (await putAccount(db)).id, NOW)).toBeNull();
    const closed = await putAccount(db, {
      ...active,
      platform: 'meta',
      status: 'closed',
      closed_at: '2027-02-05T08:00:00Z',
    });
    await putFigures(db, days(closed.id, 3, 4));
    expect(await accountSpent(db, closed.id, NOW)).toBeNull();
    await putFigures(db, days(closed.id, 5, 5));
    expect(await accountSpent(db, closed.id, NOW)).toBe(300);
  });

  it('stays the same over archive and rows, while days go', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { ...active, spent_archived_minor: 50 });
    await putFigures(db, days(id, 3, 9));
    // 25 months after 6 February 2027, with a row for each day since.
    const now = '2029-03-06T12:00:00Z';
    await inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id, spend_minor,
                                         impressions, clicks, platform_leads, read_at)
         select $1::uuid, $2::uuid, '2027-02-10'::date + n, 'account', 'own', 1, 0, 0, 0, now()
           from generate_series(0, '2029-03-05'::date - '2027-02-10'::date) n`,
        [tx.tenantId, id],
      ),
    );
    const before = await accountSpent(db, id, now);
    expect(before).toBeGreaterThan(750);
    expect(await clear(db, now)).toEqual({ more: false });
    expect(await count(db, 'ads_figures', `day < '2027-02-06'`)).toBe(0);
    expect(await everSpent(db)).toEqual({ [id]: before });
    expect(await accountSpent(db, id, now)).toBe(before);
    // Long closed, and every day in the archive.
    await inTx(db, (tx) =>
      tx.query(
        `update tenant.ads_accounts set status = 'closed', closed_at = $2::timestamptz
          where tenant_id = $1::uuid`,
        [tx.tenantId, now],
      ),
    );
    await clear(db, '2032-01-01T00:00:00Z');
    expect(await count(db, 'ads_figures')).toBe(0);
    expect(await accountSpent(db, id, '2032-01-01T00:00:00Z')).toBe(before);
  });
});

describe('who deletes', () => {
  const DELETES =
    /\b(delete\s+from|truncate(\s+table)?)\s+(only\s+)?"?tenant"?\s*\.\s*"?ads_|\.delete\(\s*(\w+\.)?ads[A-Z]/i;

  it('core/keep.ts is the only file of the track that deletes from a tenant.ads_* table', () => {
    for (const planted of [
      'delete from tenant.ads_figures',
      'DELETE\n  FROM only "tenant"."ads_reads"',
      'truncate tenant.ads_changes',
      'db.delete(adsFigures)',
    ]) {
      expect(planted).toMatch(DELETES);
    }
    const root = new URL('../../../../', import.meta.url);
    const found = ['packages/server/src', 'packages/server-admin/src', 'packages/jobs/src', 'tools']
      .flatMap((folder) =>
        readdirSync(new URL(`${folder}/`, root), { recursive: true, encoding: 'utf8' })
          .filter((f) => /\.(ts|mjs)$/.test(f) && !f.includes('node_modules'))
          .map((f) => `${folder}/${f}`),
      )
      // The tables of other tracks.
      .filter((f) => !/\/advertising\/(transport|funds)\//.test(f))
      .filter((f) => DELETES.test(readFileSync(new URL(f, root), 'utf8')));
    expect(found).toEqual(['packages/server/src/advertising/core/keep.ts']);
  });
});
