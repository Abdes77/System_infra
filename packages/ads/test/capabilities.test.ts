// @vitest-environment node
// What the guard relies on in `CAPABILITIES` (Q41.103): nobody can change it, nothing is missing, and
// the spending rules are those of design 14.4. A number here only goes up, with the page that says so.
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  CAPABILITIES,
  type Capability,
  type SpendRule,
  type TextField,
} from '../src/index.ts';

const all = Object.entries(CAPABILITIES) as [AdsPlatform, Capability][];

/** Paths of every object under `value` that can still be changed. */
function unfrozen(value: unknown, path: string): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const below = Object.entries(value).flatMap(([key, v]) => unfrozen(v, `${path}.${key}`));
  return Object.isFrozen(value) ? below : [path, ...below];
}

describe('CAPABILITIES', () => {
  it('has the six platforms, each under its own name', () => {
    expect(all.map(([name]) => name).sort()).toEqual(
      ['amazon', 'google', 'linkedin', 'meta', 'microsoft', 'tiktok'].sort(),
    );
    for (const [name, c] of all) expect(c.platform).toBe(name);
  });

  it('is deep-frozen', () => {
    expect(unfrozen(CAPABILITIES, 'CAPABILITIES')).toEqual([]);
    expect(() => {
      CAPABILITIES.google.spend.dayPerMille = 1000;
    }).toThrow(TypeError);
    expect(CAPABILITIES.google.spend.dayPerMille).toBe(2000);
  });

  it('finds an object that is not frozen', () => {
    expect(unfrozen(Object.freeze({ a: { b: [] } }), 'x')).toEqual(['x.a', 'x.a.b']);
  });

  it('has the spending rules of design 14.4', () => {
    const month = (fullMonthMilliDays: number | null) =>
      ({ kind: 'month', fullMonthMilliDays }) as const;
    const week = (startsOn: 0 | 1) => ({ kind: 'week', startsOn }) as const;
    const rule = (
      dayPerMille: number,
      period: SpendRule['period'],
      settleHours: number,
      effectMinutes: number,
    ): SpendRule => ({ dayPerMille, period, settleHours, effectMinutes });
    expect(Object.fromEntries(all.map(([name, c]) => [name, c.spend]))).toEqual({
      google: rule(2000, month(30_400), 24, 30),
      meta: rule(1750, week(0), 48, 30),
      microsoft: rule(2000, month(null), 24, 60),
      tiktok: rule(1250, week(0), 48, 60),
      linkedin: rule(2000, week(1), 48, 60),
      amazon: rule(2000, month(null), 72, 60),
    });
    expect(Object.fromEntries(all.map(([name, c]) => [name, c.figureDelayMinutes]))).toEqual({
      google: 180,
      meta: 60,
      microsoft: 180,
      tiktok: 1440,
      linkedin: 180,
      amazon: 1440,
    });
  });

  // Not a spending number: a text length follows its page, down as well as up (Q41.1197).
  it('has the two text lengths read on the platform page, with that page', () => {
    const { meta, linkedin } = CAPABILITIES;
    expect(meta.texts.feed?.primaryTexts?.chars).toBe(1024);
    expect(linkedin.texts.feed?.businessName?.chars).toBe(100);
    for (const [capability, page] of [
      [
        meta,
        'https://developers.facebook.com/docs/marketing-api/ad-creative/asset-feed-spec/options',
      ],
      [linkedin, 'https://www.linkedin.com/help/linkedin/answer/a566295'],
    ] as const) {
      expect(capability.sources).toContainEqual({ page, read: '2026-12-25', confirmed: true });
    }
  });
});

describe.each(all)('%s', (name, c) => {
  it('has a spending rule with a source read on the vendor page', () => {
    expect(c.spend.dayPerMille).toBeGreaterThanOrEqual(1000);
    expect(c.sources.filter((s) => s.confirmed).length).toBeGreaterThan(0);
    for (const s of c.sources) {
      expect(new URL(s.page).protocol).toBe('https:');
      expect(new Date(`${s.read}T00:00:00Z`).toISOString().slice(0, 10)).toBe(s.read);
    }
    expect(new Set(c.sources.map((s) => s.page)).size).toBe(c.sources.length);
  });

  it('has a smallest budget, media and texts for exactly its kinds', () => {
    const kinds = [...c.kinds].sort();
    expect(kinds.length).toBeGreaterThan(0);
    expect(Object.keys(c.minDailyUsdCents).sort()).toEqual(kinds);
    expect(Object.keys(c.media).sort()).toEqual(kinds);
    // Amazon shows the product's own page: there is no text to write.
    expect(Object.keys(c.texts).sort()).toEqual(name === 'amazon' ? [] : kinds);
  });

  it('has whole numbers in the right order', () => {
    for (const cents of Object.values(c.minDailyUsdCents)) {
      expect(Number.isInteger(cents) && cents > 0).toBe(true);
    }
    for (const texts of Object.values(c.texts)) {
      for (const [field, t] of Object.entries(texts) as [
        TextField,
        { min: number; max: number; chars: number },
      ][]) {
        expect([t.min, t.max, t.chars].every(Number.isInteger), field).toBe(true);
        expect(t.min >= 0 && t.max >= Math.max(1, t.min) && t.chars > 0, field).toBe(true);
      }
    }
    for (const m of Object.values(c.media)) {
      // A kind that needs a file says which shapes it takes.
      if (m.minImages + m.minVideos > 0) expect(m.ratios.length).toBeGreaterThan(0);
    }
  });
});
