// @vitest-environment node
// Q41.1122: the one way a managed account's row appears, and everything it refuses.

import type { AdsPlatform } from '@erp/ads';
import { type JsonObject, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setAccountStatus } from '../../../src/advertising/accounts/life.ts';
import {
  type ManagedAccountInput,
  registerManagedAccount,
} from '../../../src/advertising/accounts/managed.ts';
import { AccountInUse, routeSeam } from '../../../src/advertising/accounts/routes.ts';
import { readAccount, readAccounts } from '../../../src/advertising/accounts/rows.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { attackCase } from '../attacks/cases.ts';
import {
  audits,
  claim,
  eventsOf,
  externalId,
  gate,
  inTx,
  now,
  purgeAll,
  putAccount,
  putBudget,
  refusal,
  routeOf,
  STAFF,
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

afterAll(purgeAll);
afterEach(() => {
  routeSeam.at = null;
});

const input = (over: Partial<ManagedAccountInput> = {}): ManagedAccountInput => ({
  platform: 'google',
  externalId: externalId(),
  parentExternalId: '9990000001',
  name: 'Bakery',
  currency: 'USD',
  timeZone: 'America/New_York',
  status: 'active',
  ...over,
});
const register = (db: TenantDb, over: ManagedAccountInput) =>
  registerManagedAccount(db, STAFF, over);
const keyOf = (one: Pick<ManagedAccountInput, 'platform' | 'externalId'>) =>
  ({ platform: one.platform, kind: 'account', externalId: one.externalId as string }) as const;
const close = (db: TenantDb, accountId: string) =>
  inTx(db, async (tx) => {
    await lockSettings(tx);
    return setAccountStatus(tx, { accountId, to: 'closed', by: 'staff', now: now() });
  });

describe('registerManagedAccount', () => {
  it('writes the row with its route, audit row and one event', async () => {
    const db = await tenant();
    const given = input();
    const row = await register(db, given);
    expect(row).toMatchObject({
      ...given,
      origin: 'managed',
      connectionId: null,
      closedAt: null,
      usable: false,
      payable: null,
    });
    expect(await readAccount(db, row.id)).toEqual(row);
    expect(await routeOf(keyOf(given))).toMatchObject({
      tenantId: db.tenantId,
      accountId: row.id,
      released: false,
    });
    expect(await eventsOf(db, 'advertising.account.changed')).toEqual([
      { accountId: row.id, status: 'active', needs: null },
    ]);
    const [audit] = await audits<JsonObject>(db, 'advertising.account.register');
    expect(audit).toEqual({
      staff: STAFF.staffId,
      detail: {
        platform: 'google',
        externalId: given.externalId,
        currency: 'USD',
        timeZone: 'America/New_York',
        status: 'active',
      },
    });
    // No limit: nothing can be spent until somebody gives it one.
    const limits = await db.read((tx) =>
      tx.query('select 1 from tenant.ads_limits where tenant_id = $1::uuid', [tx.tenantId]),
    );
    expect(limits).toEqual([]);
  });

  it('answers the row that is there for an id given again, also when it has gone on', async () => {
    const db = await tenant();
    const { parentExternalId: _, ...given } = input({ accountId: newId(), status: 'requested' });
    const row = await register(db, given);
    expect(row).toMatchObject({ id: given.accountId, status: 'requested', parentExternalId: null });
    const before = await routeOf(keyOf(given));
    expect(await register(db, given)).toEqual(row);
    // It claimed nothing anew.
    expect(await routeOf(keyOf(given))).toEqual(before);
    await inTx(db, async (tx) => {
      await lockSettings(tx);
      await setAccountStatus(tx, { accountId: row.id, to: 'active', by: 'platform', now: now() });
    });
    expect((await register(db, given)).status).toBe('active');
    expect((await register(db, { ...given, status: 'active' })).id).toBe(row.id);
    for (const other of [
      { platform: 'meta' },
      { externalId: externalId() },
      { externalId: null, status: 'requested' },
      { parentExternalId: '1' },
      { name: 'Butcher' },
      { currency: 'EUR' },
      { timeZone: 'UTC' },
    ] as const) {
      const code = await refusal(register(db, { ...given, ...other }));
      expect(code).toEqual(['exists_with_other_values accountId']);
    }
    expect(await audits(db, 'advertising.account.register')).toHaveLength(1);
    expect(await readAccounts(db, { closed: true })).toHaveLength(1);
  });

  it('refuses to make a requested account active by asking again', async () => {
    const db = await tenant();
    const given = input({ accountId: newId(), status: 'requested' });
    await register(db, given);
    const again = register(db, { ...given, status: 'active' });
    expect(await refusal(again)).toEqual(['exists_with_other_values accountId']);
  });

  it('two calls with one id at once both answer the one row', async () => {
    const db = await tenant();
    const given = input({ accountId: newId() });
    const [a, b] = await Promise.all([register(db, given), register(db, given)]);
    expect(a).toEqual(b);
    expect(await readAccounts(db)).toEqual([a]);
    expect(await audits(db, 'advertising.account.register')).toHaveLength(1);
    expect(await routeOf(keyOf(given))).toMatchObject({ accountId: a.id, released: false });
  });

  it.each<[string, Partial<ManagedAccountInput>]>([
    ['not_allowed connectionId', { connectionId: newId() }],
    ['required externalId', { externalId: null }],
    ['invalid_value accountId', { accountId: 'x' }],
    ['invalid_value platform', { platform: 'myspace' as AdsPlatform }],
    ['invalid_value status', { status: 'closed' as 'active' }],
    ['invalid_value parentExternalId', { parentExternalId: 'a b' }],
    ['invalid_value name', { name: 'x'.repeat(201) }],
    ['currency_unknown currency', { currency: 'XQQ' }],
    ['currency_unknown currency', { currency: 'usd' }],
    ['time_zone_unknown timeZone', { timeZone: 'Mars/Olympus' }],
  ])('refuses %s', async (code, over) => {
    const db = await tenant();
    const given = input(over);
    expect(await refusal(register(db, given))).toEqual([code]);
    expect(await readAccounts(db, { closed: true })).toEqual([]);
    expect(await platformApi().ads_routes_of(db.tenantId)).toEqual([]);
  });

  it('refuses the id of the tenant, which is that of its budget', async () => {
    const db = await tenant();
    const code = await refusal(register(db, input({ accountId: db.tenantId })));
    expect(code).toEqual(['invalid_value accountId']);
  });

  it('a second one of the platform only once the first is closed', async () => {
    const db = await tenant();
    const first = await register(db, input({ status: 'requested', externalId: null }));
    const second = input();
    expect(await refusal(register(db, second))).toEqual(['managed_exists platform']);
    expect(await routeOf(keyOf(second))).toMatchObject({ released: true });
    // Another platform, and beside a connected one, is no second.
    await putAccount(db, { platform: 'meta' });
    await register(db, input({ platform: 'meta' }));
    await close(db, first.id);
    expect((await register(db, second)).externalId).toBe(second.externalId);
  });

  it('refuses an account the tenant has open as a connected one, and leaves it its route', async () => {
    const db = await tenant();
    const connected = await putAccount(db);
    const again = register(db, input({ externalId: connected.externalId }));
    expect(await refusal(again)).toEqual(['already_open externalId']);
    expect(await routeOf(keyOf(connected))).toMatchObject({
      accountId: connected.id,
      released: false,
    });
  });

  it('refuses another currency than that of the budget in force, else of the one asked for', async () => {
    const wants = (db: TenantDb, currency: string) =>
      inTx(db, async (tx) => {
        await lockSettings(tx);
        await tx.query(
          `update tenant.ads_settings set budget_minor = 1, budget_currency = $2
            where tenant_id = $1::uuid`,
          [tx.tenantId, currency],
        );
      });
    const [asked, inForce] = [await tenant(), await tenant()];
    await wants(asked, 'EUR');
    await wants(inForce, 'USD');
    await inTx(inForce, (tx) => putBudget(tx, 100, 'EUR'));
    for (const db of [asked, inForce]) {
      expect(await refusal(register(db, input()))).toEqual(['not_the_budget_currency currency']);
      expect((await register(db, input({ currency: 'EUR' }))).currency).toBe('EUR');
    }
  });

  it('refuses an account another tenant holds, and says nothing of it', async () => {
    const [t1, t2] = [await tenant(), await tenant()];
    const given = input();
    const { id } = await register(t1, given);
    const error = await register(t2, given).catch((e: unknown) => e as AccountInUse);
    expect(error).toBeInstanceOf(AccountInUse);
    const said = JSON.stringify([error, String(error)]);
    for (const secret of [t1.tenantId, id, given.externalId as string]) {
      expect(said).not.toContain(secret);
    }
    expect(await readAccounts(t2)).toEqual([]);
    expect(await platformApi().ads_routes_of(t2.tenantId)).toEqual([]);
  });

  it.each(['first', 'second'] as const)(
    'A1-10: two registrations at once, the %s claim commits first',
    async (winner) => {
      attackCase('A1-10');
      const [t1, t2] = [await tenant(), await tenant()];
      const given = input();
      const [first, second] = [newId(), newId()];
      const gates = { [first]: gate(), [second]: gate() };
      const claimed = { [first]: gate(), [second]: gate() };
      routeSeam.at = async (point, id) => {
        if (point !== 'claimed') return;
        claimed[id]?.open();
        await gates[id]?.wait;
      };
      const works = [];
      for (const accountId of [first, second]) {
        works.push(
          register(t1, { ...given, accountId }).catch((e: unknown) => refusal(Promise.reject(e))),
        );
        await claimed[accountId]?.wait;
      }
      const order = winner === 'first' ? [0, 1] : [1, 0];
      for (const n of order) {
        gates[[first, second][n] as string]?.open();
        await works[n];
      }
      const id = winner === 'first' ? first : second;
      const answers = await Promise.all(works);
      expect(answers[order[0] as number]).toMatchObject({ id });
      expect(answers[order[1] as number]).toEqual(['managed_exists platform']);
      expect((await readAccounts(t1)).map((a) => a.id)).toEqual([id]);
      expect(await routeOf(keyOf(given))).toMatchObject({
        tenantId: t1.tenantId,
        accountId: id,
        released: false,
      });
      expect(await claim(t2, keyOf(given))).toBe('taken');
    },
  );

  it('A1-24: the same account in another spelling is refused before any claim', async () => {
    attackCase('A1-24');
    const [t1, t2] = [await tenant(), await tenant()];
    const given = input({ externalId: `1${externalId().slice(0, 9)}` });
    await register(t1, given);
    const id = given.externalId as string;
    const before = await routeOf(keyOf(given));
    const spellings: [string, AdsPlatform?][] = [
      [`${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}`],
      [` ${id}`],
      [`${id} `],
      [`${id.slice(0, 3)} ${id.slice(3)}`],
      [`${id}\n`],
      [`0${id}`],
      [id.replace(/\d/g, (d) => String.fromCharCode(0xff10 + Number(d)))],
      [`${id}\u200b`],
      [''],
      [`act_${id}`, 'meta'],
    ];
    for (const [spelling, platform = 'google'] of spellings) {
      const work = register(t2, input({ platform, externalId: spelling }));
      expect(await refusal(work)).toEqual(['invalid_value externalId']);
    }
    expect(await readAccounts(t2)).toEqual([]);
    expect(await platformApi().ads_routes_of(t2.tenantId)).toEqual([]);
    expect(await routeOf(keyOf(given))).toEqual(before);
  });
});
