// What a region must hold of one tenant (migration platform/3123, track TS7E, step TS7ES02b, Q31.61;
// docs/design/part-31.md 2.24 and 3.4): the body of every kind and its parts, that nothing of a tenant
// the region does not serve is ever in one, and the setup of a new workspace. The calls go as
// erp_client through `PlatformApi`. Instead of sleeping, a case writes the times it needs. The
// databases are of this file alone (`twoRegions`: `main`, `na1` and `ca1`, which `na` serves).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PlatformApi,
  RegionKind,
  RegionMember,
  RegionPartBody,
  RegionSession,
  RegionSnapshot,
  RegionTenantBody,
  TestTenant,
} from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { closeConnections } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const NOBODY = '00000000-0000-0000-0000-000000000000';
const KINDS = ['removed', 'revocations', 'tenant', 'members', 'sessions'] as const;
let regions: TwoRegions;
let api: PlatformApi;
let admin: PlatformApi;
/** Of `na`, with members and sessions of its own; no case changes it. */
let other: TestTenant;

const sql = <T extends object = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  regions.sql<T>('platform', text, params);

beforeAll(async () => {
  regions = await twoRegions();
  api = platformApi('client', regions.env('eu'));
  const vars = regions.stubWithHelpers('eu');
  admin = platformApi(
    'admin',
    Object.fromEntries(Object.entries(vars).filter(([, value]) => value !== undefined)),
  );
  other = await regions.createTenant('na');
  await people(other.tenantId, 2);
  await sessions(other.tenantId, 2);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await closeConnections();
  await regions?.drop();
  vi.resetModules();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await sql('delete from platform.region_marks');
});

/** `n` members of the tenant, whose organization is made when it is missing; their user ids. */
async function people(tenantId: string, n: number): Promise<string[]> {
  await sql(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'Org', $1, now())
     on conflict (id) do nothing`,
    [tenantId],
  );
  const rows = await sql<{ id: string }>(
    `with u as (
       insert into auth."user" (id, name, email)
       select i, 'Person ' || left(i::text, 8), i::text || '@people.test'
         from (select gen_random_uuid() as i from generate_series(1, $2::int)) x
       returning id)
     insert into auth.member (id, organization_id, user_id, created_at)
     select gen_random_uuid(), $1::uuid, u.id, now() from u
     returning user_id as id`,
    [tenantId, n],
  );
  return rows.map((r) => r.id).sort();
}

/** `n` sessions of one new person in the tenant, which end in `endsIn`; their ids. */
async function sessions(tenantId: string, n: number, endsIn = '1 hour'): Promise<string[]> {
  const [userId] = await people(tenantId, 1);
  const rows = await sql<{ id: string }>(
    `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
     select i, 'secret-token-' || i::text, $2::uuid, $1::uuid, now() + $4::interval, now()
       from (select gen_random_uuid() as i from generate_series(1, $3::int)) x
     returning id`,
    [tenantId, userId, n, endsIn],
  );
  return rows.map((r) => r.id).sort();
}

const na = () => regions.createTenant('na');
const marksOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql<{ kind: string }>(
      'select kind from platform.region_marks where tenant_id = $1::uuid order by id',
      [tenantId],
    )
  ).map((r) => r.kind);

async function tenantBody(tenantId: string, region = 'na'): Promise<RegionTenantBody> {
  const body = await api.region_snapshot(region, tenantId, 'tenant');
  if (!body || 'removed' in body) throw new Error('no body of the tenant');
  return body;
}

type Part = RegionPartBody<RegionMember> | RegionPartBody<RegionSession>;
async function part(
  tenantId: string,
  kind: 'members' | 'sessions',
  from: { after?: string | null; version?: number } = {},
): Promise<Part> {
  const body = await api.region_snapshot('na', tenantId, kind, from);
  if (!body || 'removed' in body || 'only' in body) throw new Error('no part');
  return body as Part;
}
const idsOf = (p: Part): string[] =>
  p.rows.map((r) => ('userId' in r && !('id' in r) ? r.userId : r.id));
/** Every part of a set, as the sender reads them; `between` runs after each. */
async function wholeSet(
  tenantId: string,
  kind: 'members' | 'sessions',
  between?: (p: Part) => Promise<void>,
): Promise<Part[]> {
  const parts = [await part(tenantId, kind)];
  for (let p = parts[0] as Part; !p.last; p = parts.at(-1) as Part) {
    await between?.(p);
    parts.push(await part(tenantId, kind, { after: p.next, version: p.version }));
  }
  return parts;
}

const codeOf = (call: Promise<unknown>) =>
  call.then(
    () => 'resolved',
    (error) => (error instanceof PlatformApiError ? error.code : String(error)),
  );
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const clockMicros = async (): Promise<number> =>
  Number(
    (
      await sql<{ at: string }>(
        `select (extract(epoch from clock_timestamp()) * 1000000)::bigint::text as at`,
      )
    )[0]?.at,
  );
const asDates = <T extends object>(body: T, ...keys: (keyof T)[]) =>
  Object.fromEntries(
    Object.entries(body).map(([k, v]) => [
      k,
      keys.includes(k as keyof T) && v !== null ? new Date(v as string) : v,
    ]),
  );

describe('who gets a body', () => {
  it('a tenant of another region or of the control plane, and an unknown one, is `removed`, whatever the kind', async () => {
    const t = await na();
    const eu = await regions.createTenant('eu');
    await people(eu.tenantId, 1);
    for (const [region, tenantId] of [
      ['ap', t.tenantId],
      // `ca` serves nobody itself: `na` serves its tenants.
      ['ca', t.tenantId],
      ['eu', t.tenantId],
      ['na', eu.tenantId],
      ['eu', eu.tenantId],
      ['na', newId()],
      [null as unknown as string, t.tenantId],
      ['na', null],
    ] as const) {
      for (const kind of KINDS) {
        const before = await clockMicros();
        const body = await api.region_snapshot(region, tenantId, kind, {
          version: 5,
          only: newId(),
        });
        expect(body, `${region} ${kind}`).toEqual({ removed: true, version: expect.any(Number) });
        expect(body?.version).toBeGreaterThanOrEqual(before);
      }
    }
  });

  it('`removed` of a tenant the region serves, or serves again, is nothing to send', async () => {
    const t = await regions.createTenant('ca');
    expect(await api.region_snapshot('na', t.tenantId, 'removed')).toBeNull();
    await sql(
      `update platform.tenants set region = 'eu', database_id = 'main' where id = $1::uuid`,
      [t.tenantId],
    );
    expect(await api.region_snapshot('na', t.tenantId, 'removed')).toMatchObject({ removed: true });
    await sql(
      `update platform.tenants set region = 'na', database_id = 'na1' where id = $1::uuid`,
      [t.tenantId],
    );
    expect(await api.region_snapshot('na', t.tenantId, 'removed')).toBeNull();
  });

  it('refuses a kind nobody knows', async () => {
    const t = await na();
    for (const kind of ['tenants', '', null]) {
      expect(await codeOf(api.region_snapshot('na', t.tenantId, kind as RegionKind))).toBe(
        'INVALID_KIND',
      );
    }
  });

  it('the version is the clock before the rows are read, in microseconds, and the function is volatile', async () => {
    const t = await na();
    const before = await clockMicros();
    const first = (await tenantBody(t.tenantId)).version;
    const second = (await tenantBody(t.tenantId)).version;
    const after = await clockMicros();
    expect(first).toBeGreaterThan(before);
    expect(second).toBeGreaterThan(first);
    expect(after).toBeGreaterThan(second);
    expect(Number.isSafeInteger(first)).toBe(true);
    expect(
      await sql(
        `select provolatile::text as v from pg_proc
          where oid = 'platform_api.region_snapshot'::regproc`,
      ),
    ).toEqual([{ v: 'v' }]);
  });
});

describe('the body `tenant`', () => {
  it('has the workspace, what `tenant_runtime` and `billing_state` answer, and its seats', async () => {
    const t = await regions.createTenant('ca');
    await sql(
      `update platform.tenants set branding = '{"colors":{"brand":"#123456"}}' where id = $1::uuid`,
      [t.tenantId],
    );
    await sql(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, '{"b.x":true,"a.x":true}', '{"records":5}')`,
      [t.tenantId],
    );
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id, past_due_since)
       values ($1::uuid, $2::uuid, now() - interval '2 days')`,
      [t.tenantId, newId()],
    );
    await people(t.tenantId, 1);
    await sql(
      `insert into auth.subscription (id, plan, reference_id, status, seats, period_start)
       values ($1::uuid, 'testing', $2::uuid, 'past_due', 7, now())`,
      [newId(), t.tenantId],
    );
    const body = await tenantBody(t.tenantId);
    expect(Object.keys(body).sort()).toEqual(
      [
        'version databaseId region status name branding hosts runtime lockedAt billing seats',
        'presetName usage',
      ]
        .join(' ')
        .split(' ')
        .sort(),
    );
    expect(body).toMatchObject({
      databaseId: 'ca1',
      region: 'ca',
      status: 'active',
      name: `Test ${t.subdomain}`,
      branding: { colors: { brand: '#123456' } },
      hosts: [t.host],
      seats: 7,
      presetName: null,
      usage: [],
    });
    const runtime = await api.tenant_runtime(t.tenantId);
    expect(runtime?.features).toEqual(['a.x', 'b.x']);
    expect(asDates(body.runtime, 'pastDueSince', 'graceUntil')).toEqual(runtime);
    const billing = await api.billing_state(t.tenantId);
    expect(billing.state).toBe('past_due');
    expect(asDates(body.billing, 'trialEndsAt', 'restrictedAt', 'shutAt', 'closeAt')).toEqual(
      billing,
    );
  });

  it('a tenant with no row but its own: nothing overdue, no seats, no preset', async () => {
    const t = await na();
    await sql('delete from platform.tenant_domains where tenant_id = $1::uuid', [t.tenantId]);
    expect(await tenantBody(t.tenantId)).toMatchObject({
      hosts: [],
      lockedAt: null,
      seats: null,
      presetName: null,
      billing: { state: 'active', trialEndsAt: null },
      runtime: { locked: false, pastDueSince: null, features: [] },
    });
  });

  it('`lockedAt` is the moment `locked` turns true, by the default, the days and the date of the overrides', async () => {
    const t = await na();
    const overdue = (ago: string) =>
      sql(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - $2::interval)
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [t.tenantId, ago],
      );
    const overrides = (days: number | null, until: string | null) =>
      sql(
        `insert into platform.tenant_overrides (tenant_id, grace_days, grace_until)
         values ($1::uuid, $2::int, now() + $3::interval)
         on conflict (tenant_id) do update
           set grace_days = excluded.grace_days, grace_until = excluded.grace_until`,
        [t.tenantId, days, until],
      );
    /** Whether it is locked, and how many minutes from now `lockedAt` is. */
    const look = async () => {
      const body = await tenantBody(t.tenantId);
      const minutes = (Date.parse(body.lockedAt as string) - Date.now()) / 60_000;
      return [body.runtime.locked, Math.round(minutes)];
    };
    await overdue('13 days 23 hours 50 minutes');
    expect(await look()).toEqual([false, 10]);
    await overdue('14 days 10 minutes');
    expect(await look()).toEqual([true, -10]);
    await overrides(20, null);
    expect(await look()).toEqual([false, 6 * 1440 - 10]);
    await overrides(3, null);
    expect(await look()).toEqual([true, -11 * 1440 - 10]);
    await overrides(3, '30 minutes');
    expect(await look()).toEqual([false, 30]);
    await overrides(3, '-30 minutes');
    expect(await look()).toEqual([true, -30]);
  });

  it('a pending address is in no body, and an active one leaves it when it is pending again', async () => {
    const t = await na();
    const own = `own-${t.subdomain}.example.test`;
    await sql(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
       values ($1, $2::uuid, 'custom', 'pending')`,
      [own, t.tenantId],
    );
    expect(JSON.stringify(await tenantBody(t.tenantId))).not.toContain(own);
    const set = (status: string) =>
      sql('update platform.tenant_domains set status = $2 where hostname = $1', [own, status]);
    await set('active');
    expect((await tenantBody(t.tenantId)).hosts).toEqual([own, t.host].sort());
    await set('pending');
    expect(JSON.stringify(await tenantBody(t.tenantId))).not.toContain(own);
  });

  it('`presetName` is the preset staff assigned; 3123 ran before the migration that brings its column', async () => {
    const t = await na();
    await sql(
      `insert into platform.tenant_overrides (tenant_id, setting_preset) values ($1::uuid, 'bakery')`,
      [t.tenantId],
    );
    expect((await tenantBody(t.tenantId)).presetName).toBe('bakery');
    await sql(
      'update platform.tenant_overrides set setting_preset = null where tenant_id = $1::uuid',
      [t.tenantId],
    );
    expect((await tenantBody(t.tenantId)).presetName).toBeNull();
    // This database was migrated from empty, in the order of the names.
    const order = await sql<{ name: string }>(
      `select name from meta.schema_migrations
        where kind = 'platform' and name ~ '^(3123|3791)_' order by applied_at, name`,
    );
    expect(order.map((r) => r.name.slice(0, 4))).toEqual(['3123', '3791']);
  });

  it('a column `tenant_runtime` gets later is not in the body before somebody adds it', async () => {
    const t = await na();
    const before = Object.keys((await tenantBody(t.tenantId)).runtime);
    await sql('begin');
    try {
      await sql('alter function platform_api.tenant_runtime(uuid) rename to tenant_runtime_old');
      await sql(
        `create function platform_api.tenant_runtime(p_tenant_id uuid)
         returns table (status text, database_id text, plan_key text, features jsonb, limits jsonb,
                        past_due_since timestamptz, grace_until timestamptz, billing_user_id uuid,
                        locked boolean, added_later text)
         language sql as $fn$
           select r.*, 'added-later'::text from platform_api.tenant_runtime_old(p_tenant_id) r
         $fn$`,
      );
      const [row] = await sql<{ body: RegionTenantBody; column: string }>(
        `select platform_api.region_snapshot('na', $1::uuid, 'tenant', null, null, null) as body,
                (select r.added_later from platform_api.tenant_runtime($1::uuid) r) as "column"`,
        [t.tenantId],
      );
      expect(row?.column).toBe('added-later');
      expect(Object.keys(row?.body.runtime ?? {}).sort()).toEqual(before.sort());
      expect(JSON.stringify(row?.body)).not.toMatch(/added.?later/i);
    } finally {
      await sql('rollback');
    }
  });

  it('`usage` has the days of the window with what this region reported of each', async () => {
    const t = await na();
    const today = new Date().toISOString().slice(0, 10);
    const day = (ago: number) =>
      new Date(Date.parse(today) - ago * 86_400_000).toISOString().slice(0, 10);
    const counted = (ago: number, metric: string, value: number) =>
      sql(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::date, $3, $4::bigint)`,
        [t.tenantId, day(ago), metric, value],
      );
    await counted(0, 'ai_tokens', 12);
    await counted(35, 'ai_tokens', 3);
    await counted(36, 'ai_tokens', 99);
    await counted(1, 'records', 4);
    await sql(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, $2::date, 'ai_tokens', 77)`,
      [other.tenantId, today],
    );
    expect((await tenantBody(t.tenantId)).usage).toEqual([
      { metric: 'ai_tokens', day: day(35), value: 3, seen: null },
      { metric: 'ai_tokens', day: today, value: 12, seen: null },
      { metric: 'records', day: day(1), value: 4, seen: null },
    ]);
    // A report: what the region counted is added, and kept beside it per region.
    await sql(
      `update platform.usage_daily set value = value + 5
        where tenant_id = $1::uuid and day = $2::date and metric = 'ai_tokens'`,
      [t.tenantId, today],
    );
    await sql(
      `insert into platform.region_usage_seen (tenant_id, region, day, metric, value)
       values ($1::uuid, 'na', $2::date, 'ai_tokens', 5), ($1::uuid, 'ap', $2::date, 'ai_tokens', 9),
              ($1::uuid, 'ap', $3::date, 'records', 9)`,
      [t.tenantId, today, day(1)],
    );
    expect((await tenantBody(t.tenantId)).usage.slice(1)).toEqual([
      { metric: 'ai_tokens', day: today, value: 17, seen: 5 },
      { metric: 'records', day: day(1), value: 4, seen: null },
    ]);
  });
});

describe('members and sessions in parts', () => {
  it.each([0, 1, 1000, 1001])('%i members and as many sessions', async (n) => {
    const t = await na();
    const made = { members: n ? await people(t.tenantId, n) : [], sessions: [] as string[] };
    const members = await wholeSet(t.tenantId, 'members');
    // The person of the sessions is a member too, so they come after the count of the members.
    if (n) made.sessions = await sessions(t.tenantId, n);
    for (const [kind, parts] of [
      ['members', members],
      ['sessions', await wholeSet(t.tenantId, 'sessions')],
    ] as const) {
      expect(parts.map((p) => [p.rows.length, p.last, p.next !== null])).toEqual(
        n > 1000
          ? [
              [1000, false, true],
              [1, true, false],
            ]
          : [[n, true, false]],
      );
      expect(Object.keys(parts[0] as Part).sort()).toEqual(['last', 'next', 'rows', 'version']);
      expect(parts.flatMap(idsOf)).toEqual(made[kind]);
      expect(new Set(parts.map((p) => p.version)).size).toBe(1);
    }
  });

  it('4,500 members: one removed between two parts shifts no other one out of the set', async () => {
    const t = await na();
    const all = await people(t.tenantId, 4500);
    // One that was in the first part, and one of a part still to come.
    const [read, toCome] = [all[10] as string, all[2500] as string];
    const parts = await wholeSet(t.tenantId, 'members', async () => {
      await sql('delete from auth.member where user_id = any($1::uuid[])', [`{${read},${toCome}}`]);
    });
    const got = parts.flatMap(idsOf);
    expect(parts.map((p) => p.rows.length)).toEqual([1000, 1000, 1000, 1000, 499]);
    expect(new Set(got).size).toBe(got.length);
    expect(got).toEqual(all.filter((id) => id !== toCome));
    expect(new Set(parts.map((p) => p.version)).size).toBe(1);
  });

  it('a member has an id, an address and a name; only those of this tenant', async () => {
    const t = await na();
    const [id] = await people(t.tenantId, 1);
    expect((await part(t.tenantId, 'members')).rows).toEqual([
      { userId: id, email: `${id}@people.test`, name: `Person ${id?.slice(0, 8)}` },
    ]);
  });

  it('a session has every field the request path reads, and its token only as the hash the code computes', async () => {
    const t = await na();
    const [userId] = await people(t.tenantId, 1);
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
    const [full, bare] = [newId(), newId()];
    const staff = newId();
    const at = '2026-12-30T10:11:12.123456+00:00';
    const token = `tökén-${full}-€`;
    await sql(
      `insert into auth.session (id, token, user_id, tenant_id, host, methods, authenticated_at,
         remember, idle_seconds, absolute_expires_at, pending, support_staff_id, created_at,
         expires_at, updated_at, ip_address, user_agent)
       values ($1::uuid, $2, $3::uuid, $4::uuid, $5, '{email-code,totp}', $6::timestamptz, false, 900,
         $6::timestamptz + interval '90 days', 'second-factor', $7::uuid, $6::timestamptz,
         now() + interval '1 day', now(), '192.0.2.77', 'Agent/77')`,
      [full, token, userId, t.tenantId, t.host, at, staff],
    );
    await sql(
      `insert into auth.session (id, token, user_id, tenant_id, expires_at, updated_at)
       values ($1::uuid, $2, $3::uuid, $4::uuid, now() + interval '1 day', now())`,
      [bare, `plain-${bare}`, userId, t.tenantId],
    );
    const { rows } = (await part(t.tenantId, 'sessions')) as RegionPartBody<RegionSession>;
    const of = (id: string) => rows.find((r) => r.id === id) as RegionSession;
    expect(rows).toHaveLength(2);
    expect({ ...of(full), authenticatedAt: '', createdAt: '', absoluteExpiresAt: '' }).toEqual({
      id: full,
      tokenHash: sha256(token),
      userId,
      twoFactorEnabled: true,
      host: t.host,
      methods: ['email-code', 'totp'],
      authenticatedAt: '',
      remember: false,
      idleSeconds: 900,
      absoluteExpiresAt: '',
      pending: 'second-factor',
      supportStaffId: staff,
      createdAt: '',
      expiresAt: expect.any(String),
    });
    // To the microsecond, whatever zone the connection writes them in.
    expect(
      await sql(
        `select a::timestamptz = $2::timestamptz as same,
                b::timestamptz = $2::timestamptz + interval '90 days' as limited
           from (select $1::text as a, $3::text as b) x`,
        [of(full).authenticatedAt, at, of(full).absoluteExpiresAt],
      ),
    ).toEqual([{ same: true, limited: true }]);
    expect(of(bare)).toMatchObject({
      tokenHash: sha256(`plain-${bare}`),
      host: null,
      methods: null,
      authenticatedAt: null,
      remember: null,
      idleSeconds: null,
      absoluteExpiresAt: null,
      pending: null,
      supportStaffId: null,
    });
    expect(JSON.stringify(rows)).not.toMatch(/192\.0\.2\.77|Agent/);
  });

  it('a session that ended stays for two hours after its end', async () => {
    const t = await na();
    const lately = await sessions(t.tenantId, 1, '-1 hour -59 minutes');
    const [before] = await sessions(t.tenantId, 1, '-2 hours -1 minute');
    expect(idsOf(await part(t.tenantId, 'sessions'))).toEqual(lately);
    expect(await api.region_snapshot('na', t.tenantId, 'sessions', { only: before })).toMatchObject(
      {
        rows: [],
        gone: [before],
      },
    );
  });

  it('one alone: the row as in its part, or its id as gone, never one of another tenant', async () => {
    const t = await na();
    const [s, s2] = await sessions(t.tenantId, 2);
    const [m] = await people(t.tenantId, 1);
    for (const [kind, id, foreign] of [
      ['sessions', s, idsOf(await part(other.tenantId, 'sessions'))[0]],
      ['members', m, idsOf(await part(other.tenantId, 'members'))[0]],
    ] as const) {
      const row = (await part(t.tenantId, kind)).rows.find((r) =>
        'id' in r ? r.id === id : r.userId === id,
      );
      const before = await clockMicros();
      // What a part would be read with changes nothing of it: not the version, not the row.
      const body = await api.region_snapshot('na', t.tenantId, kind, {
        only: id,
        after: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
        version: 5,
      });
      expect(body).toEqual({ version: expect.any(Number), only: true, rows: [row] });
      expect(body?.version).toBeGreaterThanOrEqual(before);
      for (const gone of [newId(), foreign as string]) {
        expect(await api.region_snapshot('na', t.tenantId, kind, { only: gone })).toEqual({
          version: expect.any(Number),
          only: true,
          rows: [],
          gone: [gone],
        });
      }
    }
    await sql('delete from auth.session where id = $1::uuid', [s]);
    expect(await api.region_snapshot('na', t.tenantId, 'sessions', { only: s })).toMatchObject({
      gone: [s],
    });
    expect(idsOf(await part(t.tenantId, 'sessions'))).toEqual([s2]);
  });

  it('a body of 1,000 sessions with every field filled and the longest hostname is under 900 KiB', async () => {
    const t = await na();
    await sessions(t.tenantId, 1000);
    const host = `${'h'.repeat(63)}.`.repeat(4).slice(0, 253);
    await sql(
      `update auth.session
          set host = $2, methods = '{password,backup-code}', authenticated_at = clock_timestamp(),
              remember = false, idle_seconds = 2592000, absolute_expires_at = clock_timestamp(),
              pending = 'second-factor', support_staff_id = gen_random_uuid(),
              created_at = clock_timestamp(), expires_at = clock_timestamp() + interval '1 day'
        where tenant_id = $1::uuid`,
      [t.tenantId, host],
    );
    const body = await part(t.tenantId, 'sessions');
    expect(body.rows).toHaveLength(1000);
    for (const row of body.rows) expect(Object.values(row)).not.toContain(null);
    expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(900 * 1024);
  });
});

describe('revocations', () => {
  it('the sessions that ended for this region, at most 2,000, the first ended first; settled by their ids', async () => {
    const t = await na();
    const ids = await sessions(t.tenantId, 3);
    await sql('delete from auth.session where id = any($1::uuid[])', [`{${ids.join(',')}}`]);
    const elsewhere = newId();
    await sql(
      `insert into platform.region_revocations (tenant_id, session_id, region, revoked_at)
       values ($1::uuid, $2::uuid, 'ap', now() - interval '1 day')`,
      [t.tenantId, elsewhere],
    );
    const read = async () => {
      const body = await api.region_snapshot('na', t.tenantId, 'revocations');
      if (!body || 'removed' in body) throw new Error('no body');
      return body;
    };
    const first = await read();
    expect(first).toEqual({ version: expect.any(Number), ids: expect.any(Array) });
    expect([...first.ids].sort()).toEqual(ids);
    await sql(
      `insert into platform.region_revocations (tenant_id, session_id, region, revoked_at)
       select $1::uuid, gen_random_uuid(), 'na', now() - interval '1 hour' - i * interval '1 second'
         from generate_series(1, 2001) i`,
      [t.tenantId],
    );
    const sent = (await read()).ids;
    expect(sent).toHaveLength(2000);
    expect(sent.filter((id) => ids.includes(id))).toEqual([]);
    const [row] = await api.region_pending_claim_tenant(t.tenantId, ['revocations']);
    expect(
      await api.region_pending_done(t.tenantId, 'revocations', 'na', row?.markedAt as string, sent),
    ).toBe(false);
    const rest = (await read()).ids;
    expect(rest).toHaveLength(4);
    expect(rest.slice(1).sort()).toEqual(ids);
    expect(rest).not.toContain(elsewhere);
  });
});

describe('the databases of a region', () => {
  it('those of `na` and of `ca`, retired ones too, each with the sealed address of the client role alone', async () => {
    await regions.createTenant('ca');
    await sql(
      `insert into platform.databases (id, region, state, accepts_new)
       values ('na9', 'na', 'retired', false) on conflict (id) do nothing`,
    );
    for (const tenantId of [null, NOBODY]) {
      const body = (await api.region_snapshot(
        'na',
        tenantId,
        'databases',
      )) as RegionSnapshot<'databases'>;
      expect(body).toEqual({
        version: expect.any(Number),
        rows: [
          { id: 'ca1', kind: 'shared', host: 'local', region: 'ca', state: 'active' },
          { id: 'na1', kind: 'shared', host: 'local', region: 'na', state: 'active' },
          { id: 'na9', kind: 'shared', host: 'postgres', region: 'na', state: 'retired' },
        ].map((d) => ({ ...d, sealed: d.id === 'na9' ? null : expect.any(String) })),
      });
      for (const row of body.rows) {
        expect(row.sealed).toBe(await api.database_endpoint(row.id));
      }
    }
    expect(await api.region_snapshot('ap', null, 'databases')).toMatchObject({ rows: [] });
    expect(await api.region_snapshot('ca', null, 'databases')).toMatchObject({ rows: [] });
    // Nobody is told of the control plane's own.
    expect(await api.region_snapshot('eu', null, 'databases')).toBeNull();
  });

  it('any login but the client role is refused, and reads every other kind', async () => {
    const t = await na();
    for (const region of ['na', 'eu']) {
      expect(await codeOf(admin.region_snapshot(region, null, 'databases'))).toBe('NOT_ALLOWED');
    }
    await expect(
      sql(`select platform_api.region_snapshot('na', null, 'databases', null, null, null)`),
    ).rejects.toThrow('NOT_ALLOWED');
    expect(await admin.region_snapshot('na', t.tenantId, 'tenant')).toMatchObject({
      databaseId: 'na1',
    });
  });
});

describe('what no body holds', () => {
  it('no token, no password and no credential of the admin or the migrator is in any body', async () => {
    const t = await regions.createTenant('ca');
    const ids = await sessions(t.tenantId, 3);
    const [userId] = await people(t.tenantId, 1);
    await sql(
      `insert into auth.account (id, account_id, provider_id, user_id, password, access_token, updated_at)
       values (gen_random_uuid(), $1::uuid::text, 'credential', $1::uuid, 'hashed-password-1', 'access-token-1', now())`,
      [userId],
    );
    await api.region_setup_put(t.tenantId, { ownerUserId: userId as string });
    const bodies = await Promise.all([
      ...(['tenant', 'members', 'sessions', 'revocations'] as const).map((kind) =>
        api.region_snapshot('na', t.tenantId, kind),
      ),
      api.region_snapshot('na', null, 'databases'),
    ]);
    const text = JSON.stringify(bodies);
    for (const id of ids) expect(text).toContain(sha256(`secret-token-${id}`));
    expect(text).not.toMatch(/secret-token|hashed-password|access-token/);
    const sealed = await sql<{ role: string; sealed: string }>(
      'select role, sealed from platform.database_credentials',
    );
    expect(new Set(sealed.map((c) => c.role))).toEqual(new Set(['client', 'admin', 'migrator']));
    for (const c of sealed) expect(text.includes(c.sealed), c.role).toBe(c.role === 'client');
    expect(text).not.toMatch(/postgres(ql)?:\/\//);
  });
});

describe('the setup of a new workspace', () => {
  const PLAN = 'testing';
  interface Signup {
    id: string;
    subdomain: string;
  }
  /** A paid signup for the region; `ca` is not one a visitor may choose, so it is written. */
  async function signup(region: string): Promise<Signup> {
    const id = newId();
    const subdomain = `s${id.replaceAll('-', '').slice(-14)}`;
    await api.signup_create({
      id,
      email: `${subdomain}@example.test`,
      userId: newId(),
      companyName: 'Setup',
      subdomain,
      planKey: PLAN,
      seats: 1,
    });
    await sql('update platform.signups set region = $2 where id = $1::uuid', [id, region]);
    await api.signup_mark_paid(id);
    return { id, subdomain };
  }
  const provision = (s: Signup, tenantId = newId()) =>
    api.provision_tenant(s.id, tenantId, newId(), `${s.subdomain}.erp.test`);
  const setups = (tenantId: string) =>
    sql<{ region: string; setup: object; done: boolean }>(
      `select region, setup, done_at is not null as done from platform.region_setups
        where tenant_id = $1::uuid`,
      [tenantId],
    );
  const tenants = async (tenantId: string) =>
    (await sql('select id from platform.tenants where id = $1::uuid', [tenantId])).length;

  it.each(['na', 'ca'])(
    'a signup of `%s` is announced with its tenant; the first real setup takes its place and marks anew',
    async (region) => {
      if (region === 'ca') await regions.createTenant('ca');
      const s = await signup(region);
      const t = await provision(s);
      expect(await setups(t)).toEqual([{ region: 'na', setup: { signupId: s.id }, done: false }]);
      expect((await tenantBody(t)).setup).toEqual({ signupId: s.id });
      expect(new Set(await marksOf(t))).toEqual(new Set(['tenant']));
      expect(await api.region_setup_state(t)).toBe('waiting');

      await sql('delete from platform.region_marks');
      const real = { ownerUserId: newId(), ownerEmail: 'owner@example.test', template: { v: 1 } };
      await api.region_setup_put(t, real);
      expect((await tenantBody(t)).setup).toEqual(real);
      expect(await marksOf(t)).toEqual(['tenant']);
      await api.region_setup_put(t, { ownerUserId: newId() });
      expect((await tenantBody(t)).setup).toEqual(real);
      expect(await marksOf(t)).toEqual(['tenant']);
      expect(await api.region_setup_state(t)).toBe('waiting');

      // Once the region has answered no body has a setup, and a late put brings none back.
      await api.region_setup_done(t);
      expect(await api.region_setup_state(t)).toBe('done');
      expect(await tenantBody(t)).not.toHaveProperty('setup');
      const [was] = await sql(
        'select done_at from platform.region_setups where tenant_id = $1::uuid',
        [t],
      );
      await api.region_setup_done(t);
      await api.region_setup_put(t, { ownerUserId: newId() });
      expect(await setups(t)).toEqual([{ region: 'na', setup: real, done: true }]);
      expect(
        await sql('select done_at from platform.region_setups where tenant_id = $1::uuid', [t]),
      ).toEqual([was]);
      expect(await marksOf(t)).toEqual(['tenant']);
      // The same signup again makes nothing new.
      expect(await provision(s)).toBe(t);
    },
  );

  it('a signup of `eu` writes no setup and no mark', async () => {
    const t = await provision(await signup('eu'));
    expect(await tenants(t)).toBe(1);
    expect(await setups(t)).toEqual([]);
    expect(await marksOf(t)).toEqual([]);
    expect(await api.region_setup_state(t)).toBe('none');
  });

  it('a run that is rolled back, or finds no database, leaves no tenant, no setup and no mark', async () => {
    const s = await signup('na');
    const t = newId();
    await sql('begin');
    try {
      await sql('select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)', [
        s.id,
        t,
        newId(),
        `${s.subdomain}.erp.test`,
      ]);
      expect(await setups(t)).toHaveLength(1);
    } finally {
      await sql('rollback');
    }
    const nothing = async () => [await tenants(t), await setups(t), await marksOf(t)];
    expect(await nothing()).toEqual([0, [], []]);
    await sql(`update platform.databases set accepts_new = false where id = 'na1'`);
    try {
      expect(await codeOf(provision(s, t))).toBe('NO_DATABASE');
    } finally {
      await sql(`update platform.databases set accepts_new = true where id = 'na1'`);
    }
    expect(await nothing()).toEqual([0, [], []]);
    expect(await provision(s, t)).toBe(t);
    expect(await setups(t)).toHaveLength(1);
  });

  it('a tenant without an announcement takes a setup too; of two at once one wins, with one mark', async () => {
    const t = await regions.createTenant('ca');
    expect(await api.region_setup_state(t.tenantId)).toBe('none');
    await sql('delete from platform.region_marks');
    const both = [{ ownerUserId: newId() }, { ownerUserId: newId() }];
    await Promise.all(both.map((setup) => api.region_setup_put(t.tenantId, setup)));
    const [row, ...rest] = await setups(t.tenantId);
    expect(rest).toEqual([]);
    expect(row?.region).toBe('na');
    expect(both).toContainEqual(row?.setup);
    expect(await marksOf(t.tenantId)).toEqual(['tenant']);
  });

  it('refuses a setup without an owner, an unknown tenant and one of the control plane', async () => {
    const t = await provision(await signup('na'));
    const eu = await regions.createTenant('eu');
    const before = await setups(t);
    for (const setup of [
      {},
      { signupId: newId() },
      { ownerUserId: 5 },
      { ownerUserId: null },
      [],
      null,
    ]) {
      expect(await codeOf(api.region_setup_put(t, setup as never))).toBe('INVALID_SETUP');
    }
    expect(await setups(t)).toEqual(before);
    const setup = { ownerUserId: newId() };
    const unknown = newId();
    expect(await codeOf(api.region_setup_put(unknown, setup))).toBe('TENANT_NOT_FOUND');
    expect(await codeOf(api.region_setup_put(eu.tenantId, setup))).toBe('REGION_CLOSED');
    expect([...(await setups(unknown)), ...(await setups(eu.tenantId))]).toEqual([]);
    await api.region_setup_done(unknown);
    expect(await api.region_setup_state(unknown)).toBe('none');
  });
});
