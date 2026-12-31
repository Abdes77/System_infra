// Tests of the KM1-T06D verdict of `pnpm kpi:meter` (tools/kpi/meter.mjs): a whole run passes; one
// unit too few, one too many, a unit at a control, a foreign customer and units counted twice miss
// the target; a run without growth, without a landed kill or otherwise too small is refused. Also
// what counts as a landed kill, and that the fault sends before it stores. The measurement itself
// (the database, the stand-in, the processes) is not run here.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import type { PlatformApi } from '../../../packages/db/src/index.ts';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { readKpi, record } from '../lib.mjs';
import {
  BETWEEN,
  beginsAt,
  CHANGES,
  CRASHES,
  changeAllowances,
  changeBetween,
  countUnits,
  DATABASE,
  dueIds,
  eventOf,
  expectedOf,
  GROWTH_RUNS,
  ID,
  KINDS,
  killProblem,
  meterDbEnv,
  meterReading,
  optionsOf,
  owedAt,
  PAGE,
  RUNS,
  randomOf,
  reaches,
  seenBy,
  setAllowance,
  switchOff,
  switchOn,
} from '../meter.mjs';
import { designOrder } from '../meter-worker.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const MONTH = '2026-12';
const PREVIOUS = '2026-11';

interface Tenant {
  tenantId: string;
  customerId: string;
  kind: string;
  allowance: number;
  use: Record<string, number>;
  current?: number;
  owed?: number;
  from?: number;
  free?: number;
  offAt?: number;
  between?: string;
  changes?: string[];
  seen?: Record<string, number[]>;
}
interface Event {
  identifier: string;
  customerId: string;
  value: number;
  month: string;
}

/** A run that passes: each tenant's use beyond the allowance in two events a month. */
function passingRun() {
  const wanted = (of: 'raised' | 'lowered' | 'again' | 'back') =>
    Object.values(CHANGES).reduce((n, c) => n + c[of], 0);
  const tenants: Tenant[] = Object.entries(KINDS).flatMap(([kind, n]) =>
    Array.from(
      { length: n },
      (_, i): Tenant => ({
        tenantId: `${kind}-${i}`,
        customerId: `cus_${kind}_${i}`,
        kind,
        allowance: 100,
        use: { [MONTH]: 150, ...(kind === 'previous' ? { [PREVIOUS]: 130 } : {}) },
      }),
    ),
  );
  // The last of "over": 30 were owed when some got a raised allowance and some a lower one; some of
  // the raised a lower one again, and some of the lowered their first one back.
  const over = tenants.filter((t) => t.kind === 'over').reverse();
  for (const [i, t] of over.slice(0, wanted('raised') + wanted('lowered')).entries()) {
    t.seen = { [MONTH]: [30] };
    const raised = i < wanted('raised');
    t.changes = [raised ? 'raised' : 'lowered'];
    setAllowance(t, 130, raised ? 500 : 60);
    if (i < wanted('again')) {
      t.changes.push('lowered');
      setAllowance(t, 140, 60);
    }
    if (!raised && i < wanted('raised') + wanted('back')) {
      t.changes.push('raised');
      setAllowance(t, 140, 100);
    }
    seenBy([t], MONTH);
  }
  // The first of "over" had their limits changed around use between two runs.
  const ways = (['lifted', 'paused', 'off'] as const).flatMap((way) =>
    Array(Object.values(BETWEEN).reduce((n, b) => n + b[way], 0)).fill(way),
  );
  for (const [i, way] of ways.entries()) (over.at(-1 - i) as Tenant).between = way;
  const events: Event[] = [];
  const reported: {
    tenantId: string;
    month: string;
    reported: number;
    pending: number | null;
  }[] = [];
  for (const t of tenants) {
    for (const month of Object.keys(t.use)) {
      const sum = expectedOf(t, month);
      if (sum === 0) continue;
      const event = (from: number, value: number) => ({
        identifier: `${t.tenantId}:${month}:${from}`,
        customerId: t.customerId,
        value,
        month,
      });
      events.push(event(0, 10), event(10, sum - 10));
      reported.push({ tenantId: t.tenantId, month, reported: sum, pending: null });
    }
  }
  const doubles = [5, 8, 16];
  const runs = Array.from({ length: RUNS }, (_, i) => {
    const killed = i + 1 in CRASHES;
    const processes = doubles.includes(i + 1) ? 2 : 1;
    return {
      grew: i < GROWTH_RUNS ? tenants.length : 0,
      changed: i + 1 in CHANGES ? 20 : 0,
      midPass: CHANGES[(i + 1) as keyof typeof CHANGES]?.midPass ?? false,
      processes,
      killed,
      ended: !killed,
      atOnce: processes === 2,
      twice: [] as { tenantId: string; month: string; twice: number }[],
    };
  });
  const kills = Object.values(CRASHES).map((c) => ({
    point: c.point,
    aged: c.aged,
    problem: null as string | null,
  }));
  return { tenants, runs, kills, events, reported, repeats: 7, errors: 0 };
}

type Run = ReturnType<typeof passingRun>;

const eventAt = (run: Run, tenantId: string): Event =>
  run.events.find((e) => e.identifier.startsWith(`${tenantId}:`)) as Event;

/** The exit code of `--gate` for a reading, recorded in a folder of its own. */
function gate(reading: { value: unknown; pass: boolean; detail: string }): number {
  const root = mkdtempSync(join(tmpdir(), 'kpi-meter-'));
  try {
    const { exitCode } = record(ID, { ...reading, target: 't' }, ['node', 'x', '--gate'], root);
    expect(readKpi(root)[ID].value).toEqual(reading.value);
    return exitCode;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The reading of a passing run after `change`; it must miss, and fail the gate. */
function missed(change: (run: Run) => void) {
  const run = passingRun();
  change(run);
  const reading = meterReading(run);
  expect(reading.pass).toBe(false);
  expect(gate(reading)).toBe(1);
  return reading;
}

describe('the judge', () => {
  it('passes a run in which every sum is the use beyond the allowance', () => {
    const reading = meterReading(passingRun());
    expect(reading).toMatchObject({ value: { off: 0, twice: 0, stray: 0 }, pass: true, wrong: [] });
    expect(gate(reading)).toBe(0);
  });

  it('one unit too few', () => {
    const { value, wrong } = missed((run) => {
      eventAt(run, 'over-3').value -= 1;
    });
    expect(value).toEqual({ off: 1, twice: 0, stray: 0 });
    expect(wrong).toMatchObject([
      { tenantId: 'over-3', month: MONTH, expected: 50, sum: 49, reported: 50 },
    ]);
  });

  it('one unit too many', () => {
    const { value } = missed((run) => {
      eventAt(run, 'over-3').value += 1;
    });
    expect(value).toEqual({ off: 1, twice: 1, stray: 0 });
  });

  const of = (run: Pick<Run, 'tenants'>, changes: string) =>
    run.tenants.find((t) => t.changes?.join() === changes) as Tenant;

  it('expects what was owed before a raise, and after a lowering what is used from then on', () => {
    const run = passingRun();
    // 130 used of 100, then 150.
    expect(expectedOf(of(run, 'raised'), MONTH)).toBe(30);
    expect(expectedOf(of(run, 'lowered'), MONTH)).toBe(50);
    expect(of(run, 'raised,lowered').seen).toEqual({ [MONTH]: [30, 10] });
  });

  it('reckons the changes in their order', () => {
    const t = { allowance: 1000 } as Tenant;
    setAllowance(t, 700, 100);
    expect([700, 900].map((use) => owedAt(t, use))).toEqual([0, 200]);
    setAllowance(t, 900, 40);
    expect([900, 950].map((use) => owedAt(t, use))).toEqual([200, 250]);
    // Raised back: the 700 used inside the first allowance fill it first. What is owed goes into
    // the room that is left, and nothing more: 50 are left of the 1,000, not 950.
    setAllowance(t, 950, 1000);
    expect([950, 1000, 1100].map((use) => owedAt(t, use))).toEqual([0, 0, 100]);
    const back = { allowance: 1000 } as Tenant;
    setAllowance(back, 1000, 100);
    setAllowance(back, 1300, 1000);
    expect([1300, 1400].map((use) => owedAt(back, use))).toEqual([300, 400]);
    // Newly billed, lowered and raised back: the free use stays free.
    const fresh = { allowance: 100 } as Tenant;
    beginsAt(fresh, 900);
    setAllowance(fresh, 980, 20);
    expect([980, 1000].map((use) => owedAt(fresh, use))).toEqual([0, 20]);
    setAllowance(fresh, 1000, 100);
    expect([1000, 1040].map((use) => owedAt(fresh, use))).toEqual([0, 40]);
    // A rest is left of the old allowance, and of the new one; use beyond the old one stays owed.
    const rest = { allowance: 1000 } as Tenant;
    setAllowance(rest, 60, 100);
    expect([60, 100, 130].map((use) => owedAt(rest, use))).toEqual([0, 0, 30]);
    const beyond = { allowance: 500 } as Tenant;
    setAllowance(beyond, 700, 100);
    expect([700, 750].map((use) => owedAt(beyond, use))).toEqual([200, 250]);
    const raised = { allowance: 100 } as Tenant;
    setAllowance(raised, 130, 500);
    expect([130, 510].map((use) => owedAt(raised, use))).toEqual([0, 10]);
    setAllowance(raised, 400, 100);
    expect([400, 510].map((use) => owedAt(raised, use))).toEqual([0, 110]);
    // Newly billed at 900: the whole allowance is ahead.
    const first = { allowance: 100 } as Tenant;
    beginsAt(first, 900);
    expect([900, 1000, 1030].map((use) => owedAt(first, use))).toEqual([0, 0, 30]);
  });

  it('reckons overage switched off and on: the use meanwhile is free and takes nothing of the allowance', () => {
    const t = { allowance: 100 } as Tenant;
    switchOff(t, 60);
    expect(owedAt(t, 500)).toBe(0);
    switchOn(t, 500);
    expect([500, 540, 570].map((use) => owedAt(t, use))).toEqual([0, 0, 30]);
    switchOff(t, 570);
    expect(owedAt(t, 900)).toBe(30);
    switchOn(t, 900);
    expect([900, 910].map((use) => owedAt(t, use))).toEqual([30, 40]);
    // Lowered after it: the 100 inside are exempt, what is owed stays.
    setAllowance(t, 910, 20);
    expect([910, 915].map((use) => owedAt(t, use))).toEqual([40, 45]);
  });

  it('changes around use between two runs: each step is stored in its order, and only use outside the limits of its time is expected', () => {
    const tenants = Array.from(
      { length: 6 },
      (_, i): Tenant => ({
        tenantId: `t${i}`,
        customerId: `c${i}`,
        kind: i < 3 ? 'over' : 'plain',
        allowance: 100,
        use: { [MONTH]: 150 },
      }),
    );
    const steps: [string, string[]][] = [];
    const uses: number[][] = [];
    const count = changeBetween(
      tenants,
      MONTH,
      { lifted: 1, paused: 1, off: 1 },
      // Always the least: the first tenant left, one unit, the smallest raise.
      (min: number) => min,
      (what: string, some: Tenant[]) => {
        steps.push([what, some.map((t) => t.between as string)]);
        uses.push(some.map((t) => owedAt(t, t.use[MONTH] as number)));
      },
    );
    expect(count).toBe(3);
    const all = ['lifted', 'paused', 'off'];
    expect(steps).toEqual([
      ['use', all],
      ['limits', all],
      ['use', all],
      ['limits', ['lifted', 'paused']],
      ['use', all],
    ]);
    // 151 used of 100. Raised: nothing owed, and lowered again only the last unit is.
    expect(uses).toEqual([
      [51, 51, 51],
      [0, 51, 51],
      [0, 51, 51],
      [0, 51],
      [1, 52, 51],
    ]);
    expect(tenants.map((t) => t.offAt)).toEqual([undefined, undefined, 151, ...Array(3)]);
    expect(() =>
      changeBetween(
        tenants,
        MONTH,
        { lifted: 1 },
        (min: number) => min,
        () => {},
      ),
    ).toThrow(/no tenant left/);
  });

  it('use billed that was inside the allowance of its time, raised or lowered since; use not billed after a lowering', () => {
    for (const [changes, by] of [
      ['raised', 20],
      ['lowered', 40],
      ['lowered', -20],
    ] as const) {
      const { value } = missed((run) => {
        const { tenantId } = of(run, changes);
        eventAt(run, tenantId).value += by;
        const row = run.reported.find((r) => r.tenantId === tenantId);
        if (row) row.reported += by;
      });
      expect(value).toMatchObject({ off: 1, twice: Math.max(by, 0) });
    }
  });

  it('one unit too few in the previous month only', () => {
    const { value, wrong } = missed((run) => {
      const event = run.events.find((e) => e.month === PREVIOUS) as Event;
      event.value -= 1;
    });
    expect(value).toEqual({ off: 1, twice: 0, stray: 0 });
    expect(wrong).toMatchObject([{ month: PREVIOUS, expected: 30, sum: 29 }]);
  });

  it('units that Stripe counts in the other month', () => {
    const { value } = missed((run) => {
      eventAt(run, 'over-3').month = PREVIOUS;
    });
    expect(value.off).toBe(1);
  });

  it.each(['plain-0', 'restricted-0'])('a unit at the control %s', (tenantId) => {
    const { value } = missed((run) => {
      const customerId = run.tenants.find((t) => t.tenantId === tenantId)?.customerId as string;
      run.events.push({ identifier: `${tenantId}:${MONTH}:0`, customerId, value: 1, month: MONTH });
    });
    expect(value).toEqual({ off: 0, twice: 0, stray: 1 });
  });

  it("an event at another tenant's customer, at an unknown one, and one without a tenant", () => {
    const foreign = missed((run) => {
      eventAt(run, 'over-3').customerId = 'cus_over_4';
    });
    expect(foreign.value).toEqual({ off: 2, twice: 0, stray: 10 });
    const unknown = missed((run) => {
      eventAt(run, 'over-3').customerId = 'cus_nobody';
    });
    expect(unknown.value).toEqual({ off: 1, twice: 0, stray: 10 });
    const nameless = missed((run) => {
      run.events.push({
        identifier: 'evt_1',
        customerId: 'cus_plain_0',
        value: 2,
        month: MONTH,
      });
    });
    expect(nameless.value).toEqual({ off: 0, twice: 0, stray: 2 });
  });

  it('units counted twice although as many are missing: two events of one range', () => {
    const { value } = missed((run) => {
      const [first, second] = run.events.filter((e) => e.identifier.startsWith('over-3:'));
      // 0 to 10 and again 0 to 40: the sum is right, the ranges are not.
      if (first && second) second.identifier = first.identifier;
    });
    expect(value).toEqual({ off: 0, twice: 10, stray: 0 });
  });

  it('a sum that was too high after a run and is right at the end', () => {
    const { value } = missed((run) => {
      run.runs[6]?.twice.push({ tenantId: 'over-3', month: MONTH, twice: 4 });
    });
    expect(value).toEqual({ off: 0, twice: 4, stray: 0 });
  });

  it('a `reported` that is not the sum, and a total still pending', () => {
    expect(
      missed((run) => {
        (run.reported[3] as { reported: number }).reported += 1;
      }).value.off,
    ).toBe(1);
    expect(
      missed((run) => {
        (run.reported[3] as { pending: number | null }).pending = 60;
      }).value.off,
    ).toBe(1);
    expect(missed((run) => run.reported.pop()).value.off).toBe(1);
  });

  it('a `reported` or a pending total without an event, at a control or in another month', () => {
    for (const [tenantId, month] of [
      ['restricted-0', MONTH],
      ['plain-0', MONTH],
      ['over-3', PREVIOUS],
    ] as const) {
      for (const row of [
        { reported: 1, pending: null },
        { reported: 0, pending: 1 },
      ]) {
        const { value, wrong } = missed((run) => run.reported.push({ tenantId, month, ...row }));
        expect(value).toEqual({ off: 1, twice: 0, stray: 0 });
        expect(wrong).toMatchObject([{ tenantId, month, expected: 0, sum: 0, ...row }]);
      }
    }
    // The empty row the job notes for a restricted tenant is no miss.
    const run = passingRun();
    run.reported.push({ tenantId: 'restricted-0', month: MONTH, reported: 0, pending: null });
    expect(meterReading(run).pass).toBe(true);
  });

  it('an event the stand-in could not count', () => {
    const run = missed((r) => {
      r.errors = 1;
    });
    expect(run.detail).toContain('1 not countable');
  });

  it("expects nothing of the job's rows: another `reported` does not move what is expected", () => {
    const run = passingRun();
    for (const row of run.reported) row.reported = 1;
    expect(meterReading(run).wrong.every((r) => r.expected === r.sum)).toBe(true);
  });
});

describe('a run that is too small is refused', () => {
  const refused = (change: (run: Run) => void) => {
    const run = passingRun();
    change(run);
    return expect(() => meterReading(run));
  };

  it('without growth', () => {
    refused((run) => {
      for (const r of run.runs) r.grew = 0;
    }).toThrow(/grew before 0 runs/);
    refused((run) => {
      (run.runs[9] as { grew: number }).grew -= 1;
    }).toThrow(/grew before 17 runs/);
  });

  it('without kills, with one that did not land, or without the days that pass', () => {
    refused((run) => {
      run.kills = [];
    }).toThrow(/no kill landed/);
    for (const { point } of Object.values(CRASHES)) {
      refused((run) => {
        for (const k of run.kills) if (k.point === point) k.problem = 'nothing is pending';
      }).toThrow(`no kill landed at "${point}": nothing is pending`);
    }
    refused((run) => {
      for (const k of run.kills) if (k.point === 'claim') k.aged = false;
    }).toThrow(/a day passed after 1 kills/);
  });

  it.each(Object.keys(KINDS))('with a tenant "%s" too few', (kind) => {
    refused((run) => {
      run.tenants.splice(
        run.tenants.findIndex((t) => t.kind === kind),
        1,
      );
    }).toThrow(/tenants "/);
  });

  it('with a control below its allowance, a run too few or no two processes at once', () => {
    refused((run) => {
      (run.tenants.at(-1) as Tenant).use = { [MONTH]: 100 };
    }).toThrow(/no use beyond/);
    refused((run) => run.runs.pop()).toThrow(/19 runs/);
    refused((run) => {
      (run.runs[4] as { atOnce: boolean }).atOnce = false;
    }).toThrow(/2 runs of two processes/);
  });

  it('without changed allowances, or with none changed in the middle of a pass', () => {
    for (const [changes, count] of [
      ['raised', 25],
      ['lowered', 20],
      ['raised,lowered', 5],
      ['lowered,raised', 5],
    ] as const) {
      refused((run) => {
        const t = run.tenants.find((x) => x.changes?.join() === changes) as Tenant;
        t.changes = changes.includes(',') ? [changes.split(',')[0] as string] : undefined;
      }).toThrow(`${count - 1} tenants with a ${changes} allowance, fewer than ${count}`);
    }
    refused((run) => {
      for (const r of run.runs) if (r.midPass) Object.assign(r, { changed: 0 });
    }).toThrow(/in the middle of a pass/);
  });

  it.each(['lifted', 'paused', 'off'])('with a tenant "%s" between two runs too few', (way) => {
    refused((run) => {
      (run.tenants.find((t) => t.between === way) as Tenant).between = undefined;
    }).toThrow(`9 tenants "${way}" between two runs, fewer than 10`);
    // One that never got its overage back.
    refused((run) => {
      (run.tenants.find((t) => t.between === way) as Tenant).offAt = 150;
    }).toThrow(/between two runs/);
  });

  it('with a crash or a growth among the last three runs', () => {
    refused((run) => {
      Object.assign(run.runs[18] as object, { killed: true, ended: false });
    }).toThrow(/clean runs/);
    refused((run) => {
      (run.runs[19] as { grew: number }).grew = 1;
    }).toThrow(/clean runs/);
  });
});

describe('a kill lands only at its point', () => {
  const tenantId = 'over-3';
  const seen = (point: string, said: object, rest: object = {}) =>
    killProblem({
      kill: { point, tenantId },
      signal: 'SIGKILL',
      gone: true,
      said: { point, tenantId, ...said },
      row: null,
      cursor: '',
      more: true,
      fault: undefined,
      ...rest,
    });

  it('claim, send and store', () => {
    const under = (kept: boolean, pending: number | null = 5) => ({ row: { pending, kept } });
    expect(seen('claim', { last: 'claimed' }, under(false))).toBeNull();
    expect(seen('claim', { last: 'claimed' }, under(true))).toMatch(/already sent/);
    expect(seen('claim', { last: 'claimed' }, under(false, null))).toMatch(/nothing is pending/);
    expect(seen('send', { last: 'sent' }, under(true))).toBeNull();
    expect(seen('send', { last: 'sent' }, under(false))).toMatch(/not sent/);
    expect(seen('store', { last: 'sent, store called' }, under(true))).toBeNull();
    expect(seen('store', { last: 'sent' }, under(true))).toMatch(/not "sent, store called"/);
  });

  it('middle and between', () => {
    const at = { cursor: tenantId };
    expect(seen('middle', { position: 4, page: PAGE }, at)).toBeNull();
    expect(seen('middle', { position: PAGE - 1, page: PAGE }, at)).toMatch(/not within a page/);
    expect(seen('middle', { position: 4, page: PAGE }, { cursor: 'x' })).toMatch(/cursor/);
    expect(seen('middle', { position: 4, page: PAGE }, { ...at, more: false })).toMatch(/left/);
    expect(seen('between', { position: PAGE - 1, page: PAGE }, at)).toBeNull();
    expect(seen('between', { position: 4, page: PAGE }, at)).toMatch(/between/);
  });

  it('not when the process ended otherwise or said nothing', () => {
    const ok = { last: 'sent' };
    const row = { pending: 5, kept: true };
    expect(seen('send', ok, { row, signal: null })).toMatch(/ended with/);
    expect(seen('send', ok, { row, gone: false })).toMatch(/ended with/);
    expect(seen('send', ok, { row, said: null })).toMatch(/did not say/);
  });
});

describe('the pieces of the run', () => {
  it('reads an event as Stripe does: the month is that of the timestamp', () => {
    const raw = {
      identifier: `t:${MONTH}:0`,
      payload: { stripe_customer_id: 'cus', value: '12' },
      timestamp: Date.parse('2026-11-30T23:59:59Z') / 1000,
    };
    expect(eventOf(raw)).toEqual({
      identifier: `t:${MONTH}:0`,
      customerId: 'cus',
      value: 12,
      month: PREVIOUS,
    });
  });

  it('counts a tenant whose sum is above its use while a run is going on', () => {
    const { tenants, events } = passingRun();
    (events[0] as Event).value += 3;
    expect(countUnits(tenants, events).rows.filter((r) => r.twice > 0)).toMatchObject([
      { tenantId: 'over-0', twice: 3 },
    ]);
  });

  it('a run reaches every tenant, or those up to its kill, from where the killed run before stood', () => {
    const at = (point: string) => ({ point, tenantId: 'c' });
    const reached = (...args: [object?, object?]) =>
      ['a', 'b', 'c', 'd'].filter((id) => reaches(id, ...args)).join('');
    expect(reached()).toBe('abcd');
    for (const point of ['claim', 'store', 'middle', 'between']) {
      expect(reached(at(point)), point).toBe('abc');
    }
    expect(reached(at('send'))).toBe('ab');
    for (const point of ['claim', 'store', 'send']) {
      expect(reached(undefined, at(point)), point).toBe('cd');
    }
    for (const point of ['middle', 'between']) {
      expect(reached(undefined, at(point)), point).toBe('d');
    }
  });

  it('a pass has the tenants over their allowance with more than was seen before', () => {
    const tenants = passingRun().tenants.filter((t) => !t.changes);
    const [first, second] = tenants as [Tenant, Tenant];
    const all = dueIds(tenants, MONTH);
    expect(all).toHaveLength(55);
    seenBy([first, second], MONTH);
    first.use[MONTH] = 151;
    expect(dueIds(tenants, MONTH)).toEqual(all.filter((id) => id !== second.tenantId));
    setAllowance(first, 151, 101);
    expect(dueIds(tenants, MONTH)).toHaveLength(53);
    expect(first.seen).toEqual({ [MONTH]: [50] });
  });

  it('changes the allowance of tenants above the given one: raised holds all use, lowered is smaller, again both', () => {
    const { tenants } = passingRun();
    for (const t of tenants) {
      for (const key of ['changes', 'current', 'seen', 'from', 'owed', 'free'] as const) {
        delete t[key];
      }
    }
    const change = (again: number) => {
      const counts = { raised: 3, lowered: 2, again };
      changeAllowances(tenants, MONTH, counts, randomOf(1), 'over-3');
    };
    change(0);
    const early = tenants.filter((t) => t.changes?.[0] === 'raised');
    for (const t of early) expect(t.current).toBeGreaterThan(t.use[MONTH] as number);
    change(1);
    const changed = tenants.filter((t) => t.changes);
    expect(changed.map((t) => t.changes?.join()).sort()).toEqual([
      ...Array(4).fill('lowered'),
      ...Array(5).fill('raised'),
      'raised,lowered',
    ]);
    expect(early.some((t) => t.changes?.length === 2)).toBe(true);
    for (const t of changed) {
      expect(t.tenantId > 'over-3' && t.kind).toMatch(/^(over|previous)$/);
      const allowance = t.current as number;
      if (t.changes?.at(-1) === 'raised') {
        expect(allowance).toBeGreaterThan(t.use[MONTH] as number);
      } else expect(allowance).toBeLessThan(t.allowance);
      expect(allowance).toBeGreaterThan(0);
    }
    // Raised back: only those lowered before, to the allowance they began with.
    changeAllowances(tenants, MONTH, { raised: 0, lowered: 0, again: 0, back: 2 }, randomOf(2), '');
    const back = tenants.filter((t) => t.changes?.join() === 'lowered,raised');
    expect(back.map((t) => t.current)).toEqual([100, 100]);
    expect(tenants.filter((t) => t.changes?.join() === 'lowered')).toHaveLength(2);
  });

  it('one seed gives the same numbers, within their bounds', () => {
    const draw = (seed: number) => {
      const random = randomOf(seed);
      return Array.from({ length: 200 }, () => random(1, 6));
    };
    expect(draw(7)).toEqual(draw(7));
    expect(draw(7)).not.toEqual(draw(8));
    expect(new Set(draw(7))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
  });

  it('points every URL of the children at its own database', () => {
    const env = meterDbEnv({ OTHER: 'x' });
    for (const [name, url] of Object.entries(localDbEnv('jobs'))) {
      expect(env[name]).toBe(String(url).replace('erp_jobs_kpi', DATABASE));
    }
    expect(env.OTHER).toBe('x');
    expect(DATABASE).toBe('erp_meter_kpi');
  });

  it('reads its options and refuses an unknown fault', () => {
    expect(optionsOf(['--gate', '--seed', '12'])).toEqual({
      gate: true,
      fault: undefined,
      seed: 12,
    });
    for (const fault of ['design-order', 'late-limits', 'no-notes']) {
      expect(optionsOf(['--fault', fault]).fault).toBe(fault);
    }
    expect(() => optionsOf(['--fault'])).toThrow(/unknown fault/);
    expect(() => optionsOf(['--fault', 'none'])).toThrow(/unknown fault/);
    expect(() => optionsOf(['--seed', 'x'])).toThrow(/unusable seed/);
    expect(existsSync(new URL('../meter-worker.ts', import.meta.url))).toBe(true);
  });

  it('the fault claims nothing in the database and sends what the row says is due', async () => {
    const meter_claim = vi.fn();
    const row = { tenantId: 't', month: '2026-12-01', reported: 40, owed: 70 };
    const platform = designOrder({
      meter_due: async () => [row],
      meter_claim,
    } as unknown as PlatformApi);
    await platform.meter_due(30);
    const claim = await platform.meter_claim('t', 'ai_tokens', '2026-12-01', 70, 'cus');
    expect(claim).toEqual({
      reported: 40,
      pending: 70,
      customerId: 'cus',
      stale: false,
      otherCustomer: false,
    });
    const none = await platform.meter_claim('t', 'ai_tokens', '2026-12-01', 40, 'cus');
    expect(none?.pending).toBeNull();
    expect(meter_claim).not.toHaveBeenCalled();
  });
});
