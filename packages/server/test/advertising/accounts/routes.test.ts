// @vitest-environment node
// One account, one tenant (Q41.1121 to Q41.1123): routes and rows stand in two databases, and whatever
// ends in between, no open account is without its route and no other tenant can take it. The functions
// of the database refuse a time of their own, so `now` is the real one and stored times are moved back.
// A process that dies between the claim and the commit is a seam that never answers: nothing after it
// runs, not even the clean-up.

import type { AdsPlatform } from '@erp/ads';
import { platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountStatus } from '../../../src/advertising/accounts/life.ts';
import { registerManagedAccount } from '../../../src/advertising/accounts/managed.ts';
import {
  AccountInUse,
  type NamedAs,
  releaseRoutes,
  routeClaims,
  routeSeam,
  routeText,
  tidyRoutes,
  withRoute,
} from '../../../src/advertising/accounts/routes.ts';
import { readAccounts } from '../../../src/advertising/accounts/rows.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { attackCase } from '../attacks/cases.ts';
import {
  type AccountOptions,
  claim,
  DAY,
  externalId,
  gate,
  inTx,
  MINUTE,
  NOBODY,
  now,
  purgeAll,
  putAccount,
  type RouteKey,
  routeOf,
  routesBack,
  SECOND,
  tenant,
} from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What was logged: only of a clean-up that failed. */
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((line) => {
    logged.push(String(line));
  });
});
afterEach(() => {
  routeSeam.at = null;
  vi.restoreAllMocks();
});
afterAll(purgeAll);

const account = (id: string, platform: AdsPlatform = 'google'): RouteKey => ({
  platform,
  kind: 'account',
  externalId: id,
});
const page = (id: string, platform: AdsPlatform = 'meta'): RouteKey => ({
  platform,
  kind: 'page',
  externalId: id,
});

/** Connects an account the way TADSS11b will: the claim, then the row in a commit under the lock. */
const connect = (db: TenantDb, over: AccountOptions & { externalId: string }) => {
  const { platform = 'google', id: accountId = newId() } = over;
  const route = { platform, kind: 'account', externalId: over.externalId, accountId } as const;
  return withRoute(db, route, () => putAccount(db, { ...over, id: accountId, routes: false }));
};
/** Gives an account an identity the way TADSS11c will. */
const usePage = (
  db: TenantDb,
  { accountId, id, platform = 'meta' }: { accountId: string; id: string; platform?: AdsPlatform },
  namedAs?: NamedAs,
) =>
  withRoute(db, { platform, kind: 'page', externalId: id, accountId, namedAs }, () =>
    inTx(db, async (tx) => {
      await lockSettings(tx);
      await tx.query(
        `update tenant.ads_accounts set identity_id = $3
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, accountId, id],
      );
    }),
  );
const register = (db: TenantDb, id: string, accountId = newId()) =>
  registerManagedAccount(db, NOBODY, {
    accountId,
    platform: 'google',
    externalId: id,
    name: '',
    currency: 'USD',
    timeZone: 'UTC',
    status: 'active',
  });
const setStatus = (db: TenantDb, accountId: string, to: 'closed' | 'lost_access') =>
  inTx(db, async (tx) => {
    await lockSettings(tx);
    await setAccountStatus(tx, { accountId, to, by: 'tenant', now: now() });
  });
/** Closes an account; `between` runs after the closing commit and before the release. */
async function close(
  db: TenantDb,
  accountId: string,
  { between, namedAs }: { between?: () => Promise<unknown>; namedAs?: NamedAs } = {},
): Promise<void> {
  const claims = await routeClaims(db, accountId);
  await setStatus(db, accountId, 'closed');
  await between?.();
  await releaseRoutes(db, { accountId, claims, now: now(), namedAs });
}
const tidy = (db: TenantDb, namedAs?: NamedAs) => tidyRoutes(db, { now: now(), namedAs });
/** The same handle, with something done before each read of the tenant's rows. */
const beforeRead = (db: TenantDb, first: () => Promise<unknown>): TenantDb => ({
  tenantId: db.tenantId,
  read: async (fn) => {
    await first();
    return db.read(fn);
  },
});
const released = async (key: RouteKey) => (await routeOf(key))?.released;
const holder = async (key: RouteKey) => {
  const { tenantId, accountId, released: gone } = (await routeOf(key)) ?? {};
  return gone === false ? [tenantId, accountId] : null;
};
const boom = async (): Promise<never> => {
  throw new Error('boom');
};
const claimFails = (db: TenantDb, id: string) =>
  expect(withRoute(db, { ...google, externalId: id, accountId: newId() }, boom)).rejects.toThrow(
    'boom',
  );
const google = { platform: 'google', kind: 'account' } as const;

describe('withRoute', () => {
  it('two tenants at once, 50 rounds: one holder and one row each time', async () => {
    const dbs = [await tenant(), await tenant()] as const;
    const won = [0, 0];
    for (let round = 0; round < 50; round += 1) {
      const id = externalId();
      const ends = await Promise.allSettled(dbs.map((db) => connect(db, { externalId: id })));
      const at = ends.findIndex((end) => end.status === 'fulfilled');
      const lost = ends[1 - at] as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(AccountInUse);
      const row = (ends[at] as PromiseFulfilledResult<{ id: string }>).value;
      const held = await platformApi().ads_route_find('google', 'account', id, null);
      expect(held).toEqual({ tenantId: dbs[at]?.tenantId, accountId: row.id });
      won[at] = (won[at] as number) + 1;
    }
    for (const [at, db] of dbs.entries())
      expect(await readAccounts(db)).toHaveLength(won[at] as number);
  });

  it('a commit that fails: given back, and free for another tenant after 2 minutes', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const id = externalId();
    await claimFails(t1, id);
    expect(await released(account(id))).toBe(true);
    await expect(connect(t2, { externalId: id })).rejects.toThrow(AccountInUse);
    await routesBack(t1, 119 * SECOND);
    await expect(connect(t2, { externalId: id })).rejects.toThrow(AccountInUse);
    await routesBack(t1, 2 * SECOND);
    const row = await connect(t2, { externalId: id });
    expect(await holder(account(id))).toEqual([t2.tenantId, row.id]);
  });

  it('a commit that fails, the route ours before: it stays, with the account of the row', async () => {
    const db = await tenant();
    const own = await putAccount(db);
    await claimFails(db, own.externalId);
    expect(await holder(account(own.externalId))).toEqual([db.tenantId, own.id]);
    // Left behind by a crash: there is no row, and it stays for the daily check.
    const id = externalId();
    await claim(db, account(id));
    await claimFails(db, id);
    expect(await released(account(id))).toBe(false);
    // A closed managed account gets its mark back.
    const managed = await register(db, externalId());
    const key = account(managed.externalId as string);
    await close(db, managed.id);
    await claimFails(db, key.externalId);
    expect(await routeOf(key)).toMatchObject({
      accountId: managed.id,
      released: false,
      kept: true,
    });
  });

  it('a second click of the tenant has replaced the claim: nothing is given back', async () => {
    const db = await tenant();
    const id = externalId();
    const second = newId();
    routeSeam.at = (point) => (point === 'reading' ? claim(db, account(id), second) : null);
    await claimFails(db, id);
    expect(await holder(account(id))).toEqual([db.tenantId, second]);
  });

  it('A1-11: a stop between the claim and the commit', async () => {
    attackCase('A1-11');
    const [t1, t2] = [await tenant(), await tenant()];
    const stopped = async (id: string) => {
      const reached = gate();
      routeSeam.at = () => {
        reached.open();
        return new Promise(() => {});
      };
      void register(t1, id);
      await reached.wait;
      routeSeam.at = null;
    };
    const [first, second] = [externalId(), externalId()];
    await stopped(first);
    await expect(register(t2, first)).rejects.toThrow(AccountInUse);
    const row = await register(t1, first);
    expect((await readAccounts(t1)).map((a) => a.id)).toEqual([row.id]);
    expect(await holder(account(first))).toEqual([t1.tenantId, row.id]);

    await stopped(second);
    await routesBack(t1, 59 * MINUTE);
    await tidy(t1);
    expect(await released(account(second))).toBe(false);
    await routesBack(t1, 2 * MINUTE);
    expect(await tidy(t1)).toEqual({ lost: [] });
    expect(await released(account(second))).toBe(true);
    await expect(register(t2, second)).rejects.toThrow(AccountInUse);
    await routesBack(t1, 121 * SECOND);
    expect((await register(t2, second)).externalId).toBe(second);
    expect(await holder(account(first))).toEqual([t1.tenantId, row.id]);
  });

  it.each(['readable', 'not readable'])(
    'A1-12: the answer of the commit is lost, the rows are %s',
    async (rows) => {
      attackCase('A1-12');
      const [t1, t2] = [await tenant(), await tenant()];
      const id = externalId();
      routeSeam.at = (point) => {
        if (point === 'committed') throw new Error('the answer was lost');
        if (point === 'reading' && rows !== 'readable') throw new Error('no connection');
      };
      await expect(register(t1, id)).rejects.toThrow('the answer was lost');
      routeSeam.at = null;
      const [row] = await readAccounts(t1);
      expect(row?.externalId).toBe(id);
      expect(await holder(account(id))).toEqual([t1.tenantId, row?.id]);
      await expect(register(t2, id)).rejects.toThrow(AccountInUse);
      expect(logged).toHaveLength(rows === 'readable' ? 0 : 1);
    },
  );

  it('the look after the commit fails: the answer is that of the commit', async () => {
    const db = await tenant();
    const id = externalId();
    routeSeam.at = (point) => (point === 'looking' ? boom() : null);
    const row = await connect(db, { externalId: id });
    expect(logged).toHaveLength(1);
    expect(await holder(account(id))).toEqual([db.tenantId, row.id]);
  });

  it('the rows cannot be read and there is none: the route stays all the same', async () => {
    const db = await tenant();
    const id = externalId();
    routeSeam.at = (point) => (point === 'reading' ? boom() : null);
    await claimFails(db, id);
    expect(await released(account(id))).toBe(false);
  });

  it('A1-25: an error while the commit is still under way', async () => {
    attackCase('A1-25');
    const [t1, t2] = [await tenant(), await tenant()];
    const id = externalId();
    const accountId = newId();
    const [locked, reading, end] = [gate(), gate(), gate()];
    const underWay = inTx(t1, async (tx) => {
      await lockSettings(tx);
      locked.open();
      await end.wait;
      await tx.query(
        `insert into tenant.ads_accounts (tenant_id, id, origin, platform, external_id, currency,
                                          time_zone, status)
         values ($1::uuid, $2::uuid, 'managed', 'google', $3, 'USD', 'UTC', 'active')`,
        [tx.tenantId, accountId, id],
      );
    });
    await locked.wait;
    routeSeam.at = (point) => (point === 'reading' ? reading.open() : null);
    const work = withRoute(t1, { ...google, externalId: id, accountId }, boom).catch(String);
    await reading.wait;
    // Time enough for a read that would not wait.
    await new Promise((resolve) => setTimeout(resolve, 100));
    end.open();
    await underWay;
    expect(await work).toBe('Error: boom');
    expect(await holder(account(id))).toEqual([t1.tenantId, accountId]);
    await routesBack(t1, 121 * SECOND);
    await expect(register(t2, id)).rejects.toThrow(AccountInUse);
  });

  it('refuses an id with a space or a control character, and no account id', async () => {
    const db = await tenant();
    const never = vi.fn();
    const to = { platform: 'meta', kind: 'page', accountId: newId(), namedAs: undefined } as const;
    for (const id of [' 7', '7 7', '7\n', '7\u00a0', '\u0661']) {
      await expect(withRoute(db, { ...to, externalId: id }, never)).rejects.toThrow('validation');
    }
    const work = withRoute(db, { ...to, externalId: '7', accountId: 'x' }, never);
    await expect(work).rejects.toThrow('validation');
    expect(never).not.toHaveBeenCalled();
    expect(await platformApi().ads_routes_of(db.tenantId)).toEqual([]);
  });
});

describe('releaseRoutes', () => {
  it('a connected account: both routes go, and another tenant gets them after 2 minutes', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const [id, identity] = [externalId(), externalId()];
    const a = await connect(t1, { platform: 'meta', externalId: id });
    await usePage(t1, { accountId: a.id, id: identity });
    await close(t1, a.id);
    expect(await released(account(id, 'meta'))).toBe(true);
    expect(await released(page(identity))).toBe(true);
    await routesBack(t1, 121 * SECOND);
    const b = await connect(t2, { platform: 'meta', externalId: id });
    await usePage(t2, { accountId: b.id, id: identity });
    expect(await holder(page(identity))).toEqual([t2.tenantId, b.id]);
  });

  it('A1-13: a reconnect, and a second account that takes the Page, before the release', async () => {
    attackCase('A1-13');
    const [t1, t2] = [await tenant(), await tenant()];
    const [id, identity] = [externalId(), externalId()];
    const a5 = await connect(t1, { platform: 'meta', externalId: id });
    await usePage(t1, { accountId: a5.id, id: identity });
    const second = await connect(t1, { platform: 'meta', externalId: externalId() });
    const keys = [account(id, 'meta'), page(identity)];
    let claimed: unknown[] = [];
    let again = '';
    await close(t1, a5.id, {
      between: async () => {
        again = (await connect(t1, { platform: 'meta', externalId: id })).id;
        await usePage(t1, { accountId: second.id, id: identity });
        claimed = await Promise.all(keys.map(routeOf));
      },
    });
    expect(await Promise.all(keys.map(routeOf))).toEqual(claimed);
    expect(claimed).toMatchObject([
      { accountId: again, released: false },
      { accountId: second.id, released: false },
    ]);
    for (const key of keys) expect(await claim(t2, key)).toBe('taken');
  });

  it('A1-14: a managed account keeps its route for good, its Page goes', async () => {
    attackCase('A1-14');
    const [t1, t2] = [await tenant(), await tenant()];
    const a1 = await putAccount(t1, {
      origin: 'managed',
      platform: 'tiktok',
      identityId: externalId(),
    });
    const key = account(a1.externalId, 'tiktok');
    const kept = { tenantId: t1.tenantId, accountId: a1.id, released: false, kept: true };
    await close(t1, a1.id);
    expect(await routeOf(key)).toMatchObject(kept);
    expect(await released(page(a1.identityId as string, 'tiktok'))).toBe(true);
    const theirs = () => connect(t2, { platform: 'tiktok', externalId: a1.externalId });
    await expect(theirs()).rejects.toThrow(AccountInUse);
    await routesBack(t1, 200 * DAY);
    expect(await tidy(t1)).toEqual({ lost: [] });
    expect(await routeOf(key)).toMatchObject(kept);
    await expect(theirs()).rejects.toThrow(AccountInUse);
  });

  it('the tenant connects its closed managed account and closes it again: the route stays', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const managed = await register(t1, externalId());
    const id = managed.externalId as string;
    await close(t1, managed.id);
    const own = await connect(t1, { externalId: id });
    expect(await routeOf(account(id))).toMatchObject({ accountId: own.id, kept: false });
    await close(t1, own.id);
    expect(await routeOf(account(id))).toMatchObject({ released: false, kept: true });
    await expect(connect(t2, { externalId: id })).rejects.toThrow(AccountInUse);
    // The daily check gives it back to the account that keeps it.
    await routesBack(t1, 2 * DAY);
    await tidy(t1);
    expect(await routeOf(account(id))).toMatchObject({
      accountId: managed.id,
      released: false,
      kept: true,
    });
  });

  it('the Page stays while a second account of the tenant uses it, and goes with the last', async () => {
    const db = await tenant();
    const identity = externalId();
    const [a, b] = [
      await connect(db, { platform: 'meta', externalId: externalId() }),
      await putAccount(db, { platform: 'meta', origin: 'managed' }),
    ];
    for (const { id: accountId } of [a, b]) await usePage(db, { accountId, id: identity });
    // The route names b, which used it last.
    await close(db, b.id);
    expect(await holder(page(identity))).toEqual([db.tenantId, a.id]);
    await close(db, a.id);
    expect(await released(page(identity))).toBe(true);
  });

  it('leaves the Page to another account whose claim came before and whose row is still to come', async () => {
    const db = await tenant();
    const identity = externalId();
    const a = await connect(db, { platform: 'meta', externalId: externalId() });
    const b = await connect(db, { platform: 'meta', externalId: externalId() });
    await usePage(db, { accountId: a.id, id: identity });
    const [claimed, go] = [gate(), gate()];
    routeSeam.at = (point) => {
      if (point !== 'claimed') return;
      claimed.open();
      return go.wait;
    };
    const taking = usePage(db, { accountId: b.id, id: identity });
    await claimed.wait;
    await close(db, a.id);
    expect(await holder(page(identity))).toEqual([db.tenantId, b.id]);
    go.open();
    await taking;
    expect(await holder(page(identity))).toEqual([db.tenantId, b.id]);
  });

  it.each(['account', 'page'] as const)(
    'A1-27: the first of two that want one route (%s) ends before the second has its row',
    async (kind) => {
      attackCase('A1-27');
      const [t1, t2] = [await tenant(), await tenant()];
      const id = externalId();
      const key = kind === 'account' ? account(id, 'meta') : page(id);
      const make = async (accountId = newId()) => {
        if (kind === 'account') {
          return (await connect(t1, { platform: 'meta', externalId: id, id: accountId })).id;
        }
        await usePage(t1, { accountId, id });
        return accountId;
      };
      const open = async () =>
        kind === 'page' ? (await putAccount(t1, { platform: 'meta' })).id : newId();
      const [slowId, quickId] = [await open(), await open()];
      const [claimed, go] = [gate(), gate()];
      routeSeam.at = (point, accountId) => {
        if (point !== 'claimed' || accountId !== slowId) return;
        claimed.open();
        return go.wait;
      };
      const slow = make(slowId);
      await claimed.wait;
      await close(t1, await make(quickId));
      expect(await released(key)).toBe(true);
      go.open();
      await slow;
      expect(await holder(key)).toEqual([t1.tenantId, slowId]);
      await routesBack(t1, 121 * SECOND);
      expect(await claim(t2, key)).toBe('taken');
    },
  );

  it('A1-27: the second has its row between the look at the rows and the release', async () => {
    attackCase('A1-27');
    const db = await tenant();
    const id = externalId();
    const [a, b] = [
      await putAccount(db, { platform: 'meta', identityId: id }),
      await putAccount(db, { platform: 'meta' }),
    ];
    const claims = await routeClaims(db, a.id);
    await setStatus(db, a.id, 'closed');
    // The row of the second appears right after the first look: its claim came before that of the first.
    let looks = 0;
    const late: TenantDb = {
      tenantId: db.tenantId,
      read: async (fn) => {
        const seen = await db.read(fn);
        looks += 1;
        if (looks === 1) {
          await inTx(db, (tx) =>
            tx.query(
              `update tenant.ads_accounts set identity_id = $3
                where tenant_id = $1::uuid and id = $2::uuid`,
              [tx.tenantId, b.id, id],
            ),
          );
        }
        return seen;
      },
    };
    await releaseRoutes(late, { accountId: a.id, claims, now: now(), namedAs: undefined });
    expect(await holder(page(id))).toEqual([db.tenantId, b.id]);
    expect(await released(account(a.externalId, 'meta'))).toBe(true);
  });

  it('gives nothing back while the account is open, nor under a claim that is gone', async () => {
    const db = await tenant();
    const a = await putAccount(db, { platform: 'meta', identityId: externalId() });
    const claims = await routeClaims(db, a.id);
    expect(claims).toHaveLength(2);
    await releaseRoutes(db, { accountId: a.id, claims, now: now(), namedAs: undefined });
    expect(await routeClaims(db, a.id)).toEqual(claims);
    await claim(db, account(a.externalId, 'meta'), a.id);
    await setStatus(db, a.id, 'closed');
    await releaseRoutes(db, { accountId: a.id, claims, now: now(), namedAs: undefined });
    expect(await released(account(a.externalId, 'meta'))).toBe(false);
    expect(await released(page(a.identityId as string))).toBe(true);
  });

  it('gives the Page back last: it stays when the account before it cannot be', async () => {
    const db = await tenant();
    const a = await putAccount(db, { platform: 'meta', identityId: externalId() });
    const claims = (await routeClaims(db, a.id))
      .map((one) => (one.kind === 'account' ? { ...one, claimId: 'x' } : one))
      .sort((one) => (one.kind === 'page' ? -1 : 1));
    expect(claims[0]?.kind).toBe('page');
    await setStatus(db, a.id, 'closed');
    const work = releaseRoutes(db, { accountId: a.id, claims, now: now(), namedAs: undefined });
    await expect(work).rejects.toThrow();
    expect(await released(page(a.identityId as string))).toBe(false);
  });

  it('touches no route of another kind', async () => {
    const db = await tenant();
    const a = await putAccount(db);
    const form = { platform: 'google', kind: 'form', externalId: externalId() } as const;
    await claim(db, form, a.id);
    await close(db, a.id);
    await routesBack(db, 2 * DAY);
    await tidy(db);
    expect(await holder(form)).toEqual([db.tenantId, a.id]);
  });
});

describe('two spellings of one identity', () => {
  /** As the bindings will give them: LinkedIn's URN, TikTok's id with its Business Center. */
  const namedAs: NamedAs = (platform, id) => {
    if (platform === 'linkedin') return [id.replace('urn:li:organization:', '')];
    return platform === 'tiktok' ? id.split('~').slice(0, 2) : [id];
  };

  it.each([
    ['linkedin', (id: string) => [id, `urn:li:organization:${id}`]],
    ['tiktok', (id: string) => [`${id}~Bc7~S`, `${id}~bC7`]],
  ] as const)('%s: one tenant gets it, until its account ends', async (platform, spell) => {
    const [t1, t2] = [await tenant(), await tenant()];
    const id = externalId();
    const [mine, theirs] = spell(id) as [string, string];
    const key = page(platform === 'tiktok' ? `${id}~bc7` : id, platform);
    expect(routeText('page', { platform, externalId: theirs, namedAs })).toBe(key.externalId);
    const a = await connect(t1, { platform, externalId: externalId() });
    const b = await connect(t2, { platform, externalId: externalId() });
    await usePage(t1, { accountId: a.id, id: mine, platform }, namedAs);
    const take = () => usePage(t2, { accountId: b.id, id: theirs, platform }, namedAs);
    await expect(take()).rejects.toThrow(AccountInUse);
    expect((await readAccounts(t2))[0]?.identityId).toBeNull();
    // A second account of the first tenant with the other spelling keeps the Page as well.
    const c = await connect(t1, { platform, externalId: externalId() });
    await usePage(t1, { accountId: c.id, id: theirs, platform }, namedAs);
    await close(t1, c.id, { namedAs });
    expect(await holder(key)).toEqual([t1.tenantId, a.id]);
    await routesBack(t1, 2 * DAY);
    expect(await tidy(t1, namedAs)).toEqual({ lost: [] });
    expect(await holder(key)).toEqual([t1.tenantId, a.id]);
    await close(t1, a.id, { namedAs });
    await expect(take()).rejects.toThrow(AccountInUse);
    await routesBack(t1, 121 * SECOND);
    await take();
    expect(await holder(key)).toEqual([t2.tenantId, b.id]);
  });
});

describe('tidyRoutes', () => {
  it('A1-9: a route that names the account of another tenant is put right', async () => {
    attackCase('A1-9');
    const [t1, t2] = [await tenant(), await tenant()];
    const [a1, b1] = [await putAccount(t1), await putAccount(t2)];
    await claim(t1, account(a1.externalId), b1.id);
    const before = await routeOf(account(b1.externalId));
    expect((await readAccounts(t1)).map((a) => a.id)).toEqual([a1.id]);
    expect(await tidy(t1)).toEqual({ lost: [] });
    expect(await holder(account(a1.externalId))).toEqual([t1.tenantId, b1.id]);
    await routesBack(t1, 61 * MINUTE);
    expect(await tidy(t1)).toEqual({ lost: [] });
    expect(await tidy(t2)).toEqual({ lost: [] });
    expect(await holder(account(a1.externalId))).toEqual([t1.tenantId, a1.id]);
    expect(await routeOf(account(b1.externalId))).toEqual(before);
    expect(await readAccounts(t2)).toEqual([b1]);
  });

  it('beside a new claim of the same key: the new one stays', async () => {
    const db = await tenant();
    const [left, wrong] = [externalId(), await putAccount(db)];
    await claim(db, account(left));
    await claim(db, account(wrong.externalId));
    await routesBack(db, 61 * MINUTE);
    const next = newId();
    // Between its reading of the routes and that of the rows.
    await tidyRoutes(
      beforeRead(db, () => claim(db, account(left), next)),
      { now: now(), namedAs: undefined },
    );
    expect(await holder(account(left))).toEqual([db.tenantId, next]);
    expect(await holder(account(wrong.externalId))).toEqual([db.tenantId, wrong.id]);
  });

  it('a route let go while it is put right stays let go', async () => {
    const db = await tenant();
    const a = await putAccount(db, { platform: 'meta', identityId: externalId() });
    const key = page(a.identityId as string);
    const claimId = newId();
    await claim(db, key, newId(), claimId);
    await routesBack(db, 61 * MINUTE);
    const lose = () =>
      platformApi().ads_route_remove('meta', 'page', key.externalId, db.tenantId, claimId, now(), {
        lost: true,
      });
    await tidyRoutes(beforeRead(db, lose), { now: now(), namedAs: undefined });
    expect(await released(key)).toBe(true);
  });

  it('gives an open account its routes back, and names it when another tenant has one', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const meta = (identityId: string | null) =>
      putAccount(t1, { platform: 'meta', identityId, routes: false });
    const [free, taken, pageTaken] = [
      await meta(externalId()),
      await meta(null),
      await meta(externalId()),
    ];
    await claim(t2, account(taken.externalId, 'meta'));
    await claim(t2, page(pageTaken.identityId as string));
    expect(await tidy(t1)).toEqual({ lost: [taken.id, pageTaken.id] });
    for (const key of [account(free.externalId, 'meta'), page(free.identityId as string)]) {
      expect(await holder(key)).toEqual([t1.tenantId, free.id]);
    }
    expect((await routeOf(account(taken.externalId, 'meta')))?.tenantId).toBe(t2.tenantId);
    expect(await holder(account(pageTaken.externalId, 'meta'))).toEqual([
      t1.tenantId,
      pageTaken.id,
    ]);
  });

  it('never takes back the Page of a managed account, nor anything of one in lost_access', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const managed = await putAccount(t1, {
      platform: 'meta',
      origin: 'managed',
      identityId: externalId(),
      routes: false,
    });
    const lost = await putAccount(t1, {
      platform: 'meta',
      status: 'lost_access',
      identityId: externalId(),
      routes: false,
    });
    const gone = [
      page(managed.identityId as string),
      page(lost.identityId as string),
      account(lost.externalId, 'meta'),
    ];
    expect(await tidy(t1)).toEqual({ lost: [] });
    expect(await Promise.all(gone.map(routeOf))).toEqual([null, null, null]);
    expect(await holder(account(managed.externalId, 'meta'))).toEqual([t1.tenantId, managed.id]);
    // Not even named when another tenant has them.
    for (const key of gone) await claim(t2, key);
    expect(await tidy(t1)).toEqual({ lost: [] });
  });

  it('releases what no row keeps, marks what a closed managed account keeps', async () => {
    const db = await tenant();
    const connected = await putAccount(db, { status: 'closed' });
    const managed = await putAccount(db, {
      status: 'closed',
      origin: 'managed',
      platform: 'meta',
      identityId: externalId(),
    });
    const used = await putAccount(db, {
      platform: 'meta',
      origin: 'managed',
      identityId: externalId(),
    });
    const keys = {
      connected: account(connected.externalId),
      managed: account(managed.externalId, 'meta'),
      page: page(managed.identityId as string),
      // The same number at another platform is another account.
      elsewhere: account(used.externalId, 'tiktok'),
    };
    for (const key of Object.values(keys)) await claim(db, key, managed.id);
    await routesBack(db, 61 * MINUTE);
    expect(await tidy(db)).toEqual({ lost: [] });
    expect(await released(keys.connected)).toBe(true);
    expect(await released(keys.page)).toBe(true);
    expect(await released(keys.elsewhere)).toBe(true);
    expect(await routeOf(keys.managed)).toMatchObject({ released: false, kept: true });
    expect(await holder(account(used.externalId, 'meta'))).toEqual([db.tenantId, used.id]);
    expect(await holder(page(used.identityId as string))).toEqual([db.tenantId, used.id]);
  });

  it('takes the mark off the route of an account that is open again', async () => {
    const db = await tenant();
    const a = await putAccount(db);
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.ads_routes set kept_closed = true where tenant_id = $1::uuid', [
        db.tenantId,
      ]),
    );
    await routesBack(db, 61 * MINUTE);
    await tidy(db);
    expect(await routeOf(account(a.externalId))).toMatchObject({ accountId: a.id, kept: false });
  });

  it('ends with the clearing of what was released over 100 days ago', async () => {
    const db = await tenant();
    const [old, young] = [externalId(), externalId()];
    await claimFails(db, old);
    await routesBack(db, 99 * DAY);
    await claimFails(db, young);
    await tidy(db);
    expect(await released(account(old))).toBe(true);
    await routesBack(db, 2 * DAY);
    await tidy(db);
    expect(await routeOf(account(old))).toBeNull();
    expect(await released(account(young))).toBe(true);
  });
});
