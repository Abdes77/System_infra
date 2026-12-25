// Version ends (Q41.1931).
import { describe, expect, it, vi } from 'vitest';
import {
  ADS_VERSIONS,
  type AdsOverviewPlatform,
  type AdsVersionFacts,
  versionEnd,
} from '../../../src/advertising/versions.ts';

// Every read of a wire is noted, and every function below it is replaced by one that notes its
// call: a build function that were reached would show in both.
const seen = vi.hoisted(() => ({
  reads: [] as string[],
  calls: [] as string[],
  watch(platform: string, value: unknown, path: string): unknown {
    if (typeof value === 'function') {
      return () => {
        this.calls.push(`${platform}.${path}`);
        throw new Error('no function of a wire may be reached');
      };
    }
    if (typeof value !== 'object' || value === null) return value;
    const copy: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value)) {
      Object.defineProperty(copy, key, {
        enumerable: true,
        get: () => {
          this.reads.push(`${platform}.${path === '' ? '' : `${path}.`}${key}`);
          return this.watch(platform, member, path === '' ? key : `${path}.${key}`);
        },
      });
    }
    return copy;
  },
}));

const watched = vi.hoisted(() => async (platform: string, original: () => Promise<unknown>) => {
  const actual = (await original()) as { wire: unknown };
  return { wire: seen.watch(platform, actual.wire, '') };
});

vi.mock('@erp/ads-wire-google', (original) => watched('google', original));
vi.mock('@erp/ads-wire-linkedin', (original) => watched('linkedin', original));
vi.mock('@erp/ads-wire-meta', (original) => watched('meta', original));
vi.mock('@erp/ads-wire-microsoft', (original) => watched('microsoft', original));
vi.mock('@erp/ads-wire-tiktok', (original) => watched('tiktok', original));

const PLATFORMS: AdsOverviewPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];

const facts = (over: Partial<AdsVersionFacts>): AdsVersionFacts => ({
  versionFor: null,
  versionEndsOn: null,
  versionCheckedAt: null,
  ...over,
});

describe('the versions', () => {
  it('are those of the five wires', async () => {
    for (const platform of PLATFORMS) {
      const { wire } = (await vi.importActual(`@erp/ads-wire-${platform}`)) as {
        wire: { apiVersion: string; apiVersionSunset: string | null };
      };
      expect(ADS_VERSIONS[platform], platform).toEqual({
        name: wire.apiVersion,
        endsOn: wire.apiVersionSunset,
      });
    }
    expect(Object.keys(ADS_VERSIONS).sort()).toEqual([...PLATFORMS].sort());
  });

  it('read two constants of each wire and reach no function of it', () => {
    for (const platform of PLATFORMS) versionEnd(platform, null, '2027-01-01');
    expect([...seen.reads].sort()).toEqual(
      PLATFORMS.flatMap((p) => [`${p}.apiVersion`, `${p}.apiVersionSunset`]).sort(),
    );
    expect(seen.calls).toEqual([]);
  });
});

describe('versionEnd', () => {
  const { name, endsOn } = ADS_VERSIONS.google;

  it('knows no end where neither the wire nor staff name one', () => {
    expect(versionEnd('meta', null, '2026-12-25')).toEqual({
      name: ADS_VERSIONS.meta.name,
      endsOn: null,
      daysLeft: null,
      checkedAt: null,
    });
  });

  it('takes what staff entered for the version in the code', () => {
    const entered = facts({
      versionFor: ADS_VERSIONS.meta.name,
      versionEndsOn: '2027-03-01',
      versionCheckedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(versionEnd('meta', entered, '2027-02-28')).toEqual({
      name: ADS_VERSIONS.meta.name,
      endsOn: '2027-03-01',
      daysLeft: 1,
      checkedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('does not count an end entered for another version', () => {
    const other = facts({ versionFor: 'v0', versionEndsOn: '2027-01-01' });
    expect(versionEnd('google', other, '2026-12-25').endsOn).toBe(endsOn);
    expect(versionEnd('tiktok', other, '2026-12-25').endsOn).toBeNull();
    expect(versionEnd('tiktok', facts({ versionEndsOn: '2027-01-01' }), '2026-12-25').endsOn).toBe(
      null,
    );
  });

  it('lets the earlier end win', () => {
    const at = (versionEndsOn: string) =>
      versionEnd('google', facts({ versionFor: name, versionEndsOn }), '2026-12-25').endsOn;
    expect(at('2027-05-01')).toBe('2027-05-01');
    expect(at('2028-05-01')).toBe(endsOn);
    expect(versionEnd('google', facts({ versionFor: name }), '2026-12-25').endsOn).toBe(endsOn);
  });

  it('counts whole days over the end of a year, on the day and after it', () => {
    const entered = facts({ versionFor: ADS_VERSIONS.meta.name, versionEndsOn: '2027-01-02' });
    const left = (today: string) => versionEnd('meta', entered, today).daysLeft;
    expect(left('2026-12-30')).toBe(3);
    expect(left('2026-12-30T23:59:59.999Z')).toBe(3);
    expect(left('2027-01-02')).toBe(0);
    expect(left('2027-01-02T23:00:00Z')).toBe(0);
    expect(left('2027-01-05')).toBe(-3);
    // A leap year between: 2028 has 366 days.
    const later = facts({ versionFor: ADS_VERSIONS.meta.name, versionEndsOn: '2029-01-01' });
    expect(versionEnd('meta', later, '2028-01-01').daysLeft).toBe(366);
  });
});
