// @vitest-environment node
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type History, history } from './history.ts';
import { playHistory } from './pipeline.ts';

const MANY = 600;
const draw = (numRuns: number, seed = 41) => fc.sample(history, { seed, numRuns });
const zonesOf = ({ accounts }: History) => new Set(accounts.map(({ timeZone }) => timeZone));

describe('the histories', () => {
  it('are plain JSON, in order of time, and the same for the same seed', async () => {
    const [first, second] = [await draw(50), await draw(50)];
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    for (const { startAt, endAt, events } of first) {
      const times = events.map(({ at }) => at);
      expect(times).toEqual([...times].sort());
      expect(times.every((at) => at >= startAt && at < endAt)).toBe(true);
    }
  });

  it('have the zones Q41.128 asks for', async () => {
    const all = await draw(MANY);
    const several = all.filter(({ accounts }) => accounts.length > 1);
    const inTurns = several.filter((one) => zonesOf(one).size > 1);
    expect(inTurns.length).toBeGreaterThanOrEqual(several.length / 2);
    const both = (a: string, b: string) =>
      all.filter((one) => zonesOf(one).has(a) && zonesOf(one).has(b)).length / MANY;
    expect(both('Europe/Amsterdam', 'America/New_York')).toBeGreaterThan(0.02);
    expect(both('Pacific/Kiritimati', 'Pacific/Pago_Pago')).toBeGreaterThan(0.02);
    expect(inTurns.some((one) => zonesOf(one).size === 3)).toBe(true);
  });

  it('ask for the largest budget in most new campaigns, and for the movable one at half of Google', async () => {
    const all = await draw(MANY);
    const isGoogle = ({ accounts }: History, id: string) =>
      accounts.find((one) => one.id === id)?.platform === 'google';
    const lines = all.flatMap((one) => {
      const plans = one.events.flatMap((event) => (event.kind === 'plan' ? event.lines : []));
      return plans
        .filter(({ budget }) => budget.of !== 'now')
        .map(({ budget, accountId }) => ({ budget, isGoogle: isGoogle(one, accountId) }));
    });
    expect(lines.length).toBeGreaterThan(MANY);
    const google = lines.filter((line) => line.isGoogle);
    const movable = google.filter(({ budget }) => budget.of === 'movable').length / google.length;
    expect(movable).toBeGreaterThan(0.4);
    expect(movable).toBeLessThan(0.6);
    expect(lines.every((line) => line.isGoogle || line.budget.of === 'largest')).toBe(true);
  });

  it('have no watchdog in 40 to 60 % (Q41.130)', async () => {
    const without = (await draw(MANY)).filter((one) => !one.hasWatchdog).length;
    expect(without).toBeGreaterThan(0.4 * MANY);
    expect(without).toBeLessThan(0.6 * MANY);
  });

  it('give the same bytes when they are played again, also from their text', async () => {
    for (const one of await draw(2, 7)) {
      const again = JSON.parse(JSON.stringify(one)) as History;
      expect(JSON.stringify(playHistory(again))).toBe(JSON.stringify(playHistory(one)));
    }
  });
});
