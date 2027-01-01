// The tenant's Stripe account (step TWS9S03; autobuild/SPEC.md Q45.902) against the stand-in,
// through the gate for outgoing calls: which account a repeated connect gives, what a look at Stripe
// stores, and that no order of events, lost answer or wrong key moves or closes an account.
import {
  type Actor,
  getTenantDb,
  platformApi,
  registerPreCommitCheck,
  type TenantDb,
  TenantMovingError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tenantOrigin } from '../../src/domain.ts';
import {
  type ConnectAccountOptions,
  connectAccount,
  disconnectAccount,
  refreshAccount,
} from '../../src/tenant-payments/accounts.ts';
import { type PaymentProvider, paymentProvider } from '../../src/tenant-payments/provider/index.ts';
import type { AccountState } from '../../src/tenant-payments/types.ts';
import { asMigrator } from '../schedule/support.ts';
import { clearPaymentsEnv, type PaymentsRig, startRig } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const NOON = new Date('2026-06-01T12:10:00Z');
const at = (ms: number) => ({ now: () => new Date(NOON.getTime() + ms) });
const actor: Actor = { userId: null, staffId: null, requestId: 'payments-accounts-test' };
const ADMIN = { email: 'anna@example.test', name: 'Annas shop', country: 'SE' };
const OTHER_ADMIN = { ...ADMIN, email: 'bo@example.test' };

let rig: PaymentsRig;
const logged: string[] = [];
beforeAll(async () => {
  rig = await startRig('gate');
});
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  logged.length = 0;
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rig.mock.connect.clearFaults();
  await rig.mock.connect.idle();
  // Whatever happened: no account, address of a page or person in a log.
  expect(logged.join('\n')).not.toMatch(/acct_|@example\.test|pages\.stripe\.example/);
});

const tenant = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
const rowOf = (db: TenantDb) => platformApi().payment_account_get(db.tenantId);
const stateOf = async (db: TenantDb) => (await rowOf(db))?.state ?? 'none';
/** The accounts the stand-in made for a tenant, the oldest first. */
const madeFor = (db: TenantDb): string[] =>
  rig.mock.connect
    .books()
    .accounts.filter(
      (a) => (a.object.metadata as Record<string, string>).erp_tenant === db.tenantId,
    )
    .map((a) => String(a.account));
/** The account a page address leads to. */
const accountOf = (url: string) =>
  rig.mock.connect.state.links.get(url.split('/').at(-1) as string)?.account;
const auditOf = (db: TenantDb) =>
  asMigrator<{ action: string; object_id: string; detail: unknown }>(
    db.tenantId,
    `select action, object_id, detail from tenant.audit_log where tenant_id = $1::uuid
     union all
     select action, object_id, detail from tenant.audit_log_v2 where tenant_id = $1::uuid`,
    [db.tenantId],
  );
const outboxOf = (db: TenantDb) =>
  asMigrator<{ topic: string; payload: unknown }>(
    db.tenantId,
    `select topic, payload from tenant.outbox where tenant_id = $1::uuid
     union all
     select topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid`,
    [db.tenantId],
  );

const connect = (db: TenantDb, input = ADMIN, options: ConnectAccountOptions = at(0)) =>
  connectAccount(db, actor, input, options);
/** A tenant with an account in the given state, at Stripe and here. */
async function connected(state: 'open' | 'ready' | 'limited' = 'open') {
  const db = await tenant();
  await connect(db);
  const accountId = madeFor(db)[0] as string;
  if (state !== 'open') {
    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'ready' });
  }
  if (state === 'limited') {
    await rig.mock.connect.setAccount(accountId, { cardPayments: false });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'limited' });
  }
  return { db, accountId };
}
/** What a call was refused with: the code of `VALIDATION`, or the reason of `CONFLICT`. */
async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    const { issues, reason } = error as {
      issues?: { path: string; code: string; message?: string }[];
      reason?: string;
    };
    if (reason !== undefined) return reason;
    if (issues === undefined) throw error;
    expect(issues).toHaveLength(1);
    const [issue] = issues;
    expect(issue?.path).toBe('account');
    return issue?.message === undefined ? `${issue?.code}` : `${issue.code}: ${issue.message}`;
  }
  throw new Error('nothing was refused');
}
const alarms = () => {
  const report = vi.fn((_error: unknown, _info: { requestId: string }) => {});
  const texts = () =>
    report.mock.calls.map(([e, info]) => `${(e as Error).message} ${info.requestId}`);
  return { report, texts };
};
/** The process's provider with one method replaced. */
const providerWith = (change: (real: PaymentProvider) => Partial<PaymentProvider>) => {
  const real = paymentProvider() as PaymentProvider;
  return { ...real, ...change(real) };
};
/**
 * The change fails before anything of it is stored, as when the process stops there. The question
 * whether the workspace takes writes, which comes before Stripe is asked, is not that change.
 */
async function stoppedBeforeCommit(work: () => Promise<unknown>): Promise<void> {
  const remove = registerPreCommitCheck(async ({ action }) => {
    if (action !== 'hosting.writable') throw new Error('stopped');
  });
  try {
    await expect(work()).rejects.toThrow('stopped');
  } finally {
    remove();
  }
}

describe('connecting', () => {
  it('makes an account, stores it as open and answers its page', async () => {
    const db = await tenant();
    rig.sent.length = 0;
    const answer = await connect(db);
    const [accountId, ...more] = madeFor(db);
    expect(more).toEqual([]);
    expect(answer).toEqual({ state: 'open', url: expect.stringMatching(/^https:\/\/pages\./) });
    expect(accountOf(answer.url)).toBe(accountId);
    expect(await rowOf(db)).toMatchObject({ accountId, state: 'open', accounts: 1 });
    expect(await platformApi().payment_account_find(accountId as string)).toMatchObject({
      tenantId: db.tenantId,
      state: 'open',
    });

    const origin = await tenantOrigin(db.tenantId);
    const link = rig.mock.connect.state.links.get(answer.url.split('/').at(-1) as string);
    expect(link).toMatchObject({
      returnUrl: `${origin}/?payments=returned`,
      refreshUrl: `${origin}/?payments=again`,
    });
    const [create] = rig.sent;
    expect(create?.headers['idempotency-key']).toMatch(
      new RegExp(`^acct_${db.tenantId}_0_${Math.floor(NOON.getTime() / HOUR)}_[0-9a-f]{16}$`),
    );
    expect(JSON.parse(create?.body ?? '')).toMatchObject({
      contact_email: ADMIN.email,
      display_name: ADMIN.name,
      identity: { country: 'SE' },
    });
  });

  it('writes one audit row and one event, which hold the state and nothing else', async () => {
    const { db } = await connected();
    expect(await auditOf(db)).toEqual([
      { action: 'payments.account_connect', object_id: db.tenantId, detail: { state: 'open' } },
    ]);
    expect(await outboxOf(db)).toEqual([
      { topic: 'payments.account_connected', payload: { state: 'open' } },
    ]);
  });

  it('gives an open account its page again, without a new account or audit row', async () => {
    const { db, accountId } = await connected();
    const again = await connect(db, OTHER_ADMIN, at(5 * HOUR));
    expect(again.state).toBe('open');
    expect(accountOf(again.url)).toBe(accountId);
    expect(madeFor(db)).toEqual([accountId]);
    expect(await auditOf(db)).toHaveLength(1);
  });

  it('makes no account at Stripe for a workspace that is moving', async () => {
    const db = await tenant();
    const setHosting = (state: 'read_only' | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [db.tenantId, state]),
      );
    await setHosting('read_only');
    await expect(connect(db)).rejects.toBeInstanceOf(TenantMovingError);
    expect(madeFor(db)).toEqual([]);
    await setHosting(null);
    expect((await connect(db)).state).toBe('open');
    expect(madeFor(db)).toHaveLength(1);
  });

  it('makes one account for two calls at once', async () => {
    const db = await tenant();
    const answers = await Promise.all([connect(db), connect(db)]);
    const made = madeFor(db);
    expect(made).toHaveLength(1);
    expect(answers.map((a) => accountOf(a.url))).toEqual([made[0], made[0]]);
    expect(await rowOf(db)).toMatchObject({ accountId: made[0], state: 'open', accounts: 1 });
  });

  it('binds one account when two administrators connect at once, and both get its page', async () => {
    const db = await tenant();
    const answers = await Promise.all([connect(db), connect(db, OTHER_ADMIN)]);
    const row = await rowOf(db);
    const bound = row?.accountId;
    const made = madeFor(db);
    expect(made).toContain(bound);
    expect(answers.map((a) => accountOf(a.url))).toEqual([bound, bound]);
    // Every account that was made is known, and one alone is not closed.
    expect(row?.accounts).toBe(made.length);
    for (const id of made) {
      expect(await platformApi().payment_account_find(id)).toMatchObject({
        tenantId: db.tenantId,
        state: id === bound ? 'open' : 'closed',
      });
    }
  });

  it('goes on with the open account when a call at the same time stored this one as closed', async () => {
    const db = await tenant();
    const api = platformApi();
    const { report } = alarms();
    let first = '';
    const provider = providerWith((real) => ({
      createAccount: async (i) => {
        const made = await real.createAccount(i);
        first = (await real.createAccount({ ...i, key: newId() })).accountId;
        await api.payment_account_put(db.tenantId, 'stripe', first);
        await api.payment_account_put(db.tenantId, 'stripe', made.accountId);
        return made;
      },
    }));
    const answer = await connect(db, ADMIN, { ...at(0), provider, report });
    expect([answer.state, accountOf(answer.url)]).toEqual(['open', first]);
    expect(await rowOf(db)).toMatchObject({ accountId: first, state: 'open', accounts: 2 });
    expect(report).not.toHaveBeenCalled();
  });

  it('never opens the account again that was disconnected while Stripe answered', async () => {
    const db = await tenant();
    const { report } = alarms();
    const provider = providerWith((real) => ({
      createAccount: async (i) => {
        const made = await real.createAccount(i);
        await connect(db);
        await disconnectAccount(db, actor);
        return made;
      },
    }));
    expect(await refusal(connect(db, ADMIN, { ...at(0), provider, report }))).toBe(
      'payments_account_changed',
    );
    expect(await rowOf(db)).toMatchObject({ accountId: madeFor(db)[0], state: 'closed' });
    expect(report).not.toHaveBeenCalled();
    // The next call makes a new one.
    expect(accountOf((await connect(db)).url)).toBe(madeFor(db)[1]);
    expect(madeFor(db)).toHaveLength(2);
  });

  it('gives the same account after a stop between the answer of Stripe and our commit', async () => {
    const db = await tenant();
    await stoppedBeforeCommit(() => connect(db));
    expect(madeFor(db)).toHaveLength(1);
    expect(await stateOf(db)).toBe('none');
    const answer = await connect(db);
    expect(madeFor(db)).toHaveLength(1);
    expect(accountOf(answer.url)).toBe(madeFor(db)[0]);
  });

  it('goes on with the bound account when only the change of the tenant was lost', async () => {
    const db = await tenant();
    // The audit row is refused after the account was bound.
    await expect(
      connectAccount(db, { ...actor, userId: 'no uuid' }, ADMIN, at(0)),
    ).rejects.toThrow();
    const accountId = (await rowOf(db))?.accountId;
    expect(accountId).toBe(madeFor(db)[0]);
    expect(accountOf((await connect(db)).url)).toBe(accountId);
    expect(madeFor(db)).toHaveLength(1);
  });

  it.each([
    ['a second administrator', OTHER_ADMIN, 0],
    ['another country', { ...ADMIN, country: 'DE' }, 0],
    ['another name', { ...ADMIN, name: 'Annas new shop' }, 0],
    ['the next hour', ADMIN, HOUR],
  ])('is not refused after such a stop with %s: a new account', async (_what, input, later) => {
    const db = await tenant();
    await stoppedBeforeCommit(() => connect(db));
    const answer = await connect(db, input, at(later));
    const [lost, second, ...more] = madeFor(db);
    expect(more).toEqual([]);
    expect(second).not.toBe(lost);
    expect(accountOf(answer.url)).toBe(second);
    expect(await rowOf(db)).toMatchObject({ accountId: second, accounts: 1 });
  });

  it('stores nothing when Stripe did not take the losses, and an hour after the repair a new account', async () => {
    const db = await tenant();
    // Stripe's answer for an idempotency key stays the one of the platform's profile at that time.
    let broken = true;
    const without = new Set<string>();
    const provider = () =>
      providerWith((real) => ({
        createAccount: async (i) => {
          const made = await real.createAccount(i);
          if (broken) without.add(made.accountId);
          return { ...made, stripeCarriesLosses: !without.has(made.accountId) };
        },
      }));
    const go = (ms: number) => connect(db, ADMIN, { ...at(ms), provider: provider() });
    expect(await refusal(go(0))).toBe('payments_liability');
    expect(await rowOf(db)).toBeNull();
    expect(await platformApi().payment_account_find(madeFor(db)[0] as string)).toBeNull();
    expect(await auditOf(db)).toEqual([]);

    broken = false;
    expect(await refusal(go(1000))).toBe('payments_liability');
    expect(madeFor(db)).toHaveLength(1);
    const answer = await go(HOUR);
    expect(madeFor(db)).toHaveLength(2);
    expect(accountOf(answer.url)).toBe(madeFor(db)[1]);
    expect(await stateOf(db)).toBe('open');
  });

  it('finds an account that was finished at Stripe without any event: ready', async () => {
    const { db, accountId } = await connected();
    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    expect(await stateOf(db)).toBe('open');
    expect(await refusal(connect(db))).toBe('payments_connected');
    expect(await stateOf(db)).toBe('ready');
    expect(madeFor(db)).toEqual([accountId]);
  });

  it('makes a new account when Stripe closed the old one', async () => {
    const { db, accountId } = await connected('ready');
    await rig.mock.connect.setAccount(accountId, { closed: true });
    const answer = await connect(db);
    expect(answer.state).toBe('open');
    expect(accountOf(answer.url)).toBe(madeFor(db)[1]);
    expect(await rowOf(db)).toMatchObject({ accountId: madeFor(db)[1], accounts: 2 });
  });

  it('is refused without a key, and the module can be imported then', async () => {
    const db = await tenant();
    clearPaymentsEnv();
    vi.stubEnv('APP_ENV', 'staging');
    try {
      expect(await refusal(connect(db))).toBe('payments_not_configured');
      vi.resetModules();
      expect(await import('../../src/tenant-payments/index.ts')).toHaveProperty('connectAccount');
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await rowOf(db)).toBeNull();
  });

  it('answers a refusal of Stripe with its code alone, and no answer as unavailable', async () => {
    const db = await tenant();
    expect(await refusal(connect(db, { ...ADMIN, email: 'anna@localhost' }))).toBe(
      'payments_provider_refused: email_invalid',
    );
    rig.mock.connect.fail('accounts.create', 503, { times: 3 });
    expect(await refusal(connect(db))).toBe('payments_provider_unavailable: http_503');
    expect(await rowOf(db)).toBeNull();
    // The account is stored before its page is asked for: the next call goes on with it.
    rig.mock.connect.fail('account_links.create', 503, { times: 3 });
    expect(await refusal(connect(db))).toBe('payments_provider_unavailable: http_503');
    expect(await stateOf(db)).toBe('open');
    expect(accountOf((await connect(db)).url)).toBe(madeFor(db)[0]);
    expect(madeFor(db)).toHaveLength(1);
  });

  it("never binds another tenant's account: an alarm without ids, and nothing stored", async () => {
    const { db: owner, accountId } = await connected('ready');
    const db = await tenant();
    const { report, texts } = alarms();
    const provider = providerWith((real) => ({
      createAccount: async (i) => ({ ...(await real.createAccount(i)), accountId }),
    }));
    expect(await refusal(connect(db, ADMIN, { ...at(0), provider, report }))).toBe(
      'payments_provider_refused',
    );
    expect(texts()).toEqual(['tenant payments: account_taken tenant-payments']);
    expect(await rowOf(db)).toBeNull();
    expect(await auditOf(db)).toEqual([]);
    expect(await rowOf(owner)).toMatchObject({ accountId, state: 'ready' });
  });
});

describe('access revoked at Stripe', () => {
  it('without the signed event: limited and an alarm, never closed', async () => {
    const { db, accountId } = await connected('ready');
    await rig.mock.connect.revokeAccess(accountId);
    const { report, texts } = alarms();
    expect(await refreshAccount(db.tenantId, accountId, { report })).toEqual({
      state: 'limited',
      revoked: true,
    });
    expect(await stateOf(db)).toBe('limited');
    expect(texts()).toEqual(['tenant payments: account_revoked tenant-payments']);
  });

  it('an alarm that cannot be sent changes nothing', async () => {
    const { db, accountId } = await connected();
    await rig.mock.connect.revokeAccess(accountId);
    const report = () => Promise.reject(new Error('no way out'));
    expect(await refreshAccount(db.tenantId, accountId, { report })).toMatchObject({
      state: 'limited',
    });
  });

  it('connect says so; after a disconnect it makes a new account', async () => {
    const { db, accountId } = await connected('ready');
    await rig.mock.connect.revokeAccess(accountId);
    const { report } = alarms();
    expect(await refusal(connect(db, ADMIN, { ...at(0), report }))).toBe(
      'payments_account_revoked',
    );
    expect(await stateOf(db)).toBe('limited');
    expect(madeFor(db)).toEqual([accountId]);

    await disconnectAccount(db, actor);
    const answer = await connect(db);
    expect(madeFor(db)).toHaveLength(2);
    expect(accountOf(answer.url)).toBe(madeFor(db)[1]);
    // The first account stays this tenant's, for its late refunds.
    expect(await platformApi().payment_account_find(accountId)).toMatchObject({
      tenantId: db.tenantId,
      state: 'closed',
    });
  });

  it('with the signed event: closed, without an alarm', async () => {
    const { db, accountId } = await connected('ready');
    await rig.mock.connect.revokeAccess(accountId);
    const { report } = alarms();
    const looked = await refreshAccount(db.tenantId, accountId, { deauthorized: true, report });
    expect(looked).toEqual({ state: 'closed', revoked: true });
    expect(await stateOf(db)).toBe('closed');
    expect(report).not.toHaveBeenCalled();
    expect((await connect(db)).state).toBe('open');
    expect(madeFor(db)).toHaveLength(2);
  });

  it('an old event changes nothing when Stripe says the platform still has access', async () => {
    const { db, accountId } = await connected('ready');
    expect(await refreshAccount(db.tenantId, accountId, { deauthorized: true })).toEqual({
      state: 'ready',
      revoked: false,
    });
  });

  it('stores closed although the clock of the worker is an hour ahead', async () => {
    const { db, accountId } = await connected('ready');
    const { db: second } = await connected('ready');
    await rig.mock.connect.revokeAccess(accountId);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + HOUR });
    await refreshAccount(db.tenantId, accountId, { deauthorized: true });
    await disconnectAccount(second, actor);
    vi.useRealTimers();
    expect(await stateOf(db)).toBe('closed');
    expect(await stateOf(second)).toBe('closed');
    // The time that was stored is not to come, so the next account is not shut out.
    expect((await rowOf(db))?.checkedAt.getTime()).toBeLessThan(Date.now() + 60_000);
  });
});

describe('looking at the account', () => {
  it('onboarding finished: ready', async () => {
    const { db, accountId } = await connected();
    expect(await refreshAccount(db.tenantId, accountId)).toEqual({ state: 'open', revoked: false });
    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    expect(await refreshAccount(db.tenantId, accountId)).toEqual({
      state: 'ready',
      revoked: false,
    });
    expect(await stateOf(db)).toBe('ready');
  });

  it('restricted after it was ready: limited, its page still opens, and it can be ready again', async () => {
    const { db, accountId } = await connected('limited');
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'limited' });
    const answer = await connect(db);
    expect(answer.state).toBe('limited');
    expect(accountOf(answer.url)).toBe(accountId);
    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'ready' });
  });

  it('cards without payouts, or payouts without cards: open, never ready', async () => {
    const { db, accountId } = await connected();
    for (const change of [
      { cardPayments: true, payouts: false },
      { cardPayments: true, payouts: 'pending' },
      { cardPayments: false, payouts: true },
    ]) {
      await rig.mock.connect.setAccount(accountId, change);
      expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'open' });
      expect(accountOf((await connect(db)).url)).toBe(accountId);
      expect(await stateOf(db)).toBe('open');
    }
    await rig.mock.connect.setAccount(accountId, { cardPayments: true });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'ready' });
  });

  it('losing payouts turns ready into limited, until Stripe pays out again', async () => {
    const { db, accountId } = await connected('ready');
    for (const payouts of [false, 'pending', 'rejected']) {
      await rig.mock.connect.setAccount(accountId, { payouts });
      expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'limited' });
      expect(await stateOf(db)).toBe('limited');
    }
    const answer = await connect(db);
    expect([answer.state, accountOf(answer.url)]).toEqual(['limited', accountId]);
    await rig.mock.connect.setAccount(accountId, { payouts: true });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'ready' });
  });

  it.each<[AccountState, 'open' | 'ready']>([
    ['open', 'open'],
    ['limited', 'ready'],
  ])('losses no longer at Stripe: %s when it was %s', async (state, before) => {
    const { db, accountId } = await connected(before);
    await rig.mock.connect.setAccount(accountId, {
      cardPayments: true,
      payouts: true,
      lossesCollector: 'application',
    });
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state });
    expect(await stateOf(db)).toBe(state);
  });

  it('an older look that arrives later changes nothing and answers the newer state', async () => {
    const { db, accountId } = await connected();
    let release = () => {};
    let held = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holding = new Promise<void>((resolve) => {
      held = resolve;
    });
    let first = true;
    const stop = rig.mock.connect.onRequest(({ op, phase }) => {
      if (op !== 'accounts.read' || phase !== 'done' || !first) return undefined;
      first = false;
      held();
      return released;
    });
    const older = refreshAccount(db.tenantId, accountId);
    await holding;
    await rig.mock.connect.setAccount(accountId, { cardPayments: true, payouts: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await refreshAccount(db.tenantId, accountId)).toMatchObject({ state: 'ready' });
    release();
    expect(await older).toEqual({ state: 'ready', revoked: false });
    stop();
    expect(await stateOf(db)).toBe('ready');
  });

  it('fails when Stripe does not answer or does not know the account, and the state stays', async () => {
    const { db, accountId } = await connected('ready');
    rig.mock.connect.fail('accounts.read', 401);
    await expect(refreshAccount(db.tenantId, accountId)).rejects.toMatchObject({
      name: 'PaymentProviderError',
      kind: 'unavailable',
    });
    rig.mock.connect.fail('accounts.read', 404);
    await expect(refreshAccount(db.tenantId, accountId)).rejects.toMatchObject({ kind: 'refused' });
    expect(await stateOf(db)).toBe('ready');
  });

  it("asks nobody about an account that is not the tenant's current one", async () => {
    const { db, accountId } = await connected();
    const { db: other, accountId: foreign } = await connected('ready');
    const none = await tenant();
    rig.sent.length = 0;
    expect(await refreshAccount(db.tenantId, foreign, { deauthorized: true })).toBeNull();
    expect(await refreshAccount(none.tenantId, accountId)).toBeNull();
    await disconnectAccount(db, actor);
    expect(await refreshAccount(db.tenantId, accountId)).toBeNull();
    expect(rig.sent).toEqual([]);
    expect(await stateOf(db)).toBe('closed');
    expect(await stateOf(other)).toBe('ready');
  });
});

describe('disconnecting', () => {
  it('closes the account with one audit row and one event, and does not call Stripe', async () => {
    const { db, accountId } = await connected('ready');
    rig.sent.length = 0;
    await disconnectAccount(db, actor);
    await disconnectAccount(db, actor);
    expect(rig.sent).toEqual([]);
    expect(await rowOf(db)).toMatchObject({ accountId, state: 'closed' });
    const audit = (await auditOf(db)).filter((a) => a.action === 'payments.account_disconnect');
    expect(audit).toEqual([
      {
        action: 'payments.account_disconnect',
        object_id: db.tenantId,
        detail: { state: 'closed' },
      },
    ]);
    expect(await outboxOf(db)).toContainEqual({
      topic: 'payments.account_disconnected',
      payload: { state: 'closed' },
    });
  });

  it('is followed by a new account, and the old one still finds its tenant', async () => {
    const { db, accountId } = await connected('ready');
    await disconnectAccount(db, actor);
    const answer = await connect(db);
    const [, next] = madeFor(db);
    expect([answer.state, accountOf(answer.url)]).toEqual(['open', next]);
    expect(await rowOf(db)).toMatchObject({ accountId: next, state: 'open', accounts: 2 });
    expect(await platformApi().payment_account_find(accountId)).toMatchObject({
      tenantId: db.tenantId,
      state: 'closed',
    });
    // A late event of the old one asks nobody and touches neither account.
    rig.sent.length = 0;
    expect(await refreshAccount(db.tenantId, accountId, { deauthorized: true })).toBeNull();
    expect(rig.sent).toEqual([]);
    expect(await rowOf(db)).toMatchObject({ accountId: next, state: 'open' });
  });

  it('changes nothing for a tenant without an account', async () => {
    const db = await tenant();
    await disconnectAccount(db, actor);
    expect(await rowOf(db)).toBeNull();
    expect(await auditOf(db)).toEqual([]);
  });

  it('is an error when another account took the place meanwhile, and that one stays', async () => {
    const { db } = await connected('ready');
    const next = `acct_${newId().replaceAll('-', '')}`;
    const api = platformApi();
    const remove = registerPreCommitCheck(async () => {
      const row = await rowOf(db);
      if (!row) throw new Error('no row');
      await api.payment_account_set(db.tenantId, row.accountId, 'closed', row.askedAt);
      await api.payment_account_put(db.tenantId, 'stripe', next);
    });
    try {
      expect(await refusal(disconnectAccount(db, actor))).toBe('payments_account_changed');
    } finally {
      remove();
    }
    expect(await rowOf(db)).toMatchObject({ accountId: next, state: 'open' });
    expect((await auditOf(db)).map((a) => a.action)).toEqual(['payments.account_connect']);
  });
});
