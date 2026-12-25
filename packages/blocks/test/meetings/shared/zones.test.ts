// Days, times and names of an IANA zone, also across a daylight-saving change.
import { describe, expect, it } from 'vitest';
import { dayInZone, sameClock, timeInZone, zoneName } from '../../../src/meetings/zones.ts';

const BERLIN = 'Europe/Berlin';

describe('zones', () => {
  it('gives the day in the zone across midnight', () => {
    expect(dayInZone('2026-03-28T23:30:00.000Z', BERLIN)).toBe('2026-03-29');
    expect(dayInZone('2026-03-28T23:30:00.000Z', 'America/New_York')).toBe('2026-03-28');
    // Summer time: midnight in Berlin is at 22:00 UTC.
    expect(dayInZone('2026-07-01T22:00:00.000Z', BERLIN)).toBe('2026-07-02');
    expect(dayInZone('2026-12-01T22:00:00.000Z', BERLIN)).toBe('2026-12-01');
  });

  it('words the time across the spring and autumn change', () => {
    const at = (iso: string) => timeInZone(iso, BERLIN, 'en-GB');
    expect(at('2026-03-29T00:59:00.000Z')).toBe('1:59');
    expect(at('2026-03-29T01:00:00.000Z')).toBe('3:00');
    expect(at('2026-10-25T00:30:00.000Z')).toBe('2:30');
    expect(at('2026-10-25T01:30:00.000Z')).toBe('2:30');
  });

  it('knows when two zones show the same clock, which a change can end', () => {
    // London and Lisbon always agree; New York and Berlin change on different days.
    expect(sameClock('Europe/London', 'Europe/Lisbon', '2026-03-29T12:00:00.000Z')).toBe(true);
    expect(sameClock(BERLIN, 'Europe/Paris', '2026-10-25T00:30:00.000Z')).toBe(true);
    expect(sameClock(BERLIN, 'Europe/London', '2026-10-25T00:30:00.000Z')).toBe(false);
  });

  it('names a zone in the language, in Arabic too', () => {
    expect(zoneName(BERLIN, 'en')).toBe('Central European Time');
    expect(zoneName('UTC', 'en')).toBe('Coordinated Universal Time');
    expect(zoneName(BERLIN, 'ar')).toMatch(/[؀-ۿ]/);
    expect(timeInZone('2026-03-29T01:00:00.000Z', BERLIN, 'ar-EG')).not.toBe('');
  });

  it.each([
    ['six decimals', '2026-03-28T23:30:00.123456Z'],
    ['three decimals', '2026-03-28T23:30:00.123Z'],
    ['no decimals', '2026-03-28T23:30:00Z'],
  ])('reads an instant with %s', (_name, iso) => {
    expect(dayInZone(iso, BERLIN)).toBe('2026-03-29');
    expect(timeInZone(iso, BERLIN, 'en-GB')).toBe('0:30');
    expect(sameClock(BERLIN, 'Europe/Paris', iso)).toBe(true);
    expect(sameClock(BERLIN, 'Europe/London', iso)).toBe(false);
  });

  it('keeps the day of the last microsecond before midnight', () => {
    expect(dayInZone('2026-03-28T22:59:59.999999Z', BERLIN)).toBe('2026-03-28');
    expect(timeInZone('2026-03-28T22:59:59.999999Z', BERLIN, 'en-GB')).toBe('23:59');
  });

  it('gives nothing for a bad instant or an unknown zone', () => {
    expect(dayInZone('soon', BERLIN)).toBe('');
    expect(timeInZone('2026-01-01T00:00:00.000Z', 'Mars/Base', 'en')).toBe('');
    expect(zoneName('Mars/Base', 'en')).toBe('Mars/Base');
    expect(sameClock('Mars/Base', 'Mars/Base', '2026-01-01T00:00:00.000Z')).toBe(false);
  });
});
