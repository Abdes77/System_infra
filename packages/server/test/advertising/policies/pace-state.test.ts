// What counts as running, what is settled and which sum is noted (Q41.1306): the cases, and what no
// case names.
import { describe, expect, it } from 'vitest';
import {
  type PaceCampaign,
  type PaceChange,
  type PaceRows,
  paceState,
} from '../../../src/advertising/policies/pace-state.ts';
import { attackCase, cases } from './cases/cases.ts';

describe('the cases of the state', () => {
  const all = cases('pace-state');

  it('are there', () => {
    expect(all.length).toBeGreaterThanOrEqual(35);
  });

  it.each(all)('$id $title', ({ rows, expect: answer }) => {
    expect(paceState(rows)).toEqual(answer);
  });

  it.each(all)('$id: the order of changes and sums changes no byte', ({ rows }) => {
    const other = {
      ...rows,
      changes: rows.changes.toReversed(),
      sums: rows.sums.toReversed(),
    };
    expect(JSON.stringify(paceState(other))).toBe(JSON.stringify(paceState(rows)));
  });
});

const campaign: PaceCampaign = {
  id: 'a',
  ours: true,
  active: true,
  heldBySafety: false,
  dailyMinor: 500,
  endDay: null,
};
const sent: PaceChange = {
  campaignId: 'a',
  to: { dailyMinor: 600 },
  state: 'in_flight',
  sentAt: '2026-12-10T11:00:00.000Z',
  raise: true,
};
const rows: PaceRows = {
  now: '2026-12-10T12:00:00.000Z',
  today: '2026-12-10',
  fullDailyMinor: 3000,
  firstActiveAt: '2026-11-10T12:00:00.000Z',
  campaigns: [campaign],
  changes: [],
  sums: [{ at: '2026-11-10T12:00:00.000Z', minor: 500 }],
};
const b = { ...campaign, id: 'b', dailyMinor: null };

it(attackCase('A-9').title, () => {
  const state = paceState({ ...rows, campaigns: [campaign, b] });
  expect(state).toMatchObject({ known: false, runningMinor: 500 });
  expect(state.pace.items[1]).toMatchObject({ id: 'b', active: true, dailyMinor: 0 });
});

describe('what no case names', () => {
  it('does not know the state while something is in flight for a campaign that is not listed', () => {
    const changes = [{ ...sent, campaignId: 'gone' }];
    expect(paceState({ ...rows, changes }).known).toBe(false);
    // What was applied is in the mirror, and a campaign that is gone does not run.
    expect(
      paceState({ ...rows, changes: [{ ...sent, campaignId: 'gone', state: 'applied' }] }),
    ).toEqual(paceState(rows));
  });

  it('leaves out what is in flight for a campaign of a person', () => {
    const campaigns = [campaign, { ...campaign, id: 'p', ours: false }];
    const changes = [{ ...sent, campaignId: 'p' }];
    expect(paceState({ ...rows, campaigns, changes })).toEqual(paceState(rows));
  });

  it('takes an unknown budget with a raise in flight as unknown, at the higher amount', () => {
    const state = paceState({ ...rows, campaigns: [{ ...b, id: 'a' }], changes: [sent] });
    expect(state).toMatchObject({ known: false, runningMinor: 0 });
    expect([state.pace.items[0]?.dailyMinor, state.settled[0]?.dailyMinor]).toEqual([600, 0]);
  });

  it('counts a start and a pause in flight as running, and as paused once both have ended', () => {
    const changes = [true, false].map((active) => ({ ...sent, to: { active }, raise: false }));
    const state = paceState({ ...rows, campaigns: [{ ...campaign, active: false }], changes });
    expect(state.runningMinor).toBe(0);
    expect([state.pace.items[0]?.active, state.settled[0]?.active]).toEqual([true, false]);
  });

  it('does not count a paused campaign as running because a pause of it is in flight', () => {
    const paused = { ...campaign, active: false };
    const changes = [{ ...sent, to: { active: false }, raise: false }];
    const state = paceState({ ...rows, campaigns: [paused], changes });
    expect([state.pace.items[0]?.active, state.settled[0]?.active]).toEqual([false, false]);
    expect(state.runningMinor).toBe(0);
    // Nor does an unknown budget of it count: nothing of it can run.
    const unknown = { ...paused, dailyMinor: null };
    expect(paceState({ ...rows, campaigns: [unknown], changes }).known).toBe(true);
  });

  it('ends the gap of a raise exactly 48 hours after it was sent', () => {
    const lastRaiseAt = (sentAt: string) =>
      paceState({ ...rows, changes: [{ ...sent, state: 'applied', sentAt }] }).pace.items[0]
        ?.lastRaiseAt;
    expect(lastRaiseAt('2026-12-08T12:00:00.000Z')).toBeNull();
    expect(lastRaiseAt('2026-12-08T12:00:00.001Z')).toBe('2026-12-08T12:00:00.001Z');
  });

  const broken: [string, Partial<PaceRows>][] = [
    ['today', { today: '10-12-2026' }],
    ['now', { now: '2026-12-10T12:00:00' }],
    ['firstActiveAt', { firstActiveAt: '2026-02-30T12:00:00.000Z' }],
    ['id', { campaigns: [campaign, campaign] }],
    ['endDay', { campaigns: [{ ...campaign, endDay: '2026-12-9' }] }],
    ['dailyMinor', { campaigns: [{ ...campaign, dailyMinor: 0.5 }] }],
    ['dailyMinor', { changes: [{ ...sent, to: { dailyMinor: -1 } }] }],
    ['sentAt', { changes: [{ ...sent, sentAt: '2026-02-30T12:00:00.000Z' }] }],
    ['at', { sums: [{ at: '2026-12-10', minor: 1 }] }],
    ['minor', { sums: [{ at: rows.now, minor: -1 }] }],
  ];
  it.each(broken)('refuses a wrong %s and never names the value', (member, change) => {
    expect(() => paceState({ ...rows, ...change })).toThrow(new RegExp(`^pace: wrong ${member}$`));
  });
});
