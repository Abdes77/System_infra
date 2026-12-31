import { describe, expect, it } from 'vitest';
import { dayInZone, endOfDayUtc, runTimes, startOfDayUtc, startTime } from '../src/days.ts';
import { expectRefusal } from './refusal.ts';

/** The zones of doc 1737586324313089, in its order. */
const ZONES = `
  Africa/Accra Africa/Cairo Africa/Casablanca Africa/Johannesburg Africa/Lagos Africa/Nairobi
  Africa/Tunis America/Anchorage America/Argentina/Buenos_Aires America/Argentina/Salta
  America/Argentina/San_Luis America/Asuncion America/Atikokan America/Belem America/Blanc-Sablon
  America/Bogota America/Campo_Grande America/Caracas America/Chicago America/Costa_Rica
  America/Dawson America/Dawson_Creek America/Denver America/Edmonton America/El_Salvador
  America/Guatemala America/Guayaquil America/Halifax America/Hermosillo America/Iqaluit
  America/Jamaica America/La_Paz America/Lima America/Los_Angeles America/Managua
  America/Mazatlan America/Mexico_City America/Montevideo America/Nassau America/New_York
  America/Noronha America/Panama America/Phoenix America/Port_of_Spain America/Puerto_Rico
  America/Rainy_River America/Regina America/Santiago America/Santo_Domingo America/Sao_Paulo
  America/St_Johns America/Tegucigalpa America/Tijuana America/Toronto America/Vancouver
  Asia/Amman Asia/Baghdad Asia/Bahrain Asia/Bangkok Asia/Beirut Asia/Colombo Asia/Dhaka
  Asia/Dubai Asia/Gaza Asia/Ho_Chi_Minh Asia/Hong_Kong Asia/Irkutsk Asia/Jakarta Asia/Jayapura
  Asia/Jerusalem Asia/Kamchatka Asia/Karachi Asia/Kolkata Asia/Krasnoyarsk Asia/Kuala_Lumpur
  Asia/Kuwait Asia/Magadan Asia/Makassar Asia/Manila Asia/Muscat Asia/Nicosia Asia/Omsk
  Asia/Phnom_Penh Asia/Qatar Asia/Riyadh Asia/Seoul Asia/Shanghai Asia/Singapore Asia/Taipei
  Asia/Tokyo Asia/Vladivostok Asia/Yakutsk Asia/Yekaterinburg Atlantic/Azores Atlantic/Canary
  Atlantic/Reykjavik Australia/Broken_Hill Australia/Perth Australia/Sydney Europe/Amsterdam
  Europe/Athens Europe/Belgrade Europe/Berlin Europe/Bratislava Europe/Brussels Europe/Bucharest
  Europe/Budapest Europe/Copenhagen Europe/Dublin Europe/Helsinki Europe/Istanbul
  Europe/Kaliningrad Europe/Kiev Europe/Lisbon Europe/Ljubljana Europe/London Europe/Luxembourg
  Europe/Madrid Europe/Malta Europe/Moscow Europe/Oslo Europe/Paris Europe/Prague Europe/Riga
  Europe/Rome Europe/Samara Europe/Sarajevo Europe/Skopje Europe/Sofia Europe/Stockholm
  Europe/Tallinn Europe/Vienna Europe/Vilnius Europe/Warsaw Europe/Zagreb Europe/Zurich
  Indian/Maldives Indian/Mauritius Pacific/Apia Pacific/Auckland Pacific/Easter Pacific/Galapagos
  Pacific/Honolulu Pacific/Majuro Pacific/Midway Pacific/Niue Pacific/Pago_Pago
`
  .trim()
  .split(/\s+/);

/** The day tests; `windowType` is `typeof window` in the environment they are meant for. */
export function registerDayTests(windowType: string): void {
  describe(`dayInZone (window: ${windowType})`, () => {
    it('runs in the environment it is meant for', () => {
      expect(typeof window).toBe(windowType);
    });

    it.each([
      ['2027-01-15 04:59:59', 'America/New_York', '2027-01-14'],
      ['2027-01-15 05:00:00', 'America/New_York', '2027-01-15'],
      ['2027-07-15 03:59:59', 'America/New_York', '2027-07-14'],
      ['2027-07-15 04:00:00', 'America/New_York', '2027-07-15'],
      ['2027-07-15 06:59:59', 'America/Phoenix', '2027-07-14'],
      ['2026-12-31 22:59:59', 'Europe/Stockholm', '2026-12-31'],
      ['2026-12-31 23:00:00', 'Europe/Stockholm', '2027-01-01'],
      ['2027-01-15 18:29:59', 'Asia/Kolkata', '2027-01-15'],
      ['2027-01-15 18:30:00', 'Asia/Kolkata', '2027-01-16'],
      ['2027-01-15 10:59:59', 'Pacific/Niue', '2027-01-14'],
      ['2028-02-29 12:00:00', 'Pacific/Apia', '2028-03-01'],
      ['2036-12-30 00:00:00', 'UTC', '2036-12-30'],
    ])('%s is in %s the day %s', (text, zone, day) => {
      expect(dayInZone(text, zone)).toBe(day);
    });

    it("reads TikTok's fixed zones, whose sign is turned round", () => {
      // `Etc/GMT+5` lies five hours west of Greenwich, with no summer time.
      for (const month of ['01', '07']) {
        expect(dayInZone(`2027-${month}-15 04:59:59`, 'Etc/GMT+5')).toBe(`2027-${month}-14`);
        expect(dayInZone(`2027-${month}-15 05:00:00`, 'Etc/GMT+5')).toBe(`2027-${month}-15`);
      }
      expect(dayInZone('2027-01-15 12:00:00', 'Etc/GMT-12')).toBe('2027-01-16');
      expect(dayInZone('2027-01-15 11:59:59', 'Etc/GMT-12')).toBe('2027-01-15');
    });

    it.each([
      // The last second of the day before, the first of the day, its last, the first of the next.
      ['America/New_York', '2027-03-14', '2027-03-14 05:00:00', '2027-03-15 04:00:00'],
      ['America/New_York', '2027-11-07', '2027-11-07 04:00:00', '2027-11-08 05:00:00'],
      ['Europe/Berlin', '2027-03-28', '2027-03-27 23:00:00', '2027-03-28 22:00:00'],
      ['Europe/Berlin', '2027-10-31', '2027-10-30 22:00:00', '2027-10-31 23:00:00'],
      ['Australia/Sydney', '2027-10-03', '2027-10-02 14:00:00', '2027-10-03 13:00:00'],
    ])('in %s the day %s with a clock change has its own length', (zone, day, from, to) => {
      const before = (text: string) =>
        new Date(Date.parse(`${text.replace(' ', 'T')}Z`) - 1000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' ');
      expect(dayInZone(from, zone)).toBe(day);
      expect(dayInZone(before(to), zone)).toBe(day);
      expect(dayInZone(before(from), zone)).not.toBe(day);
      expect(dayInZone(to, zone)).not.toBe(day);
    });

    it("knows every zone of TikTok's list", () => {
      expect(ZONES).toHaveLength(147);
      const unknown = ZONES.filter((zone) => dayInZone('2027-01-15 12:00:00', zone) === null);
      expect(unknown).toEqual([]);
    });

    it.each(['', 'Mars/Olympus', 'America/New York', 'New York'])(
      'answers null for the zone "%s"',
      (zone) => {
        expect(dayInZone('2027-01-15 12:00:00', zone)).toBeNull();
      },
    );

    it('answers null for no zone, and does not take the one of the machine', () => {
      expect(dayInZone('2027-01-15 12:00:00', undefined as unknown as string)).toBeNull();
      expect(dayInZone('2027-01-15 12:00:00', null as unknown as string)).toBeNull();
    });

    it.each([
      '',
      '2027-01-15',
      '2027-01-15T12:00:00',
      '2027-01-15T12:00:00Z',
      '2027-01-15 12:00',
      '2027-01-15 12:00:00 ',
      '2027-01-15 12:00:00Z',
      '2027-02-30 12:00:00',
      '2027-13-01 12:00:00',
      '2027-01-15 24:00:00',
      '2027-01-15 12:60:00',
      '0000-00-00 00:00:00',
      1_800_000_000,
      null,
      undefined,
      {},
    ])('answers null for the text %j', (text) => {
      expect(dayInZone(text, 'America/New_York')).toBeNull();
    });
  });
}

/** Every zone with the days before, of and after both clock changes of 2027, or the same days without one. */
const RUNS: [zone: string, day: string, start: string, end: string][] = [
  ['America/New_York', '2027-03-13', '2027-03-13 05:00:00', '2027-03-14 04:59:59'],
  ['America/New_York', '2027-03-14', '2027-03-14 05:00:00', '2027-03-15 03:59:59'],
  ['America/New_York', '2027-03-15', '2027-03-15 04:00:00', '2027-03-16 03:59:59'],
  ['America/New_York', '2027-11-06', '2027-11-06 04:00:00', '2027-11-07 03:59:59'],
  ['America/New_York', '2027-11-07', '2027-11-07 04:00:00', '2027-11-08 04:59:59'],
  ['America/New_York', '2027-11-08', '2027-11-08 05:00:00', '2027-11-09 04:59:59'],
  ['America/Los_Angeles', '2027-03-13', '2027-03-13 08:00:00', '2027-03-14 07:59:59'],
  ['America/Los_Angeles', '2027-03-14', '2027-03-14 08:00:00', '2027-03-15 06:59:59'],
  ['America/Los_Angeles', '2027-03-15', '2027-03-15 07:00:00', '2027-03-16 06:59:59'],
  ['America/Los_Angeles', '2027-11-06', '2027-11-06 07:00:00', '2027-11-07 06:59:59'],
  ['America/Los_Angeles', '2027-11-07', '2027-11-07 07:00:00', '2027-11-08 07:59:59'],
  ['America/Los_Angeles', '2027-11-08', '2027-11-08 08:00:00', '2027-11-09 07:59:59'],
  ['America/Phoenix', '2027-03-14', '2027-03-14 07:00:00', '2027-03-15 06:59:59'],
  ['America/Phoenix', '2027-11-07', '2027-11-07 07:00:00', '2027-11-08 06:59:59'],
  ['Etc/GMT+5', '2027-03-14', '2027-03-14 05:00:00', '2027-03-15 04:59:59'],
  ['Etc/GMT+5', '2027-11-07', '2027-11-07 05:00:00', '2027-11-08 04:59:59'],
  ['Europe/Berlin', '2027-03-27', '2027-03-26 23:00:00', '2027-03-27 22:59:59'],
  ['Europe/Berlin', '2027-03-28', '2027-03-27 23:00:00', '2027-03-28 21:59:59'],
  ['Europe/Berlin', '2027-03-29', '2027-03-28 22:00:00', '2027-03-29 21:59:59'],
  ['Europe/Berlin', '2027-10-30', '2027-10-29 22:00:00', '2027-10-30 21:59:59'],
  ['Europe/Berlin', '2027-10-31', '2027-10-30 22:00:00', '2027-10-31 22:59:59'],
  ['Europe/Berlin', '2027-11-01', '2027-10-31 23:00:00', '2027-11-01 22:59:59'],
  // Santiago changes at midnight. On 3 April the hour from 23:00 comes twice: the first end counts.
  ['America/Santiago', '2027-04-02', '2027-04-02 03:00:00', '2027-04-03 02:59:59'],
  ['America/Santiago', '2027-04-03', '2027-04-03 03:00:00', '2027-04-04 02:59:59'],
  ['America/Santiago', '2027-04-04', '2027-04-04 04:00:00', '2027-04-05 03:59:59'],
  // On 5 September midnight never comes: the day begins at 01:00.
  ['America/Santiago', '2027-09-04', '2027-09-04 04:00:00', '2027-09-05 03:59:59'],
  ['America/Santiago', '2027-09-05', '2027-09-05 04:00:00', '2027-09-06 02:59:59'],
  ['America/Santiago', '2027-09-06', '2027-09-06 03:00:00', '2027-09-07 02:59:59'],
  // In the Azores midnight of 31 October comes twice: the day begins with the first.
  ['Atlantic/Azores', '2027-10-31', '2027-10-31 00:00:00', '2027-11-01 00:59:59'],
  // In Nuuk 23:59:59 never comes on 27 March, and comes twice on 30 October.
  ['America/Nuuk', '2027-03-27', '2027-03-27 02:00:00', '2027-03-28 00:59:59'],
  ['America/Nuuk', '2027-10-30', '2027-10-30 01:00:00', '2027-10-31 00:59:59'],
];

/** The tests of the other direction, a day to TikTok's text, in the same two environments. */
export function registerRunTests(windowType: string): void {
  const second = (text: string, by: number) =>
    new Date(Date.parse(`${text.replace(' ', 'T')}Z`) + by * 1000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');

  describe(`the ends of a day (window: ${windowType})`, () => {
    it.each(RUNS)('in %s the day %s runs from %s to %s', (zone, day, start, end) => {
      expect(startOfDayUtc(day, zone)).toBe(start);
      expect(endOfDayUtc(day, zone)).toBe(end);
      expect(dayInZone(start, zone)).toBe(day);
      expect(dayInZone(second(start, -1), zone)).not.toBe(day);
      expect(dayInZone(end, zone)).toBe(day);
    });

    it("lie on that day in every zone of TikTok's list, and leave no gap to the next", () => {
      for (const zone of ZONES) {
        for (const [day, next] of [
          ['2027-01-15', '2027-01-16'],
          ['2027-07-15', '2027-07-16'],
        ] as const) {
          const end = endOfDayUtc(day, zone);
          expect(dayInZone(startOfDayUtc(day, zone), zone), zone).toBe(day);
          expect(dayInZone(end, zone), zone).toBe(day);
          expect(second(end, 1), zone).toBe(startOfDayUtc(next, zone));
        }
      }
    });

    it('are refused for an impossible day, under its own field', () => {
      for (const day of ['2027-02-29', '2027-02-30', '2027-13-01', '2027-1-1', '', null]) {
        const text = day as string;
        expectRefusal(() => startOfDayUtc(text, 'UTC'), 'day_invalid', 'startDay');
        expectRefusal(() => endOfDayUtc(text, 'UTC'), 'day_invalid', 'endDay');
      }
      expect(endOfDayUtc('2028-02-29', 'UTC')).toBe('2028-02-29 23:59:59');
    });

    it('are refused without a zone, and do not take the one of the machine', () => {
      for (const zone of ['', 'Mars/Olympus', undefined, null]) {
        const text = zone as string;
        expectRefusal(() => startOfDayUtc('2027-01-15', text), 'day_invalid', 'timeZone');
        expectRefusal(() => endOfDayUtc('2027-01-15', text), 'day_invalid', 'timeZone');
      }
    });
  });

  describe(`the times of a run (window: ${windowType})`, () => {
    const at = (now: string, timeZone = 'America/New_York') => ({ now, timeZone });

    it('begin with the day, or now when that is later', () => {
      const start = (now: string) => startTime(at(now), '2027-01-10');
      expect(start('2026-12-22T15:00:00Z')).toBe('2027-01-10 05:00:00');
      expect(start('2027-01-10T04:59:59.999Z')).toBe('2027-01-10 05:00:00');
      expect(start('2027-01-10T05:00:01.250Z')).toBe('2027-01-10 05:00:01');
      expect(start('2027-01-20T15:00:00.000Z')).toBe('2027-01-20 15:00:00');
    });

    it('end with the last second of the end day', () => {
      expect(runTimes(at('2026-12-22T15:00:00Z'), '2027-01-10', '2027-02-10')).toEqual({
        start: '2027-01-10 05:00:00',
        end: '2027-02-11 04:59:59',
      });
      expect(runTimes(at('2027-03-14T12:00:00Z'), '2027-03-14', '2027-03-14')).toEqual({
        start: '2027-03-14 12:00:00',
        end: '2027-03-15 03:59:59',
      });
    });

    it('are refused when the end is not after the start', () => {
      const refused = (now: string, startDay: string, endDay: string) =>
        expectRefusal(() => runTimes(at(now), startDay, endDay), 'day_invalid', 'endDay');
      refused('2026-12-22T15:00:00Z', '2027-01-10', '2027-01-09');
      // The run is over already, or in the very second it would begin.
      refused('2027-01-05T15:00:00Z', '2026-12-01', '2027-01-04');
      refused('2027-01-05T04:59:59.500Z', '2026-12-01', '2027-01-04');
      expect(runTimes(at('2027-01-05T04:59:58Z'), '2026-12-01', '2027-01-04').end).toBe(
        '2027-01-05 04:59:59',
      );
    });

    it('need a moment for now', () => {
      const wrong = ['', '2027-01-05', '2027-01-05T15:00:00', '2027-01-05T15:00:00+01:00'];
      for (const now of [...wrong, '2027-02-30T15:00:00Z', '2027-01-05T24:00:00Z', undefined]) {
        const run = () => startTime(at(now as string), '2027-01-10');
        expectRefusal(run, 'day_invalid', 'now');
      }
    });
  });
}
