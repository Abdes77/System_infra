// @vitest-environment node
// The days and the money: an end that is a day too late, or an amount that is a cent too high,
// spends somebody's money. Every rule is checked against `Intl` and against whole numbers.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fromAmount, toAmount } from '../../src/amount.ts';
import { dayInZone, endOfDayUtc, runTimes, startOfDayUtc } from '../../src/days.ts';
import currency from '../../src/vendor/currency.json' with { type: 'json' };
import type { WireRequest } from '../../src/wire.ts';
import {
  answerFault,
  type BuildFixture,
  json,
  member,
  type ParseFixture,
  randomOf,
  SEED,
  sentOf,
  treeOf,
  withAt,
} from './common.ts';

console.log(`harden/days-money: seed ${SEED}`);

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

// ---------- days ----------

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FIXED = Array.from(
  { length: 27 },
  (_, i) => `Etc/GMT${i < 13 ? `+${12 - i}` : `-${i - 12}`}`,
);
/** Offsets of halves and quarters of an hour, some with a change of the clock. */
const ODD = [
  ...['Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Kabul', 'Asia/Tehran', 'Asia/Yangon', 'Asia/Colombo'],
  ...['Australia/Adelaide', 'Australia/Darwin', 'Australia/Eucla', 'Australia/Lord_Howe'],
  ...['America/St_Johns', 'Pacific/Chatham', 'Pacific/Marquesas', 'Pacific/Norfolk'],
];
/** The clock changes at or close to midnight. */
const MIDNIGHT = [
  ...['America/Havana', 'America/Santiago', 'America/Asuncion', 'America/Nuuk', 'Africa/Cairo'],
  ...[
    'Asia/Beirut',
    'Atlantic/Azores',
    'Pacific/Easter',
    'America/Scoresbysund',
    'Africa/Casablanca',
  ],
];
const dayAt = (at: number): string => new Date(at).toISOString().slice(0, 10);
const read = (text: string): number => Date.parse(`${text.replace(' ', 'T')}Z`);
const write = (at: number): string => new Date(at).toISOString().slice(0, 19).replace('T', ' ');

describe.each([
  ['the fixed zones', FIXED],
  ['zones with half hours', ODD],
  ['zones that change at midnight', MIDNIGHT],
])('%s', (_name, zones) => {
  it.each(zones)('%s: a day begins and ends on that day and touches the next', (zone) => {
    // Every day of a year and more, so that both changes of the clock are among them.
    const first = Date.UTC(2026, 11, 1);
    const atMidnight = MIDNIGHT.includes(zone);
    let before = endOfDayUtc(dayAt(first - DAY), zone);
    let long = 0;
    for (let i = 0; i < 400; i++) {
      const day = dayAt(first + i * DAY);
      const [start, end] = [startOfDayUtc(day, zone), endOfDayUtc(day, zone)];
      expect([dayInZone(start, zone), dayInZone(end, zone)], day).toEqual([day, day]);
      // Where the clock is put back at midnight, 23:59:59 comes twice and the end is the first one:
      // an hour less is spent, never one more.
      const gap = read(start) - read(before);
      expect(gap === 1_000 || (atMidnight && gap === HOUR + 1_000), `${day}: gap ${gap}`).toBe(
        true,
      );
      long += gap === 1_000 ? 0 : 1;
      const after = dayInZone(write(read(end) + HOUR + 1_000), zone);
      expect(after, `${day}: later than the day`).toBe(dayAt(first + (i + 1) * DAY));
      before = end;
    }
    expect(long).toBeLessThanOrEqual(1);
  });
});

describe('a run', () => {
  const zones = [...FIXED, ...ODD, ...MIDNIGHT];

  it('of up to 35 days ends on its last day in every zone, never later', () => {
    const random = randomOf();
    for (let turn = 0; turn < 2_000; turn++) {
      const timeZone = zones[random(zones.length)] as string;
      const now = Date.UTC(2026, 11, 1) + random(400) * DAY + random(86_400) * 1_000;
      const from = now + (random(5) - 2) * DAY;
      const [startDay, endDay] = [dayAt(from), dayAt(now + (2 + random(34)) * DAY)];
      const { start, end } = runTimes(
        { timeZone, now: new Date(now).toISOString() },
        startDay,
        endDay,
      );
      const where = `${timeZone}, ${startDay} to ${endDay}, now ${write(now)}`;
      expect(dayInZone(end, timeZone), where).toBe(endDay);
      expect(read(end) - now, where).toBeLessThan(37 * DAY);
      expect(read(start), where).toBeGreaterThanOrEqual(Math.floor(now / 1_000) * 1_000);
      expect(end > start, where).toBe(true);
    }
  });

  it.each([
    // Samoa and Tokelau went over the date line, Kwajalein in the other direction before them.
    ['Pacific/Apia', '2011-12-29', '2011-12-30', '2011-12-31'],
    ['Pacific/Fakaofo', '2011-12-29', '2011-12-30', '2011-12-31'],
    ['Pacific/Kwajalein', '1993-08-20', '1993-08-21', '1993-08-22'],
  ])('in %s a day that never was ends with the day before it', (timeZone, eve, skipped, next) => {
    const now = `${eve}T00:00:00Z`;
    const end = endOfDayUtc(skipped, timeZone);
    expect(end).toBe(endOfDayUtc(eve, timeZone));
    expect(dayInZone(end, timeZone)).toBe(eve);
    expect(startOfDayUtc(skipped, timeZone)).toBe(startOfDayUtc(next, timeZone));
    // A run of that day alone would be over before it begins.
    expect(() => runTimes({ timeZone, now }, skipped, skipped)).toThrow('day_invalid: endDay');
    expect(runTimes({ timeZone, now }, eve, skipped).end).toBe(end);
  });

  it('sends the moments of `runTimes` and no others', () => {
    const { operation, builds } = member('createAdGroup');
    const { ctx, input } = builds[0] as BuildFixture;
    for (const timeZone of zones) {
      const own = { ...ctx, timeZone, now: '2027-03-10T10:10:10.999Z' };
      const given = { ...(input as object), startDay: '2027-03-12', endDay: '2027-04-14' };
      const body = sentOf(operation.build(own, given));
      expect([body.schedule_start_time, body.schedule_end_time]).toEqual([
        startOfDayUtc('2027-03-12', timeZone),
        endOfDayUtc('2027-04-14', timeZone),
      ]);
    }
  });
});

// ---------- money ----------

const ctxOf = (code: string, currencyDigits: number) => ({ currency: code, currencyDigits });
const DIGITS = Object.entries(currency.digits as Record<string, number>);

describe('an amount', () => {
  it('goes out and comes back the same in every currency, up to the largest safe one', () => {
    const random = randomOf();
    for (const [code, allowed] of DIGITS) {
      for (const digits of [0, 2, 3]) {
        const ctx = ctxOf(code, digits);
        // What TikTok's table cannot state ends in zeros.
        const step = 10 ** Math.max(digits - allowed, 0);
        const top = Math.floor(Number.MAX_SAFE_INTEGER / step);
        const steps = [1, 2, 9, 10, 99, 101, 999_999, 2 ** 40 + 1, top - 1, top];
        steps.push(...Array.from({ length: 30 }, () => 1 + random(4_000_000_000)));
        for (const count of steps) {
          const minor = count * step;
          let amount: number;
          try {
            amount = toAmount(minor, ctx);
          } catch (error) {
            // Only where a JSON number has too few digits.
            expect(minor, `${code} ${digits}: ${error}`).toBeGreaterThan(2 ** 46);
            continue;
          }
          const text = JSON.stringify(amount);
          const [whole = '', fraction = ''] = text.split('.');
          expect(fraction.length, text).toBeLessThanOrEqual(allowed);
          expect(BigInt(whole + fraction.padEnd(digits, '0')), text).toBe(BigInt(minor));
          for (const rounding of ['up', 'down'] as const) {
            expect(fromAmount(amount, ctx, rounding)).toBe(minor);
            expect(fromAmount(text, ctx, rounding)).toBe(minor);
          }
        }
      }
    }
  });

  it('is refused, never rounded, when TikTok cannot state it', () => {
    for (const [code, allowed] of DIGITS) {
      if (allowed >= 3) continue;
      expect(() => toAmount(1_001, ctxOf(code, 3)), code).toThrow('amount_precision');
      if (allowed === 0) expect(() => toAmount(101, ctxOf(code, 2)), code).toThrow('precision');
    }
    for (const minor of [-1, 0.5, Number.NaN, 2 ** 53, Number.POSITIVE_INFINITY]) {
      expect(() => toAmount(minor, ctxOf('USD', 2))).toThrow('amount_invalid');
    }
  });

  it('is rounded up as spending and down as money to take back, however it is written', () => {
    const random = randomOf();
    for (let turn = 0; turn < 5_000; turn++) {
      const digits = [0, 2, 3][random(3)] as number;
      const places = random(8);
      const whole = BigInt(random(1_000_000)) * 10n ** BigInt(random(5)) + BigInt(random(1_000));
      const text = String(whole).padStart(places + 1, '0');
      const point = text.length - places;
      const written = places === 0 ? text : `${text.slice(0, point)}.${text.slice(point)}`;
      const [scale, unit] = [10n ** BigInt(digits), 10n ** BigInt(places)];
      const down = (whole * scale) / unit;
      const up = (whole * scale + unit - 1n) / unit;
      const ctx = ctxOf('USD', digits);
      for (const value of [written, `${written}e0`, `+${written}`, `${whole}e-${places}`]) {
        expect(fromAmount(value, ctx, 'down'), value).toBe(Number(down));
        expect(fromAmount(value, ctx, 'up'), value).toBe(Number(up));
        expect(fromAmount(`-${value.replace('+', '')}`, ctx, 'up') ?? 0, value).toBe(
          0 - Number(down),
        );
      }
    }
  });

  it('is in every request the one that was given, or none is sent', () => {
    const budgets: [string, string, string][] = [
      ['createCampaign', 'dailyMinor', 'budget'],
      ['setBudget', 'dailyMinor', 'budget'],
      ['manager.moveBalance', 'deltaMinor', 'cash_amount'],
    ];
    for (const [name, key, field] of budgets) {
      const { operation, builds } = member(name);
      for (const { ctx, input } of builds) {
        const own = { ...ctx, ...ctxOf('USD', 2) };
        for (const minor of [10_001, 123_456_789, 99_999_999_999_999]) {
          const request = operation.build(own, withAt(input, [key], minor)) as WireRequest;
          const wanted = `${String(minor).slice(0, -2)}.${String(minor).slice(-2)}`;
          expect(String(request.body), name).toContain(`"${field}":${wanted}`);
        }
        // The largest whole number has more digits than a JSON number of this size keeps.
        const largest = withAt(input, [key], Number.MAX_SAFE_INTEGER);
        expect(() => operation.build(own, largest), name).toThrow('amount_precision');
        for (const minor of [0, 0.5, 2 ** 53, Number.NaN, '100', null]) {
          expect(() => operation.build(ctx, withAt(input, [key], minor)), `${minor}`).toThrow(
            /ads-wire-tiktok: (?:amount_zero|amount_invalid|not_supported): /,
          );
        }
      }
    }
  });

  it('that raises itself is not read as a fixed budget, whatever the strategy says', () => {
    const one = member('getObject');
    const fixture = one.answers.find(({ file }) => file === 'answer-campaign.json') as ParseFixture;
    const minor = (changes: object) => {
      const data = treeOf(fixture)?.data as { list: object[] };
      const row = { budget: 50, budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET', ...changes };
      const own = json({ ...data, list: [{ ...data.list[0], ...row }] });
      const answer = one.operation.parse(fixture.ctx, fixture.input, own);
      return answer.ok ? (answer.value as { dailyMinor: unknown }).dailyMinor : answer.error.code;
    };
    const fixed = { budget_auto_adjust_strategy: 'UNSET' };
    expect(minor(fixed)).toBe(5_000);
    expect(minor({ ...fixed, current_budget: null, scale_budget_setting: null })).toBe(5_000);
    expect(minor({ budget_auto_adjust_strategy: 'AUTO_BUDGET_INCREASE' })).toBeNull();
    // TikTok gives these two only for a budget that raises itself.
    expect(minor({ ...fixed, current_budget: 300 })).toBeNull();
    expect(minor({ ...fixed, scale_budget_setting: { scale: 20 } })).toBeNull();
  });

  it('meets no operator that divides or multiplies it in the source', () => {
    // Dividing whole counts and times is fine; these files hold the amounts.
    for (const file of readdirSync(src).filter((name) => name.endsWith('.ts'))) {
      const code = readFileSync(join(src, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
        .replace(/\/(?![/*\s])(?:\\.|\[(?:\\.|[^\]])*\]|[^/\\\n])+\/[a-z]*/g, '')
        .replace(/'(?:\\.|[^'\\\n])*'|`[^`]*`/g, "''");
      const found = code.match(
        /.*\b\w*(?:[aA]mount|[mM]inor|[bB]udget|[sS]pend|[bB]alance)\w*\s*[*/%].*/g,
      );
      expect(found ?? [], file).toEqual([]);
      expect(code, file).not.toMatch(/parseFloat|toFixed|Math\.round/);
    }
  });
});

// ---------- half characters ----------

describe('text that PostgreSQL refuses in jsonb', () => {
  // `"\ud83d"` is JSON, and a zero too; both make the whole row impossible to write.
  const HALF = 'Fr\\ud83dhling \\u0000 \\udc00';
  const WHOLE = 'Fr\uFFFDhling \uFFFD \uFFFD';
  const NAMES: [string, string, string][] = [
    ['listObjects', 'answer-campaigns.json', 'campaign_name'],
    ['listObjects', 'answer-ads.json', 'ad_name'],
    ['getAccount', 'answer.json', 'name'],
    ['listIdentities', 'answer-user.json', 'display_name'],
    ['listLeadForms', 'answer.json', 'title'],
    ['listConversions', 'answer-crm.json', 'name'],
    ['manager.findAccounts', 'answer-all.json', 'advertiser_name'],
    ['findTargets', 'answer-interests.json', 'name'],
  ];

  it.each(NAMES)('%s, %s: leaves as U+FFFD', (name, file, key) => {
    const { operation, answers } = member(name);
    const { ctx, input, response: own } = answers.find((one) => one.file === file) as ParseFixture;
    const text = new TextDecoder().decode(own.body);
    const body = text.replace(new RegExp(`"${key}":"[^"]*"`), `"${key}":"${HALF}"`);
    expect(body).not.toBe(text);
    const answer = operation.parse(ctx, input, { ...own, body: new TextEncoder().encode(body) });
    expect(answerFault(name, answer)).toBeNull();
    expect(JSON.stringify(answer)).toContain(JSON.stringify(WHOLE).slice(1, -1));
  });

  it('leaves the message of every operation without them', () => {
    for (const name of ['setStatus', 'readFigures', 'sendResults', 'manager.moveBalance']) {
      const { operation, answers } = member(name);
      const { ctx, input } = answers[0] as ParseFixture;
      const body = new TextEncoder().encode(`{"code":40002,"message":"${HALF}"}`);
      const answer = operation.parse(ctx, input, { status: 200, headers: {}, body });
      expect(!answer.ok && answer.error.message).toBe('Fr\uFFFDhling \uFFFD \uFFFD');
    }
  });

  it('leaves the answers of a person in the file of leads without a zero', () => {
    const { operation, answers } = member('listLeads');
    const { ctx, input } = answers.find(({ file }) => file === 'answer-csv.json') as ParseFixture;
    const head = 'lead id,created_time,ad_id,adgroup_id,campaign_id,Na\0me';
    const body = new TextEncoder().encode(
      `${head}\n1,2026-12-20 10:00:00(UTC+00:00),1,1,1,E\0va\n`,
    );
    const answer = operation.parse(ctx, input, { status: 200, headers: {}, body });
    expect(
      answer.ok && (answer.value as { items: { fields: unknown }[] }).items[0]?.fields,
    ).toEqual([{ name: 'Na\uFFFDme', value: 'E\uFFFDva' }]);
  });
});
