// Which accounts to open (Q41.1217): the twelve written tenants, the limits, and no loop.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  accountsToOpen,
  type ChoiceInput,
  type ChoiceRequest,
  mayStillSend,
  platformStates,
} from '../../../src/advertising/managed/choose-rules.ts';
import { type ManagedPlatform, PLATFORM_RULES } from '../../../src/advertising/managed/rules.ts';
import { choiceCases } from './expected/read.ts';

const PLATFORMS = Object.keys(PLATFORM_RULES) as ManagedPlatform[];
const NOW = '2027-03-10T09:00:00.000Z';
const HOUR = 3_600_000;
const at = (msFromNow: number) => new Date(Date.parse(NOW) + msFromNow).toISOString();
const id = (p: ManagedPlatform) => `account-${p}`;

type Facts = ChoiceInput['platforms'][ManagedPlatform];
const SHUT: Facts = {
  canOpen: false,
  request: null,
  managedAccountId: null,
  connectedAccountId: null,
};
const OPENABLE: Facts = { ...SHUT, canOpen: true };
const request = (more: Partial<ChoiceRequest> = {}): ChoiceRequest => ({
  accountId: 'request',
  state: 'waiting',
  reason: 'slot',
  waitingSince: at(-48 * HOUR),
  waitsFor: 'staff',
  passedOverAt: null,
  wantedBy: 'choice',
  barredAt: null,
  ...more,
});
const waits = (more: Partial<ChoiceRequest> = {}): Facts => ({
  ...OPENABLE,
  request: request(more),
});
function tenant(
  platforms: Partial<Record<ManagedPlatform, Facts>>,
  more: Partial<ChoiceInput> = {},
): ChoiceInput {
  return {
    now: NOW,
    tenant: 'on',
    only: null,
    wanted: null,
    noAnswerSince: null,
    platforms: {
      google: SHUT,
      meta: SHUT,
      microsoft: SHUT,
      tiktok: SHUT,
      linkedin: SHUT,
      ...platforms,
    },
    ...more,
  };
}

/** What the caller writes after one answer. */
function carryOut(input: ChoiceInput): ChoiceInput {
  const { passedOverAt } = platformStates(input);
  const { begin, leave } = accountsToOpen(input);
  const platforms = { ...input.platforms };
  for (const p of PLATFORMS) {
    const facts = platforms[p];
    let next = facts.request;
    if (next && p in passedOverAt) next = { ...next, passedOverAt: passedOverAt[p] ?? null };
    if (next && leave.includes(p)) next = { ...next, state: 'left' };
    if (begin.includes(p)) {
      next = request({
        reason: 'funds',
        waitsFor: null,
        waitingSince: input.now,
      });
    }
    platforms[p] = { ...facts, request: next };
  }
  return { ...input, platforms };
}

describe('the twelve tenants', () => {
  it.each(choiceCases())('$id', (one) => {
    for (const { given, expect: expected, why } of [one, ...(one.next ?? [])]) {
      const { states, passedOverAt } = platformStates(given);
      const { states: wantedStates, passedOverAt: wantedPassed, ...choice } = expected;
      expect(accountsToOpen(given), why).toStrictEqual(choice);
      const byPlatform = (list: readonly { platform: string; state: string; id?: string }[]) =>
        Object.fromEntries(
          list.map((s) => [
            s.platform,
            s.state === 'not_possible' ? { state: s.state } : { state: s.state, id: s.id },
          ]),
        );
      expect(byPlatform(states), why).toStrictEqual(byPlatform(wantedStates));
      for (const p of PLATFORMS) {
        expect(passedOverAt[p] ?? null, `${p}: ${why}`).toBe(wantedPassed[p] ?? null);
      }
    }
  });
});

describe('passed over', () => {
  it.each([
    ['slot', 'staff', 24],
    ['quota', null, 24],
    ['manager', null, 24],
    ['by_hand', null, 24],
    ['billing', 'staff', 24],
    ['details', 'tenant', 7 * 24],
  ] as const)('%s, waiting for %s: after %i hours and not before', (reason, waitsFor, hours) => {
    const after = (ms: number) =>
      platformStates(
        tenant({
          google: waits({ reason, waitsFor, waitingSince: at(-ms) }),
          meta: OPENABLE,
        }),
      ).passedOverAt.google;
    expect(after(hours * HOUR - 1)).toBeNull();
    expect(after(hours * HOUR)).toBe(NOW);
  });

  it('is never a request that nobody can end', () => {
    const input = tenant({
      google: waits({
        reason: 'funds',
        waitsFor: null,
        waitingSince: at(-10_000 * HOUR),
      }),
      meta: OPENABLE,
    });
    expect(platformStates(input).passedOverAt.google).toBeNull();
  });

  it('ends when the request is refused or left, or its reason has ended', () => {
    for (const state of ['ready', 'refused', 'left', 'sending'] as const) {
      const input = tenant({
        google: waits({ state, passedOverAt: at(-HOUR) }),
        meta: OPENABLE,
      });
      expect(platformStates(input).passedOverAt.google, state).toBeNull();
    }
  });

  it('ends with its own reason: a new one has its own wait, and its own first time', () => {
    const next = (hours: number) =>
      platformStates(
        tenant({
          google: waits({
            reason: 'manager',
            waitingSince: at(-hours * HOUR),
            passedOverAt: at(-60 * HOUR),
          }),
          meta: OPENABLE,
        }),
      ).passedOverAt.google;
    expect(next(1)).toBeNull();
    expect(next(24)).toBe(NOW);
    expect(next(90)).toBe(at(-60 * HOUR));
  });
});

describe('Google and Microsoft are all that can be opened, and both waited too long', () => {
  const input = tenant({ google: waits(), microsoft: waits() });

  it.each([0, HOUR, 30 * 24 * HOUR])('both in open, %i ms later too', (later) => {
    const then = { ...input, now: at(later) };
    for (const seen of [then, carryOut(then)]) {
      expect(accountsToOpen(seen)).toStrictEqual({
        open: ['google', 'microsoft'],
        places: 2,
        filled: 0,
        begin: [],
        leave: [],
        nothingToOpen: false,
      });
      const { states, passedOverAt } = platformStates(seen);
      expect(passedOverAt).toStrictEqual({ google: null, microsoft: null });
      expect(states.filter((s) => s.state === 'preparing').map((s) => s.platform)).toStrictEqual([
        'google',
        'microsoft',
      ]);
    }
  });

  it('gives the same answer twice when one of them waits for a new reason', () => {
    // Google was passed over for its slot and has waited for money for an hour; nobody can end that.
    const google = waits({
      reason: 'funds',
      waitsFor: null,
      waitingSince: at(-HOUR),
      passedOverAt: at(-20 * HOUR),
    });
    const first = tenant({ google, microsoft: waits() });
    expect(accountsToOpen(first)).toMatchObject({ open: ['google'], places: 1 });
    expect(accountsToOpen(carryOut(first))).toStrictEqual(accountsToOpen(first));
  });

  it('makes one account: the first that is ready is sent, the other ends before its claim', () => {
    const ready: Facts = waits({
      state: 'ready',
      reason: null,
      waitsFor: null,
    });
    const both = tenant({ google: ready, microsoft: waits() });
    expect(mayStillSend(both, 'google')).toBe(true);
    const sent = tenant({
      google: waits({ state: 'sending' }),
      microsoft: ready,
    });
    expect(accountsToOpen(sent)).toMatchObject({
      open: ['google'],
      filled: 1,
      places: 1,
    });
    expect(accountsToOpen(sent).leave).toStrictEqual(['microsoft']);
    expect(mayStillSend(sent, 'microsoft')).toBe(false);
    const after = carryOut(sent);
    expect(accountsToOpen(after)).toMatchObject({ begin: [], leave: [] });
  });
});

describe('the claim', () => {
  const made: Facts = { ...waits({ state: 'made' }) };
  it('sends what was asked for although no place is free', () => {
    const ready = waits({ state: 'ready', wantedBy: 'asked' });
    expect(mayStillSend(tenant({ google: made, meta: ready }), 'meta')).toBe(true);
    const chosen = waits({ state: 'ready' });
    expect(mayStillSend(tenant({ google: made, meta: chosen }), 'meta')).toBe(false);
  });

  it('sends nothing that is not ready', () => {
    expect(mayStillSend(tenant({ google: waits() }), 'google')).toBe(false);
    expect(mayStillSend(tenant({ google: OPENABLE }), 'google')).toBe(false);
  });
});

describe('the claim sends nothing that may not be opened now, asked for or not', () => {
  const ready = (wantedBy: 'choice' | 'asked', more: Partial<ChoiceRequest> = {}) =>
    waits({ state: 'ready', reason: null, waitsFor: null, wantedBy, ...more });
  const two = { wanted: ['google', 'meta'] } as const;

  it.each(['choice', 'asked'] as const)('%s', (by) => {
    const may = (google: Facts, more: Partial<ChoiceInput> = {}) =>
      mayStillSend(tenant({ google, meta: OPENABLE }, { ...two, ...more }), 'google');
    expect(may(ready(by))).toBe(true);
    expect(may(ready(by), { tenant: 'starting' })).toBe(true);
    expect(may(ready(by), { tenant: 'off' })).toBe(false);
    expect(may(ready(by), { tenant: 'stopping' })).toBe(false);
    expect(may({ ...ready(by), canOpen: false })).toBe(false);
    expect(may(ready(by, { barredAt: at(-HOUR) }))).toBe(false);
    expect(may({ ...ready(by), connectedAccountId: 'own' })).toBe(false);
    expect(may({ ...ready(by), managedAccountId: 'ours' })).toBe(false);
  });

  it('but does not end a request that was asked for while its platform is shut', () => {
    const shut = tenant({ google: { ...ready('asked'), canOpen: false } });
    expect(accountsToOpen(shut).leave).toStrictEqual([]);
  });
});

describe('no tenant waits unseen', () => {
  it.each([null, 'google'] as const)('says so when all that waits is shut, only %s', (only) => {
    const google = (more: Partial<ChoiceRequest>): Facts => ({
      ...SHUT,
      request: request({ reason: 'shut', waitsFor: null, ...more }),
    });
    const says = (facts: Facts) =>
      accountsToOpen(tenant({ google: facts }, { only })).nothingToOpen;
    expect(says(google({}))).toBe(true);
    expect(says(google({ state: 'ready', reason: null }))).toBe(true);
    // Somebody has a task, the platform is open again, or the account is on its way.
    expect(says(google({ reason: 'manager', waitsFor: 'staff' }))).toBe(false);
    expect(says({ ...google({}), canOpen: true })).toBe(false);
    expect(says(google({ state: 'unknown', reason: null }))).toBe(false);
  });

  it('says so when the only platform of the budget cannot be opened', () => {
    const choice = accountsToOpen(tenant({ google: OPENABLE }, { only: 'linkedin' }));
    expect(choice).toMatchObject({
      open: ['linkedin'],
      begin: [],
      nothingToOpen: true,
    });
  });

  it('says so when the provider wants nothing that can be opened', () => {
    expect(accountsToOpen(tenant({ google: OPENABLE }, { wanted: [] })).nothingToOpen).toBe(true);
  });

  it('says nothing for a tenant that is not on, or has an account', () => {
    for (const state of ['off', 'stopping'] as const) {
      expect(accountsToOpen(tenant({}, { tenant: state })).nothingToOpen).toBe(false);
    }
    const connected = { ...SHUT, connectedAccountId: 'own' };
    expect(accountsToOpen(tenant({ meta: connected })).nothingToOpen).toBe(false);
  });
});

/** Null four times out of five. */
const NEVER = { weight: 4, arbitrary: fc.constant(null) };

/** Any facts, also those that should not meet: a ready request on a shut or a barred platform. */
function facts(p: ManagedPlatform): fc.Arbitrary<Facts> {
  const hours = fc.integer({ min: 0, max: 400 }).map((h) => at(-h * HOUR));
  const rarely = <T>(value: T) => fc.oneof(NEVER, fc.constant(value));
  const row = fc.record({
    accountId: fc.constant(id(p)),
    state: fc.oneof(
      { weight: 5, arbitrary: fc.constant<ChoiceRequest['state']>('waiting') },
      { weight: 3, arbitrary: fc.constant<ChoiceRequest['state']>('ready') },
      {
        weight: 4,
        arbitrary: fc.constantFrom<ChoiceRequest['state'][]>(
          'sending',
          'unknown',
          'made',
          'open',
          'refused',
          'leaving',
          'left',
        ),
      },
    ),
    // Who can end a reason follows from the reason.
    why: fc.constantFrom(
      ['slot', 'staff'] as const,
      ['quota', null] as const,
      ['manager', 'staff'] as const,
      ['billing', 'staff'] as const,
      ['details', 'tenant'] as const,
      ['funds', null] as const,
      ['shut', null] as const,
    ),
    waitingSince: hours,
    passedOverAt: fc.option(hours, { nil: null }),
    wantedBy: fc.constantFrom('choice', 'asked'),
    barredAt: rarely(at(-HOUR)),
  });
  return fc
    .record({
      canOpen: fc.boolean(),
      request: fc.option(row, { nil: null }),
      connectedAccountId: rarely(`own-${p}`),
    })
    .map(({ canOpen, request: drawn, connectedAccountId }) => {
      if (!drawn) return { canOpen, request: null, managedAccountId: null, connectedAccountId };
      const { why, ...rest } = drawn;
      const [reason, waitsFor] = rest.state === 'waiting' ? why : [null, null];
      const waitingSince = reason === null ? null : rest.waitingSince;
      return {
        canOpen,
        request: { ...rest, reason, waitsFor, waitingSince },
        managedAccountId: rest.state === 'open' ? id(p) : null,
        connectedAccountId,
      };
    });
}

const anyTenant: fc.Arbitrary<ChoiceInput> = fc.record({
  now: fc.constant(NOW),
  tenant: fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom('starting' as const, 'on' as const) },
    { weight: 1, arbitrary: fc.constantFrom('off' as const, 'stopping' as const) },
  ),
  only: fc.oneof(NEVER, fc.constantFrom(...PLATFORMS)),
  wanted: fc.option(fc.subarray(PLATFORMS), { nil: null }),
  noAnswerSince: fc.option(
    fc.integer({ min: 0, max: 48 }).map((h) => at(-h * HOUR)),
    { nil: null },
  ),
  platforms: fc.record({
    google: facts('google'),
    meta: facts('meta'),
    microsoft: facts('microsoft'),
    tiktok: facts('tiktok'),
    linkedin: facts('linkedin'),
  }),
});

/** Every property on the same number of drawn tenants. */
const always = (property: (input: ChoiceInput) => void) =>
  fc.assert(fc.property(anyTenant, property), { numRuns: 3000 });
const isOn = (input: ChoiceInput) => input.tenant === 'starting' || input.tenant === 'on';

describe('any tenant', () => {
  it('gets the same answer again once it is carried out, with nothing to open or to end', async () => {
    await always((input) => {
      const after = carryOut(input);
      const first = accountsToOpen(input);
      expect(accountsToOpen(after)).toStrictEqual({ ...first, begin: [], leave: [] });
      const [was, is] = [platformStates(input), platformStates(after)];
      for (const p of PLATFORMS) {
        expect(is.passedOverAt[p] ?? null, p).toBe(was.passedOverAt[p] ?? null);
      }
    });
  });

  it('ends only a ready request that nobody asked for, and only when the places are filled', async () => {
    await always((input) => {
      const { open, places, filled, leave } = accountsToOpen(input);
      expect(places).toBe(Math.max(1, open.length));
      const ends = PLATFORMS.filter((p) => {
        const { state, wantedBy } = input.platforms[p].request ?? {};
        return state === 'ready' && wantedBy === 'choice' && filled >= places;
      });
      expect(leave).toStrictEqual(ends);
    });
  });

  it('is asked to open only what is wanted, free, not barred and not there', async () => {
    await always((input) => {
      const { open, places, filled, begin, leave } = accountsToOpen(input);
      if (!isOn(input)) expect(open).toStrictEqual([]);
      for (const p of PLATFORMS) {
        const send = mayStillSend(input, p);
        if (!begin.includes(p) && !send) continue;
        const { canOpen, request: row, managedAccountId, connectedAccountId } = input.platforms[p];
        expect(isOn(input)).toBe(true);
        expect(canOpen).toBe(true);
        expect([managedAccountId, connectedAccountId, row?.barredAt ?? null]).toStrictEqual([
          null,
          null,
          null,
        ]);
        expect(leave).not.toContain(p);
        if (send) expect(row?.state).toBe('ready');
        else expect([undefined, 'left', 'refused']).toContain(row?.state);
        if (!send) expect(open).toContain(p);
        if (!send || row?.wantedBy === 'choice') expect(filled).toBeLessThan(places);
      }
    });
  });

  it('without a provider gets Google or Microsoft by choice only as its first account', async () => {
    await always((drawn) => {
      const input = { ...drawn, only: null, wanted: null, noAnswerSince: null };
      for (const p of ['google', 'microsoft'] as const) {
        if (input.platforms[p].request?.wantedBy === 'choice' && mayStillSend(input, p)) {
          expect(accountsToOpen(input)).toMatchObject({ places: 1, filled: 0 });
        }
      }
    });
  });

  it('has states that agree with the choice', async () => {
    await always((input) => {
      const { states, passedOverAt } = platformStates(input);
      const of = (p: ManagedPlatform) => states.find((s) => s.platform === p)?.state;
      const { open, begin } = accountsToOpen(input);
      for (const p of begin) expect(of(p)).toBeUndefined();
      const byRule = input.only === null && input.wanted === null;
      if (byRule && open.length === 1) {
        for (const p of open) expect(of(p)).not.toBe('not_possible');
      }
      const openable = PLATFORMS.filter((p) => input.platforms[p].canOpen);
      if (openable.length > 0) expect(openable.some((p) => !passedOverAt[p])).toBe(true);
      for (const p of PLATFORMS) {
        const { managedAccountId, connectedAccountId } = input.platforms[p];
        const account = managedAccountId ?? connectedAccountId;
        expect(of(p) === 'ready').toBe(account !== null);
        if (passedOverAt[p] && account === null) expect(of(p)).toBe('not_possible');
      }
    });
  });

  it('is told when nothing is there, nothing is coming and nobody has a task', async () => {
    await always((input) => {
      const { begin, nothingToOpen } = accountsToOpen(input);
      const silent =
        input.wanted === null &&
        input.noAnswerSince !== null &&
        input.noAnswerSince > at(-24 * HOUR) &&
        input.only === null;
      const hope = PLATFORMS.some((p) => {
        const { canOpen, request: row, managedAccountId, connectedAccountId } = input.platforms[p];
        if (managedAccountId ?? connectedAccountId) return true;
        if (!row || row.state === 'left' || row.state === 'refused') return false;
        const rests = row.state === 'waiting' || row.state === 'ready';
        return !rests || canOpen || row.waitsFor !== null;
      });
      expect(nothingToOpen).toBe(isOn(input) && !silent && begin.length === 0 && !hope);
    });
  });
});
