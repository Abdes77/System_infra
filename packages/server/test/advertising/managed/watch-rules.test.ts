// The look at closed accounts without a database (TADM contract section 6, point 24): what is asked and
// stopped next, when a reading is whole, and that nothing that failed is ever "nothing spent".
import type { AdsWatch } from '@erp/db';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  PLATFORM_RULES,
} from '../../../src/advertising/managed/rules.ts';
import {
  CLOSE_AFTER_DAYS,
  judge,
  MAX_CAMPAIGNS,
  MAX_PAGES,
  MAX_POLLS,
  nextStep,
  nothingSeen,
  OPEN_ACCOUNT_IS_NO_SLOT,
  type SentStep,
  seenAfter,
  type WatchAccount,
  type WatchFigure,
  type WatchReply,
  type WatchSeen,
  type WatchStep,
} from '../../../src/advertising/managed/watch-rules.ts';

const H = 3_600_000;
const D = 24 * H;
const CLOSED = Date.parse('2027-03-01T12:00:00.000Z');
const at = (ms: number) => new Date(CLOSED + ms).toISOString();
/** The day `n` days after closing, in UTC. */
const day = (n: number) => at(n * D).slice(0, 10);
const NOW = at(5 * D);

const slotOf = (more: Partial<AdsWatch> = {}): AdsWatch => ({
  slotId: 'slot',
  externalId: '111',
  parentExternalId: null,
  currency: 'EUR',
  timeZone: 'UTC',
  watchFrom: day(1),
  closed: true,
  closedAt: at(0),
  closeOkAt: null,
  missingSince: null,
  capMinor: null,
  ...more,
});

interface World {
  account: WatchAccount;
  campaigns: { id: string; parentId: string | null; status: string }[];
  rows: WatchFigure[];
}
const accountOf = (more: Partial<WatchAccount> = {}): WatchAccount => ({
  accountId: '111',
  managerId: '999',
  currency: 'EUR',
  timeZone: 'UTC',
  usable: false,
  cap: { amountMinor: 500, spentMinor: 500 },
  ...more,
});
const worldOf = (more: Partial<World> = {}): World => ({
  account: accountOf(),
  campaigns: [],
  rows: [],
  ...more,
});
const row = (n: number, spendMinor: number, id = '111'): WatchFigure => ({
  day: day(n),
  level: 'account',
  id,
  spendMinor,
});
const campaign = (id: string, status = 'active') => ({ id, parentId: null, status });

const ok = (value: unknown) => ({ ok: true as const, value });
const refused = (cls = 'permission', outcome: 'not_applied' | 'unknown' = 'not_applied') => ({
  ok: false as const,
  error: { class: cls as 'permission', outcome },
});
const lost = { ok: false as const, error: null };

/** What the platform answers to a step, from its world. */
function answer(world: World, step: SentStep, now: string): WatchReply<never> {
  const rows = (from: string, to: string) => world.rows.filter((r) => r.day >= from && r.day <= to);
  const value = (() => {
    switch (step.do) {
      case 'read_account':
        return world.account;
      case 'list_campaigns':
        return { items: world.campaigns.map((c) => ({ ...c })), nextCursor: null };
      case 'read_figures':
        return { items: rows(step.from, step.to), nextCursor: null };
      case 'submit_report':
        return { reportId: `r${now}` };
      case 'poll_report':
        return { state: 'done', downloadUrl: 'https://x.example/r' };
      case 'download_report':
        return rows(step.from, step.to);
      case 'set_status': {
        const found = world.campaigns.find((c) => c.id === step.id);
        if (found) found.status = step.status;
        return { id: step.id };
      }
      case 'set_cap':
        world.account = {
          ...world.account,
          cap: { amountMinor: Math.max(step.spentMinor, 1), spentMinor: step.spentMinor },
        };
        return { ok: true };
      case 'close_account':
        world.account = { ...world.account, usable: false };
        return { ok: true };
    }
  })();
  return ok(value) as never;
}

/**
 * Where a wire needs more than one request for what the others answer in one: TikTok lists its two
 * families of campaigns one after the other, LinkedIn gives figures of 31 days at a time.
 */
function inParts(platform: ManagedPlatform, world: World, step: SentStep): unknown {
  if (platform === 'tiktok' && step.do === 'list_campaigns' && step.cursor === null)
    return ok({ items: [], nextCursor: 'manual' });
  if (platform !== 'linkedin' || step.do !== 'read_figures') return undefined;
  const from = step.cursor ?? step.from;
  const plus = (n: number) => new Date(Date.parse(from) + n * D).toISOString().slice(0, 10);
  const more = plus(30) < step.to;
  const last = more ? plus(30) : step.to;
  const items = world.rows.filter((r) => r.day >= from && r.day <= last);
  return ok({ items, nextCursor: more ? plus(31) : null });
}

interface Look {
  platform: ManagedPlatform;
  slot: AdsWatch;
  seen: WatchSeen;
  sent: SentStep[];
  last: WatchStep;
}
/** Runs a look until `note` or `wait`; `change` may answer in the platform's place. */
function run(
  platform: ManagedPlatform,
  slot: AdsWatch,
  world: World,
  now = NOW,
  change: (step: SentStep, n: number) => unknown = () => undefined,
  before = nothingSeen(now),
): Look {
  let seen = before;
  const sent: SentStep[] = [];
  for (let n = 0; n < 500; n += 1) {
    const step = nextStep(platform, slot, seen, now);
    if (step.do === 'note' || step.do === 'wait') return { platform, slot, seen, sent, last: step };
    sent.push(step);
    const reply = (change(step, n) ??
      inParts(platform, world, step) ??
      answer(world, step, now)) as WatchReply<never>;
    // Through a cursor: plain JSON.
    seen = JSON.parse(JSON.stringify(seenAfter(platform, slot, seen, step, reply, now)));
  }
  throw new Error('the look never ends');
}
const judged = (look: Look, now = NOW) => judge(look.platform, look.slot, look.seen, now);
const kinds = (look: Look) => look.sent.map((s) => s.do);
const only = (kind: SentStep['do'], reply: unknown) => (step: SentStep) =>
  step.do === kind ? reply : undefined;

describe.each(MANAGED_PLATFORMS)('a closed account at %s', (platform) => {
  const quiet = () => run(platform, slotOf(), worldOf());

  it('is read once, and then nothing runs', () => {
    const look = quiet();
    expect(judged(look)).toEqual({
      ok: true,
      newDays: {},
      running: 0,
      usable: false,
      capMinor: platform === 'meta' ? 500 : null,
      closeOk: false,
      gone: false,
      parentExternalId: '999',
      currency: 'EUR',
      timeZone: 'UTC',
    });
  });

  it('reads the days from the day after closing to today, 35 back at most', () => {
    const range = (now: string) => {
      const look = run(platform, slotOf(), worldOf(), now);
      const asked = look.sent.filter((s) => 'from' in s) as { from: string; to: string }[];
      return [asked[0]?.from, asked.at(-1)?.to];
    };
    expect(range(at(D))).toEqual([day(1), day(1)]);
    expect(range(at(36 * D))).toEqual([day(1), day(36)]);
    expect(range(at(37 * D))).toEqual([day(2), day(37)]);
  });

  it('has nothing to read on the day of closing, and is whole', () => {
    const look = run(platform, slotOf(), worldOf(), at(H));
    expect([...new Set(kinds(look))]).toEqual(['read_account', 'list_campaigns']);
    expect(judged(look, at(H))).toMatchObject({ ok: true, newDays: {} });
  });

  it('is not whole while the first day lies ahead, as after a wrong clock', () => {
    const look = run(platform, slotOf({ watchFrom: day(7) }), worldOf({ rows: [row(5, 9)] }));
    expect(judged(look)).toMatchObject({ ok: false, newDays: null });
  });

  it('passes on what was spent', () => {
    const world = worldOf({ rows: [row(2, 70), row(3, 0)] });
    expect(judged(run(platform, slotOf(), world)).newDays).toEqual({ [day(2)]: 70 });
  });

  it('removes what is not removed, and pauses while only billing closed the tenant', () => {
    const campaigns = () => [campaign('1'), campaign('2', 'paused'), campaign('3', 'removed')];
    const done = run(platform, slotOf(), worldOf({ campaigns: campaigns() }));
    expect(done.sent.filter((s) => s.do === 'set_status')).toEqual([
      { do: 'set_status', id: '1', status: 'removed' },
      { do: 'set_status', id: '2', status: 'removed' },
    ]);
    // Still to stop at that list, so the account is due again after an hour.
    expect(judged(done).running).toBe(2);
    const grace = run(
      platform,
      slotOf({ closed: false, closedAt: null }),
      worldOf({ campaigns: campaigns() }),
    );
    expect(grace.sent.filter((s) => s.do === 'set_status')).toEqual([
      { do: 'set_status', id: '1', status: 'paused' },
    ]);
    expect(judged(grace).running).toBe(1);
    expect(kinds(grace)).not.toContain('close_account');
  });

  it('does not repeat an action without a certain answer', () => {
    const world = worldOf({ campaigns: [campaign('1'), campaign('2')] });
    const look = run(platform, slotOf(), world, NOW, only('set_status', lost));
    expect(kinds(look).filter((k) => k === 'set_status')).toHaveLength(2);
    expect(judged(look)).toMatchObject({ ok: true, running: 2 });
  });

  const closeDay = CLOSE_AFTER_DAYS[platform] ?? 35;
  it.each([29, 30, 34, 35, 60])('on day %i it is closed by its interface only when due', (n) => {
    const world = worldOf({ account: accountOf({ usable: true }) });
    const look = run(platform, slotOf(), world, at(n * D));
    const due = CLOSE_AFTER_DAYS[platform] !== undefined && n >= closeDay;
    expect(kinds(look).includes('close_account')).toBe(due);
    expect(judged(look, at(n * D)).closeOk).toBe(due);
  });

  it('is not asked to close a millisecond early', () => {
    const world = worldOf({ account: accountOf({ usable: true }) });
    const early = run(platform, slotOf(), world, at(closeDay * D - 1));
    expect(kinds(early)).not.toContain('close_account');
  });

  it('is not closed while only billing closed the tenant', () => {
    const world = worldOf({ account: accountOf({ usable: true }) });
    const look = run(platform, slotOf({ closed: false }), world, at(60 * D));
    expect(kinds(look)).not.toContain('close_account');
  });

  // At LinkedIn nobody closed it before this look, so it can only be suspended or closed by hand.
  it('that is not usable is closed at LinkedIn alone, until that was accepted', () => {
    const look = (more: Partial<AdsWatch>) => run(platform, slotOf(more), worldOf(), at(50 * D));
    expect(kinds(look({})).includes('close_account')).toBe(platform === 'linkedin');
    expect(kinds(look({ closeOkAt: at(49 * D) }))).not.toContain('close_account');
  });

  it('a slot of an open account has no such type', () => {
    expect(OPEN_ACCOUNT_IS_NO_SLOT).toEqual([true, true]);
  });
});

describe('the requests of one quiet account in a day', () => {
  // Contract point 24 asks for 3, at Microsoft 6. TikTok's wire needs two for the campaigns, and from
  // day 31 and 32 on the days read are more than TikTok's 30 and LinkedIn's 31 of one request.
  it.each([
    ['google', 3, 3],
    ['meta', 3, 3],
    ['microsoft', 5, 5],
    ['tiktok', 4, 5],
    ['linkedin', 3, 4],
  ] as const)('%s: %i, and after 35 days %i', (platform, early, late) => {
    const count = (n: number) =>
      run(platform, slotOf({ closeOkAt: at((n - 1) * D) }), worldOf(), at(n * D)).sent.length;
    expect([count(5), count(30)]).toEqual([early, early]);
    expect([count(32), count(40)]).toEqual([late, late]);
  });
});

describe('closing', () => {
  it('is what the platform rules say: TikTok by its interface, LinkedIn later by ours', () => {
    expect(Object.keys(CLOSE_AFTER_DAYS).sort()).toEqual(['linkedin', 'tiktok']);
    expect(PLATFORM_RULES.tiktok.closes).toBe('api');
  });

  it('is asked again when spending was seen after an accepted closing', () => {
    const slot = slotOf({ closeOkAt: at(31 * D) });
    const look = (rows: WatchFigure[]) => run('tiktok', slot, worldOf({ rows }), at(34 * D));
    expect(kinds(look([row(31, 9)]))).not.toContain('close_account');
    expect(kinds(look([row(32, 9)]))).toContain('close_account');
  });

  it('is asked again when figures of a day before it grew: the look did not end', () => {
    const slot = slotOf({ closeOkAt: at(31 * D) });
    const look = (n: number, rows = [row(30, 9)]) =>
      run('tiktok', slot, worldOf({ rows }), at(n * D));
    expect(kinds(look(34))).not.toContain('close_account');
    expect(kinds(look(35))).toContain('close_account');
    expect(kinds(look(35, []))).not.toContain('close_account');
  });

  it('counts only when accepted, and is not sent twice in a look', () => {
    const world = worldOf({ account: accountOf({ usable: true }) });
    const look = run('tiktok', slotOf(), world, at(31 * D), only('close_account', lost));
    expect(kinds(look).filter((k) => k === 'close_account')).toHaveLength(1);
    expect(judged(look, at(31 * D)).closeOk).toBe(false);
  });
});

describe('the cap', () => {
  const look = (cap: WatchAccount['cap'], change?: (step: SentStep) => unknown) =>
    run('meta', slotOf(), worldOf({ account: accountOf({ cap }) }), NOW, change);

  it.each([
    ['none, nothing read as spent', null, 0],
    ['above what is spent', { amountMinor: 501, spentMinor: 500 }, 500],
    ['above the smallest amount', { amountMinor: 2, spentMinor: 0 }, 0],
  ])('is set with moreMinor 0 and read back: %s', (_, cap, spentMinor) => {
    const done = look(cap);
    expect(done.sent.slice(-2)).toEqual([{ do: 'set_cap', spentMinor }, { do: 'read_account' }]);
    expect(judged(done).capMinor).toBe(Math.max(spentMinor, 1));
  });

  it.each([
    { amountMinor: 500, spentMinor: 500 },
    { amountMinor: 400, spentMinor: 500 },
    { amountMinor: 1, spentMinor: 0 },
  ])('holds at %o', (cap) => {
    expect(kinds(look(cap))).not.toContain('set_cap');
    expect(judged(look(cap)).capMinor).toBe(cap.amountMinor);
  });

  // Taiwan dollars: Meta takes whole ones only, so the wire writes 1, which is 100 of our minor units.
  it('of the smallest amount holds in a currency of larger steps, once it is ours', () => {
    const dollar = { amountMinor: 100, spentMinor: 0 };
    const world = worldOf({ account: accountOf({ cap: null }) });
    const set = run('meta', slotOf(), world, NOW, (step) => {
      if (step.do === 'set_cap') world.account = accountOf({ cap: dollar });
      return step.do === 'set_cap' ? ok({ ok: true }) : undefined;
    });
    expect(judged(set).capMinor).toBe(100);
    const next = (capMinor: number | null, cap = dollar) =>
      kinds(run('meta', slotOf({ capMinor }), worldOf({ account: accountOf({ cap }) })));
    expect(next(100)).not.toContain('set_cap');
    expect(next(null)).toContain('set_cap');
    expect(next(500, { amountMinor: 500, spentMinor: 0 })).toContain('set_cap');
    const no = look(dollar, only('set_cap', refused()));
    expect(judged(no).capMinor).toBeNull();
  });

  it('refused is not read back; uncertain is, and the reading stays whole', () => {
    const no = look(null, only('set_cap', refused()));
    expect(kinds(no).at(-1)).toBe('set_cap');
    const unsure = look(null, only('set_cap', lost));
    expect(kinds(unsure).at(-1)).toBe('read_account');
    expect(judged(unsure)).toMatchObject({ ok: true, capMinor: null });
  });

  it.each(MANAGED_PLATFORMS.filter((p) => p !== 'meta'))('is never set at %s', (platform) => {
    const done = run(platform, slotOf(), worldOf({ account: accountOf({ cap: null }) }));
    expect(kinds(done)).not.toContain('set_cap');
  });
});

/** The request that brings each of the three readings. */
const READINGS = {
  account: ['read_account'],
  list: ['list_campaigns'],
  figures: ['read_figures', 'submit_report', 'poll_report', 'download_report'],
} as const;
const readingOf = (step: SentStep) =>
  Object.values(READINGS).some((list) => (list as readonly string[]).includes(step.do));

describe('a failed reading is never "nothing spent"', () => {
  const world = () => worldOf({ rows: [row(2, 70)] });

  it.each(MANAGED_PLATFORMS)(
    '%s: each reading missing, broken off, refused and late',
    (platform) => {
      const sent = run(platform, slotOf(), world()).sent.filter(readingOf);
      expect(sent.length).toBeGreaterThanOrEqual(3);
      for (const broken of new Set(sent.map((s) => s.do))) {
        for (const reply of [lost, refused(), refused('transient', 'unknown'), refused('rate')]) {
          const look = run(platform, slotOf(), world(), NOW, only(broken, reply));
          expect(judged(look).ok, broken).toBe(false);
        }
      }
      // Late: the answers came, but the look was forgotten.
      const late = run(platform, slotOf(), world());
      expect(judged(late, at(6 * D + 1))).toMatchObject({ ok: false, running: null });
    },
  );

  it('a missing reading of each kind: what was never asked is not whole', () => {
    for (const n of [0, 1, 2]) {
      let seen = nothingSeen(NOW);
      const w = world();
      for (let i = 0; i < n; i += 1) {
        const step = nextStep('google', slotOf(), seen, NOW) as SentStep;
        seen = seenAfter('google', slotOf(), seen, step, answer(w, step, NOW), NOW);
      }
      expect(judge('google', slotOf(), seen, NOW)).toMatchObject({ ok: false, newDays: null });
    }
  });

  it('days that came count although the reading failed', () => {
    const look = run('google', slotOf(), world(), NOW, only('list_campaigns', lost));
    expect(judged(look)).toMatchObject({ ok: false, running: null, newDays: { [day(2)]: 70 } });
    const none = run('google', slotOf(), world(), NOW, only('read_figures', lost));
    expect(judged(none)).toMatchObject({ ok: false, running: 0, newDays: null });
  });

  it.each([
    ['a day before closing', { ...row(0, 5) }],
    ['a day after today', row(9, 5)],
    ['no day', { ...row(2, 5), day: '2027-03-0x' }],
    ['a fraction', row(2, 1.5)],
    ['a number below 0', row(2, -1)],
  ])('figures with %s are not read', (_, bad) => {
    const change = only('read_figures', ok({ items: [bad], nextCursor: null }));
    const look = run('google', slotOf(), world(), NOW, change);
    expect(judged(look)).toMatchObject({ ok: false, newDays: null });
  });

  it('1,000 seeded orders of answers and failures: whole only when all three came', async () => {
    const fate = fc.array(fc.constantFrom('ok', 'ok', 'ok', 'lost', 'refused', 'broken off'), {
      minLength: 12,
      maxLength: 12,
    });
    await fc.assert(
      fc.property(fc.constantFrom(...MANAGED_PLATFORMS), fate, (platform, fates) => {
        const failed = new Set<string>();
        const came = new Set<string>();
        const look = run(platform, slotOf(), world(), NOW, (step, n) => {
          // The page a broken list promised never comes.
          if (step.do === 'list_campaigns' && step.cursor === 'next') return refused();
          const how = fates[n % fates.length];
          if (how === 'ok') {
            came.add(step.do);
            return undefined;
          }
          if (readingOf(step)) failed.add(step.do);
          if (how === 'lost') return lost;
          // A first page that promises a second, which then fails.
          if (how === 'broken off' && step.do === 'list_campaigns' && step.cursor === null)
            return ok({ items: [], nextCursor: 'next' });
          return refused();
        });
        const all =
          failed.size === 0 &&
          READINGS.account.every((k) => came.has(k)) &&
          came.has('list_campaigns') &&
          came.has(platform === 'microsoft' ? 'download_report' : 'read_figures');
        const seen = judged(look);
        expect(seen.ok).toBe(all);
        if (seen.ok) expect(seen.newDays).toEqual({ [day(2)]: 70 });
      }),
      { seed: 24, numRuns: 1000 },
    );
  });

  it('forgets a cursor after 24 hours, not a millisecond before', () => {
    const look = run('google', slotOf(), world());
    expect(judged(look, at(6 * D)).ok).toBe(true);
    expect(judged(look, at(6 * D + 1))).toEqual({
      ok: false,
      newDays: { [day(2)]: 70 },
      running: null,
      usable: null,
      capMinor: null,
      closeOk: false,
      gone: false,
      parentExternalId: null,
      currency: null,
      timeZone: null,
    });
    expect(nextStep('google', slotOf(), look.seen, at(6 * D + 1))).toEqual({
      do: 'note',
      wrongAccount: false,
    });
  });

  it('forgets a cursor that a wrong clock wrote, instead of waiting for its time', () => {
    const later = at(35 * D);
    const running = only('poll_report', ok({ state: 'running', downloadUrl: null }));
    const look = run('microsoft', slotOf(), world(), later, running);
    expect(look.last.do).toBe('wait');
    expect(nextStep('microsoft', slotOf(), look.seen, NOW).do).toBe('note');
    expect(judged(look, NOW).ok).toBe(false);
  });

  // The 48 hours are `ads_watch_note`'s (packages/db/test/ads-closed-accounts.test.ts).
  it.each([47, 49])('after %i hours of failures a failure is still one', (hours) => {
    const look = run('google', slotOf(), world(), at(hours * H), only('read_figures', lost));
    expect(judged(look, at(hours * H))).toMatchObject({ ok: false, newDays: null });
  });

  it('an account the platform does not know is gone, never quiet', () => {
    const look = run('google', slotOf(), worldOf(), NOW, only('read_account', refused('notFound')));
    expect(kinds(look)).toEqual(['read_account']);
    expect(judged(look)).toMatchObject({ ok: false, gone: true });
  });
});

describe("Microsoft's report", () => {
  const world = () => worldOf({ rows: [row(2, 70)] });

  it('comes over four runs', () => {
    const w = world();
    const running = only('poll_report', ok({ state: 'running', downloadUrl: null }));
    let seen = nothingSeen(NOW);
    const runs: string[][] = [];
    const times = [0, 1, 2, 4].map((minutes) => at(5 * D + minutes * 60_000));
    for (const [i, now] of times.entries()) {
      const look = run('microsoft', slotOf(), w, now, i < 3 ? running : undefined, seen);
      seen = look.seen;
      runs.push(kinds(look));
    }
    expect(runs).toEqual([
      ['read_account', 'list_campaigns', 'submit_report', 'poll_report'],
      [],
      ['poll_report'],
      ['poll_report', 'download_report'],
    ]);
    expect(runs.flat().length).toBeLessThanOrEqual(7);
    expect(judge('microsoft', slotOf(), seen, times[3] as string)).toMatchObject({
      ok: true,
      newDays: { [day(2)]: 70 },
    });
  });

  it('is asked for a new address when the first one is too old to use', () => {
    let seen = nothingSeen(NOW);
    for (let n = 0; n < 4; n += 1) {
      const step = nextStep('microsoft', slotOf(), seen, NOW) as SentStep;
      seen = seenAfter('microsoft', slotOf(), seen, step, answer(world(), step, NOW), NOW);
    }
    const next = (ms: number) => nextStep('microsoft', slotOf(), seen, at(5 * D + ms)).do;
    expect([next(0), next(4 * 60_000 - 1)]).toEqual(['download_report', 'download_report']);
    const now = at(5 * D + 4 * 60_000);
    const look = run('microsoft', slotOf(), world(), now, undefined, seen);
    expect(kinds(look)).toEqual(['poll_report', 'download_report']);
    expect(judged(look, now)).toMatchObject({ ok: true, newDays: { [day(2)]: 70 } });
    // No report any more behind the old address: it is not used again.
    const running = only('poll_report', ok({ state: 'running', downloadUrl: null }));
    const again = run('microsoft', slotOf(), world(), now, running, seen);
    expect([kinds(again), again.last.do]).toEqual([['poll_report'], 'wait']);
  });

  it('that is done without an address has no rows', () => {
    const none = only('poll_report', ok({ state: 'done', downloadUrl: null }));
    const look = run('microsoft', slotOf(), worldOf(), NOW, none);
    expect(look.sent).toHaveLength(4);
    expect(judged(look)).toMatchObject({ ok: true, newDays: {} });
  });

  it.each(['failed', 'running'])('that stays %s is not read', (state) => {
    const change = only('poll_report', ok({ state, downloadUrl: null }));
    let look = run('microsoft', slotOf(), world(), NOW, change);
    for (let i = 1; look.last.do === 'wait'; i += 1) {
      look = run('microsoft', slotOf(), world(), at(5 * D + i * 2 * 60_000), change, look.seen);
      expect(i).toBeLessThan(MAX_POLLS + 1);
    }
    expect(judged(look, at(5 * D + 2 * H))).toMatchObject({ ok: false, newDays: null });
  });
});

describe('figures over several requests', () => {
  it('asks TikTok for 30 days at a time, and keeps both halves', () => {
    const world = worldOf({ rows: [row(2, 7), row(36, 8)] });
    const look = run('tiktok', slotOf(), world, at(36 * D));
    expect(look.sent.filter((s) => s.do === 'read_figures')).toMatchObject([
      { from: day(1), to: day(30) },
      { from: day(31), to: day(36) },
    ]);
    expect(judged(look, at(36 * D))).toMatchObject({
      ok: true,
      newDays: { [day(2)]: 7, [day(36)]: 8 },
    });
    const half = run('tiktok', slotOf(), world, at(36 * D), (s) =>
      s.do === 'read_figures' && s.from === day(31) ? lost : undefined,
    );
    expect(judged(half, at(36 * D))).toMatchObject({ ok: false, newDays: { [day(2)]: 7 } });
  });

  it('follows the cursor, and a page that comes twice adds nothing', () => {
    const page = (nextCursor: string | null) => ok({ items: [row(2, 70)], nextCursor });
    const look = run('linkedin', slotOf(), worldOf(), NOW, (s) =>
      s.do === 'read_figures' ? page(s.cursor === null ? 'b' : null) : undefined,
    );
    expect(judged(look)).toMatchObject({ ok: true, newDays: { [day(2)]: 70 } });
  });

  it.each(['list_campaigns', 'read_figures'] as const)(
    'a %s that never ends stops at the bound',
    (kind) => {
      const endless = only(kind, ok({ items: [], nextCursor: 'more' }));
      const look = run('google', slotOf(), worldOf(), NOW, endless);
      expect(look.sent.filter((s) => s.do === kind)).toHaveLength(MAX_PAGES);
      expect(judged(look).ok).toBe(false);
    },
  );

  it('a list of too many campaigns is not whole, and what was seen is stopped', () => {
    const items = Array.from({ length: MAX_CAMPAIGNS + 1 }, (_, i) => campaign(`${i}`));
    const step = { do: 'list_campaigns', cursor: null } as const;
    const reply = ok({ items, nextCursor: null }) as never;
    let seen = { ...nothingSeen(NOW), accountAsked: true };
    seen = seenAfter('google', slotOf(), seen, step, reply, NOW);
    expect(seen.list).toMatchObject({ state: 'broken' });
    expect(seen.list.stop).toHaveLength(MAX_CAMPAIGNS);
    expect(nextStep('google', slotOf(), seen, NOW)).toMatchObject({ do: 'set_status', id: '0' });
    expect(judge('google', slotOf(), seen, NOW).running).toBeNull();
  });
});

describe('a campaign switched on between list and figures', () => {
  const switchOn = (rows: WatchFigure[]) => {
    const world = worldOf({ rows });
    let listed = false;
    return run('google', slotOf(), world, NOW, (step) => {
      if (step.do === 'read_figures' && !listed) {
        listed = true;
        world.campaigns.push(campaign('7'));
      }
      return undefined;
    });
  };

  it('shows in the figures of today or yesterday: listed again and removed', () => {
    for (const n of [4, 5]) {
      const look = switchOn([row(n, 30)]);
      expect(kinds(look)).toEqual([
        'read_account',
        'list_campaigns',
        'read_figures',
        'list_campaigns',
        'set_status',
      ]);
      expect(judged(look)).toMatchObject({ ok: true, running: 1, newDays: { [day(n)]: 30 } });
    }
  });

  it('is not looked for when only older days show spending', () => {
    expect(kinds(switchOn([row(3, 30)]))).toHaveLength(3);
  });

  it('leaves the number unknown when the second list fails', () => {
    const world = worldOf({ rows: [row(5, 30)] });
    let lists = 0;
    const look = run('google', slotOf(), world, NOW, (step) => {
      if (step.do !== 'list_campaigns') return undefined;
      lists += 1;
      return lists === 2 ? lost : undefined;
    });
    expect(judged(look)).toMatchObject({ ok: false, running: null });
  });
});

describe('an answer about another account', () => {
  const world = () => worldOf({ campaigns: [campaign('1')], rows: [row(2, 70)] });
  const other = { account: accountOf({ accountId: '222', usable: true }) };
  it.each([
    ['google', 'read_account', other.account],
    [
      'google',
      'list_campaigns',
      { items: [{ ...campaign('1'), parentId: '222' }], nextCursor: null },
    ],
    ['google', 'read_figures', { items: [row(2, 5, '222')], nextCursor: null }],
    ['google', 'read_figures', { items: [{ ...row(2, 5), level: 'campaign' }], nextCursor: null }],
    ['google', 'set_status', { id: '222' }],
    ['microsoft', 'download_report', [row(2, 5, '222')]],
  ] as const)('%s %s ends the look as failed and names it', (platform, kind, value) => {
    const look = run(platform, slotOf(), world(), NOW, only(kind, ok(value)));
    expect(look.last).toEqual({ do: 'note', wrongAccount: true });
    expect(look.sent.at(-1)?.do).toBe(kind);
    expect(judged(look)).toMatchObject({ ok: false, running: null, usable: null, gone: false });
    // Nothing of the other account's figures is kept.
    expect(Object.values(judged(look).newDays ?? {})).not.toContain(5);
  });

  it('also when it is the cap read back', () => {
    let reads = 0;
    const look = run('meta', slotOf(), worldOf({ account: accountOf({ cap: null }) }), NOW, (s) => {
      if (s.do !== 'read_account') return undefined;
      reads += 1;
      return reads === 2 ? ok(other.account) : undefined;
    });
    expect(look.last).toEqual({ do: 'note', wrongAccount: true });
    expect(judged(look).ok).toBe(false);
  });
});

describe('the zone, the currency and the forms the note takes', () => {
  const unzoned = (more: Partial<AdsWatch> = {}) => slotOf({ timeZone: null, ...more });
  const zoned = (timeZone: string) => worldOf({ account: accountOf({ timeZone }) });
  const firstDay = (look: Look) =>
    look.sent.find((s) => s.do === 'read_figures')?.from as string | undefined;

  it('counts the closing day again in the zone just learnt, before figures are read', () => {
    // Closed at 12:00 UTC: already the next day at UTC+14, still the same day at UTC-11.
    expect(firstDay(run('google', unzoned(), zoned('Pacific/Kiritimati')))).toBe(day(2));
    expect(firstDay(run('google', unzoned(), zoned('Pacific/Pago_Pago')))).toBe(day(1));
  });

  it('reads only days that are certain when the account does not say its zone', () => {
    const refuse = only('read_account', refused());
    const look = run('google', unzoned(), worldOf({ rows: [row(1, 5), row(2, 7)] }), NOW, refuse);
    expect(firstDay(look)).toBe(day(2));
    expect(judged(look)).toMatchObject({ ok: false, newDays: { [day(2)]: 7 } });
  });

  it('without a closing instant reads no figures until the slot has the zone', () => {
    const look = run('google', unzoned({ closed: false, closedAt: null }), zoned('Europe/Berlin'));
    expect(firstDay(look)).toBeUndefined();
    expect(judged(look)).toMatchObject({ ok: false, newDays: null, timeZone: 'Europe/Berlin' });
  });

  it('counts in UTC when no usable zone is known', () => {
    const look = run('google', unzoned({ closed: false, closedAt: null }), zoned('Nowhere/Town'));
    expect(firstDay(look)).toBe(day(1));
    expect(judged(look)).toMatchObject({ ok: true, timeZone: null });
  });

  it('without a currency reads no amount and is not whole', () => {
    const world = worldOf({ account: accountOf({ currency: 'euro' }), rows: [row(2, 7)] });
    const look = run('google', slotOf({ currency: null }), world);
    expect(firstDay(look)).toBeUndefined();
    expect(judged(look)).toMatchObject({ ok: false, newDays: null, currency: null });
  });

  it('passes a parent, cap or zone in another form as null', () => {
    const cap = { amountMinor: -1, spentMinor: 0 };
    const account = accountOf({ managerId: 'a b', cap, timeZone: 'x'.repeat(65) });
    const look = run('meta', slotOf(), worldOf({ account }), NOW, only('set_cap', refused()));
    expect(judged(look)).toMatchObject({ parentExternalId: null, capMinor: null, timeZone: null });
  });
});
