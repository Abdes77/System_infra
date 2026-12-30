// Our manager credential at each advertising platform (TADHS07, autobuild/SPEC.md Q41.408): the
// table of platform migration 4101 and its five functions, called through `platformApi()` as
// erp_client. One lease at a time; a store writes only under the lease the row still holds, so a
// new credential always beats the refresh of the old one; staff write the table and call none of
// the functions. The table has one row per platform for every test file: `withManagerRows`.
import { createCipheriv, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AdsManagerStore,
  type AdsPlatformKey,
  type DbRole,
  type JsonObject,
  PlatformApiError,
} from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { withConn } from '../src/testing.ts';
import { withManagerRows } from './ads-managers-lock.ts';

const CHECK = '23514';
const DENIED = '42501';
const INPUT = 'ADS_MANAGER_INPUT';
const PLATFORMS: AdsPlatformKey[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const UNKNOWN = 'pinterest' as AdsPlatformKey;
const SIGNATURES = [
  'ads_manager_get(text)',
  'ads_manager_lease(text, uuid, integer)',
  'ads_manager_release(text, uuid)',
  'ads_manager_store(text, uuid, jsonb, timestamp with time zone, text, text, boolean)',
  'ads_manager_verified(text)',
];
const BOX: JsonObject = { v: 1, kid: 'k1', data: 'c2VhbGVk' };
const NEW_BOX: JsonObject = { v: 1, kid: 'k2', data: 'cm90YXRlZA' };

const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The database's clock, in milliseconds. */
const clock = async (): Promise<number> => {
  const [row] = await sql(`select extract(epoch from clock_timestamp())::float8 * 1000 as ms`);
  return Number(row?.ms);
};

/** The whole row, read past the functions. */
const rowOf = async (platform: AdsPlatformKey = 'google') =>
  (await sql('select * from platform.ads_managers where platform = $1', [platform]))[0];

/** What staff write when they set a credential: it ends any lease (Q41.410). */
const SET_CREDENTIAL = `
  insert into platform.ads_managers
    (platform, external_id, billing_id, inbox, state, set_by, set_at)
  values ($1, $2, $3, $4, 'received', $5::uuid, now())
  on conflict (platform) do update
    set external_id = excluded.external_id, billing_id = excluded.billing_id,
        inbox = excluded.inbox, state = excluded.state, set_by = excluded.set_by,
        set_at = excluded.set_at, box = null, expires_at = null, lease_id = null,
        lease_until = null, last_error = null, verified_at = null, check_requested_at = null,
        updated_at = now()`;
const credential = (inbox: string, platform: AdsPlatformKey = 'google') => [
  platform,
  'manager-1',
  'billing-1',
  inbox,
  newId(),
];
const setCredential = (inbox: string, platform: AdsPlatformKey = 'google') =>
  sql(SET_CREDENTIAL, credential(inbox, platform), 'admin');

const storeUnder = (leaseId: string, over: Partial<AdsManagerStore> = {}) =>
  pa().ads_manager_store({
    platform: 'google',
    leaseId,
    box: NEW_BOX,
    expiresAt: new Date('2027-01-02T03:04:05.678Z'),
    state: 'ready',
    lastError: null,
    verified: true,
    ...over,
  });
/** Takes the lease of the row, which must be free, and answers its id. */
const leased = async (platform: AdsPlatformKey = 'google', seconds = 60): Promise<string> => {
  const id = newId();
  expect(await pa().ads_manager_lease(platform, id, seconds)).toBeInstanceOf(Date);
  return id;
};
/** Moves the end of the running lease into the past. */
const runOut = () =>
  sql(`update platform.ads_managers set lease_until = now() - interval '1 second'
        where platform = 'google'`);

let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await withManagerRows();
}, 120_000);
afterAll(() => release?.());
beforeEach(async () => {
  await sql('delete from platform.ads_managers');
});

describe('the manager table and who may reach it', () => {
  it('the functions are security definer with pg_temp last, for erp_client only', async () => {
    const rows = await sql(
      `select p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' as signature,
              p.prosecdef as definer, pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'ads\\_manager\\_%' order by 1`,
    );
    expect(rows.map((r) => r.signature)).toEqual(SIGNATURES);
    for (const r of rows) {
      expect(r, String(r.signature)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: false,
        public: false,
      });
    }
  });

  it('erp_client gets 42501 on the table for every verb, on one column too', async () => {
    await setCredential('inbox-1');
    for (const text of [
      'select 1 from platform.ads_managers',
      'select inbox from platform.ads_managers',
      `insert into platform.ads_managers (platform, external_id, state)
       values ('meta', 'x', 'received')`,
      `update platform.ads_managers set state = 'failed'`,
      'delete from platform.ads_managers',
    ]) {
      expect(await failure(sql(text, [], 'client')), text).toBe(DENIED);
    }
  });

  it('erp_admin writes the table and is refused every function', async () => {
    await setCredential('inbox-1');
    const leaseId = await leased();
    const before = await rowOf();
    const admin = pa('admin');
    const calls: Record<string, () => Promise<unknown>> = {
      get: () => admin.ads_manager_get('google'),
      lease: () => admin.ads_manager_lease('google', newId(), 60),
      store: () =>
        admin.ads_manager_store({
          platform: 'google',
          leaseId,
          box: BOX,
          expiresAt: null,
          state: 'ready',
          lastError: null,
          verified: true,
        }),
      release: () => admin.ads_manager_release('google', leaseId),
      verified: () => admin.ads_manager_verified('google'),
    };
    for (const [name, call] of Object.entries(calls)) {
      expect(await failure(call()), name).toBe(DENIED);
    }
    expect(await rowOf()).toEqual(before);
  });

  // Each value goes into a row that is valid without it; the lengths at the limit are taken.
  const insert = (column: string, value: string) => {
    const row: Record<string, string> = {
      platform: `'google'`,
      external_id: `'x'`,
      state: `'received'`,
      [column]: value,
    };
    return failure(
      sql(
        `insert into platform.ads_managers (${Object.keys(row).join(', ')})
         values (${Object.values(row).join(', ')})`,
        [],
        'admin',
      ),
    );
  };
  // `{"d": "…"}` is 9 bytes around the text.
  const boxOf = (bytes: number) => `jsonb_build_object('d', repeat('x', ${bytes} - 9))`;

  it.each([
    ['platform', `'pinterest'`],
    ['external_id', `''`],
    ['external_id', `repeat('x', 101)`],
    ['billing_id', `''`],
    ['billing_id', `repeat('x', 101)`],
    ['box', `'[]'::jsonb`],
    ['box', `'null'::jsonb`],
    ['box', `'"text"'::jsonb`],
    ['box', boxOf(65_537)],
    ['inbox', `''`],
    ['inbox', `repeat('x', 32769)`],
    ['state', `'open'`],
    ['last_error', `'other'`],
    ['lease_id', 'gen_random_uuid()'],
    ['lease_until', 'now()'],
  ])('a check refuses %s = %s', async (column, value) => {
    expect(await insert(column, value)).toBe(CHECK);
    expect(await sql('select 1 from platform.ads_managers')).toEqual([]);
  });

  it.each([
    ...PLATFORMS.map((p) => ['platform', `'${p}'`]),
    ['external_id', `repeat('x', 100)`],
    ['billing_id', `repeat('x', 100)`],
    ['billing_id', 'null'],
    ['box', boxOf(65_536)],
    ['box', 'null'],
    ['inbox', `repeat('x', 32768)`],
    ['inbox', 'null'],
    ...['received', 'ready', 'failed'].map((s) => ['state', `'${s}'`]),
    ...[
      'inbox_mismatch',
      'inbox_unreadable',
      'sign_in_again',
      'bad_shape',
      'secrets_unavailable',
    ].map((e) => ['last_error', `'${e}'`]),
  ] as [string, string][])('the checks take %s = %s', async (column, value) => {
    expect(await insert(column, value)).toBe('resolved');
  });

  it('holds one row per platform', async () => {
    expect(await insert('billing_id', 'null')).toBe('resolved');
    expect(await insert('billing_id', 'null')).toBe('23505');
  });
});

describe('ads_manager_get', () => {
  it('answers nothing without a row and for an unknown platform', async () => {
    await setCredential('inbox-1');
    expect(await pa().ads_manager_get('meta')).toBeNull();
    expect(await pa().ads_manager_get(UNKNOWN)).toBeNull();
  });

  it('answers the row as stored, without the lease id and who set it', async () => {
    await setCredential('inbox-1');
    expect(await pa().ads_manager_get('google')).toEqual({
      platform: 'google',
      externalId: 'manager-1',
      billingId: 'billing-1',
      box: null,
      inbox: 'inbox-1',
      expiresAt: null,
      leaseUntil: null,
      state: 'received',
      lastError: null,
      setAt: expect.any(Date),
      verifiedAt: null,
      checkRequestedAt: null,
    });
    const leaseId = await leased();
    const held = await rowOf();
    const answer = await pa().ads_manager_get('google');
    expect(answer?.leaseUntil).toEqual(held?.lease_until);
    const [raw] = await sql(`select * from platform_api.ads_manager_get('google')`, [], 'client');
    expect(Object.keys(raw ?? {}).sort()).toEqual([
      'billing_id',
      'box',
      'check_requested_at',
      'expires_at',
      'external_id',
      'inbox',
      'last_error',
      'lease_until',
      'platform',
      'set_at',
      'state',
      'verified_at',
    ]);
    for (const hidden of [leaseId, String(held?.set_by)]) {
      expect(JSON.stringify([answer, raw])).not.toContain(hidden);
    }
  });

  it('never holds a plain value: the credential is found in no form in inbox or box', async () => {
    const plain = `marked-credential-${newId()}`;
    const sealed = () => {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', randomBytes(32), iv);
      const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return [iv, data, cipher.getAuthTag()].map((b) => b.toString('base64url')).join('.');
    };
    const forms = [
      plain,
      ...(['base64', 'base64url', 'hex'] as const).map((e) => Buffer.from(plain).toString(e)),
    ];
    const absent = async (column: 'inbox' | 'box') => {
      const answer = await pa().ads_manager_get('google');
      expect(answer?.[column], column).not.toBeNull();
      for (const form of forms) expect(JSON.stringify(answer), column).not.toContain(form);
    };
    await setCredential(sealed());
    await absent('inbox');
    expect(await storeUnder(await leased(), { box: { v: 1, data: sealed() } })).toBe(true);
    await absent('box');
  });
});

describe('ads_manager_lease', () => {
  it('answers the new end, by the database’s clock, and touches nothing else', async () => {
    await setCredential('inbox-1');
    const before = await rowOf();
    for (const seconds of [1, 120]) {
      const leaseId = newId();
      const start = await clock();
      const until = (await pa().ads_manager_lease('google', leaseId, seconds)) as Date;
      const after = until.getTime() - start - seconds * 1000;
      expect(after).toBeGreaterThanOrEqual(-1);
      expect(after).toBeLessThan(10_000);
      const row = await rowOf();
      expect(row).toEqual({ ...before, lease_id: leaseId, lease_until: until });
      expect(await pa().ads_manager_release('google', leaseId)).toBe(true);
    }
  });

  it('answers null while a lease runs, to its holder too, and is free again once it ran out', async () => {
    await setCredential('inbox-1');
    const first = await leased();
    const held = await rowOf();
    expect(await pa().ads_manager_lease('google', newId(), 60)).toBeNull();
    expect(await pa().ads_manager_lease('google', first, 60)).toBeNull();
    expect(await rowOf()).toEqual(held);
    await runOut();
    const second = await leased();
    expect((await rowOf())?.lease_id).toBe(second);
  });

  it('two or more at once: one wins', async () => {
    await setCredential('inbox-1');
    const ids = Array.from({ length: 8 }, () => newId());
    let answers: Promise<(Date | null)[]> | undefined;
    // All of them wait for the row, so that they are decided one after the other on a changed row.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(`select 1 from platform.ads_managers where platform = 'google' for update`);
      answers = Promise.all(ids.map((id) => pa().ads_manager_lease('google', id, 60)));
      await sleep(300);
      await c.query('commit');
    });
    const won = (await answers)?.flatMap((until, i) => (until ? [ids[i]] : []));
    expect(won).toHaveLength(1);
    expect((await rowOf())?.lease_id).toBe(won?.[0]);
  });

  it('leases each platform on its own', async () => {
    await setCredential('inbox-1');
    await setCredential('inbox-2', 'meta');
    await leased('google');
    await leased('meta');
  });

  it('answers null without a row and for an unknown platform', async () => {
    await setCredential('inbox-1');
    expect(await pa().ads_manager_lease('meta', newId(), 60)).toBeNull();
    expect(await pa().ads_manager_lease(UNKNOWN, newId(), 60)).toBeNull();
    expect(await sql('select platform from platform.ads_managers')).toEqual([
      { platform: 'google' },
    ]);
  });

  it('refuses a time outside 1 to 120 seconds and a missing id', async () => {
    await setCredential('inbox-1');
    for (const seconds of [0, -1, 121, null as unknown as number]) {
      expect(await failure(pa().ads_manager_lease('google', newId(), seconds))).toBe(INPUT);
    }
    const none = null as unknown as string;
    expect(await failure(pa().ads_manager_lease('google', none, 60))).toBe(INPUT);
    expect((await rowOf())?.lease_until).toBeNull();
  });
});

describe('ads_manager_store', () => {
  it('writes the outcome, empties the inbox, answers the check and ends the lease', async () => {
    await setCredential('inbox-1');
    await sql('update platform.ads_managers set check_requested_at = now()');
    const before = await rowOf();
    expect(await storeUnder(await leased())).toBe(true);
    const after = await rowOf();
    expect(after).toEqual({
      ...before,
      box: NEW_BOX,
      inbox: null,
      expires_at: new Date('2027-01-02T03:04:05.678Z'),
      state: 'ready',
      verified_at: expect.any(Date),
      check_requested_at: null,
      updated_at: expect.any(Date),
    });
    expect((after?.updated_at as Date) > (before?.updated_at as Date)).toBe(true);
    // The lease is over at once: the next one need not wait.
    await leased();
  });

  it('sets verified_at only when a token was just issued', async () => {
    await setCredential('inbox-1');
    const verifiedAt = async () => (await rowOf())?.verified_at as Date | null;
    expect(await storeUnder(await leased(), { verified: false })).toBe(true);
    expect(await verifiedAt()).toBeNull();
    expect(await storeUnder(await leased(), { verified: true })).toBe(true);
    const first = await verifiedAt();
    expect(first).toBeInstanceOf(Date);
    // Sealed again for a new key: the time stays.
    expect(await storeUnder(await leased(), { verified: false, box: BOX })).toBe(true);
    expect(await verifiedAt()).toEqual(first);
    await sleep(5);
    expect(await storeUnder(await leased(), { verified: true })).toBe(true);
    expect((await verifiedAt())?.getTime()).toBeGreaterThan(first?.getTime() as number);
  });

  it('writes a failure, without a box, and clears it with the next success', async () => {
    await setCredential('inbox-1');
    const failed = { state: 'failed', lastError: 'inbox_mismatch', verified: false } as const;
    expect(await storeUnder(await leased(), { ...failed, box: null, expiresAt: null })).toBe(true);
    expect(await rowOf()).toMatchObject({
      box: null,
      inbox: null,
      expires_at: null,
      state: 'failed',
      last_error: 'inbox_mismatch',
      verified_at: null,
    });
    expect(await storeUnder(await leased())).toBe(true);
    expect(await rowOf()).toMatchObject({ box: NEW_BOX, state: 'ready', last_error: null });
  });

  it('writes nothing with an id the row does not hold, or without one', async () => {
    await setCredential('inbox-1');
    const none = null as unknown as string;
    const free = await rowOf();
    // No lease at all: a missing id is not "the same" as none.
    for (const id of [newId(), none]) expect(await storeUnder(id)).toBe(false);
    expect(await rowOf()).toEqual(free);
    const old = await leased();
    expect(await pa().ads_manager_release('google', old)).toBe(true);
    await leased();
    const held = await rowOf();
    for (const id of [old, newId(), none]) expect(await storeUnder(id)).toBe(false);
    expect(await rowOf()).toEqual(held);
  });

  it('writes nothing twice under one lease', async () => {
    await setCredential('inbox-1');
    const leaseId = await leased();
    expect(await storeUnder(leaseId)).toBe(true);
    const stored = await rowOf();
    expect(await storeUnder(leaseId, { box: BOX })).toBe(false);
    expect(await rowOf()).toEqual(stored);
  });

  it('writes nothing under a lease that ran out and was taken by another', async () => {
    await setCredential('inbox-1');
    const old = await leased();
    await runOut();
    const next = await leased();
    const held = await rowOf();
    expect(await storeUnder(old)).toBe(false);
    expect(await rowOf()).toEqual(held);
    expect(await storeUnder(next)).toBe(true);
  });

  it('still writes under a lease that ran out and nobody took: a rotated token is kept', async () => {
    await setCredential('inbox-1');
    const leaseId = await leased();
    await runOut();
    expect(await storeUnder(leaseId)).toBe(true);
    expect((await rowOf())?.box).toEqual(NEW_BOX);
  });

  it('writes nothing after a new credential was set during the refresh; the new inbox stays', async () => {
    await setCredential('inbox-1');
    expect(await storeUnder(await leased())).toBe(true);
    const leaseId = await leased();
    await setCredential('inbox-2');
    const fresh = await rowOf();
    expect(fresh).toMatchObject({ inbox: 'inbox-2', box: null, state: 'received', lease_id: null });
    expect(await storeUnder(leaseId)).toBe(false);
    expect(await pa().ads_manager_release('google', leaseId)).toBe(false);
    expect(await rowOf()).toEqual(fresh);
    // Nor once the new credential is leased by another.
    const next = await leased();
    expect(await storeUnder(leaseId)).toBe(false);
    expect(await rowOf()).toMatchObject({ inbox: 'inbox-2', box: null, lease_id: next });
  });

  it('writes nothing when it waits for the very write that sets the new credential', async () => {
    await setCredential('inbox-1');
    const leaseId = await leased();
    let store: Promise<boolean> | undefined;
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      await c.query(SET_CREDENTIAL, credential('inbox-2'));
      store = storeUnder(leaseId);
      // Long enough for the store to reach the row before the new credential commits.
      await sleep(300);
      await c.query('commit');
    });
    expect(await store).toBe(false);
    expect(await rowOf()).toMatchObject({ inbox: 'inbox-2', box: null, state: 'received' });
  });

  it('a lease cannot be cleared by its time alone: the id would still let an old store write', async () => {
    await setCredential('inbox-1');
    await leased();
    const text = 'update platform.ads_managers set lease_until = null';
    expect(await failure(sql(text, [], 'admin'))).toBe(CHECK);
  });

  it('refuses what the table refuses, names no value in the error, and keeps the lease', async () => {
    await setCredential('inbox-marked');
    const leaseId = await leased();
    const held = await rowOf();
    const bad: Partial<AdsManagerStore>[] = [
      { box: [] as unknown as JsonObject },
      { box: { data: 'x'.repeat(65_536) } },
      { state: 'open' as 'ready' },
      { state: null as unknown as 'ready' },
      { lastError: 'other' as 'bad_shape' },
    ];
    for (const over of bad) {
      const error = await storeUnder(leaseId, over).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(PlatformApiError);
      expect((error as PlatformApiError).code).toBe(INPUT);
    }
    // The database's own error, before it becomes a PlatformApiError, holds no part of the row.
    const raw = await sql(
      `select platform_api.ads_manager_store(
         'google', $1::uuid, '{"data": "box-marked"}'::jsonb, null, 'open', null, false)`,
      [leaseId],
      'client',
    ).then(
      () => null,
      (e: unknown) => e as Error,
    );
    const text = JSON.stringify(raw, Object.getOwnPropertyNames(raw ?? {}));
    expect(text).toContain(INPUT);
    expect(text).not.toContain('inbox-marked');
    expect((raw as { detail?: string } | null)?.detail).toBeUndefined();
    expect(await rowOf()).toEqual(held);
  });

  it('answers false without a row and for an unknown platform', async () => {
    await setCredential('inbox-1');
    const leaseId = await leased();
    expect(await storeUnder(leaseId, { platform: 'meta' })).toBe(false);
    expect(await storeUnder(leaseId, { platform: UNKNOWN })).toBe(false);
    expect((await rowOf())?.inbox).toBe('inbox-1');
  });
});

describe('ads_manager_release', () => {
  it('ends the lease and touches nothing else: inbox, box, state and check stay', async () => {
    await setCredential('inbox-1');
    await sql(
      `update platform.ads_managers
          set check_requested_at = now(), box = '{"v": 1}', last_error = 'secrets_unavailable'`,
    );
    const before = await rowOf();
    const leaseId = await leased();
    expect(await pa().ads_manager_release('google', leaseId)).toBe(true);
    expect(await rowOf()).toEqual(before);
    // The next caller need not wait for the end of the lease.
    await leased();
  });

  it('answers false for a lease the row does not hold', async () => {
    await setCredential('inbox-1');
    const none = null as unknown as string;
    expect(await pa().ads_manager_release('google', none)).toBe(false);
    const old = await leased();
    await runOut();
    await leased();
    const held = await rowOf();
    for (const id of [old, newId(), none]) {
      expect(await pa().ads_manager_release('google', id)).toBe(false);
    }
    expect(await pa().ads_manager_release(UNKNOWN, String(held?.lease_id))).toBe(false);
    expect(await pa().ads_manager_release('meta', String(held?.lease_id))).toBe(false);
    expect(await rowOf()).toEqual(held);
  });
});

describe('ads_manager_verified', () => {
  it('sets verified_at once, of a ready credential only', async () => {
    await setCredential('inbox-1', 'meta');
    const store = { platform: 'meta', verified: false, expiresAt: null } as const;
    // `received`, then `failed`: nothing was accepted with this credential.
    expect(await pa().ads_manager_verified('meta')).toBe(false);
    const failed = { ...store, state: 'failed', lastError: 'bad_shape' } as const;
    expect(await storeUnder(await leased('meta'), failed)).toBe(true);
    expect(await pa().ads_manager_verified('meta')).toBe(false);
    expect((await rowOf('meta'))?.verified_at).toBeNull();

    expect(await storeUnder(await leased('meta'), store)).toBe(true);
    const ready = await rowOf('meta');
    expect(await pa().ads_manager_verified('meta')).toBe(true);
    const verified = await rowOf('meta');
    expect(verified).toEqual({
      ...ready,
      verified_at: expect.any(Date),
      updated_at: expect.any(Date),
    });
    expect(await pa().ads_manager_verified('meta')).toBe(false);
    expect(await rowOf('meta')).toEqual(verified);
  });

  it('answers false without a row and for an unknown platform', async () => {
    expect(await pa().ads_manager_verified('meta')).toBe(false);
    expect(await pa().ads_manager_verified(UNKNOWN)).toBe(false);
  });
});

// Last in the file: this case gives the lock away and takes it again.
describe('withManagerRows', () => {
  it('a second holder waits for the first and finds the table empty', async () => {
    await setCredential('inbox-1');
    let taken = false;
    const next = withManagerRows().then((free) => {
      taken = true;
      return free;
    });
    try {
      await sleep(300);
      expect(taken).toBe(false);
      expect(await rowOf()).toBeDefined();
    } finally {
      await release?.();
      release = undefined;
      release = await next;
    }
    expect(await sql('select 1 from platform.ads_managers')).toEqual([]);
  }, 120_000);
});
