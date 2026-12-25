// Tests of KSI 3, KSI 5 and KSI 11 (tools/kpi/automations-server.mjs) without their database: the
// arguments, the refusal of a hosted address, the verdict on made-up readings at and past every
// target, the refusal of a measurement that is shorter than it says, and `--record` into a
// temporary folder. The measurement itself is run by its command.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hostedProblem, ownUrls } from '../automations-server/host.mjs';
import { planUnits } from '../automations-server/ksi3.mjs';
import { holds } from '../automations-server/ksi11.mjs';
import {
  brokenReading,
  CHANGES,
  compare,
  FIGURES,
  gateProblems,
  IDS,
  isAtPoint,
  judgeRound,
  PICK,
  POINTS,
  pickReading,
  SWITCH,
  switchReading,
  UNITS,
  unitsReading,
} from '../automations-server/verdicts.mjs';
import { parseArgs, writeRecord } from '../automations-server.mjs';
import { readKpi } from '../lib.mjs';

const times = (count: number, ms: number): number[] => Array.from({ length: count }, () => ms);

describe('arguments', () => {
  it('takes every part, or one of them', () => {
    expect(parseArgs([])).toEqual({
      kpis: ['KSI5', 'KSI11', 'KSI3'],
      gate: false,
      record: false,
      step: null,
    });
    expect(parseArgs(['--only', 'KSI5', '--part', 'pick', '--gate'])).toMatchObject({
      kpis: ['KSI5'],
      gate: true,
    });
    expect(parseArgs(['--only', 'ksi3', '--part', 'units']).kpis).toEqual(['KSI3']);
    expect(parseArgs(['--only', 'KSI11']).kpis).toEqual(['KSI11']);
    expect(parseArgs(['--record', '--step', 'TSI1S13'])).toMatchObject({
      record: true,
      step: 'TSI1S13',
    });
  });

  it('refuses what it does not know', () => {
    for (const [argv, why] of [
      [['--only'], 'needs a value'],
      [['--only', '--gate'], 'needs a value'],
      [['--only', 'KSI4'], 'not "KSI4"'],
      [['--part', 'pick'], '--part belongs to --only'],
      [['--only', 'KSI3', '--part', 'pick'], 'KSI3 has no part "pick"'],
      [['--only', 'KSI11', '--part', 'units'], 'KSI11 has no part "units"'],
      [['--record'], '--record needs --step'],
      [['--step', 'TSI1S13'], '--step belongs to --record'],
      [['--kills', '5'], 'unknown argument'],
    ] as const) {
      expect(() => parseArgs([...argv]), argv.join(' ')).toThrow(why);
    }
  });
});

describe('the address', () => {
  it('is this machine, whatever the shell holds', () => {
    expect(hostedProblem({})).toBeNull();
    expect(hostedProblem({ PGHOST: '/var/run/postgresql' })).toBeNull();
    for (const url of Object.values(ownUrls())) {
      expect(new URL(url as string)).toMatchObject({
        hostname: 'localhost',
        pathname: '/erp_automations_kpi',
      });
    }
  });

  it('is refused when the shell holds a hosted one, without repeating it', () => {
    const hosted = 'postgres://erp_client:secret@db.example.com/erp';
    for (const env of [
      { CLIENT_PLATFORM_DATABASE_URL: hosted },
      { TENANT_DATABASE_URL: hosted },
      { PGHOST: 'db.example.com' },
      { PGHOSTADDR: '203.0.113.7' },
      { PGSERVICE: 'production' },
    ]) {
      const [name] = Object.keys(env);
      expect(hostedProblem(env)).toContain(name);
      expect(hostedProblem(env)).not.toMatch(/secret|example|203|production/);
    }
  });
});

// ---------- KSI 5 ----------

const picked = (over: object = {}) =>
  pickReading({
    rows: {
      tenants: PICK.tenants,
      automations: PICK.automations,
      versions: PICK.versions,
      switches: PICK.switches,
    },
    // 95 % at 10 ms, the rest far above: p95 is the time that 95 % keep.
    picks: [...times(4750, 10), ...times(250, 80)],
    cold: times(PICK.cold, 30),
    puts: times(PICK.puts, 40),
    based: 250,
    wrong: 0,
    putRight: PICK.putTenants,
    ...over,
  });

describe('KSI 5, part pick', () => {
  it('passes at 10 ms and not above; the numbers beside it do not count', () => {
    expect(picked()).toMatchObject({ value: 10, pass: true, missed: false, short: [] });
    const slow = picked({ picks: [...times(4749, 10), ...times(251, 10.01)] });
    expect(slow).toMatchObject({ value: 10.01, pass: false, missed: true, short: [] });
    expect(gateProblems({ [IDS.pick]: slow })).toHaveLength(1);
  });

  it('does not pass when it measured less than it says, however fast', () => {
    const rows = { tenants: 5000, automations: 10, versions: 20, switches: 500 };
    for (const [over, what] of [
      [{ picks: times(PICK.picks - 1, 1) }, 'picks: 4999 of 5000'],
      [{ picks: [] }, 'picks: 0 of 5000'],
      [{ rows: { ...rows, tenants: 4999 } }, 'tenants: 4999 of 5000'],
      [{ rows: { ...rows, versions: 19 } }, 'versions of each: 19 of 20'],
      [{ rows: { ...rows, switches: 499 } }, 'tenant switches: 499 of 500'],
      [{ cold: times(10, 1) }, 'cold picks: 10 of 1000'],
      [{ putRight: 19 }, 'totals on the platform: 19 of 20'],
      [{ wrong: 1 }, '1 picks did not get the version the rows say'],
    ] as const) {
      const reading = picked(over);
      expect(reading.pass, what).toBe(false);
      expect(reading.short).toEqual([what]);
    }
  });
});

// ---------- KSI 11 ----------

const v = (number: number, freeze = false) => ({
  number,
  freeze,
  text: `Version ${number || 1}.`,
});
/** A round in which version 3 comes in place of 2, and the run follows. */
const round = (over: object = {}) => ({
  kind: 'put_back',
  before: { holds: v(2), got: v(2) },
  after: { holds: v(3), got: v(3) },
  committedAt: 1_000_000,
  begunAt: 1_000_500,
  seenMs: 20,
  ...over,
});
const rounds = (perKind: number) =>
  CHANGES.flatMap((kind: string) => Array.from({ length: perKind }, () => round({ kind })));

describe('KSI 11', () => {
  it('judges a round: follows, differs, or does not count', () => {
    expect(judgeRound(round())).toBe('follows');
    expect(judgeRound(round({ after: { holds: v(3), got: v(2) } }))).toBe('differs');
    expect(judgeRound(round({ before: { holds: v(2), got: v(1) } }))).toBe('differs');
    // The right number with another text is another version.
    const text = { ...v(3), text: 'Version 2.' };
    expect(judgeRound(round({ after: { holds: v(3), got: text } }))).toBe('differs');
    // `freeze` alone: the version stays, what the process knows has to change.
    const frozen = { before: { holds: v(2), got: v(2) }, after: { holds: v(2, true), got: v(2) } };
    expect(judgeRound(round(frozen))).toBe('differs');
    // Nothing known at all is no answer.
    const blank = { holds: v(2, true), got: { ...v(2), freeze: null } };
    expect(judgeRound(round({ ...frozen, after: blank }))).toBe('differs');
    expect(judgeRound(round({ begunAt: 1_000_000 }))).toBe('early');
    expect(judgeRound(round({ begunAt: undefined }))).toBe('early');
    expect(judgeRound(round({ after: { holds: v(2), got: v(2) } }))).toBe('unseen');
    expect(judgeRound(round({ seenMs: SWITCH.seenWithinMs + 1 }))).toBe('unseen');
  });

  it('passes with 1,000 rounds that follow, and with one that differs not', () => {
    const all = rounds(112);
    expect(switchReading(all)).toMatchObject({ value: 0, pass: true, short: [] });
    const one = [...all, round({ kind: 'base all', after: { holds: v(3), got: v(2) } })];
    const reading = switchReading(one);
    expect(reading).toMatchObject({ value: 1, pass: false, missed: true, short: [] });
    expect(reading.detail).toContain('1 after base all');
  });

  it('does not pass with fewer rounds, with rounds that do not count, or without a kind', () => {
    expect(switchReading(rounds(100)).short).toEqual(['rounds: 900 of 1000']);
    const early = rounds(112).map((one: object) => ({ ...one, begunAt: 0 }));
    expect(switchReading(early).short).toContain('rounds: 0 of 1000');
    const some = rounds(150).filter((one: { kind: string }) => one.kind !== 'base tenant');
    expect(switchReading(some)).toMatchObject({
      pass: false,
      missed: false,
      short: ['rounds of base tenant: 0 of 40'],
    });
  });

  it('knows what holds after a change', () => {
    const inUse = { a: 4 };
    expect(holds({ inUse, on: null }, 'a')).toEqual(v(4));
    expect(holds({ inUse, on: { freeze: true } }, 'a')).toEqual(v(4, true));
    expect(holds({ inUse, on: { base: true } }, 'a')).toEqual(v(0));
  });
});

// ---------- KSI 3 ----------

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
interface Act {
  tenant: string;
  run: string;
  unit: string;
  number: number;
  failed: boolean;
  touched: boolean;
  tokens: number;
  at: number;
  day: string;
}

/** A whole measurement in which everything is right; the rows are written run by run. */
function measured() {
  const planned = planUnits().map((unit) => ({ ...unit, tenant: `t${unit.at}`, number: 2 }));
  const acts: Act[] = [];
  const kills: Record<string, unknown>[] = [];
  const whole: { tenant: string; unit: string; run: string }[] = [];
  const units = new Map<string, Record<string, unknown> & { runs: number }>();
  const totals = new Map<string, Record<string, unknown> & Record<string, number>>();
  for (const [i, { tenant, unit, point, old, daysAgo }] of planned.entries()) {
    const began = NOW - daysAgo * 24 * HOUR;
    const day = dayOf(began);
    const act = (run: string, at: number) =>
      acts.push({
        tenant,
        run,
        unit,
        number: 2,
        failed: i % 7 === 0,
        touched: i % 11 === 0,
        tokens: 100,
        at,
        day: dayOf(at),
      });
    if (old) act(`old ${i}`, began);
    if (point !== 'picked') act(`killed ${i}`, NOW);
    act(`whole ${i}`, NOW);
    const runs = 1 + (old ? 1 : 0) + (point === 'picked' ? 0 : 1);
    const pid = 1000 + Math.floor(i / 8);
    kills.push({
      tenant,
      unit,
      run: `killed ${i}`,
      point,
      pid,
      signal: 'SIGKILL',
      reached: true,
      passed: false,
    });
    whole.push({ tenant, unit, run: `whole ${i}` });
    units.set(`${tenant} ${unit}`, {
      tenant,
      unit,
      number: 2,
      day,
      runs,
      failures: i % 7 === 0 ? runs : 0,
      touches: i % 11 === 0 ? runs : 0,
      mosts: 0,
      tokens: 100 * runs,
      figures: old ? 'kept,opened' : '',
    });
    const name = `${tenant} ${day}`;
    const none = {
      units: 0,
      runs: 0,
      failures: 0,
      touches: 0,
      mosts: 0,
      seq: 0,
      kept: 0,
      opened: 0,
    };
    const total = totals.get(name) ?? { tenant, number: 2, day, ...none };
    totals.set(name, total as never);
    const finished = old ? 1 : 0;
    for (const [key, more] of Object.entries({
      units: 1,
      runs,
      failures: i % 7 === 0 ? 1 : 0,
      touches: i % 11 === 0 ? 1 : 0,
      seq: runs + 2 * finished,
      kept: finished,
      opened: finished,
    })) {
      (total as Record<string, number>)[key] = ((total as Record<string, number>)[key] ?? 0) + more;
    }
  }
  return {
    planned,
    kills,
    whole,
    acts,
    units: [...units.values()],
    totals: [...totals.values()],
    now: NOW,
    stale: 7,
    jobs: { tenants: UNITS.tenants, ran: UNITS.tenants },
  };
}
const first = <T>(list: readonly T[], pick: (one: T) => boolean): T => {
  const found = list.find(pick);
  if (!found) throw new Error('the made-up measurement has no such row');
  return found;
};

describe('KSI 3, part units', () => {
  it('plans 500 units: 125 for each point, and of each kind in both orders and of old days', () => {
    const units = planUnits();
    expect(units).toHaveLength(UNITS.kills);
    for (const point of POINTS) {
      const own = units.filter((unit) => unit.point === point);
      expect(own).toHaveLength(125);
      expect(new Set(own.map((unit) => unit.at)).size).toBe(UNITS.tenants);
      for (const killedFirst of [true, false]) {
        const some = own.filter((unit) => unit.killedFirst === killedFirst);
        expect(some.length).toBeGreaterThan(60);
        expect(some.filter((unit) => unit.old).length).toBeGreaterThan(4);
      }
    }
    const old = units.filter((unit) => unit.old);
    expect(old.length).toBeGreaterThanOrEqual(UNITS.old);
    for (const { daysAgo } of old) {
      expect(daysAgo).toBeGreaterThanOrEqual(20);
      expect(daysAgo).toBeLessThanOrEqual(170);
    }
    // The job has to repair something of every tenant, and the runs of one process never meet.
    expect(new Set(old.map((unit) => unit.at)).size).toBe(UNITS.tenants);
    for (let i = 0; i < units.length; i += 8) {
      const some = units.slice(i, i + 8);
      expect(new Set(some.map((unit) => unit.at)).size).toBe(some.length);
    }
  });

  it('passes when units and totals equal the acts', () => {
    const reading = unitsReading(measured());
    expect(reading).toMatchObject({ value: 500, pass: true, missed: false, short: [] });
    expect(gateProblems({ [IDS.units]: reading })).toEqual([]);
  });

  it('misses with one run too many, one too few, a sum that was added, or a row without an act', () => {
    type Row = Record<string, number>;
    const add = (row: object, key: string) =>
      Object.assign(row, { [key]: ((row as Row)[key] ?? 0) + 1 });
    for (const [what, spoil] of [
      [
        'a run counted twice',
        (m) =>
          add(
            first(m.units, () => true),
            'runs',
          ),
      ],
      ['a run lost', (m) => m.units.pop()],
      ['a failure lost', (m) => ((first(m.units, (u) => u.failures !== 0) as Row).failures = 0)],
      [
        'totals added',
        (m) =>
          add(
            first(m.totals, () => true),
            'units',
          ),
      ],
      ['totals missing', (m) => m.totals.pop()],
      [
        'totals of an old day without their figure',
        (m) => ((first(m.totals, (t) => t.kept !== 0) as Row).kept = 0),
      ],
      ['a unit of nobody', (m) => m.units.push({ ...first(m.units, () => true), unit: 'x' })],
    ] as [string, (m: ReturnType<typeof measured>) => unknown][]) {
      const m = measured();
      spoil(m);
      const reading = unitsReading(m);
      expect(reading, what).toMatchObject({ pass: false, missed: true, short: [] });
      expect(gateProblems({ [IDS.units]: reading }), what).toHaveLength(1);
    }
  });

  it('names what is wrong', () => {
    const m = measured();
    const total = first(m.totals, () => true) as unknown as Record<string, number>;
    total.runs = 1;
    const wrong = compare(m);
    expect(wrong.units.size).toBe(0);
    expect([...wrong.totals.values()]).toEqual([expect.stringMatching(/^runs 1, not \d+$/)]);
  });

  it('expects a figure when its hours are over', () => {
    const act = (hours: number) => {
      const at = NOW - hours * HOUR;
      const row = { tenant: 't', run: 'r', unit: 'u', number: 2, failed: false, touched: false };
      return { ...row, tokens: 0, at, day: dayOf(at) };
    };
    const row = (hours: number, figures: string) => ({
      ...{ tenant: 't', unit: 'u', number: 2, day: act(hours).day, runs: 1 },
      ...{ failures: 0, touches: 0, mosts: 0, tokens: 0, figures },
    });
    const wrongAt = (hours: number, figures: string) =>
      compare({ acts: [act(hours)], units: [row(hours, figures)], totals: [], now: NOW }).units
        .size;
    expect(wrongAt(FIGURES.opened - 1, '')).toBe(0);
    expect(wrongAt(FIGURES.opened, 'opened')).toBe(0);
    expect(wrongAt(FIGURES.kept, 'kept,opened')).toBe(0);
    expect(wrongAt(FIGURES.kept, 'opened')).toBe(1);
  });

  it('counts a kill only when it hit its run at its point', () => {
    const kill = { point: 'committed', signal: 'SIGKILL', reached: true, passed: false };
    expect(isAtPoint(kill, 1)).toBe(true);
    expect(isAtPoint(kill, 0)).toBe(false);
    expect(isAtPoint({ ...kill, point: 'picked' }, 0)).toBe(true);
    expect(isAtPoint({ ...kill, point: 'picked' }, 1)).toBe(false);
    expect(isAtPoint({ ...kill, signal: null }, 1)).toBe(false);
    expect(isAtPoint({ ...kill, reached: false }, 1)).toBe(false);
    expect(isAtPoint({ ...kill, passed: true }, 1)).toBe(false);
  });

  it('does not pass with fewer kills, processes, old units or runs of the job', () => {
    const cases: [string, (m: ReturnType<typeof measured>) => unknown][] = [
      ['kills of runs: 499 of 500', (m) => m.kills.pop()],
      ['killed processes: 1 of 60', (m) => m.kills.map((kill) => Object.assign(kill, { pid: 1 }))],
      ['units killed once and run to the end once: 499 of 500', (m) => m.whole.pop()],
      ['tenants with a run of automations.results: 19 of 20', (m) => (m.jobs.ran = 19)],
      ['totals the job had to repair: 0 of 1', (m) => (m.stale = 0)],
      [
        'units that began 20 to 170 days ago: 0 of 50',
        (m) => m.planned.map((unit) => Object.assign(unit, { old: false })),
      ],
    ];
    for (const [what, spoil] of cases) {
      const m = measured();
      spoil(m);
      const reading = unitsReading(m);
      expect(reading.pass, what).toBe(false);
      expect(reading.short).toContain(what);
    }
    const none = unitsReading({ ...measured(), kills: [] });
    expect(none).toMatchObject({ value: 0, pass: false });
    expect(none.short).toContain('kills at totals: 0 of 125');
  });
});

// ---------- the record ----------

describe('the record', () => {
  let folder = '';
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('holds a met and a missed reading with its verdict, and never a short or broken one', () => {
    folder = mkdtempSync(join(tmpdir(), 'automations-server-'));
    mkdirSync(join(folder, 'docs'));
    const slow = picked({ picks: times(5000, 12) });
    const readings = {
      [IDS.pick]: slow,
      [IDS.switches]: switchReading(rounds(112)),
      [IDS.units]: unitsReading({ ...measured(), kills: [] }),
    };
    expect(writeRecord(readings, 'TEST', folder)).toEqual([IDS.units]);
    const kpi = readKpi(folder);
    expect(Object.keys(kpi)).toEqual([IDS.pick, IDS.switches]);
    expect(kpi[IDS.pick]).toMatchObject({ value: 12, pass: false });
    expect(kpi[IDS.switches]).toMatchObject({ value: 0, pass: true });
    const log = readFileSync(join(folder, 'docs', 'KPI_LOG.md'), 'utf8')
      .trim()
      .split('\n')
      .slice(2);
    expect(log).toHaveLength(2);
    expect(log[0]).toMatch(/^\| [\d-]{10} \| TEST \| KSI5-pick \| p95 12 ms \| target missed; /);
    expect(log[1]).toMatch(/^\| [\d-]{10} \| TEST \| KSI11 \| 0 runs differ \| target met; /);
    for (const row of log) expect(row.split('|')).toHaveLength(7);
  });

  it('a part that broke stands in the way of the gate and has no value', () => {
    folder = mkdtempSync(join(tmpdir(), 'automations-server-'));
    const broken = brokenReading(IDS.switches, new Error('the process ended'));
    expect(broken).toMatchObject({ value: null, pass: false });
    expect(gateProblems({ [IDS.switches]: broken })).toEqual([
      'KSI11 measured less than it says: broke: the process ended',
    ]);
    expect(writeRecord({ [IDS.switches]: broken }, 'TEST', folder)).toEqual([IDS.switches]);
  });
});
