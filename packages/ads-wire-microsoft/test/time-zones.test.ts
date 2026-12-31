// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fromVendorZone, toVendorZone } from '../src/time-zones.ts';
import zones from '../src/vendor/time-zones.json' with { type: 'json' };
import { refusalProblems } from './fixtures.ts';

const USES = ['campaign', 'account', 'report'] as const;
const refuses = (iana: string) => {
  for (const use of USES) {
    const run = () => toVendorZone(iana, use);
    expect(refusalProblems({ code: 'unknown_time_zone', field: 'timeZone' }, run), iana).toEqual(
      [],
    );
  }
};

describe('time zones', () => {
  it('has 75 names in each of the three lists, none twice, and no IANA name twice', () => {
    expect(zones).toHaveLength(75);
    for (const use of USES) expect(new Set(zones.map((zone) => zone[use])).size).toBe(75);
    const iana = zones.flatMap((zone) => [zone.iana, ...zone.also]).filter((name) => name !== null);
    expect(new Set(iana).size).toBe(iana.length);
    for (const name of iana) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: name }), name).not.toThrow();
    }
  });

  it.each(USES)('maps every zone back to itself or to its main zone, spelled for %s', (use) => {
    for (const zone of zones) {
      expect(fromVendorZone(zone[use])).toBe(zone.iana);
      for (const name of zone.iana === null ? [] : [zone.iana, ...zone.also]) {
        expect(toVendorZone(name, use)).toBe(zone[use]);
      }
    }
  });

  it('spells the odd names as each list does', () => {
    const spelled = (iana: string) => USES.map((use) => toVendorZone(iana, use));
    expect(spelled('America/St_Johns')).toEqual([
      'Newfoundland and Labrador',
      'Newfoundland',
      'Newfoundland',
    ]);
    expect(spelled('Asia/Karachi')).toEqual([
      'IslandamabadKarachiTashkent',
      'IslamabadKarachiTashkent',
      'IslandamabadKarachiTashkent',
    ]);
    expect(spelled('Asia/Yangon')).toEqual(['Yangon', 'Rangoon', 'Rangoon']);
    expect(spelled('Europe/Athens')).toEqual([
      'AthensBuckarestIstanbul',
      'AthensBuckarestIstanbul',
      'AthensIslandanbulMinsk',
    ]);
    expect(spelled('Pacific/Pago_Pago')[2]).toBe('MidwayIslandandSamoa');
    expect(spelled('Pacific/Guadalcanal')[2]).toBe('MagadanSolomonIslandNewCaledonia');
  });

  it('has every zone of the United States but America/Adak', () => {
    const names = {
      EasternTimeUSCanada:
        'America/New_York America/Detroit America/Kentucky/Louisville America/Kentucky/Monticello',
      IndianaEast:
        'America/Indiana/Indianapolis America/Indiana/Vincennes America/Indiana/Winamac America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Vevay',
      CentralTimeUSCanada:
        'America/Chicago America/Indiana/Tell_City America/Indiana/Knox America/Menominee America/North_Dakota/Center America/North_Dakota/New_Salem America/North_Dakota/Beulah',
      MountainTimeUSCanada: 'America/Denver America/Boise',
      Arizona: 'America/Phoenix',
      PacificTimeUSCanadaTijuana: 'America/Los_Angeles',
      Alaska:
        'America/Anchorage America/Juneau America/Sitka America/Metlakatla America/Yakutat America/Nome',
      Hawaii: 'Pacific/Honolulu',
      CaracasLaPaz: 'America/Puerto_Rico America/St_Thomas',
      GuamPortMoresby: 'Pacific/Guam Pacific/Saipan',
      MidwayIslandAndSamoa: 'Pacific/Pago_Pago',
    };
    for (const [vendor, list] of Object.entries(names)) {
      for (const iana of list.split(' ')) expect(toVendorZone(iana, 'campaign')).toBe(vendor);
    }
    refuses('America/Adak');
  });

  it('sends an old name like its present one', () => {
    for (const [old, present] of [
      ['US/Eastern', 'America/New_York'],
      ['US/Central', 'America/Chicago'],
      ['US/Mountain', 'America/Denver'],
      ['US/Pacific', 'America/Los_Angeles'],
      ['US/Alaska', 'America/Anchorage'],
      ['US/Hawaii', 'Pacific/Honolulu'],
      ['US/Arizona', 'America/Phoenix'],
      ['US/Michigan', 'America/Detroit'],
      ['US/East-Indiana', 'America/Indiana/Indianapolis'],
      ['America/Indianapolis', 'America/Indiana/Indianapolis'],
      ['America/Louisville', 'America/Kentucky/Louisville'],
      ['Asia/Calcutta', 'Asia/Kolkata'],
      ['Asia/Rangoon', 'Asia/Yangon'],
      ['Europe/Kiev', 'Europe/Kyiv'],
    ] as const) {
      for (const use of USES) expect(toVendorZone(old, use)).toBe(toVendorZone(present, use));
    }
  });

  it('refuses every other zone', () => {
    const canada = ['America/Winnipeg', 'America/Edmonton', 'America/Vancouver'];
    const others = ['US/Aleutian', 'US/Samoa', 'UTC', 'america/new_york', 'EasternTimeUSCanada'];
    for (const iana of [...canada, ...others, '', '__proto__', 'constructor']) refuses(iana);
  });

  it('refuses a missing zone, and does not send a name without a partner for it', () => {
    for (const iana of [null, undefined]) refuses(iana as never);
  });

  it('reads no zone from a name without a partner or a new one', () => {
    for (const name of ['AlmatyNovosibirsk', 'Greenland', 'AtlantisTime', '', 'America/New_York']) {
      expect(fromVendorZone(name)).toBeNull();
    }
    expect(fromVendorZone(undefined)).toBeNull();
  });
});
