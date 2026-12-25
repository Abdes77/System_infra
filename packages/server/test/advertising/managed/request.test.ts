// The states of a request (Q41.1220; TADM contract section 6, points 17 and 18): the spec's table
// row by row and every pair that is not in it, one winner of two workers, what counts as sent, who
// is barred and how that ends, and a new round on a row in which every column is filled.
import { CAPABILITIES } from '@erp/ads';
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  barRequest,
  beginAgain,
  beginAgainChange,
  changeReason,
  claimColumns,
  lockRequest,
  type MoveInput,
  moveRequest,
  newRequest,
  newRequestChange,
  RequestMovedError,
  type RequestSet,
  type RequestState,
  readRequest,
  readRequests,
  requestChange,
  wantRequest,
} from '../../../src/advertising/managed/request.ts';
import { MANAGED_PLATFORMS } from '../../../src/advertising/managed/rules.ts';
import { managedCase } from './attacks/cases.ts';
import {
  actor,
  inTx,
  later,
  type ManagedTenant,
  managedTenant,
  NOW,
  purgeManagedTenants,
  type RawRequest,
} from './support.ts';

afterAll(purgeManagedTenants);

/** The table of the spec, line by line: from, to. */
const SPEC: [from: RequestState[], to: RequestState[]][] = [
  [['waiting'], ['ready']],
  [['ready'], ['waiting']],
  [['waiting', 'ready'], ['refused']],
  [['ready'], ['sending']],
  [['sending'], ['ready']],
  [['sending'], ['made', 'unknown', 'waiting', 'refused']],
  [['unknown'], ['made', 'ready', 'waiting']],
  [['waiting', 'ready', 'unknown'], ['made']],
  [['made'], ['open']],
  [['made'], ['refused']],
  [['made', 'open'], ['leaving']],
  [['leaving'], ['open', 'made']],
  [['leaving'], ['left']],
  [['waiting', 'ready', 'refused'], ['left']],
  [['waiting', 'ready', 'refused'], ['leaving']],
  [['unknown'], ['left']],
];
const STATES: RequestState[] = [
  'waiting',
  'ready',
  'sending',
  'unknown',
  'made',
  'open',
  'refused',
  'leaving',
  'left',
];
const PAIRS = [
  ...new Set(SPEC.flatMap(([from, to]) => from.flatMap((f) => to.map((t) => `${f} ${t}`)))),
].map((pair) => pair.split(' ') as [RequestState, RequestState]);

const ACCOUNT = { external_id: '1111111111', made_how: 'api' };
const BEFORE = later(-60);
/** A row in `state` as the moves leave it, with an account where the state has one. */
const rowIn = (state: RequestState, to?: RequestState): RawRequest => {
  const row: RawRequest = { state, attempt: 1, sent_at: BEFORE };
  if (state === 'waiting') Object.assign(row, { reason: 'funds', reason_since: BEFORE });
  if (state === 'refused') row.barred_at = BEFORE;
  if (state === 'made' || state === 'open') Object.assign(row, ACCOUNT, { made_at: BEFORE });
  if (state === 'open') row.opened_at = BEFORE;
  if (state === 'leaving') Object.assign(row, ACCOUNT, { made_at: BEFORE, leave_at: BEFORE });
  if (state === 'leaving' && to === 'open') row.opened_at = BEFORE;
  if (to === 'leaving') Object.assign(row, ACCOUNT);
  return row;
};
/** What a caller gives with a move to `to`. */
const giving = (from: RequestState, to: RequestState): Partial<MoveInput> & { set: RequestSet } => {
  const set: RequestSet = {};
  if (to === 'waiting') set.reason = 'slot';
  if (from === 'sending' && to === 'ready') set.nextAt = later(5);
  if (to === 'made') Object.assign(set, { externalId: '1111111111', madeHow: 'api' });
  if (from === 'leaving') delete set.externalId;
  if (to !== 'leaving' && to !== 'left') return { set };
  return { set, closedBy: from === 'unknown' ? 'staff' : 'job' };
};
const move = (from: RequestState, to: RequestState, over: Partial<MoveInput> = {}): MoveInput => ({
  platform: 'google',
  from,
  attempt: 1,
  to,
  now: NOW,
  ...giving(from, to),
  ...over,
});

/** A fresh tenant whose request at google is in this state. */
async function withRequest(row: RawRequest): Promise<ManagedTenant> {
  const t = await managedTenant();
  await t.put('google', row);
  return t;
}
const codeOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'no error was thrown',
    (e: { code?: unknown }) => e.code ?? e,
  );
/** Runs `input` on a row and gives the code it is refused with; the row must not have changed. */
async function refusedWith(row: RawRequest, input: MoveInput): Promise<unknown> {
  const t = await withRequest(row);
  const old = await t.raw('google');
  const code = await codeOf(commitChange(t.db, requestChange(actor, input)));
  expect(await t.raw('google')).toEqual(old);
  expect(await t.audit()).toEqual([]);
  return code;
}

// Holds the dependency until code of managed/ uses it; TADMS06b moves it into rules.test.ts.
it('the kernel of advertising can be imported here, and has a managed way at our five platforms', () => {
  const possible = Object.values(CAPABILITIES).filter((c) => c.managed.possible);
  expect(possible.map((c) => c.platform).sort()).toEqual([...MANAGED_PLATFORMS].sort());
});

describe('the table', () => {
  it.each(PAIRS)('%s to %s: one row, one audit entry, one event', async (from, to) => {
    const t = await withRequest(rowIn(from, to));
    const moved = await commitChange(t.db, requestChange(actor, move(from, to)));
    expect([moved.before?.state, moved.after.state]).toEqual([from, to]);
    expect(await readRequest(t.db, 'google')).toEqual(moved.after);
    const reason = to === 'waiting' ? 'slot' : null;
    const attempt = to === 'sending' ? 2 : 1;
    expect(moved.after).toMatchObject({
      reason,
      reasonSince: to === 'waiting' ? NOW : null,
      attempt,
    });
    expect(await t.audit()).toEqual([
      {
        action: `advertising.request.${to}`,
        object_id: 'google',
        detail: { platform: 'google', reason, round: 1, attempt },
      },
    ]);
    expect(await t.events()).toEqual([{ platform: 'google', state: to, reason }]);
  });

  it('starts with waiting, and there is one request for a platform', async () => {
    const t = await managedTenant();
    const input = {
      platform: 'meta',
      marker: 'aaaaaaaa2222',
      wantedBy: 'asked',
      now: NOW,
    } as const;
    const { before, after } = await commitChange(t.db, newRequestChange(actor, input));
    expect(before).toBeNull();
    expect(after).toMatchObject({
      platform: 'meta',
      marker: 'aaaaaaaa2222',
      wantedBy: 'asked',
      state: 'waiting',
      reason: 'not_started',
      reasonSince: NOW,
      round: 1,
      attempt: 0,
      barredAt: null,
    });
    expect(after.accountId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await inTx(t.db, (tx) => newRequest(tx, input))).toBeNull();
    await expect(commitChange(t.db, newRequestChange(actor, input))).rejects.toThrow(
      RequestMovedError,
    );
    expect(await readRequests(t.db)).toEqual([after]);
    expect(await t.audit()).toHaveLength(1);
  });

  it.each(['left', 'refused'] as const)('%s to waiting is a new round only', async (state) => {
    const row = { ...rowIn(state), barred_at: null };
    expect(await refusedWith(row, move(state, 'waiting'))).toBe('new_round');
    const t = await withRequest(row);
    const again = { platform: 'google', round: 1, marker: 'bbbbbbbb3333', now: NOW } as const;
    const { after } = await commitChange(t.db, beginAgainChange(actor, again));
    expect(after).toMatchObject({ state: 'waiting', round: 2, attempt: 0, marker: 'bbbbbbbb3333' });
    expect(await t.audit()).toEqual([
      {
        action: 'advertising.request.waiting',
        object_id: 'google',
        detail: { platform: 'google', reason: 'not_started', round: 2, attempt: 0 },
      },
    ]);
  });

  it('refuses every other pair, also a state and itself', async () => {
    const allowed = new Set([...PAIRS.map(String), 'left,waiting', 'refused,waiting']);
    const others = STATES.flatMap((from) => STATES.map((to) => [from, to] as const)).filter(
      (pair) => !allowed.has(String(pair)),
    );
    // The table has 31 pairs between two states: 29 moves and the two that begin a new round.
    expect(others).toHaveLength(81 - 31);
    // Refused before the database is asked: a transaction that fails on any use.
    const none = {
      tenantId: newId(),
      query: async () => {
        throw new Error('the database was asked');
      },
    };
    for (const [from, to] of others) {
      expect(await codeOf(moveRequest(none, move(from, to)))).toBe('not_a_transition');
    }
    const odd = { ...move('ready', 'waiting'), from: 'toString' as RequestState };
    expect(await codeOf(moveRequest(none, odd))).toBe('not_a_transition');
  });
});

describe('a move', () => {
  it('works in the transaction of the caller, and goes with it', async () => {
    const t = await withRequest(rowIn('ready'));
    const old = await t.raw('google');
    const work = inTx(t.db, async (tx) => {
      const moved = await moveRequest(tx, move('ready', 'sending'));
      expect(moved?.after.state).toBe('sending');
      expect((await lockRequest(tx, 'google'))?.state).toBe('sending');
      throw new Error('the caller fails');
    });
    await expect(work).rejects.toThrow('the caller fails');
    expect(await t.raw('google')).toEqual(old);
  });

  it('answers null when the row is not as it was read', async () => {
    const t = await withRequest(rowIn('sending'));
    const old = await t.raw('google');
    const tries: MoveInput[] = [
      move('ready', 'sending'),
      move('sending', 'unknown', { attempt: 2 }),
      move('sending', 'unknown', { sentAt: later(-59) }),
      move('sending', 'unknown', { platform: 'meta' }),
    ];
    for (const input of tries) {
      expect(await inTx(t.db, (tx) => moveRequest(tx, input))).toBeNull();
      await expect(commitChange(t.db, requestChange(actor, input))).rejects.toThrow(
        RequestMovedError,
      );
    }
    expect(await t.raw('google')).toEqual(old);
    expect([await t.audit(), await t.events()]).toEqual([[], []]);
    const right = move('sending', 'unknown', { sentAt: BEFORE });
    expect(await inTx(t.db, (tx) => moveRequest(tx, right))).not.toBeNull();
  });

  it('lets one of two connections win, 50 times', async () => {
    const t = await withRequest({ state: 'ready' });
    for (let round = 0; round < 50; round++) {
      const claim = () =>
        commitChange(t.db, requestChange(actor, move('ready', 'sending', { attempt: round })));
      const ends = await Promise.allSettled([claim(), claim()]);
      const lost = ends.filter((e) => e.status === 'rejected');
      expect(lost).toHaveLength(1);
      expect(lost[0]?.reason).toBeInstanceOf(RequestMovedError);
      const back = move('sending', 'ready', { attempt: round + 1 });
      await commitChange(t.db, requestChange(actor, back));
    }
    expect(await t.raw('google')).toMatchObject({ state: 'ready', attempt: 50 });
    expect(await t.audit()).toHaveLength(100);
  });

  it('writes what the caller sets, and only what is the caller’s', async () => {
    const t = await withRequest(rowIn('sending'));
    const set = {
      externalId: '7111111111111111111',
      parentExternalId: '99',
      madeHow: 'api',
      advertiser: { country: 'DE' },
      nextAt: later(5),
    } as const;
    const { after } = await commitChange(
      t.db,
      requestChange(actor, move('sending', 'made', { set })),
    );
    expect(after).toMatchObject({ ...set, madeAt: NOW, sentAt: BEFORE });
    for (const own of ['state', 'attempt', 'round', 'barredAt', 'identityId', 'x = 1; --']) {
      const bad = move('sending', 'unknown', { set: { [own]: 1 } as RequestSet });
      expect(await refusedWith(rowIn('sending'), bad)).toBe('set');
    }
  });

  it('refuses a reason where none belongs, and waiting without one', async () => {
    const reason = 'slot' as const;
    expect(await refusedWith(rowIn('waiting'), move('waiting', 'ready', { set: { reason } }))).toBe(
      'reason',
    );
    for (const set of [{}, { reason: 'unsupported' as typeof reason }]) {
      expect(await refusedWith(rowIn('ready'), move('ready', 'waiting', { set }))).toBe('reason');
    }
  });

  it('takes a member that is undefined as not given', async () => {
    const none: RequestSet = { externalId: undefined };
    const noAccount = { ...rowIn('waiting', 'leaving'), external_id: null };
    expect(await refusedWith(noAccount, move('waiting', 'leaving', { set: none }))).toBe(
      'no_account',
    );
    const noHow: RequestSet = { externalId: '1', madeHow: undefined };
    expect(await refusedWith(rowIn('unknown'), move('unknown', 'made', { set: noHow }))).toBe(
      'no_account',
    );
    const t = await withRequest(rowIn('sending'));
    const back = move('sending', 'ready', { set: { ...none, nextAt: later(5) } });
    const { after } = await commitChange(t.db, requestChange(actor, back));
    expect(after).toMatchObject({ state: 'ready', externalId: null });
    const has = await withRequest(rowIn('made'));
    const open = move('made', 'open', { set: none });
    const opened = await commitChange(has.db, requestChange(actor, open));
    expect(opened.after.externalId).toBe('1111111111');
  });

  it('refuses a time that is no instant in UTC', async () => {
    const t = await withRequest(rowIn('ready'));
    for (const now of ['2027-03-01', '2027-03-01T10:00:00+01:00', '2027-13-01T10:00:00Z', '']) {
      const work = inTx(t.db, (tx) => moveRequest(tx, move('ready', 'sending', { now })));
      await expect(work).rejects.toThrow('not an instant');
    }
  });
});

describe('what counts as sent', () => {
  it('counts a claim, sets its counted reads back, and takes back what never went out', async () => {
    const t = await withRequest({
      ...rowIn('ready'),
      missing_reads: 2,
      paused_seconds: 900,
      last_complete_at: BEFORE,
      looked_at: BEFORE,
    });
    const claim = (attempt: number, now: string, set: RequestSet = {}) =>
      commitChange(t.db, requestChange(actor, move('ready', 'sending', { attempt, now, set })));
    const back = (over: Partial<MoveInput>) =>
      commitChange(t.db, requestChange(actor, move('sending', 'ready', over)));
    const zero = { missingReads: 0, pausedSeconds: 0, lastCompleteAt: null, lookedAt: null };

    const second = await claim(1, NOW, { ...claimColumns(NOW), advertiser: { country: 'DE' } });
    expect(second.after).toMatchObject({ ...zero, attempt: 2, sentAt: NOW });
    // `rate`: it was sent.
    expect((await back({ attempt: 2 })).after).toMatchObject({ attempt: 2, sentAt: NOW });
    // `not_sent`: it was not.
    expect((await claim(2, later(9))).after).toMatchObject({ attempt: 3, sentAt: later(9) });
    expect((await back({ attempt: 3, unsent: true })).after.attempt).toBe(2);
  });

  it('has no instant of sending when nothing was ever sent', async () => {
    const t = await withRequest({ state: 'ready' });
    await commitChange(t.db, requestChange(actor, move('ready', 'sending', { attempt: 0 })));
    const back = move('sending', 'ready', { unsent: true });
    const { after } = await commitChange(t.db, requestChange(actor, back));
    expect(after).toMatchObject({ attempt: 0, sentAt: null, nextAt: later(5) });
  });

  it('takes nothing back from an account or a doubt, and wants the next look', async () => {
    const unsent = true as const;
    for (const to of ['made', 'unknown'] as const) {
      expect(await refusedWith(rowIn('sending'), move('sending', to, { unsent }))).toBe('unsent');
    }
    expect(await refusedWith(rowIn('unknown'), move('unknown', 'ready', { unsent }))).toBe(
      'unsent',
    );
    expect(await refusedWith(rowIn('sending'), move('sending', 'ready', { set: {} }))).toBe(
      'next_at',
    );
  });
});

describe('the reason', () => {
  it('has the instant at which it changed, and only then a new one', async () => {
    const t = await withRequest(rowIn('waiting'));
    const change = (reason: 'funds' | 'slot', now: string) =>
      inTx(t.db, (tx) => changeReason(tx, { platform: 'google', reason, now }));
    expect(await change('funds', NOW)).toBeNull();
    expect(await t.raw('google')).toMatchObject({ reason: 'funds', reason_since: BEFORE });
    expect((await change('slot', NOW))?.after).toMatchObject({ reason: 'slot', reasonSince: NOW });
    expect(await change('slot', later(5))).toBeNull();
    expect(await t.raw('google')).toMatchObject({ reason: 'slot', reason_since: NOW });
    const other = await withRequest(rowIn('ready'));
    const nothing = await inTx(other.db, (tx) =>
      changeReason(tx, { platform: 'google', reason: 'slot', now: NOW }),
    );
    expect(nothing).toBeNull();
  });
});

describe('an account that exists', () => {
  const has = (state: RequestState): RawRequest => ({ ...rowIn(state), ...ACCOUNT });

  it('is never left behind: such a request goes through leaving', async () => {
    for (const from of ['waiting', 'ready', 'refused'] as const) {
      expect(await refusedWith(has(from), move(from, 'left'))).toBe('account_exists');
      expect(await refusedWith(rowIn(from), move(from, 'leaving'))).toBe('no_account');
    }
    const again = { platform: 'google', round: 1, marker: 'bbbbbbbb3333', now: NOW } as const;
    const t = await withRequest({ ...has('refused'), barred_at: null });
    expect(await codeOf(inTx(t.db, (tx) => beginAgain(tx, again)))).toBe('account_exists');
  });

  it('is never made a second time, and never replaced by another', async () => {
    expect(await refusedWith(has('ready'), move('ready', 'sending'))).toBe('account_exists');
    expect(await refusedWith(has('sending'), move('sending', 'ready'))).toBe('account_exists');
    expect(await refusedWith(has('unknown'), move('unknown', 'ready'))).toBe('account_exists');
    for (const externalId of ['2222222222', null]) {
      const set = { externalId, madeHow: 'api' as const };
      expect(await refusedWith(has('unknown'), move('unknown', 'made', { set }))).toBe(
        'other_account',
      );
    }
  });

  it('is named when a request is made', async () => {
    for (const set of [{}, { externalId: '1' }, { madeHow: 'hand' as const }]) {
      expect(await refusedWith(rowIn('unknown'), move('unknown', 'made', { set }))).toBe(
        'no_account',
      );
    }
  });
});

describe('leaving', () => {
  const cancel = (to: 'made' | 'open', row: RawRequest) =>
    refusedWith({ ...rowIn('leaving', to), ...row }, move('leaving', to));

  it('is cancelled back to where it was', async () => {
    const t = await withRequest(rowIn('open'));
    const go = async (input: MoveInput) =>
      (await commitChange(t.db, requestChange(actor, input))).after;
    expect((await go(move('open', 'leaving'))).leaveAt).toBe(NOW);
    const back = await go(move('leaving', 'open', { now: later(5) }));
    expect(back).toMatchObject({ leaveAt: null, openedAt: BEFORE, madeAt: BEFORE });
    expect(await cancel('made', { opened_at: BEFORE })).toBe('not_before');
    expect(await cancel('open', { opened_at: null })).toBe('not_before');
    expect(await cancel('made', { made_at: null })).toBe('not_before');
  });

  it('is not cancelled once the platform was asked to close, nor while barred', async () => {
    for (const to of ['made', 'open'] as const) {
      expect(await cancel(to, { close_sent_at: BEFORE })).toBe('close_sent');
      expect(await cancel(to, { barred_at: BEFORE })).toBe('barred');
    }
  });

  it('says who closed it, and a doubt is ended by staff alone', async () => {
    for (const [from, to] of [
      ['open', 'leaving'],
      ['ready', 'left'],
      ['leaving', 'left'],
    ] as const) {
      const nobody = move(from, to, { closedBy: undefined });
      expect(await refusedWith(rowIn(from, to), nobody)).toBe('closed_by');
    }
    const job = move('unknown', 'left', { closedBy: 'job' });
    expect(await refusedWith(rowIn('unknown'), job)).toBe('closed_by');
    const wrong = move('ready', 'waiting', { closedBy: 'staff' });
    expect(await refusedWith(rowIn('ready'), wrong)).toBe('closed_by');
  });
});

describe('barred_at', () => {
  const again = { platform: 'google', round: 1, marker: 'bbbbbbbb3333', now: later(9) } as const;
  const want = (t: ManagedTenant) => inTx(t.db, (tx) => wantRequest(tx, 'google'));
  const begin = (t: ManagedTenant) => inTx(t.db, (tx) => beginAgain(tx, again));

  it.each(['waiting', 'ready', 'sending', 'made'] as const)(
    'is set when %s becomes refused, and cleared by a wish alone',
    async (from) => {
      const t = await withRequest(rowIn(from));
      const { after } = await commitChange(t.db, requestChange(actor, move(from, 'refused')));
      expect(after.barredAt).toBe(NOW);
      expect(await codeOf(begin(t))).toBe('barred');
      expect(await want(t)).toMatchObject({ barredAt: null, wantedBy: 'asked', state: 'refused' });
      if (from !== 'made') expect((await begin(t))?.after.state).toBe('waiting');
    },
  );

  const CLOSED: [RequestState, RequestState][] = [
    ['waiting', 'left'],
    ['ready', 'left'],
    ['unknown', 'left'],
    ['waiting', 'leaving'],
    ['ready', 'leaving'],
    ['made', 'leaving'],
    ['open', 'leaving'],
    ['leaving', 'left'],
  ];
  it.each(CLOSED)('is set when staff close: %s to %s', async (from, to) => {
    const t = await withRequest(rowIn(from, to));
    const close = move(from, to, { closedBy: 'staff' });
    expect((await commitChange(t.db, requestChange(actor, close))).after.barredAt).toBe(NOW);
  });

  it.each(CLOSED.filter(([from]) => from !== 'unknown'))(
    'is not set when the job ends it: %s to %s',
    async (from, to) => {
      const t = await withRequest(rowIn(from, to));
      const { after } = await commitChange(t.db, requestChange(actor, move(from, to)));
      expect(after.barredAt).toBeNull();
      if (to === 'left') expect((await begin(t))?.after.round).toBe(2);
    },
  );

  it('stays through leaving and left, and a wish that came meanwhile applies at the end', async () => {
    for (const wished of [false, true]) {
      const t = await withRequest(rowIn('open'));
      const go = (input: MoveInput) => commitChange(t.db, requestChange(actor, input));
      await go(move('open', 'leaving', { closedBy: 'staff' }));
      if (wished) await want(t);
      const { after } = await go(move('leaving', 'left', { now: later(5) }));
      expect(after.barredAt).toBe(wished ? null : NOW);
      if (wished) expect((await begin(t))?.after).toMatchObject({ round: 2, wantedBy: 'asked' });
      else expect(await codeOf(begin(t))).toBe('barred');
    }
  });

  it('is set by staff also when the request has ended already, and in no other state', async () => {
    const bar = (t: ManagedTenant) =>
      inTx(t.db, (tx) => barRequest(tx, { platform: 'google', now: NOW }));
    for (const state of ['leaving', 'left'] as const) {
      const t = await withRequest(rowIn(state));
      expect(await bar(t)).toMatchObject({ state, barredAt: NOW });
    }
    const refused = await withRequest(rowIn('refused'));
    expect((await bar(refused))?.barredAt).toBe(BEFORE);
    const open = await withRequest(rowIn('open'));
    expect(await bar(open)).toBeNull();
    expect(await inTx(open.db, (tx) => wantRequest(tx, 'meta'))).toBeNull();
  });
});

describe('a new round', () => {
  const PAGE = '610000000000001';
  const OLD_ID = newId();
  /** Every column of the table with something in it, as a request that was open and has left. */
  const FULL: RawRequest = {
    account_id: OLD_ID,
    round: 3,
    marker: 'cccccccc4444',
    state: 'left',
    reason_since: BEFORE,
    wanted_by: 'asked',
    attempt: 2,
    sent_at: BEFORE,
    missing_reads: 2,
    last_complete_at: BEFORE,
    looked_at: BEFORE,
    paused_seconds: 900,
    advertiser: { country: 'DE' },
    error: { class: 'policy' },
    external_id: '1111111111',
    parent_external_id: '99',
    made_how: 'hand',
    hold: true,
    identity_id: PAGE,
    identity_state: 'granted',
    identity_proof: 'signed_in',
    identity_wanted: { id: '610000000000009', name: 'Another', proof: 'staff', at: BEFORE },
    identity_asked_at: BEFORE,
    identity_none_at: BEFORE,
    identity_proved_from: BEFORE,
    identity_signed_from: BEFORE,
    identity_signed_at: BEFORE,
    identity_staff_at: BEFORE,
    identity_missing_at: BEFORE,
    identity_changed_at: BEFORE,
    identity_signed_by: newId(),
    identity_lease_until: BEFORE,
    look_asked_at: BEFORE,
    identity_looked_at: BEFORE,
    billing_ready_at: BEFORE,
    extra_ready_at: BEFORE,
    first_read_at: BEFORE,
    next_at: BEFORE,
    made_at: BEFORE,
    opened_at: BEFORE,
    leave_at: BEFORE,
    close_tried_since: BEFORE,
    close_sent_at: BEFORE,
    passed_over_at: BEFORE,
    created_at: BEFORE,
    updated_at: BEFORE,
  };
  /** Two columns cannot be filled in a row that may begin again; other tests cover them. */
  const EMPTY = ['reason', 'barred_at'];
  const KEPT = Symbol('kept');
  const NEW = Symbol('new');
  /** What each column must be afterwards. A column of the table without an entry fails. */
  const AFTER: Record<string, unknown> = {
    tenant_id: KEPT,
    platform: KEPT,
    round: 4,
    account_id: NEW,
    marker: 'dddddddd5555',
    state: 'waiting',
    reason: 'funds',
    reason_since: NOW,
    wanted_by: KEPT,
    attempt: 0,
    sent_at: null,
    missing_reads: 0,
    last_complete_at: null,
    looked_at: null,
    paused_seconds: 0,
    advertiser: null,
    error: null,
    external_id: null,
    parent_external_id: null,
    made_how: null,
    hold: false,
    identity_id: null,
    identity_state: 'none',
    identity_proof: null,
    identity_wanted: { id: PAGE, name: null, proof: 'signed_in', at: NOW },
    identity_asked_at: null,
    identity_none_at: null,
    identity_proved_from: null,
    identity_signed_from: null,
    identity_signed_at: null,
    identity_staff_at: null,
    identity_missing_at: null,
    identity_changed_at: NOW,
    identity_signed_by: null,
    identity_lease_until: null,
    look_asked_at: KEPT,
    identity_looked_at: null,
    billing_ready_at: null,
    extra_ready_at: null,
    first_read_at: null,
    next_at: null,
    made_at: null,
    opened_at: null,
    leave_at: null,
    close_tried_since: null,
    close_sent_at: null,
    passed_over_at: null,
    barred_at: KEPT,
    created_at: KEPT,
    updated_at: NEW,
  };
  const again = { platform: 'google', round: 3, marker: 'dddddddd5555', now: NOW } as const;
  const begin = (t: ManagedTenant, over: Partial<Parameters<typeof beginAgain>[1]> = {}) =>
    inTx(t.db, (tx) => beginAgain(tx, { ...again, reason: 'funds', ...over }));

  it('keeps and clears every column of the table as settled', async () => {
    const t = await withRequest(FULL);
    const old = await t.raw('google');
    if (old === undefined) throw new Error('no row');
    const empty = Object.keys(old).filter((c) =>
      [null, 0, false, 'none'].includes(old[c] as never),
    );
    expect(empty.sort(), 'every column of the old row is filled').toEqual([...EMPTY].sort());

    const moved = await begin(t);
    const now = (await t.raw('google')) ?? {};
    expect(Object.keys(now).sort(), 'every column has its entry').toEqual(
      Object.keys(AFTER).sort(),
    );
    for (const [column, want] of Object.entries(AFTER)) {
      if (want === KEPT) expect(now[column], column).toEqual(old[column]);
      else if (want === NEW) expect(now[column], column).not.toEqual(old[column]);
      else expect(now[column], column).toEqual(want);
    }
    // `RequestRow` has every column too, with the same value.
    const camel = (c: string) => c.replace(/_([a-z])/g, (_, l: string) => l.toUpperCase());
    expect(moved?.after).toEqual(
      Object.fromEntries(Object.entries(now).map(([c, v]) => [camel(c), v])),
    );
  });

  it('keeps when the customer asked for a look, and forgets when the old Page was looked at', async () => {
    const t = await withRequest(FULL);
    expect((await begin(t))?.after).toMatchObject({ lookAskedAt: BEFORE, identityLookedAt: null });
  });

  it('starts its attempts with no counted pause', async () => {
    const t = await withRequest(FULL);
    await begin(t);
    const go = async (input: MoveInput) =>
      (await commitChange(t.db, requestChange(actor, input))).after;
    await go(move('waiting', 'ready', { attempt: 0 }));
    expect(await go(move('ready', 'sending', { attempt: 0 }))).toMatchObject({
      attempt: 1,
      pausedSeconds: 0,
      missingReads: 0,
    });
  });

  it('still wants a Page that was named, when it had none', async () => {
    const wanted = { id: PAGE, name: 'Bakery', proof: 'staff', at: BEFORE };
    const t = await withRequest({
      ...rowIn('left'),
      identity_wanted: wanted,
      identity_changed_at: BEFORE,
    });
    const { after } = (await begin(t, { round: 1 })) ?? {};
    expect(after).toMatchObject({ identityWanted: wanted, identityChangedAt: BEFORE });
    const kinds = await t.db.read((tx) =>
      tx.query(
        `select jsonb_typeof(identity_wanted) as kind, identity_wanted ->> 'id' as id
           from tenant.ads_account_requests where platform = 'google'`,
      ),
    );
    expect(kinds).toEqual([{ kind: 'object', id: PAGE }]);
  });

  it('begins once: another round, another state and the old marker do not begin', async () => {
    const t = await withRequest(FULL);
    expect(await begin(t, { round: 2 })).toBeNull();
    expect(await codeOf(begin(t, { marker: 'cccccccc4444' }))).toBe('marker');
    expect(await codeOf(begin(t, { reason: 'x' as never }))).toBe('reason');
    const ends = await Promise.all([begin(t), begin(t)]);
    expect(ends.filter((e) => e === null)).toHaveLength(1);
    expect(await begin(t, { round: 4, marker: 'eeeeeeee6666' })).toBeNull();
    expect(await t.raw('google')).toMatchObject({ round: 4, marker: 'dddddddd5555' });
  });
});

describe('attack cases', () => {
  it('M1-11: a request of another tenant is neither read nor moved', async () => {
    managedCase('M1-11');
    const [t1, t2] = [await managedTenant(), await managedTenant()];
    await t2.put('tiktok', { state: 'ready', attempt: 0 });
    const old = await t2.raw('tiktok');
    const input: MoveInput = {
      platform: 'tiktok',
      from: 'ready',
      attempt: 0,
      to: 'sending',
      set: {},
      now: NOW,
    };
    expect(await readRequest(t1.db, 'tiktok')).toBeNull();
    expect(await readRequests(t1.db)).toEqual([]);
    const nulls = async (tx: TenantWriteTx) => [
      await moveRequest(tx, input),
      await lockRequest(tx, 'tiktok'),
      await wantRequest(tx, 'tiktok'),
      await barRequest(tx, { platform: 'tiktok', now: NOW }),
      await changeReason(tx, { platform: 'tiktok', reason: 'slot', now: NOW }),
      await beginAgain(tx, { platform: 'tiktok', round: 1, marker: 'bbbbbbbb3333', now: NOW }),
    ];
    expect(await inTx(t1.db, nulls)).toEqual([null, null, null, null, null, null]);
    await expect(commitChange(t1.db, requestChange(actor, input))).rejects.toThrow(
      RequestMovedError,
    );
    expect(await t2.raw('tiktok')).toEqual(old);
    expect(old).toMatchObject({ state: 'ready', attempt: 0 });
    for (const t of [t1, t2]) expect([await t.audit(), await t.events()]).toEqual([[], []]);
  });

  it('its JSON columns are objects in the database, never a text of one', async () => {
    const t = await withRequest(rowIn('sending'));
    const set = {
      advertiser: { country: 'DE' },
      error: { class: 'policy', code: 'X1' },
    };
    await commitChange(t.db, requestChange(actor, move('sending', 'refused', { set })));
    const kinds = await t.db.read((tx) =>
      tx.query(
        `select jsonb_typeof(advertiser) as advertiser, jsonb_typeof(error) as error,
                error ->> 'code' as code
           from tenant.ads_account_requests where platform = 'google'`,
      ),
    );
    expect(kinds).toEqual([{ advertiser: 'object', error: 'object', code: 'X1' }]);
  });

  it('M7-6: audit row and event hold codes only', async () => {
    managedCase('M7-6');
    const t = await withRequest({
      ...rowIn('sending'),
      external_id: '1111111111',
      advertiser: { legalName: 'Bakery Ltd' },
    });
    const set = { error: { class: 'policy', code: 'X1' } };
    const { after } = await commitChange(
      t.db,
      requestChange(actor, move('sending', 'refused', { set })),
    );
    expect(after.error).toEqual(set.error);
    const audit = await t.audit();
    const events = await t.events();
    expect(audit.map((a) => a.detail)).toEqual([
      { platform: 'google', reason: null, round: 1, attempt: 1 },
    ]);
    expect(events).toEqual([{ platform: 'google', state: 'refused', reason: null }]);
    const text = JSON.stringify([audit, events]);
    for (const secret of ['1111111111', after.marker, 'Bakery', 'policy', 'X1']) {
      expect(text).not.toContain(secret);
    }
  });
});
