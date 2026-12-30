// TADSS05c: which tenant holds an account, a Page or a form of an advertising platform, and since
// when (`platform.ads_routes`, platform migration 4119, Q41.1117, TADI Q41.1604). The functions are
// called as erp_client through `platformApi`. The file has a scratch database of its own, because
// the attack cases name fixed ids of a platform and fifty tenants race for one. The clock is the
// real one throughout: stored times are moved back as the migrator, as `back` does.
// `tenants.delete` beside a claim: packages/server-admin/test/export-delete/export-delete.test.ts.
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attackCase } from '../../server/test/advertising/attacks/cases.ts';
import { ADS_ROUTE_KINDS, type AdsRouteKind } from '../src/ads-lists.ts';
import type { PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const DENIED = '42501';
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const dbs = scratchDatabases('erp_tads_routes_');
let db: ScratchDb;
let api: PlatformApi;
let owner: postgres.Sql;
/** One connection each, shared by the cases: the server has 100 for all files that run at once. */
let client: postgres.Sql;
let client2: postgres.Sql;
let admin: postgres.Sql;
let owner2: postgres.Sql;

beforeAll(async () => {
  db = await dbs.createMigrated();
  api = platformApi('client', db.env);
  owner = db.connect('migrator');
  owner2 = db.connect('migrator');
  client = db.connect('client');
  client2 = db.connect('client');
  admin = db.connect('admin');
  await owner`insert into platform.plans (key, name) values ('ads', 'Testing')`;
  await owner`insert into platform.databases (id, region) values ('one', 'eu')`;
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await owner`delete from platform.ads_routes`;
});

/** A tenant of the scratch database. */
async function tenant(status = 'active'): Promise<string> {
  const id = newId();
  await owner`
    insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
    values (${id}, 'Routes', ${`r${id.replaceAll('-', '')}`}, ${status}, 'eu', 'one', 'ads')`;
  return id;
}

/** A route of a platform; most cases need one only. */
interface Key {
  platform: string;
  kind: AdsRouteKind;
  externalId: string;
}
const ACCOUNT: Key = { platform: 'google', kind: 'account', externalId: '1000000001' };
const PAGE: Key = { platform: 'meta', kind: 'page', externalId: '700001' };

const fromNow = (ms: number): string => new Date(Date.now() + ms).toISOString();

const put = (key: Key, tenantId: string, claimId = newId(), accountId = newId()) =>
  api.ads_route_put(
    key.platform,
    key.kind,
    key.externalId,
    tenantId,
    accountId,
    claimId,
    fromNow(0),
  );
const remove = (
  key: Key,
  tenantId: string,
  claimId: string,
  how?: { keep?: boolean; lost?: boolean },
) =>
  api.ads_route_remove(key.platform, key.kind, key.externalId, tenantId, claimId, fromNow(0), how);
const find = (key: Key) => api.ads_route_find(key.platform, key.kind, key.externalId, null);

interface RouteRow {
  tenant_id: string;
  account_id: string;
  claim_id: string;
  claimed_at: Date;
  held_since: Date;
  released_at: Date | null;
  kept_closed: boolean;
  lost: boolean;
  created_at: Date;
}

/** The row of a route; it must be there. */
async function rowOf(key: Key): Promise<RouteRow> {
  const found = await owner<RouteRow[]>`
    select tenant_id, account_id, claim_id, claimed_at, held_since, released_at, kept_closed, lost,
           created_at
      from platform.ads_routes
     where platform = ${key.platform} and kind = ${key.kind} and external_id = ${key.externalId}`;
  expect(found).toHaveLength(1);
  return found[0] as RouteRow;
}

/** Every column of a route as text, to prove that nothing changed. */
async function textOf(key: Key): Promise<string[]> {
  const rows = await owner`
    select r::text as r from platform.ads_routes r
     where platform = ${key.platform} and kind = ${key.kind} and external_id = ${key.externalId}`;
  return rows.map((r) => String(r.r));
}

/** Moves every time stored of a route back, as if the calls before had been that long ago. */
async function back(key: Key, ms: number): Promise<void> {
  await owner`
    update platform.ads_routes
       set claimed_at = claimed_at - ${ms} * interval '1 ms',
           held_since = held_since - ${ms} * interval '1 ms',
           released_at = released_at - ${ms} * interval '1 ms',
           created_at = created_at - ${ms} * interval '1 ms'
     where platform = ${key.platform} and kind = ${key.kind} and external_id = ${key.externalId}`;
}

/** Runs `call` and expects the hold of the route to have begun during it. */
async function startsAHold(key: Key, call: () => Promise<unknown>): Promise<void> {
  const before = Date.now();
  await call();
  const since = (await rowOf(key)).held_since.getTime();
  expect(since).toBeGreaterThanOrEqual(before);
  expect(since).toBeLessThanOrEqual(Date.now());
}

/** `resolved`, or how a call was refused: the constraint, the code of our own, or the SQLSTATE. */
async function outcome(call: PromiseLike<unknown>): Promise<string> {
  try {
    await call;
    return 'resolved';
  } catch (e) {
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name ?? code ?? String(e);
  }
}

describe('the table', () => {
  const plant = (over: Record<string, unknown>) => {
    const row = {
      platform: 'google',
      kind: 'account',
      external_id: '1',
      account_id: newId(),
      claim_id: newId(),
      claimed_at: fromNow(0),
      held_since: fromNow(0),
      ...over,
    };
    return owner`insert into platform.ads_routes ${owner(row)}`;
  };

  it('ADS_ROUTE_KINDS is the list the database checks; each kind and platform is accepted', async () => {
    const [check] = await owner`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'ads_routes_kind_check'`;
    const listed = [...String(check?.def).matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(listed).toEqual([...ADS_ROUTE_KINDS]);
    const id = await tenant();
    for (const platform of PLATFORMS)
      for (const kind of ADS_ROUTE_KINDS) {
        expect(await put({ platform, kind, externalId: 'act_1/2' }, id)).toBe('new');
      }
    expect(await api.ads_routes_of(id)).toHaveLength(30);
  });

  /** Constraint -> the rows it refuses. */
  const REFUSED: Record<string, Record<string, unknown>[]> = {
    ads_routes_platform_check: [{ platform: 'all' }, { platform: 'Google' }],
    ads_routes_kind_check: [{ kind: 'identity' }],
    ads_routes_external_id_length: [{ external_id: '' }, { external_id: 'x'.repeat(501) }],
    ads_routes_external_id_control: ['\u0001', '\t', '\n', '\u001f', '\u007f', '\u009f'].map(
      (c) => ({ external_id: `1${c}2` }),
    ),
    ads_routes_kept_closed_held: [{ kept_closed: true, released_at: fromNow(0) }],
    ads_routes_lost_released: [{ lost: true }],
    ads_routes_tenant_id_fkey: [{ tenant_id: newId() }],
    // Planted once before each case, below.
    ads_routes_pkey: [{ external_id: 'planted' }],
  };

  it('every constraint of the catalog has a case here', async () => {
    const found = await owner`
      select conname::text as name from pg_constraint
       where conrelid = 'platform.ads_routes'::regclass and contype <> 'n'`;
    expect(found.map((r) => String(r.name)).sort()).toEqual(Object.keys(REFUSED).sort());
  });

  it.each(Object.keys(REFUSED))('%s refuses its wrong rows', async (name) => {
    const id = await tenant();
    await plant({ tenant_id: id, external_id: 'planted' });
    for (const row of REFUSED[name] ?? []) {
      expect(await outcome(plant({ tenant_id: id, ...row })), JSON.stringify(row)).toBe(name);
    }
  });

  it('the longest id, and letters of any script, are accepted', async () => {
    const id = await tenant();
    for (const externalId of ['x'.repeat(500), 'é ü 漢字 /-_.:', '\u00a0'])
      expect(await put({ ...ACCOUNT, externalId }, id)).toBe('new');
  });

  it('the client role is refused on the table, the admin role is not', async () => {
    const id = await tenant();
    await put(ACCOUNT, id);
    const verbs = [
      'select * from platform.ads_routes',
      `insert into platform.ads_routes (platform, kind, external_id, tenant_id, account_id, claim_id,
         claimed_at, held_since)
       values ('meta', 'page', '1', '${id}', '${id}', '${id}', now(), now())`,
      `update platform.ads_routes set claim_id = '${newId()}'`,
      'delete from platform.ads_routes',
    ];
    for (const text of verbs) {
      expect(await outcome(client.unsafe(text)), `client: ${text}`).toBe(DENIED);
      expect(await outcome(admin.unsafe(text)), `admin: ${text}`).toBe('resolved');
    }
    expect(await owner`select * from platform.ads_routes`).toEqual([]);
  });
});

describe('the time a caller names', () => {
  it('is refused by each function when it is far from the real one, and moves nothing', async () => {
    const id = await tenant();
    const claim = newId();
    await put(ACCOUNT, id, claim);
    const before = await textOf(ACCOUNT);
    const key = [ACCOUNT.platform, ACCOUNT.kind, ACCOUNT.externalId] as const;
    const calls: Record<string, (now: string | null) => Promise<unknown>> = {
      ads_route_put: (now) => api.ads_route_put(...key, id, newId(), claim, now),
      ads_route_find: (now) => api.ads_route_find(...key, now),
      ads_routes_clear: (now) => api.ads_routes_clear(id, now),
      ads_route_remove: (now) => api.ads_route_remove(...key, id, claim, now),
    };
    const far = [6 * MINUTE, -6 * MINUTE, 40 * DAY, -40 * DAY].map(fromNow);
    for (const [name, call] of Object.entries(calls)) {
      for (const now of [...far, 'infinity', '-infinity']) {
        expect(await outcome(call(now)), `${name} ${now}`).toBe('ADS_CLOCK');
      }
    }
    expect(await textOf(ACCOUNT)).toEqual(before);
    for (const [name, call] of Object.entries(calls)) {
      for (const now of [null, fromNow(4 * MINUTE), fromNow(-4 * MINUTE)]) {
        expect(await outcome(call(now)), `${name} ${now}`).toBe('resolved');
      }
    }
  });
});

describe('who holds a route', () => {
  const [fifty, right, closed, learns, old, foreign] = [
    attackCase('A1-1'),
    attackCase('A1-2'),
    attackCase('A1-7'),
    attackCase('A1-8'),
    attackCase('A1-4'),
    attackCase('A1-5'),
  ];

  it(`${fifty.id} ${fifty.title}: one gets it`, async () => {
    const tenants: string[] = [];
    for (let i = 0; i < 50; i += 1) tenants.push(await tenant());
    const claims = tenants.map((tenantId) => ({
      tenantId,
      accountId: newId(),
      claimId: newId(),
      sql: db.connect('client'),
    }));
    let answers: string[];
    try {
      await Promise.all(claims.map((c) => c.sql`select 1`));
      answers = await Promise.all(
        claims.map(async (c) => {
          const [r] = await c.sql`
            select platform_api.ads_route_put('google', 'account', '1000000001', ${c.tenantId},
              ${c.accountId}, ${c.claimId}, null) as a`;
          return String(r?.a);
        }),
      );
    } finally {
      // At once, not with the file: fifty are half of what the server has for every file.
      await Promise.all(claims.map((c) => c.sql.end()));
    }
    expect(answers.filter((a) => a === 'new')).toHaveLength(1);
    expect(answers.filter((a) => a === 'taken')).toHaveLength(49);
    const winner = claims[answers.indexOf('new')];
    expect(await rowOf(ACCOUNT)).toMatchObject({
      tenant_id: winner?.tenantId,
      claim_id: winner?.claimId,
    });
    expect(await find(ACCOUNT)).toEqual({
      tenantId: winner?.tenantId,
      accountId: winner?.accountId,
    });
  });

  it('a free route is new; a second put of the holder is held, replaces account and claim id and leaves held_since', async () => {
    const id = await tenant();
    const [account, claim] = [newId(), newId()];
    await startsAHold(ACCOUNT, async () => expect(await put(ACCOUNT, id)).toBe('new'));
    const fresh = await rowOf(ACCOUNT);
    expect(fresh.claimed_at).toEqual(fresh.held_since);
    expect(fresh.created_at).toEqual(fresh.held_since);
    await back(ACCOUNT, 3 * DAY);
    const old = await rowOf(ACCOUNT);
    const before = Date.now();
    expect(await put(ACCOUNT, id, claim, account)).toBe('held');
    const row = await rowOf(ACCOUNT);
    expect(row).toEqual({
      ...old,
      account_id: account,
      claim_id: claim,
      claimed_at: row.claimed_at,
    });
    expect(row.claimed_at.getTime()).toBeGreaterThanOrEqual(before);
    expect(await api.ads_routes_of(id)).toEqual([
      {
        ...ACCOUNT,
        accountId: account,
        claimId: claim,
        claimedAt: row.claimed_at.toISOString(),
        heldSince: old.held_since.toISOString(),
        keptClosed: false,
      },
    ]);
  });

  it('the same external id of another platform or kind is another route', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const keys: Key[] = [ACCOUNT, { ...ACCOUNT, platform: 'meta' }, { ...ACCOUNT, kind: 'page' }];
    const claim = newId();
    expect(await put(ACCOUNT, a, claim)).toBe('new');
    for (const key of keys.slice(1)) expect(await put(key, b, claim)).toBe('new');
    expect(await remove(ACCOUNT, a, claim)).toBe(true);
    expect((await api.ads_routes_of(b)).map((r) => r.platform)).toEqual(['google', 'meta']);
    expect(await api.ads_routes_of(a)).toEqual([]);
  });

  it(`${right.id} ${right.title}: only 2 minutes later, and its hold begins then`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    await put(ACCOUNT, t1, claim);
    await back(ACCOUNT, 3 * DAY);
    expect(await remove(ACCOUNT, t1, claim)).toBe(true);
    let since = 0;
    for (const seconds of [0, 119]) {
      await back(ACCOUNT, (seconds - since) * SECOND);
      since = seconds;
      const before = await textOf(ACCOUNT);
      expect(await put(ACCOUNT, t2), `${seconds} s`).toBe('taken');
      expect(await textOf(ACCOUNT)).toEqual(before);
    }
    await back(ACCOUNT, 2 * SECOND);
    const released = (await rowOf(ACCOUNT)).released_at as Date;
    await startsAHold(ACCOUNT, async () => expect(await put(ACCOUNT, t2)).toBe('new'));
    const row = await rowOf(ACCOUNT);
    expect(row).toMatchObject({ tenant_id: t2, released_at: null });
    expect(row.held_since.getTime()).toBeGreaterThan(released.getTime());
    expect(row.created_at).toEqual(row.held_since);
  });

  it(`${old.id} ${old.title}: the route stays`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const [k1, k2] = [newId(), newId()];
    await put(ACCOUNT, t1, k1);
    await put(ACCOUNT, t1, k2);
    const before = await textOf(ACCOUNT);
    for (const how of [{}, { lost: true }, { keep: true }]) {
      expect(await remove(ACCOUNT, t1, k1, how)).toBe(false);
    }
    expect(await textOf(ACCOUNT)).toEqual(before);
    expect(await rowOf(ACCOUNT)).toMatchObject({ released_at: null, claim_id: k2 });
    expect(await put(ACCOUNT, t2)).toBe('taken');
    expect(await remove(ACCOUNT, t1, k2)).toBe(true);
    // Released, it cannot be released, marked or lost a second time.
    const gone = await textOf(ACCOUNT);
    for (const how of [{}, { lost: true }, { keep: true }]) {
      expect(await remove(ACCOUNT, t1, k2, how)).toBe(false);
    }
    expect(await textOf(ACCOUNT)).toEqual(gone);
  });

  it(`${foreign.id} ${foreign.title}: false, and nothing changes`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    await put(ACCOUNT, t1, claim);
    const before = await textOf(ACCOUNT);
    for (const how of [{ keep: false }, { keep: true }, { lost: true }]) {
      expect(await remove(ACCOUNT, t2, claim, how)).toBe(false);
    }
    expect(await textOf(ACCOUNT)).toEqual(before);
  });

  it(`${closed.id} ${closed.title}: refused, and the route stays free`, async () => {
    const free: Key = { ...ACCOUNT, externalId: '3000000009' };
    for (const id of [await tenant('closed'), newId(), null as never]) {
      expect(await outcome(put(free, id))).toBe('TENANT_NOT_FOUND');
    }
    expect(await textOf(free)).toEqual([]);
    expect(await put(free, await tenant())).toBe('new');
  });

  it(`${learns.id} ${learns.title}: one word`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const accountId = newId();
    await put(ACCOUNT, t1, newId(), accountId);
    await back(ACCOUNT, 3 * DAY);
    const day = (await rowOf(ACCOUNT)).held_since.toISOString().slice(0, 10);
    const refused = await client`
      select * from platform_api.ads_route_put('google', 'account', '1000000001', ${t2},
        ${newId()}, ${newId()}, null)`;
    expect(refused.map((r) => ({ ...r }))).toEqual([{ ads_route_put: 'taken' }]);
    expect(await api.ads_routes_of(t2)).toEqual([]);
    // What an input that a check refuses says about the holder: nothing.
    const wrong = await client`
      select platform_api.ads_route_put('google', 'account', '1000000001', ${t2}, null, null, null)`
      .then(() => '')
      .catch((e: unknown) => JSON.stringify({ ...(e as object), message: String(e) }));
    expect(wrong).toContain('23502');
    for (const secret of [t1, accountId, day]) expect(wrong).not.toContain(secret);
    expect((await rowOf(ACCOUNT)).tenant_id).toBe(t1);
  });

  it('a released route is not found and not listed; a function touches only its route', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const claim = newId();
    const others: Key[] = [PAGE, { ...ACCOUNT, externalId: '2' }];
    await put(ACCOUNT, a, claim);
    await put(PAGE, a, claim);
    await put(others[1] as Key, b, claim);
    const before = [await textOf(PAGE), await textOf(others[1] as Key)];
    expect(await remove(ACCOUNT, a, claim)).toBe(true);
    expect(await find(ACCOUNT)).toBeNull();
    expect((await api.ads_routes_of(a)).map((r) => r.kind)).toEqual(['page']);
    expect(await find({ ...ACCOUNT, externalId: 'nobody' })).toBeNull();
    expect([await textOf(PAGE), await textOf(others[1] as Key)]).toEqual(before);
  });
});

describe('since when', () => {
  const before = attackCase('A1-6');
  const lost = attackCase('A1-21');
  const clocks = attackCase('A1-22');

  it(`${before.id} ${before.title}: each new holder begins with its own put`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const [k1, k2, k3] = [newId(), newId(), newId()];
    await put(PAGE, t1, k1);
    await back(PAGE, 3 * DAY);
    const three = (await rowOf(PAGE)).held_since;
    expect(await put(PAGE, t1, k2)).toBe('held');
    expect((await rowOf(PAGE)).held_since).toEqual(three);
    await remove(PAGE, t1, k2);
    await back(PAGE, 10 * MINUTE);
    await startsAHold(PAGE, async () => expect(await put(PAGE, t2, k3)).toBe('new'));
    await remove(PAGE, t2, k3);
    await back(PAGE, 5 * MINUTE);
    const released = (await rowOf(PAGE)).released_at as Date;
    await startsAHold(PAGE, async () => expect(await put(PAGE, t1)).toBe('new'));
    const row = await rowOf(PAGE);
    expect(row.tenant_id).toBe(t1);
    expect(row.held_since.getTime()).toBeGreaterThan(released.getTime());
  });

  it.each([1, 86_400])(
    'released and put again by the same tenant after %i s: new without `lost` keeps held_since, after `lost` it starts anew each time',
    async (seconds) => {
      const [t1, t2] = [await tenant(), await tenant()];
      let claim = newId();
      await put(PAGE, t1, claim);
      await back(PAGE, 3 * DAY);
      await remove(PAGE, t1, claim);
      // Another tenant waits its 2 minutes in both.
      expect(await put(PAGE, t2)).toBe('taken');
      await back(PAGE, seconds * SECOND);
      const held = (await rowOf(PAGE)).held_since;
      claim = newId();
      expect(await put(PAGE, t1, claim)).toBe('new');
      expect(await rowOf(PAGE)).toMatchObject({ held_since: held, released_at: null });
      for (let round = 0; round < 2; round += 1) {
        expect(await remove(PAGE, t1, claim, { lost: true })).toBe(true);
        expect(await rowOf(PAGE)).toMatchObject({ lost: true, held_since: held });
        expect(await find(PAGE)).toBeNull();
        expect(await put(PAGE, t2)).toBe('taken');
        await back(PAGE, seconds * SECOND);
        claim = newId();
        await startsAHold(PAGE, async () => expect(await put(PAGE, t1, claim)).toBe('new'));
        expect(await rowOf(PAGE)).toMatchObject({ lost: false, released_at: null });
        await back(PAGE, MINUTE);
        held.setTime((await rowOf(PAGE)).held_since.getTime());
      }
    },
  );

  it(`${lost.id} ${lost.title}: the leads from between stay closed`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const [k1, k2] = [newId(), newId()];
    await put(PAGE, t1, k1);
    await back(PAGE, 3 * DAY);
    await remove(PAGE, t1, k1);
    await put(PAGE, t1, k2);
    expect((await rowOf(PAGE)).held_since.getTime()).toBeLessThan(Date.now() - 2 * DAY);
    await remove(PAGE, t1, k2, { lost: true });
    await back(PAGE, 119 * SECOND);
    expect(await put(PAGE, t2)).toBe('taken');
    await back(PAGE, 60 * MINUTE - 119 * SECOND);
    const lead = Date.now() - 30 * MINUTE;
    await startsAHold(PAGE, async () => expect(await put(PAGE, t1)).toBe('new'));
    const row = await rowOf(PAGE);
    expect(row).toMatchObject({ tenant_id: t1, lost: false, released_at: null });
    expect(row.held_since.getTime()).toBeGreaterThan(lead);
    expect(await put(PAGE, t1)).toBe('held');
    expect((await rowOf(PAGE)).held_since).toEqual(row.held_since);
    expect((await api.ads_routes_of(t1))[0]?.heldSince).toBe(row.held_since.toISOString());
  });

  it('a lost route goes to another tenant after its 2 minutes, with a hold of its own', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    await put(PAGE, t1, claim);
    await remove(PAGE, t1, claim, { lost: true });
    await back(PAGE, 121 * SECOND);
    await startsAHold(PAGE, async () => expect(await put(PAGE, t2)).toBe('new'));
    expect(await rowOf(PAGE)).toMatchObject({ tenant_id: t2, lost: false });
  });

  it('the times stored are the database’s own, however far a caller’s clock is off', async () => {
    const [id, other] = [await tenant(), await tenant()];
    const claim = newId();
    const key = [PAGE.platform, PAGE.kind, PAGE.externalId] as const;
    for (const off of [4 * MINUTE, -4 * MINUTE]) {
      await owner`delete from platform.ads_routes`;
      const claims = () => api.ads_route_put(...key, id, newId(), claim, fromNow(off));
      await startsAHold(PAGE, async () => expect(await claims()).toBe('new'));
      const before = Date.now();
      await api.ads_route_remove(...key, id, claim, fromNow(-off), { lost: true });
      const released = (await rowOf(PAGE)).released_at?.getTime();
      expect(released).toBeGreaterThanOrEqual(before);
      expect(released).toBeLessThanOrEqual(Date.now());
      await startsAHold(PAGE, async () => expect(await claims()).toBe('new'));
    }
    // A clock that steps back all the same: no release before its claim, no hold before the release.
    const ahead = fromNow(MINUTE);
    await owner`update platform.ads_routes set claimed_at = ${ahead}, held_since = ${ahead}`;
    await remove(PAGE, id, claim, { lost: true });
    expect((await rowOf(PAGE)).released_at?.toISOString()).toBe(ahead);
    expect(await put(PAGE, other)).toBe('taken');
    expect(await put(PAGE, id)).toBe('new');
    expect((await rowOf(PAGE)).held_since.toISOString()).toBe(ahead);
  });

  it(`${clocks.id} ${clocks.title}: the 2 minutes are real ones`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    const key = [PAGE.platform, PAGE.kind, PAGE.externalId] as const;
    const off = [-4 * MINUTE, 0, 4 * MINUTE];
    for (const releases of off)
      for (const claims of off) {
        const which = `release ${releases}, claim ${claims}`;
        const claimed = () => api.ads_route_put(...key, t2, newId(), newId(), fromNow(claims));
        await owner`delete from platform.ads_routes`;
        await put(PAGE, t1, claim);
        await back(PAGE, 3 * DAY);
        await api.ads_route_remove(...key, t1, claim, fromNow(releases));
        expect(await claimed(), which).toBe('taken');
        await back(PAGE, 119 * SECOND);
        expect(await claimed(), which).toBe('taken');
        await back(PAGE, 2 * SECOND);
        await startsAHold(PAGE, async () => expect(await claimed(), which).toBe('new'));
      }
  });

  it('with the row of the test clock the times are the caller’s', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    const key = [PAGE.platform, PAGE.kind, PAGE.externalId] as const;
    const T0 = Date.UTC(2031, 0, 1);
    const at = (seconds: number) => new Date(T0 + seconds * SECOND).toISOString();
    await owner`insert into platform.ads_test_clock values (true)`;
    try {
      const claims = (seconds: number) =>
        api.ads_route_put(...key, t2, newId(), newId(), at(seconds));
      await api.ads_route_put(...key, t1, newId(), claim, at(0));
      expect((await rowOf(PAGE)).held_since.toISOString()).toBe(at(0));
      expect(await api.ads_route_remove(...key, t1, claim, at(60))).toBe(true);
      expect((await rowOf(PAGE)).released_at?.toISOString()).toBe(at(60));
      expect(await claims(179)).toBe('taken');
      expect(await claims(180)).toBe('new');
      expect((await rowOf(PAGE)).held_since.toISOString()).toBe(at(180));
    } finally {
      await owner`delete from platform.ads_test_clock`;
    }
  });
});

describe('kept after closing', () => {
  it('is set only with the present claim id; others get taken, it is found and listed, and a put of the holder clears it', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claim = newId();
    await put(ACCOUNT, t1, claim);
    expect(await remove(ACCOUNT, t1, newId(), { keep: true })).toBe(false);
    expect((await rowOf(ACCOUNT)).kept_closed).toBe(false);
    expect(await remove(ACCOUNT, t1, claim, { keep: true })).toBe(true);
    expect(await remove(ACCOUNT, t1, claim, { keep: true })).toBe(true);
    await back(ACCOUNT, 200 * DAY);
    const kept = await rowOf(ACCOUNT);
    expect(kept).toMatchObject({ kept_closed: true, released_at: null, claim_id: claim });
    expect(await put(ACCOUNT, t2)).toBe('taken');
    expect(await api.ads_routes_clear(t1, null)).toBe(0);
    expect((await find(ACCOUNT))?.tenantId).toBe(t1);
    expect((await api.ads_routes_of(t1)).map((r) => r.keptClosed)).toEqual([true]);
    expect(await put(ACCOUNT, t1, claim)).toBe('held');
    const again = await rowOf(ACCOUNT);
    expect(again).toMatchObject({ kept_closed: false, held_since: kept.held_since });
  });

  it('a release clears the mark', async () => {
    const id = await tenant();
    const claim = newId();
    for (const lost of [false, true]) {
      await put(ACCOUNT, id, claim);
      await remove(ACCOUNT, id, claim, { keep: true });
      expect(await remove(ACCOUNT, id, claim, { lost })).toBe(true);
      expect(await rowOf(ACCOUNT)).toMatchObject({ kept_closed: false, lost });
    }
  });

  it('keep and lost together, or a null, are refused', async () => {
    const id = await tenant();
    const claim = newId();
    await put(ACCOUNT, id, claim);
    const before = await textOf(ACCOUNT);
    expect(await outcome(remove(ACCOUNT, id, claim, { keep: true, lost: true }))).toBe(
      'INVALID_RELEASE',
    );
    for (const flags of ['null, false', 'false, null', 'null, true']) {
      const call = client.unsafe(
        `select platform_api.ads_route_remove('google', 'account', '1000000001', $1, $2, null, ${flags})`,
        [id, claim],
      );
      await expect(call, flags).rejects.toThrow('INVALID_RELEASE');
    }
    expect(await textOf(ACCOUNT)).toEqual(before);
  });
});

describe('the clearing', () => {
  it('deletes the tenant’s rows released 101 days ago, not 99, nor a held one or another tenant’s', async () => {
    const [a, b] = [await tenant(), await tenant()];
    const claim = newId();
    const key = (externalId: string): Key => ({ ...PAGE, externalId });
    const days: Record<string, [string, number]> = {
      old: [a, 101],
      young: [a, 99],
      foreign: [b, 101],
    };
    for (const [name, [id, n]] of Object.entries(days)) {
      await put(key(name), id, claim);
      await remove(key(name), id, claim);
      await back(key(name), n * DAY);
    }
    await put(key('held'), a, claim);
    await back(key('held'), 101 * DAY);
    expect(await api.ads_routes_clear(a, fromNow(0))).toBe(1);
    const left = await owner`select external_id from platform.ads_routes order by 1`;
    expect(left.map((r) => r.external_id)).toEqual(['foreign', 'held', 'young']);
    // Who takes a cleared route, the same tenant too, starts anew.
    await startsAHold(key('old'), async () => expect(await put(key('old'), a)).toBe('new'));
  });

  it('takes at most 1,000 a call, the longest released first', async () => {
    const id = await tenant();
    await owner`
      insert into platform.ads_routes
        (platform, kind, external_id, tenant_id, account_id, claim_id, claimed_at, held_since, released_at)
      select 'meta', 'form', n::text, ${id}, ${id}, ${id}, now() - interval '300 days',
             now() - interval '300 days', now() - interval '200 days' + n * interval '1 minute'
        from generate_series(1, 1001) n`;
    expect(await api.ads_routes_clear(id, null)).toBe(1000);
    const left = await owner`select external_id from platform.ads_routes`;
    expect(left.map((r) => r.external_id)).toEqual(['1001']);
    expect(await api.ads_routes_clear(id, null)).toBe(1);
    expect(await api.ads_routes_clear(id, null)).toBe(0);
  });
});

describe('at the same moment', () => {
  const race = attackCase('A1-3');
  const gone = attackCase('A1-23');

  it(`${race.id} ${race.title}: one holder each round, never before the release`, async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const claimBy = async (sql: postgres.Sql, id: string, claim: string) => {
      const [r] = await sql`
        select platform_api.ads_route_put('google', 'account', '1000000001', ${id}, ${id}, ${claim},
          null) as a`;
      return String(r?.a);
    };
    const holders = new Set<string>();
    for (let round = 0; round < 200; round += 1) {
      const seconds = [0, 119, 121, 300][round % 4] as number;
      const held = newId();
      await owner`delete from platform.ads_routes`;
      await put(ACCOUNT, t1, held);
      // Before the release: T2 asks while T1 gives the route back.
      if (round % 8 === 0) {
        const [asked] = await Promise.all([
          claimBy(client2, t2, newId()),
          remove(ACCOUNT, t1, held),
        ]);
        expect(asked).toBe('taken');
      } else {
        await remove(ACCOUNT, t1, held);
      }
      await back(ACCOUNT, seconds * SECOND);
      const released = (await rowOf(ACCOUNT)).released_at as Date;
      // Each is sent first in half of the rounds of each wait.
      const calls = [() => claimBy(client, t1, newId()), () => claimBy(client2, t2, newId())];
      const turned = round % 8 >= 4;
      const sent = (turned ? calls.reverse() : calls).map((call) => call());
      const answers = await Promise.all(turned ? sent.reverse() : sent);
      expect([...answers].sort(), `round ${round}`).toEqual(['new', 'taken']);
      const row = await rowOf(ACCOUNT);
      expect(row.tenant_id).toBe(answers[0] === 'new' ? t1 : t2);
      expect(row.released_at).toBeNull();
      if (seconds < 120) expect(row.tenant_id).toBe(t1);
      if (row.tenant_id === t2) {
        expect(row.held_since.getTime()).toBeGreaterThanOrEqual(released.getTime());
      }
      holders.add(row.tenant_id);
    }
    expect(holders).toEqual(new Set([t1, t2]));
  });

  describe('on two connections, the first not yet committed', () => {
    type Call = [text: string, params: string[]];
    const puts = (id: string, claim = newId()): Call => [
      `select platform_api.ads_route_put('google', 'account', '1000000001', $1, $1, $2, null) as a`,
      [id, claim],
    ];
    const removes = (id: string, claim: string, flags = 'false, false'): Call => [
      `select platform_api.ads_route_remove('google', 'account', '1000000001', $1, $2, null, ${flags}) as a`,
      [id, claim],
    ];
    const clears = (id: string): Call => [
      `select platform_api.ads_routes_clear($1, null) as a where $2 <> ''`,
      [id, '-'],
    ];
    /** What `tenants.delete` does to the routes, in its order. */
    const deletes = async (sql: postgres.Sql, id: string) => {
      await sql`select 1 from platform.tenants where id = ${id} for update`;
      await sql`delete from platform.ads_routes where tenant_id = ${id}`;
      await sql`delete from platform.tenants where id = ${id}`;
    };

    /** When the first call of the last `together` was committed. */
    let ended = 0;

    /** Runs `first` in an open transaction, `second` until it waits for it, then commits. */
    async function together(
      first: Call | ((sql: postgres.Sql) => Promise<void>),
      second: Call,
    ): Promise<[unknown, unknown]> {
      const [backend] = await client`select pg_backend_pid() as pid`;
      await owner2`begin`;
      let a: unknown;
      let waiting: Promise<unknown> | undefined;
      try {
        a =
          typeof first === 'function' ? await first(owner2) : (await owner2.unsafe(...first))[0]?.a;
        waiting = client.unsafe(...second).then(
          (rows) => rows[0]?.a as unknown,
          (e: Error) => e.message,
        );
        const waits = async () =>
          (await owner`select cardinality(pg_blocking_pids(${backend?.pid})) as n`)[0]?.n === 1;
        await expect.poll(waits, { interval: 10 }).toBe(true);
      } finally {
        ended = Date.now();
        await owner2`commit`;
      }
      return [a, await waiting];
    }

    /** T1 holds the route under the claim id, since 3 days; T2 is there. */
    async function holding(): Promise<[string, string, string]> {
      const [t1, t2, claim] = [await tenant(), await tenant(), newId()];
      await put(ACCOUNT, t1, claim);
      await back(ACCOUNT, 3 * DAY);
      return [t1, t2, claim];
    }

    it('a put waits for another tenant’s put of a free route, and is taken', async () => {
      const [t1, t2] = [await tenant(), await tenant()];
      expect(await together(puts(t1), puts(t2))).toEqual(['new', 'taken']);
      expect((await rowOf(ACCOUNT)).tenant_id).toBe(t1);
    });

    it('a put that waits for the holder’s release is taken; the holder’s own keeps held_since, or begins after a loss', async () => {
      const [t1, t2, claim] = await holding();
      const { held_since } = await rowOf(ACCOUNT);
      expect(await together(removes(t1, claim), puts(t2))).toEqual([true, 'taken']);
      expect(await put(ACCOUNT, t1, claim)).toBe('new');
      expect(await together(removes(t1, claim), puts(t1, claim))).toEqual([true, 'new']);
      expect((await rowOf(ACCOUNT)).held_since).toEqual(held_since);
      expect(await together(removes(t1, claim, 'false, true'), puts(t1))).toEqual([true, 'new']);
      const { held_since: anew } = await rowOf(ACCOUNT);
      expect(anew.getTime()).toBeGreaterThan(held_since.getTime() + 2 * DAY);
    });

    it('a release or a mark that waits for a second put of the tenant does nothing', async () => {
      const [t1, , claim] = await holding();
      for (const flags of ['false, false', 'false, true', 'true, false']) {
        const next = newId();
        await owner`update platform.ads_routes set claim_id = ${claim}`;
        expect(await together(puts(t1, next), removes(t1, claim, flags))).toEqual(['held', false]);
        expect(await rowOf(ACCOUNT)).toMatchObject({
          claim_id: next,
          released_at: null,
          kept_closed: false,
        });
      }
    });

    it('of two releases one does it; a release that waits for a mark clears it, a mark that waits for a release does nothing', async () => {
      const [t1, , claim] = await holding();
      const [release, keep] = [removes(t1, claim), removes(t1, claim, 'true, false')];
      expect(await together(release, release)).toEqual([true, false]);
      await put(ACCOUNT, t1, claim);
      expect(await together(keep, release)).toEqual([true, true]);
      expect((await rowOf(ACCOUNT)).kept_closed).toBe(false);
      await put(ACCOUNT, t1, claim);
      expect(await together(release, keep)).toEqual([true, false]);
      expect(await rowOf(ACCOUNT)).toMatchObject({ kept_closed: false });
    });

    it('a put that waits for a clearing starts a new hold; a clearing passes a row by that a put or a clearing has', async () => {
      const [t1, t2, claim] = await holding();
      const releasedLongAgo = async () => {
        await owner`
          update platform.ads_routes set released_at = now() - interval '101 days', claim_id = ${claim}`;
      };
      await releasedLongAgo();
      expect(await together(clears(t1), puts(t1))).toEqual([1, 'new']);
      expect((await rowOf(ACCOUNT)).held_since.getTime()).toBeGreaterThan(Date.now() - MINUTE);
      await releasedLongAgo();
      expect(await together(clears(t1), puts(t2))).toEqual([1, 'new']);

      await owner`update platform.ads_routes set tenant_id = ${t1}`;
      for (const other of [puts(t1), clears(t1)]) {
        await releasedLongAgo();
        await owner2`begin`;
        await owner2.unsafe(...other);
        expect(await api.ads_routes_clear(t1, null)).toBe(0);
        await owner2`rollback`;
      }
      expect(await textOf(ACCOUNT)).toHaveLength(1);
    });

    it('beside the deletion of its tenant a put finds no tenant', async () => {
      const [t1] = await holding();
      const [, answer] = await together((sql) => deletes(sql, t1), puts(t1));
      expect(answer).toBe('TENANT_NOT_FOUND');
      expect(await textOf(ACCOUNT)).toEqual([]);
    });

    it(`${gone.id} ${gone.title}: its hold begins when that ended`, async () => {
      const [t1, t2] = await holding();
      const [, answer] = await together((sql) => deletes(sql, t1), puts(t2));
      expect(answer).toBe('new');
      const row = await rowOf(ACCOUNT);
      expect(row.tenant_id).toBe(t2);
      // Not from when it was asked: until the deletion ended the route was the other tenant's.
      expect(row.held_since.getTime()).toBeGreaterThanOrEqual(ended);
    });

    it('a put whose tenant is closed at the same moment is refused', async () => {
      const [t1] = await holding();
      const closes = async (sql: postgres.Sql) => {
        await sql`update platform.tenants set status = 'closed' where id = ${t1}`;
      };
      expect((await together(closes, puts(t1)))[1]).toBe('TENANT_NOT_FOUND');
    });
  });
});
