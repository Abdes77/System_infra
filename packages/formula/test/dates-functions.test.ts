// @vitest-environment node
// The date, rollup-name and volatile functions (docs/FORMULAS.md "Date functions", "Time zones",
// "Rollups", "Volatile functions"; design 4.3) beyond the corpus: local parts in Europe/Paris
// across both 2026 clock changes, America/New_York, Asia/Tokyo and UTC, read once more with the
// machine's zone (`process.env.TZ`) set elsewhere to prove it does not matter; the ordinary
// `SUM`, `AVG`, `COUNT`; and the flags and argument counts of every function of this step.
import { describe, expect, it } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { lookupFunction } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import type {
  Decimal,
  EvalContext,
  EvalResult,
  FormulaIssue,
  FType,
  FunctionDef,
  FValue,
  Plan,
} from '../src/types.ts';
import { dec, plain } from '../src/values/decimal.ts';
import { currencyDigits, DEFAULT_CONTEXT } from './corpus-format.ts';
import { envFromJson } from './env-from-json.ts';

type Value = FValue | null;

const env = envFromJson('deal');

type Ctx = Partial<Pick<EvalContext, 'now' | 'today' | 'timeZone' | 'userId'>>;

function contextOf(record: Record<string, Value>, ctx: Ctx = {}): EvalContext {
  const byId = new Map<string, Value>();
  for (const [name, v] of Object.entries(record)) {
    const info = env.field(name);
    if (info === undefined) throw new Error(`no field ${name}`);
    byId.set(info.id, v);
  }
  return {
    field: (id) => byId.get(id) ?? null,
    now: new Date(DEFAULT_CONTEXT.now),
    today: DEFAULT_CONTEXT.today,
    timeZone: DEFAULT_CONTEXT.timeZone,
    userId: DEFAULT_CONTEXT.userId,
    currencyDigits,
    ...ctx,
  };
}

function plan(formula: string): Plan {
  const parsed = parseFormula(formula);
  if (!parsed.ok) throw new Error(`${formula}: ${JSON.stringify(parsed.issues)}`);
  const checked = checkFormula(parsed.ast, env, { textLength: formula.length });
  if (!checked.ok) throw new Error(`${formula}: ${JSON.stringify(checked.issues)}`);
  return checked.plan;
}

function run(formula: string, record: Record<string, Value> = {}, ctx: Ctx = {}): EvalResult {
  return evaluatePlan(plan(formula), contextOf(record, ctx));
}

/** The value as text: dates and date-times as stored, numbers plain, `error <code>`. */
function show(formula: string, record: Record<string, Value> = {}, ctx: Ctx = {}): string | null {
  const r = run(formula, record, ctx);
  if (r.error !== undefined) return `error ${r.error}`;
  const v = r.value;
  if (v === null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean' || Array.isArray(v)) return JSON.stringify(v);
  if (Object.hasOwn(v, 'currency')) {
    const m = v as { amount: Decimal; currency: string };
    return `${plain(m.amount)} ${m.currency}`;
  }
  if (Object.hasOwn(v, 'ms')) return `${plain((v as { ms: Decimal }).ms)} ms`;
  return plain(v as Decimal);
}

function issue(formula: string, opts = {}): FormulaIssue & { span: string } {
  const parsed = parseFormula(formula);
  if (!parsed.ok) throw new Error(`${formula}: ${JSON.stringify(parsed.issues)}`);
  const checked = checkFormula(parsed.ast, env, { ...opts, textLength: formula.length });
  if (checked.ok) throw new Error(`${formula} checked`);
  const i = checked.issues[0] as FormulaIssue;
  return { ...i, span: formula.slice(i.from, i.to) };
}

const def = (name: string): FunctionDef => {
  const d = lookupFunction(name);
  if (d === undefined) throw new Error(`${name} is not registered`);
  return d;
};

const dt = (iso: string) => `DATETIME("${iso}")`;

/**
 * `[formula, ctx.timeZone, expected]`. Clock changes of 2026: Europe/Paris springs forward on
 * 29 March at 01:00 UTC (02:00 becomes 03:00) and falls back on 25 October at 01:00 UTC (03:00
 * becomes 02:00); America/New_York on 8 March at 07:00 UTC and on 1 November at 06:00 UTC.
 */
const ZONE_CASES: [string, string, string][] = [
  // Europe/Paris, spring forward.
  [`HOUR(${dt('2026-03-29T00:59:00Z')})`, 'Europe/Paris', '1'],
  [`HOUR(${dt('2026-03-29T01:00:00Z')})`, 'Europe/Paris', '3'],
  [`MINUTE(${dt('2026-03-29T01:00:00Z')})`, 'Europe/Paris', '0'],
  ['DATETIME(DATE(2026, 3, 29), 1, 59)', 'Europe/Paris', '2026-03-29T00:59:00.000Z'],
  ['DATETIME(DATE(2026, 3, 29), 2, 30)', 'Europe/Paris', '2026-03-29T01:30:00.000Z'],
  ['DATETIME(DATE(2026, 3, 29), 3, 0)', 'Europe/Paris', '2026-03-29T01:00:00.000Z'],
  ['DATETIME(DATE(2026, 3, 28), 12, 0)', 'Europe/Paris', '2026-03-28T11:00:00.000Z'],
  ['DATETIME(DATE(2026, 3, 30), 12, 0)', 'Europe/Paris', '2026-03-30T10:00:00.000Z'],
  [`DATE(${dt('2026-03-28T23:30:00Z')})`, 'Europe/Paris', '2026-03-29'],
  [`DATE(${dt('2026-03-29T22:30:00Z')})`, 'Europe/Paris', '2026-03-30'],
  [`ADDMONTHS(${dt('2026-03-15T12:00:00Z')}, 1)`, 'Europe/Paris', '2026-04-15T11:00:00.000Z'],
  [`ADDMONTHS(${dt('2026-04-15T11:00:00Z')}, -1)`, 'Europe/Paris', '2026-03-15T12:00:00.000Z'],
  [
    `DATEDIFF(${dt('2026-03-28T12:00:00Z')}, ${dt('2026-03-29T11:00:00Z')}, "days")`,
    'Europe/Paris',
    '0',
  ],
  [
    `DATEDIFF(${dt('2026-02-28T23:30:00Z')}, ${dt('2026-03-31T22:30:00Z')}, "months")`,
    'Europe/Paris',
    '1',
  ],
  // Europe/Paris, fall back: 02:30 occurs twice; the earlier instant is taken.
  [`HOUR(${dt('2026-10-25T00:30:00Z')})`, 'Europe/Paris', '2'],
  [`HOUR(${dt('2026-10-25T01:30:00Z')})`, 'Europe/Paris', '2'],
  ['DATETIME(DATE(2026, 10, 25), 2, 30)', 'Europe/Paris', '2026-10-25T00:30:00.000Z'],
  ['DATETIME(DATE(2026, 10, 25), 3, 0)', 'Europe/Paris', '2026-10-25T02:00:00.000Z'],
  ['DATETIME(DATE(2026, 10, 25), 1, 0)', 'Europe/Paris', '2026-10-24T23:00:00.000Z'],
  [`DATE(${dt('2026-10-24T22:30:00Z')})`, 'Europe/Paris', '2026-10-25'],
  [`DATE(${dt('2026-10-25T22:30:00Z')})`, 'Europe/Paris', '2026-10-25'],
  [`DATE(${dt('2026-10-25T23:30:00Z')})`, 'Europe/Paris', '2026-10-26'],
  [`WEEKDAY(${dt('2026-10-25T23:30:00Z')})`, 'Europe/Paris', '1'],
  // America/New_York.
  ['DATETIME(DATE(2026, 3, 8), 2, 30)', 'America/New_York', '2026-03-08T07:30:00.000Z'],
  ['DATETIME(DATE(2026, 3, 8), 12, 0)', 'America/New_York', '2026-03-08T16:00:00.000Z'],
  ['DATETIME(DATE(2026, 11, 1), 1, 30)', 'America/New_York', '2026-11-01T05:30:00.000Z'],
  [`HOUR(${dt('2026-11-01T06:30:00Z')})`, 'America/New_York', '1'],
  [`DATE(${dt('2026-03-15T03:00:00Z')})`, 'America/New_York', '2026-03-14'],
  [`HOUR(${dt('2026-07-01T12:00:00Z')})`, 'America/New_York', '8'],
  [`ENDOFMONTH(${dt('2026-03-01T04:00:00Z')})`, 'America/New_York', '2026-02-28'],
  // Asia/Tokyo (no clock change).
  [`HOUR(${dt('2026-03-15T20:00:00Z')})`, 'Asia/Tokyo', '5'],
  [`DATE(${dt('2026-03-15T20:00:00Z')})`, 'Asia/Tokyo', '2026-03-16'],
  [`WEEKDAY(${dt('2026-03-15T20:00:00Z')})`, 'Asia/Tokyo', '1'],
  [`YEAR(${dt('2025-12-31T15:00:00Z')})`, 'Asia/Tokyo', '2026'],
  ['DATETIME(DATE(2026, 1, 1), 0, 0)', 'Asia/Tokyo', '2025-12-31T15:00:00.000Z'],
  [`STARTOFMONTH(${dt('2026-02-28T15:30:00Z')})`, 'Asia/Tokyo', '2026-03-01'],
  // UTC.
  [`YEAR(${dt('2025-12-31T23:30:00Z')})`, 'UTC', '2025'],
  [`MONTH(${dt('2026-02-28T23:30:00Z')})`, 'UTC', '2'],
  [`DAY(${dt('2026-02-28T23:30:00Z')})`, 'UTC', '28'],
  [`STARTOFMONTH(${dt('2026-02-28T23:30:00Z')})`, 'UTC', '2026-02-01'],
  ['DATETIME(DATE(2026, 3, 29), 2, 30)', 'UTC', '2026-03-29T02:30:00.000Z'],
  [`ADDMONTHS(${dt('2026-01-31T10:00:00Z')}, 1)`, 'UTC', '2026-02-28T10:00:00.000Z'],
  // A zone argument wins over ctx.timeZone.
  [`HOUR(${dt('2026-03-29T01:00:00Z')}, "UTC")`, 'Europe/Paris', '1'],
  [`HOUR(${dt('2026-03-29T01:00:00Z')}, "Europe/Paris")`, 'UTC', '3'],
  [`DATE(${dt('2026-03-15T20:00:00Z')}, "Asia/Tokyo")`, 'America/New_York', '2026-03-16'],
  [`MINUTE(${dt('2026-03-15T20:00:00Z')}, "Asia/Kolkata")`, 'UTC', '30'],
  [
    `DATETIME(DATE(2026, 11, 1), 1, 30, "America/New_York")`,
    'Asia/Tokyo',
    '2026-11-01T05:30:00.000Z',
  ],
];

function zoneTable(): string[] {
  return ZONE_CASES.map(([f, zone]) => `${f} @ ${zone} = ${show(f, {}, { timeZone: zone })}`);
}

const expectedTable = ZONE_CASES.map(([f, zone, want]) => `${f} @ ${zone} = ${want}`);

describe('date functions in explicit zones', () => {
  it('reads local parts in Europe/Paris, America/New_York, Asia/Tokyo and UTC', () => {
    expect(zoneTable()).toEqual(expectedTable);
  });

  it('gives the same results whatever the machine zone is (process.env.TZ)', () => {
    const before = process.env.TZ;
    const january = new Date(Date.UTC(2026, 0, 1));
    const own = january.getTimezoneOffset();
    const ownZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      for (const machine of ['Pacific/Kiritimati', 'America/Los_Angeles', 'Australia/Lord_Howe']) {
        process.env.TZ = machine;
        // The machine zone really changed (Node reads TZ again after an assignment).
        expect(new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset(), machine).not.toBe(own);
        expect(Intl.DateTimeFormat().resolvedOptions().timeZone, machine).not.toBe(ownZone);
        expect(zoneTable(), machine).toEqual(expectedTable);
        expect(show('DATE(starts_at)', { starts_at: '2026-03-14T23:30:00.000Z' }), machine).toBe(
          '2026-03-15',
        );
        expect(show('NOW()'), machine).toBe(DEFAULT_CONTEXT.now);
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe('date function edges', () => {
  it('DATE: three whole numbers, a text, or a date-time with a zone', () => {
    expect(show('DATE(2026, 2, 28)')).toBe('2026-02-28');
    expect(show('DATE(2026, 2, 29)')).toBe('error bad_date');
    expect(show('DATE(1, 1, 1)')).toBe('0001-01-01');
    expect(show('DATE(9999, 12, 31)')).toBe('9999-12-31');
    expect(show('DATE(-1, 1, 1)')).toBe('error bad_date');
    expect(show('DATE(100000000000000000000, 1, 1)')).toBe('error bad_date');
    expect(show('DATE(2026, 1.5, 1)')).toBe('error bad_number');
    expect(show('DATE("0000-12-31")')).toBe('error bad_date');
    expect(show('DATE(starts_at, title)', { starts_at: '2026-03-15T10:00:00.000Z' })).toBe(null);
    expect(show('DATE(starts_at, "Mars/Olympus")', { starts_at: '2026-03-15T10:00:00.000Z' })).toBe(
      'error bad_date',
    );
    expect(issue('DATE(2026, 1)')).toMatchObject({
      code: 'wrong_arguments',
      span: 'DATE(2026, 1)',
    });
    expect(issue('DATE(close_date)')).toMatchObject({ code: 'type_mismatch', span: 'close_date' });
    expect(issue('DATE(starts_at, 1)')).toMatchObject({ code: 'type_mismatch', span: '1' });
  });

  it('DATETIME: hours and minutes out of range are bad_date, fractions bad_number', () => {
    expect(show('DATETIME(DATE(2026, 3, 15), 23, 59, "UTC")')).toBe('2026-03-15T23:59:00.000Z');
    expect(show('DATETIME(DATE(2026, 3, 15), -1, 0)')).toBe('error bad_date');
    expect(show('DATETIME(DATE(2026, 3, 15), 0, 60)')).toBe('error bad_date');
    expect(show('DATETIME(DATE(2026, 3, 15), 0, 0.5)')).toBe('error bad_number');
    expect(show('DATETIME(DATE(9999, 12, 31), 23, 59, "Pacific/Pago_Pago")')).toBe(
      'error bad_date',
    );
    expect(show('DATETIME("2026-03-15T10:30:00.123-05:30")')).toBe('2026-03-15T16:00:00.123Z');
    expect(issue('DATETIME(close_date, 9, 30, 1)')).toMatchObject({ code: 'type_mismatch' });
    expect(issue('DATETIME(starts_at, 9, 30)')).toMatchObject({ span: 'starts_at' });
  });

  it('an unknown ctx.timeZone is bad_date wherever a function reads local time', () => {
    const at = { starts_at: '2026-03-15T10:00:00.000Z', close_date: '2026-03-15' };
    const ctx = { timeZone: 'Nowhere/Zone' };
    for (const f of [
      'DATE(starts_at)',
      'HOUR(starts_at)',
      'YEAR(starts_at)',
      'STARTOFMONTH(starts_at)',
      'DATETIME(close_date, 9, 0)',
      'ADDMONTHS(starts_at, 1)',
      'DATEDIFF(starts_at, starts_at + DAYS(40), "months")',
    ]) {
      expect(show(f, at, ctx), f).toBe('error bad_date');
    }
    expect(show('DATE(starts_at, "UTC")', at, ctx)).toBe('2026-03-15');
    expect(show('ADDMONTHS(close_date, 1)', at, ctx)).toBe('2026-04-15');
    // Parts of a date read no local time, so ctx.timeZone is not consulted for them.
    expect(show('YEAR(close_date)', at, ctx)).toBe('2026');
    expect(show('WEEKDAY(close_date)', at, ctx)).toBe('7');
    expect(show('ENDOFMONTH(close_date)', at, ctx)).toBe('2026-03-31');
    expect(show('YEAR(close_date, "Nowhere/Zone")', at, ctx)).toBe('error bad_date');
    expect(show('DATEDIFF(starts_at, starts_at + DAYS(40), "days")', at, ctx)).toBe('40');
  });

  it('parts of a date ignore the zone but still check it', () => {
    expect(show('YEAR(close_date, "Asia/Tokyo")', { close_date: '2026-12-31' })).toBe('2026');
    expect(show('DAY(close_date, "Nowhere")', { close_date: '2026-12-31' })).toBe('error bad_date');
    expect(show('WEEKDAY(DATE(2026, 3, 16))')).toBe('1');
    expect(show('WEEKDAY(DATE(2026, 3, 22))')).toBe('7');
  });

  it('DAYS, HOURS, MINUTES: 24-hour days both ways, exact', () => {
    expect(show('DAYS(-0.5)')).toBe('-43200000 ms');
    expect(show('HOURS(DAYS(1))')).toBe('24');
    expect(show('MINUTES(HOURS(1.25))')).toBe('75');
    expect(show('DAYS(MINUTES(1))')).toBe('0.00069444444444444444');
    expect(show('DAYS(1000000000000000000000000)')).toBe('error overflow');
  });

  it('ADDMONTHS: clamps to the month end, whole months only, stays within the years', () => {
    expect(show('ADDMONTHS(DATE(2026, 3, 31), -1)')).toBe('2026-02-28');
    expect(show('ADDMONTHS(DATE(2026, 3, 31), 0)')).toBe('2026-03-31');
    expect(show('ADDMONTHS(DATE(1, 1, 1), -1)')).toBe('error bad_date');
    expect(show('ADDMONTHS(DATE(2026, 1, 1), 100000000000000000000)')).toBe('error bad_date');
    expect(show('ADDMONTHS(DATE(2026, 1, 1), -0.5)')).toBe('error bad_number');
  });

  it('DATEDIFF: units, signs, and both arguments of one type', () => {
    expect(show('DATEDIFF(DATE(2024, 2, 29), DATE(2028, 2, 28), "years")')).toBe('3');
    expect(show('DATEDIFF(DATE(2024, 2, 29), DATE(2028, 2, 29), "years")')).toBe('4');
    expect(show('DATEDIFF(DATE(2026, 3, 31), DATE(2026, 2, 28), "months")')).toBe('-1');
    expect(show('DATEDIFF(DATE(2026, 3, 15), DATE(2026, 3, 15), "days")')).toBe('0');
    expect(show('DATEDIFF(DATE(2026, 3, 15), DATE(2026, 3, 16), "Days")')).toBe('error bad_date');
    expect(issue('DATEDIFF(1, 2, "days")')).toMatchObject({ code: 'type_mismatch', span: '1' });
    expect(issue('DATEDIFF(close_date, due_date, 1)')).toMatchObject({ span: '1' });
  });
});

describe('SUM, AVG and COUNT outside a rollup', () => {
  const eur = (a: string) => ({ amount: dec(a), currency: 'EUR' });

  it('SUM: empties skipped, one currency, none left 0 or empty', () => {
    expect(show('SUM(1, 2.5, quantity)')).toBe('3.5');
    expect(show('SUM(quantity)')).toBe('0');
    expect(show('SUM(budget)')).toBe(null);
    expect(show('SUM(budget, line_total)', { budget: eur('10.5'), line_total: eur('0.25') })).toBe(
      '10.75 EUR',
    );
    expect(
      show('SUM(budget, line_total)', {
        budget: eur('1'),
        line_total: { amount: dec('1'), currency: 'USD' },
      }),
    ).toBe('error currency_mix');
    expect(show('SUM(999999999999999999999999999999, 1)')).toBe('error overflow');
    expect(issue('SUM(budget, quantity)')).toMatchObject({
      code: 'type_mismatch',
      span: 'quantity',
    });
    expect(issue('SUM(title)')).toMatchObject({ code: 'type_mismatch', span: 'title' });
  });

  it('SUM keeps money for the rounding rule; AVG does not', () => {
    expect(def('SUM').money).toBe('keeps');
    expect(def('AVG').money).toBeUndefined();
    expect(issue('AVG(budget)', { expect: 'money', moneyRound: true }).code).toBe(
      'money_needs_round',
    );
    const ok = checkFormula((parseFormula('SUM(budget, line_total)') as { ast: never }).ast, env, {
      expect: 'money',
      moneyRound: true,
    });
    expect(ok.ok).toBe(true);
  });

  it('AVG: 20 places, money not rounded, none left empty', () => {
    expect(show('AVG(1, 2)')).toBe('1.5');
    expect(show('AVG(1, 1, 2)')).toBe('1.33333333333333333333');
    expect(show('AVG(quantity, discount)')).toBe(null);
    expect(show('AVG(budget, line_total)', { budget: eur('1'), line_total: eur('0.01') })).toBe(
      '0.505 EUR',
    );
    expect(
      show('AVG(budget, line_total)', {
        budget: eur('1'),
        line_total: { amount: dec('1'), currency: 'JPY' },
      }),
    ).toBe('error currency_mix');
  });

  it('COUNT is a rollup only', () => {
    expect(issue('COUNT(quantity)')).toMatchObject({ code: 'type_mismatch', span: 'quantity' });
    expect(issue('COUNT(BLANK)')).toMatchObject({ code: 'type_mismatch', span: 'BLANK' });
    expect(issue('COUNT()')).toMatchObject({ code: 'wrong_arguments', span: 'COUNT()' });
    expect(issue('COUNT(1, 2)')).toMatchObject({ code: 'wrong_arguments' });
    expect(() => def('COUNT').run([], {} as never)).toThrow(TypeError);
  });

  it('a rollup value comes from ctx.rollup only', () => {
    const p = plan('SUM(task.hours) + AVG(task.hours)');
    const keys: string[] = [];
    const ctx: EvalContext = {
      ...contextOf({}),
      rollup(key) {
        keys.push(key);
        return dec(keys.length === 1 ? '10' : '2.5');
      },
    };
    expect(evaluatePlan(p, ctx).value?.toString()).toBe('12.5');
    expect(keys).toEqual(p.needs.map((n) => (n as { key: string }).key));
    expect(evaluatePlan(p, { ...contextOf({}), rollup: undefined }).value).toBe(null);
  });
});

describe('volatile functions', () => {
  it('NOW, TODAY and CURRENT_USER read the context', () => {
    const now = new Date('2026-10-25T01:30:00.250Z');
    expect(show('NOW()', {}, { now })).toBe('2026-10-25T01:30:00.250Z');
    expect(show('HOUR(NOW())', {}, { now })).toBe('2');
    expect(show('NOW()', {}, { now: new Date('x') })).toBe('error bad_date');
    expect(show('NOW()', {}, { now: new Date('+010000-01-01T00:00:00Z') })).toBe('error bad_date');
    expect(show('TODAY()', {}, { today: '2026-02-29' })).toBe('error bad_date');
    expect(show('TODAY()', {}, { today: '2026-10-25' })).toBe('2026-10-25');
    expect(show('CURRENT_USER()', {}, { userId: null })).toBe(null);
    expect(show('CURRENT_USER()', {}, { userId: 'u1' })).toBe('u1');
  });

  it('make the plan volatile and need allow.volatile', () => {
    for (const f of ['NOW()', 'TODAY()', 'CURRENT_USER()']) {
      expect(plan(f).volatile, f).toBe(true);
      expect(issue(f, { allow: { volatile: false } }), f).toMatchObject({
        code: 'not_allowed_here',
      });
    }
    expect(plan('DATE(2026, 1, 1)').volatile).toBe(false);
  });
});

const STEP_NAMES = [
  'DATE',
  'DATETIME',
  'YEAR',
  'MONTH',
  'DAY',
  'WEEKDAY',
  'HOUR',
  'MINUTE',
  'DAYS',
  'HOURS',
  'MINUTES',
  'ADDMONTHS',
  'STARTOFMONTH',
  'ENDOFMONTH',
  'DATEDIFF',
  'SUM',
  'COUNT',
  'AVG',
  'NOW',
  'TODAY',
  'CURRENT_USER',
];

describe('the registry of this step', () => {
  it('sets the flags of design 4.3', () => {
    const volatile = STEP_NAMES.filter((n) => def(n).volatile === true);
    expect(volatile).toEqual(['NOW', 'TODAY', 'CURRENT_USER']);
    expect(STEP_NAMES.filter((n) => def(n).lazy === true)).toEqual([]);
    expect(STEP_NAMES.filter((n) => def(n).money !== undefined)).toEqual(['SUM']);
    expect(STEP_NAMES.filter((n) => def(n).options !== undefined || def(n).label)).toEqual([]);
  });

  it('refuses a wrong count in every type rule, below and above the range', () => {
    for (const name of STEP_NAMES) {
      const d = def(name);
      if (d.minArgs > 0) {
        const below = Array.from({ length: d.minArgs - 1 }, (): FType => 'number');
        expect(d.typeOf(below), `${name} below`).toEqual({ code: 'wrong_arguments' });
      }
      const above = Array.from({ length: d.maxArgs + 1 }, (): FType => 'number');
      expect(d.typeOf(above), `${name} above`).toEqual({ code: 'wrong_arguments' });
    }
  });
});
