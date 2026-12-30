// What staff are told about accounts and about one customer (TADMS26c): each state of a request against
// its schema, who is waited for, the pause, the Page, what may be done, and what must never come out.
import {
  ACCOUNT_REASONS,
  accountDetailSchema,
  accountEntrySchema,
  accountRowSchema,
} from '@erp/api-contract-admin';
import type { AdsClosedAccount } from '@erp/db';
import { managedText, REQUEST_STATES } from '@erp/server';
import { describe, expect, it } from 'vitest';
import {
  type AccountDetailFacts,
  type AccountFacts,
  accountDetailOf,
  accountRowOf,
} from '../../src/advertising/account-views.ts';
import type { TaskFacts } from '../../src/advertising/views.ts';
import {
  ACCOUNT,
  accountFacts,
  BAKERY,
  balanceOf,
  D,
  EXTERNAL,
  H,
  MARKER,
  MARKS,
  moneyFacts,
  request,
  row,
  T1,
  T2,
  time,
  uuid,
} from './view-facts.ts';

const view = (more: Partial<AccountFacts> = {}) => {
  const out = accountRowOf(accountFacts(more));
  expect(accountRowSchema.parse(out)).toEqual(out);
  return out;
};

const closed = (more: Partial<AdsClosedAccount> = {}): AdsClosedAccount => ({
  slotId: uuid(8),
  platform: 'tiktok',
  externalId: EXTERNAL,
  tenantId: T1,
  currency: 'EUR',
  since: time(D),
  readAt: time(2 * D),
  readOkAt: time(2 * D),
  failedSince: null,
  newMinor: 5,
  newAt: time(2 * D),
  running: 1,
  capped: false,
  ...more,
});

const detailFacts = (more: Partial<AccountDetailFacts> = {}): AccountDetailFacts => ({
  tenant: BAKERY,
  spendingRefused: 'no_invoice_comparison',
  missingKeys: [{ key: 'advertising.managed', name: 'Managed advertising' }],
  details: {
    members: {
      legal_name: { value: 'Bakery GmbH', source: 'tenant' },
      country: { value: 'DE', source: 'entity' },
      trade: { value: 'locksmith', source: 'staff' },
      phone: { value: null, source: null },
    } as AccountDetailFacts['details']['members'],
    version: 3,
    tradeAllowed: 'locksmith',
  },
  heldTrades: ['locksmith'],
  money: { currency: 'EUR', receivedMinor: 500_00, freeMinor: 120_00 },
  accounts: [accountFacts({ request: request({ state: 'waiting', reason: 'funds' }) })],
  deposits: [moneyFacts()],
  tasks: [],
  mayManage: true,
  mayMoney: true,
  now: time(20 * D),
  ...more,
});
const detail = (more: Partial<AccountDetailFacts> = {}) => {
  const out = accountDetailOf(detailFacts(more));
  expect(accountDetailSchema.parse(out)).toEqual(out);
  return out;
};
const entry = (more: Partial<AccountFacts> = {}) => {
  const found = detail({ accounts: [accountFacts(more)] }).accounts.find(
    (one) => one.platform === (more.platform ?? 'tiktok'),
  );
  if (!found) throw new Error('no entry');
  expect(accountEntrySchema.parse(found)).toEqual(found);
  return found;
};

describe('accountRowOf', () => {
  const at = time(D);
  const reasonSince = { reason: 'funds', reasonSince: at } as const;
  it.each(REQUEST_STATES)('a request %s', (state) => {
    const out = view({
      request: request({
        state,
        ...(state === 'waiting' ? reasonSince : {}),
        leaveAt: state === 'leaving' ? at : null,
        barredAt: state === 'refused' ? at : null,
      }),
    });
    const since = {
      waiting: at,
      ready: null,
      sending: time(H),
      unknown: time(H),
      made: time(3 * H),
      open: time(4 * H),
      refused: at,
      leaving: at,
      left: null,
    };
    const whyNot = { sending: 'under_way', unknown: 'in_doubt', left: 'done' }[state as 'left'];
    expect(out).toMatchObject({
      state,
      stateText: managedText(`account_state.${state}`),
      reason: state === 'waiting' ? 'funds' : null,
      since: since[state],
      waitsFor: state === 'waiting' ? 'tenant' : null,
      whyNot: whyNot ?? null,
      mayAct: whyNot === undefined,
    });
  });

  it('never asked for, and closed', () => {
    expect(view({ request: null, money: null })).toMatchObject({
      state: 'none',
      since: null,
      leftAtMostMinor: null,
      leftAtMostText: null,
      whyNot: 'no_account',
      accountId: null,
    });
    const gone = view({
      tenant: null,
      request: null,
      money: null,
      closed: closed({ tenantId: null }),
    });
    expect(gone).toMatchObject({
      tenantId: null,
      accountId: null,
      externalId: EXTERNAL,
      state: 'closed',
      since: time(D),
      leftAtMostMinor: null,
      closed: { newMinor: 5, running: 1 },
      whyNot: 'closed',
    });
  });

  it('a slot that lost its customer is shown beside the request that has its account', () => {
    const out = view({ closed: closed({ tenantId: null }) });
    expect(out).toMatchObject({ tenantId: T1, state: 'closed', externalId: EXTERNAL });
  });

  it('nothing read whole says nothing of what was spent', () => {
    const of = (more: Partial<AdsClosedAccount>, currency: string | null = null) =>
      view({ request: null, money: null, currency, closed: closed(more) }).closed;
    expect(of({ readOkAt: null, newMinor: 0, running: null }, 'EUR')).toMatchObject({
      newMinor: null,
      newAt: null,
      running: null,
    });
    expect(of({ currency: null })).toMatchObject({ newMinor: null });
    expect(of({ newMinor: 0 })).toMatchObject({ newMinor: 0 });
  });

  it('an amount of another currency is never shown in the currency of the row', () => {
    const usd = moneyFacts({
      currency: 'USD',
      deposits: [row(100_00, { currency: 'USD' })],
      spentMinor: 30_00,
    });
    expect(view({ money: usd })).toMatchObject({ currency: 'EUR', leftAtMostMinor: null });
    const slot = closed({ currency: 'USD' });
    expect(view({ request: null, money: null, closed: slot })).toMatchObject({
      currency: 'EUR',
      closed: { newMinor: null, newAt: null, running: 1 },
    });
    const alone = view({ request: null, money: null, currency: null, closed: slot });
    expect(alone).toMatchObject({ currency: 'USD', closed: { newMinor: 5 } });
    // The slot names none: the account has one all the same.
    const bare = closed({ currency: null });
    expect(view({ request: null, money: null, closed: bare }).closed?.newMinor).toBe(5);
  });

  it('what is left is at most, and only where money of ours can lie', () => {
    expect(view()).toMatchObject({ leftAtMostMinor: 70_00, leftAtMostText: expect.any(String) });
    expect(view({ spentMinor: null, money: moneyFacts({ spentMinor: null }) })).toMatchObject({
      leftAtMostMinor: null,
    });
    expect(view({ platform: 'google', request: null, money: null }).leftAtMostText).toBeNull();
    expect(
      view({ platform: 'google', request: request({ platform: 'google' }), money: null })
        .leftAtMostText,
    ).toBeNull();
  });

  it.each(ACCOUNT_REASONS)('waits for %s', (reason) => {
    const out = view({ request: request({ state: 'waiting', reason, reasonSince: time(D) }) });
    const tenant = ['not_started', 'details', 'identity', 'funds'];
    const nobody = ['stopped', 'old_account', 'quota', 'slot'];
    const who = tenant.includes(reason) ? 'tenant' : nobody.includes(reason) ? null : 'staff';
    expect([out.reason, out.waitsFor]).toEqual([reason, who]);
  });

  it('an open task says who is waited for', () => {
    const task = (who: 'staff' | 'tenant', code = 'x', platform: 'tiktok' | 'meta' = 'tiktok') => ({
      tenantId: T1,
      platform,
      for: who,
      code,
    });
    const made = { request: request({ state: 'made' }) };
    expect(view({ ...made, openTasks: [task('tenant')] }).waitsFor).toBe('tenant');
    expect(view({ ...made, openTasks: [task('tenant'), task('staff')] }).waitsFor).toBe('staff');
    expect(view({ ...made, openTasks: [task('staff', 'x', 'meta')] }).waitsFor).toBeNull();
    // A doubt that nobody could read for a day, and a refusal: both are for staff to answer.
    const answers = { unknown: 'account_unclear', refused: 'refused', leaving: 'close_by_hand' };
    for (const [state, code] of Object.entries(answers)) {
      const facts = { request: request({ state: state as 'unknown' }) };
      expect(view({ ...facts, openTasks: [task('staff', code)] }).waitsFor, state).toBe('staff');
      expect(view(facts).waitsFor, state).toBeNull();
    }
    const identity = { state: 'waiting', reason: 'identity', reasonSince: time(D) } as const;
    const check = [task('staff', 'page_check')];
    expect(view({ request: request(identity), openTasks: check }).waitsFor).toBe('staff');
  });

  it('the pause: the one that must end first, of the older of one cause', () => {
    const stop = (cause: string, at = 0) => ({
      tenantId: T1,
      cause,
      since: time(at),
      endsWhen: 'staff',
    });
    const of = (...stops: ReturnType<typeof stop>[]) => view({ stops }).pause?.cause ?? null;
    expect(of()).toBeNull();
    expect(of(stop('funds'), stop('unpaid'))).toBe('unpaid');
    expect(of(stop('limit'), stop('staff'))).toBe('staff');
    expect(of(stop('plan_over'), stop('module_off'))).toBe('module_off');
    expect(of(stop('funds'), stop(MARKS))).toBe('unknown');
    expect(view({ stops: [stop('funds', D), stop('funds', H)] }).pause?.since).toBe(time(H));
    expect(view({ stops: [stop('funds')], request: null, money: null }).pause).toBeNull();
  });

  it('how well it is protected is asked, not computed', () => {
    expect(view()).not.toHaveProperty('protection');
    const of = (kind: string, reason: string | null, reasonText: string | null) =>
      view({ protection: { kind, reason, reasonText } }).protection;
    expect(of('guard', 'no_cap', 'The platform has no cap.')).toMatchObject({
      kind: 'guard',
      kindText: managedText('protection.guard'),
      reason: 'no_cap',
      reasonText: 'The platform has no cap.',
    });
    expect(of(MARKS, MARKS, MARKS)).toMatchObject({ kind: 'unknown', reason: null });
    expect(of('guard', 'no_cap', null)).toMatchObject({ reason: null, reasonText: null });
  });
});

describe('an entry of accounts.get', () => {
  it('the name to type while the account may still be made or found', () => {
    const name = `Bakery GmbH [${MARKER}]`;
    for (const state of REQUEST_STATES) {
      const typed = ['waiting', 'ready', 'sending', 'unknown'].includes(state);
      const more = state === 'waiting' ? { reason: 'by_hand' as const } : {};
      expect(entry({ request: request({ state, ...more }) }).nameToType).toBe(typed ? name : null);
    }
  });

  it('the facts of the request', () => {
    const out = entry({
      request: request({
        state: 'refused',
        hold: true,
        barredAt: time(D),
        error: { class: 'policy', code: 'X1', message: MARKS },
      }),
    });
    expect(out).toMatchObject({
      madeHow: 'api',
      madeHowText: 'Made by our server',
      hold: true,
      barred: true,
      sentAt: time(H),
      lookedAt: time(2 * H),
      nextLookAt: time(3 * D),
      madeAt: time(3 * H),
      openedAt: time(4 * H),
      leaveAt: null,
      error: { class: 'policy', code: 'X1' },
      spentMinor: 30_00,
      page: null,
    });
  });

  it('what may be done in each state', () => {
    const of = (state: Parameters<typeof request>[0] & {}, more: Partial<AccountFacts> = {}) =>
      Object.values(entry({ request: request(state), ...more }).actions).map((a) => a.whyNot);
    // request, hold, enter, enterPage, addTask, close, closeByForce
    const done = (...list: (string | null)[]) => list;
    expect(of({ state: 'ready' })).toEqual(done('done', null, null, null, null, null, null));
    // Asked for, and no account yet: "there is an account" would be wrong.
    expect(of({ state: 'waiting', reason: 'funds', externalId: null })[0]).toBe('done');
    expect(of({ state: 'sending' })).toEqual(
      done('under_way', 'under_way', 'under_way', null, null, 'under_way', null),
    );
    expect(of({ state: 'unknown', externalId: null })).toEqual(
      done('in_doubt', null, null, 'no_account', null, 'use_force', null),
    );
    expect(of({ state: 'open' })).toEqual(
      done('account_exists', 'account_exists', 'account_exists', null, null, null, null),
    );
    expect(of({ state: 'leaving' })).toEqual(
      done(null, 'account_exists', 'account_exists', null, null, null, null),
    );
    expect(of({ state: 'left', barredAt: time(D) })).toEqual(
      done(null, 'no_account', 'no_account', 'no_account', null, 'done', 'done'),
    );
    const none = entry({ request: null, money: null }).actions;
    expect([none.request.mayAct, none.close.whyNot, none.closeByForce.whyNot]).toEqual([
      true,
      'no_account',
      'no_account',
    ]);
    expect(of({ state: 'open' }, { mayManage: false })).toEqual([
      'account_exists',
      'account_exists',
      'account_exists',
      'no_right',
      'no_right',
      'no_right',
      'no_right',
    ]);
    expect(of({ state: 'open' }, { mayMoney: false }).at(-1)).toBe('no_right');
  });

  it('a platform without a Page takes none', () => {
    const google = { platform: 'google' as const, request: request({ platform: 'google' }) };
    expect(entry({ ...google, money: null }).actions.enterPage.whyNot).toBe('not_found');
  });

  it('the Page with its name and the proof that holds now', () => {
    const page = {
      identityId: 'p1',
      identityState: 'granted' as const,
      identityAskedAt: time(H),
      identityWanted: { id: 'p1', name: 'Our Page', proof: null, at: time(0) },
    };
    const signed = {
      identityProof: 'signed_in' as const,
      identityProvedFrom: time(19 * D),
      identitySignedFrom: time(19 * D),
      identitySignedAt: time(20 * D - H),
    };
    expect(entry({ request: request({ ...page, ...signed }) }).page).toMatchObject({
      id: 'p1',
      name: 'Our Page',
      state: 'granted',
      askedAt: time(H),
      proof: 'signed_in',
      provedFrom: time(19 * D),
      provedUntil: expect.any(String),
    });
    // A proof that has run out is none.
    const old = { ...signed, identitySignedAt: time(2 * D), identityProvedFrom: time(2 * D) };
    const stale = entry({ request: request({ ...page, ...old, identitySignedFrom: time(2 * D) }) });
    expect(stale.page).toMatchObject({ proof: null, provedFrom: null, provedUntil: null });
    const staff = { identityStaffAt: time(19 * D), identityProvedFrom: time(19 * D) };
    expect(entry({ request: request({ ...page, ...staff }) }).page?.proof).toBe('staff');
    const other = { id: 'p2', name: 'ZZNAME', proof: null, at: time(0) };
    expect(entry({ request: request({ ...page, identityWanted: other }) }).page?.name).toBeNull();
  });
});

describe('accountDetailOf', () => {
  it('fills the customer, the data and every platform', () => {
    const out = detail();
    expect(out).toMatchObject({
      tenantName: 'Bakery GmbH',
      spendingRefused: { code: 'no_invoice_comparison' },
      missingKeys: [{ key: 'advertising.managed' }],
      detailsVersion: 3,
      changeDetails: { mayAct: true },
      trade: { key: 'locksmith', held: true, allowed: true },
      money: { currency: 'EUR', receivedMinor: 500_00, freeMinor: 120_00 },
    });
    expect(out.accounts.map((a) => [a.platform, a.state])).toEqual([
      ['google', 'none'],
      ['meta', 'none'],
      ['microsoft', 'none'],
      ['tiktok', 'waiting'],
      ['linkedin', 'none'],
    ]);
    const member = (name: string) => out.details.find((d) => d.member === name);
    expect(member('trade')).toMatchObject({ value: 'locksmith', sourceText: expect.any(String) });
    expect(member('trade')?.valueText).not.toBe('locksmith');
    expect(member('phone')).toMatchObject({ value: null, source: null, needed: false });
    expect(member('city')).toMatchObject({ value: null, needed: true });
    expect(member('postal_code')?.needed).toBe(false);
    expect(out.deposits).toHaveLength(1);
    expect(detail({ mayManage: false }).changeDetails.whyNot).toBe('no_right');
    expect(detail({ heldTrades: [] }).trade).toMatchObject({ held: false, allowed: true });
    // Allowed is one trade, not the customer: after a change staff look again.
    const { details } = detailFacts();
    const changed = detail({ details: { ...details, tradeAllowed: 'bakery' } });
    expect(changed.trade).toMatchObject({ held: true, allowed: false });
  });

  it('money that is not known stays unknown', () => {
    const of = (money: AccountDetailFacts['money']) => detail({ money }).money;
    expect(of({ currency: 'EUR', receivedMinor: null, freeMinor: 0 })).toMatchObject({
      receivedMinor: null,
      freeMinor: null,
    });
    expect(of({ currency: null, receivedMinor: 5, freeMinor: 5 })).toMatchObject({
      receivedMinor: null,
      freeMinor: null,
    });
  });

  it('an older closed account stands beside the present request', () => {
    const old = accountFacts({ request: null, money: null, closed: closed() });
    const alone = detail({ accounts: [old] }).accounts.filter((a) => a.platform === 'tiktok');
    expect(alone.map((a) => [a.state, a.actions.request.whyNot])).toEqual([
      ['closed', 'closed'],
      ['none', null],
    ]);
  });

  it('no text of a column comes out but in the member made for it', () => {
    const out = detail({
      accounts: [
        accountFacts({
          request: request({
            state: 'waiting',
            reason: MARKS as never,
            error: { class: MARKS, code: MARKS, message: MARKS },
            advertiser: { name: MARKS },
            identityId: 'p1',
            identityState: 'asked',
            identityWanted: { id: 'p1', name: 'ZZPAGE', token: MARKS },
          }),
          stops: [{ tenantId: T1, cause: MARKS, since: time(0), endsWhen: MARKS }],
          protection: { kind: MARKS, reason: MARKS, reasonText: MARKS },
          openTasks: [{ tenantId: T1, platform: 'tiktok', for: 'staff', code: MARKS }],
        }),
      ],
      deposits: [
        moneyFacts({
          deposits: [row(100, { note: 'ZZNOTE', error: { class: MARKS, message: MARKS } })],
          stops: [{ tenantId: T1, cause: MARKS, since: time(0), endsWhen: MARKS }],
        }),
      ],
    });
    const text = JSON.stringify(out);
    expect(text).not.toMatch(/ZZMESSAGE|ZZTOKEN|7654321|ZZNAME/);
    expect(text.split('ZZNOTE')).toHaveLength(2);
    expect(out.deposits[0]?.rows[0]?.note).toBe('ZZNOTE');
    expect(out.accounts.find((a) => a.platform === 'tiktok')?.page?.name).toBe('ZZPAGE');
  });

  it('the legal name stands in the name to type and in the data alone', () => {
    const facts = detailFacts();
    facts.details.members = {
      ...facts.details.members,
      legal_name: { value: 'ZZNAME', source: 'tenant' },
    };
    const out = accountDetailOf({
      ...facts,
      accounts: [accountFacts({ legalName: 'ZZNAME', request: request({ state: 'ready' }) })],
    });
    expect(JSON.stringify(out).split('ZZNAME')).toHaveLength(4);
    expect(out.accounts.find((a) => a.platform === 'tiktok')?.nameToType).toContain('ZZNAME');
    expect(view({ legalName: 'ZZNAME' })).not.toHaveProperty('nameToType');
    expect(JSON.stringify(view({ legalName: 'ZZNAME' }))).not.toContain('ZZNAME');
  });

  const task = (tenantId: string | null): TaskFacts => ({
    task: {
      id: uuid(30),
      tenantId,
      platform: 'tiktok',
      for: 'staff',
      code: 'smart_plus',
      params: {},
      subject: ACCOUNT,
      state: 'open',
      count: 1,
      openedAt: time(0),
      lastAt: time(0),
      doneAt: null,
      answer: null,
      note: null,
    },
    tenant: tenantId === null ? null : { id: tenantId, name: 'x' },
    doneBy: null,
    requestRead: false,
    request: null,
    about: null,
    centerCurrency: null,
    mayManage: true,
  });

  it('throws for a row of another customer at every place', () => {
    const other = { id: T2, name: 'ZZOTHER' };
    const stop = { tenantId: T2, cause: 'funds', since: time(0), endsWhen: null };
    const foreignMoney = moneyFacts({
      tenant: other,
      deposits: [row(5, { tenantId: T2 })],
      balance: balanceOf({ tenantId: T2 }),
    });
    const places: Partial<AccountFacts>[] = [
      { tenant: other, request: request({ tenantId: T2 }), money: foreignMoney },
      { request: request({ tenantId: T2 }) },
      { closed: closed({ tenantId: T2 }) },
      { money: foreignMoney },
      { money: moneyFacts({ deposits: [row(5, { tenantId: T2 })] }) },
      { money: moneyFacts({ balance: balanceOf({ tenantId: T2 }) }) },
      // Money beside no request: no figure of it is shown, and it is looked at all the same.
      { request: null, money: moneyFacts({ deposits: [row(5, { tenantId: T2 })] }) },
      // A slot that names nobody, and no request that says whose it was.
      { request: null, money: null, closed: closed({ tenantId: null }) },
      { stops: [stop] },
      { request: null, money: null, stops: [stop] },
      { openTasks: [{ tenantId: T2, platform: 'tiktok', for: 'staff', code: 'x' }] },
    ];
    for (const [at, place] of places.entries()) {
      const facts = detailFacts({ accounts: [accountFacts(place)] });
      expect(() => accountDetailOf(facts), `place ${at}`).toThrow(/another customer/);
      expect(() => accountDetailOf(facts)).not.toThrow(/ZZ/);
    }
    for (const [at, place] of places.slice(1).entries()) {
      expect(() => accountRowOf(accountFacts(place)), `row ${at}`).toThrow(/another customer/);
    }
    const whole: Partial<AccountDetailFacts>[] = [
      { deposits: [foreignMoney] },
      { deposits: [moneyFacts({ stops: [stop] })] },
      { tasks: [task(T2)] },
      { tasks: [task(null)] },
    ];
    for (const place of whole) {
      expect(() => accountDetailOf(detailFacts(place))).toThrow(/another customer/);
    }
    expect(detail({ tasks: [task(T1)] }).tasks).toHaveLength(1);
  });

  it('throws for a row of another account or platform', () => {
    for (const place of [
      { request: request({ platform: 'meta' }) },
      { closed: closed({ platform: 'meta' }) },
      { closed: closed({ externalId: '1' }) },
      { request: null, closed: closed({ externalId: '1' }) },
      { money: moneyFacts({ accountId: uuid(9), deposits: [], balance: null }) },
    ] satisfies Partial<AccountFacts>[]) {
      expect(() => accountRowOf(accountFacts(place))).toThrow(/another account/);
    }
  });
});
