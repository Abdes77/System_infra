// Tests of the acceptance wrapper and the report checker. Every file is in a temporary folder.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkReport, verdictOf } from '../../checks/report.mjs';
import { readKpi, repoRoot } from '../../kpi/lib.mjs';
import {
  check,
  floor,
  loadList,
  main,
  parseCounts,
  RESULTS,
  raiseFloor,
  resultOf,
  runAll,
  totalSeconds,
} from '../run.mjs';

type Suite = Record<string, unknown>;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'accept-test-'));
  mkdirSync(join(root, 'autobuild'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { ok: 'true' } }));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const state = (steps: Record<string, string>) =>
  writeFileSync(
    join(root, 'autobuild', 'state.json'),
    JSON.stringify({
      steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, { status: v }])),
    }),
  );
const run = (suites: Suite[], kpiSteps = {}) =>
  runAll({ root, install: false, list: { kpiSteps, suites } as never });
const out = () => JSON.parse(readFileSync(join(root, 'docs/acceptance/suites.json'), 'utf8'));

describe('runAll', () => {
  it('records pass, fail and a timeout', async () => {
    state({ S1: 'done' });
    const res = await run([
      { id: 'a', command: 'node -e "console.log(1)"', step: 'S1', timeout: 20 },
      {
        id: 'b',
        command: 'node -e "process.exit(3)"',
        step: 'S1',
        timeout: 20,
      },
      {
        id: 'c',
        command: 'node -e "setInterval(()=>{},1000)"',
        step: 'S1',
        timeout: 1,
      },
    ]);
    expect(res.map((r) => r.result)).toEqual(['pass', 'fail', 'fail']);
    expect(res[1].exitCode).toBe(3);
    expect(res[2].tail).toContain('timed out');
    expect(out()).toHaveLength(3);
  }, 30000);

  it('records not built, whatever a report says, and counts a done rescue child as built', async () => {
    mkdirSync(join(root, 'autobuild', 'reports'), { recursive: true });
    writeFileSync(join(root, 'autobuild', 'reports', 'S2.md'), 'STATUS: DONE\n');
    state({ S2: 'failed', S3a: 'done' });
    const res = await run([
      { id: 'x', command: 'node -e "0"', step: 'S2', timeout: 20 },
      { id: 'y', command: 'node -e "0"', step: 'S3', timeout: 20 },
      { id: 'z', command: 'pnpm nothing', step: 'S3', timeout: 20 },
    ]);
    expect(res[0]).toMatchObject({ result: 'not built', notBuilt: 'S2' });
    expect(res[1].result).toBe('pass');
    expect(res[2]).toMatchObject({ result: 'not built', notBuilt: 'S3' });
  });

  it('runs the suites of the step in progress at its gate, and only of that step', async () => {
    writeFileSync(
      join(root, 'autobuild', 'state.json'),
      JSON.stringify({
        current: { id: 'S4', phase: 'build' },
        steps: { S4: { status: 'todo' }, S5: { status: 'todo' } },
      }),
    );
    const res = await run([
      { id: 'own', command: 'node -e "0"', step: 'S4', timeout: 20 },
      { id: 'later', command: 'node -e "0"', step: 'S5', timeout: 20 },
    ]);
    expect(res[0].result).toBe('pass');
    expect(res[1]).toMatchObject({ result: 'not built', notBuilt: 'S5' });
  });

  it('skips a live check whose variable is unset', async () => {
    state({ S1: 'done' });
    const res = await run([
      {
        id: 'l',
        command: 'node -e "0"',
        step: 'S1',
        timeout: 20,
        needs: ['ACCEPT_TEST_UNSET_VAR'],
      },
    ]);
    expect(res[0]).toMatchObject({
      result: 'skipped',
      needs: ['ACCEPT_TEST_UNSET_VAR'],
    });
  });

  it('leaves a KPI stub with notBuilt', async () => {
    state({ S1: 'done' });
    writeFileSync(
      join(root, 'autobuild', 'kpi.json'),
      JSON.stringify({
        K1: {
          value: null,
          target: 't',
          pass: false,
          detail: 'not measured yet',
        },
      }),
    );
    await run(
      [
        {
          id: 'kpi:k1',
          command: 'node -e "0"',
          step: 'S1',
          timeout: 20,
          kpi: 'K1',
        },
      ],
      {
        K1: 'S087',
        K8: 'S065',
      },
    );
    const kpi = readKpi(root);
    expect(kpi.K1.notBuilt).toBe('S087');
    expect(kpi.K8.notBuilt).toBe('S065');
  });

  it('keeps a real reading', async () => {
    state({ S1: 'done' });
    writeFileSync(
      join(root, 'autobuild', 'kpi.json'),
      JSON.stringify({ K1: { value: 0, target: 't', pass: true } }),
    );
    await run(
      [
        {
          id: 'kpi:k1',
          command: 'node -e "0"',
          step: 'S1',
          timeout: 20,
          kpi: 'K1',
        },
      ],
      {
        K1: 'S087',
      },
    );
    expect(readKpi(root).K1.notBuilt).toBeUndefined();
  });
});

describe('check', () => {
  it('passes for the real list, whose limits fit', () => {
    const list = loadList(repoRoot);
    expect(totalSeconds(list, false)).toBeLessThanOrEqual(12600);
  });

  // T13B, merge of main: `ai:actions` is new on main's list and `rehearse:split` was lowered to
  // make room for it. A limit that is new or lowered leaves room for a slow run: at least 1.5
  // times the wall time recorded for its suite (a run that did not pass has no such time).
  it('gives the limits of ai:actions and rehearse:split 1.5 times their recorded time', () => {
    const list = loadList(repoRoot);
    const recorded: { id: string; result: string; seconds: number }[] = JSON.parse(
      readFileSync(join(repoRoot, 'docs/acceptance/suites.json'), 'utf8'),
    );
    for (const id of ['ai:actions', 'rehearse:split']) {
      const suite = list.suites.find((s: Suite) => s.id === id);
      const last = recorded.find((r) => r.id === id);
      expect(suite, id).toBeDefined();
      expect(last, id).toBeDefined();
      if (last?.result !== 'pass') continue;
      expect(suite.timeout, id).toBeGreaterThanOrEqual(1.5 * last.seconds);
    }
  });

  // S003 is `check:selftest`, an extra to keep the core list under its cap: `pnpm check`, which
  // `verify` runs in the core list, runs the whole of it.
  it('has extras entries for S093 to S099 and S003 and fails --extras without a core or extras entry', async () => {
    const list = loadList(repoRoot);
    const extra = list.suites.filter((s: Suite) => s.extras);
    expect(new Set(extra.map((s: Suite) => s.step))).toEqual(
      new Set(['S003', 'S093', 'S094', 'S095', 'S096', 'S097', 'S098', 'S099']),
    );
    expect(totalSeconds(list, true)).toBeLessThanOrEqual(16200);
    state({ S1: 'done' });
    const small = {
      kpiSteps: {},
      suites: [
        { id: 'a', command: 'node -e "0"', step: 'S1', timeout: 20 },
        {
          id: 'e',
          command: 'node -e "0"',
          step: 'S1',
          timeout: 20,
          extras: true,
        },
      ],
    };
    await runAll({ root, install: false, extras: true, list: small as never });
    expect(check({ root, list: small as never, extras: true })).toEqual([]);
    writeFileSync(
      join(root, 'docs/acceptance/suites.json'),
      JSON.stringify([{ id: 'a', result: 'pass' }]),
    );
    expect(check({ root, list: small as never, extras: true })[0]).toContain(
      'no entry for suite e',
    );
  }, 30000);

  it('fails on a missing entry, a bad result and a too large sum', async () => {
    state({ S1: 'done' });
    const list = {
      kpiSteps: {},
      suites: [{ id: 'a', command: 'node -e "0"', step: 'S1', timeout: 20 }],
    };
    expect(check({ root, list })[0]).toContain('missing');
    await runAll({ root, install: false, list: list as never });
    expect(check({ root, list })).toEqual([]);
    writeFileSync(
      join(root, 'docs/acceptance/suites.json'),
      JSON.stringify([{ id: 'a', result: 'weird' }]),
    );
    expect(check({ root, list })[0]).toContain('weird');
    list.suites[0].timeout = 13000;
    expect(check({ root, list }).join()).toContain('add up to');
  });
});

describe('report checker', () => {
  const ids = (p: string, a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => `${p}${a + i}`);
  const write = (kpiVerdict: string, r30 = 'met') => {
    const kpi = Object.fromEntries(
      ids('K', 1, 8).map((k) => [k, { value: null, target: 't', pass: false, notBuilt: 'S1' }]),
    );
    writeFileSync(join(root, 'autobuild', 'kpi.json'), JSON.stringify(kpi));
    mkdirSync(join(root, 'docs', 'acceptance'), { recursive: true });
    writeFileSync(
      join(root, 'docs', 'acceptance', 'suites.json'),
      JSON.stringify([{ id: 'verify', result: 'pass' }]),
    );
    const lines = [
      ...ids('K', 1, 8).map(
        (k) => `| ${k} | t | - | ${k === 'K3' ? kpiVerdict : 'not built (S1)'} |`,
      ),
      '| verify | pnpm verify | pass |',
      ...ids('R', 1, 56).map((r) => `| ${r} | cmd | ${r === 'R30' ? r30 : 'pass'} |`),
    ];
    writeFileSync(join(root, 'docs', 'BUILD_REPORT.md'), lines.join('\n'));
    const heads = [
      'R30 decision',
      'Accounts',
      'Domain',
      'Environment variables',
      'Database roles',
      'First migration',
      'Staff owner',
      'Tenant number one',
      'Skipped live checks',
      'Move the CI workflow',
      'Before the first paying customer',
    ];
    writeFileSync(join(root, 'docs', 'HUMAN_TODO.md'), heads.map((h) => `## ${h}\n`).join('\n'));
  };

  it('accepts a matching report', () => {
    write('not built (S1)');
    expect(checkReport({ root })).toEqual([]);
  });

  it('fails when a KPI verdict differs from the readings', () => {
    write('pass');
    expect(checkReport({ root }).join()).toContain('K3 verdict');
  });

  it('matches a suite id with a colon like any other', () => {
    write('not built (S1)');
    const suites = join(root, 'docs', 'acceptance', 'suites.json');
    writeFileSync(
      suites,
      JSON.stringify([
        { id: 'verify', result: 'pass' },
        { id: 'kpi:jobs', result: 'pass' },
      ]),
    );
    expect(checkReport({ root }).join()).toContain('no row for suite kpi:jobs');
    const report = join(root, 'docs', 'BUILD_REPORT.md');
    writeFileSync(
      report,
      `${readFileSync(report, 'utf8')}\n| kpi:jobs | \`pnpm kpi:jobs --gate\` | pass | 415.4 | x |`,
    );
    expect(checkReport({ root }).join()).not.toContain('kpi:jobs');
  });

  it('fails when the R30 row says anything but "met" (F-01 is closed)', () => {
    for (const cell of ['met with exception', 'pass', 'not met']) {
      write('not built (S1)', cell);
      expect(checkReport({ root }), cell).toEqual(['R30 must be reported as "met"']);
    }
  });
});

const counts = (o: Record<string, number> = {}) => ({
  passed: 96,
  failed: 0,
  flaky: 0,
  skipped: 0,
  didNotRun: 0,
  ...o,
});

describe('resultOf', () => {
  const kpi = (reading: unknown, exitCode: number | null = 0) =>
    resultOf({ exitCode, kpi: 'K3', reading, minPassed: undefined, counts: undefined });
  const browser = (c: unknown, exitCode: number | null = 0) =>
    resultOf({ exitCode, kpi: undefined, reading: undefined, minPassed: 96, counts: c as never });

  it('gives a KPI suite pass or missed from the reading', () => {
    expect(kpi({ value: 1, pass: true }).result).toBe('pass');
    expect(kpi({ value: 569.8, pass: false }).result).toBe('missed');
  });

  it('fails a KPI suite on the exit code and on a missing value', () => {
    expect(kpi({ value: 1, pass: true }, 1).result).toBe('fail');
    expect(kpi({ value: 1, pass: true }, null).result).toBe('fail');
    const none = kpi({ value: null, pass: false });
    expect(none).toEqual({ result: 'fail', note: 'no reading for K3 was recorded' });
    expect(kpi(undefined).result).toBe('fail');
  });

  it('passes a browser suite only with its full count', () => {
    expect(browser(counts()).result).toBe('pass');
    expect(browser(counts({ passed: 120 })).result).toBe('pass');
    expect(browser(counts({ passed: 95 }))).toMatchObject({
      result: 'fail',
      note: expect.stringContaining('95 passed, at least 96 required'),
    });
    expect(browser(counts({ skipped: 1 })).note).toContain('1 skipped');
    expect(browser(counts({ flaky: 1 })).note).toContain('1 flaky');
    expect(browser(counts({ failed: 1 })).note).toContain('1 failed');
    expect(browser(counts({ didNotRun: 2 })).note).toContain('2 did not run');
    expect(browser(undefined).result).toBe('fail');
    expect(browser(counts(), 1).result).toBe('fail');
  });

  it('keeps the old rule for any other suite', () => {
    expect(resultOf({ exitCode: 0 }).result).toBe('pass');
    expect(resultOf({ exitCode: 2 }).result).toBe('fail');
  });

  it('reads the Playwright summary from the whole output', () => {
    const text =
      '  ✓  1 a.spec.ts:3 (1s)\n  1 skipped\n  1 did not run\n  94 passed (5.1m)\n  2 flaky\n  3 failed\n';
    expect(parseCounts(text)).toEqual({
      passed: 94,
      failed: 3,
      flaky: 2,
      skipped: 1,
      didNotRun: 1,
    });
    expect(parseCounts('nothing')).toEqual(counts({ passed: 0 }));
  });

  it('reads a coloured Playwright summary (FORCE_COLOR)', () => {
    const text =
      '  \u001b[33m1 flaky\u001b[39m\n  \u001b[32m95 passed\u001b[39m\u001b[2m (5.1m)\u001b[22m\n';
    expect(parseCounts(text)).toEqual(counts({ passed: 95, flaky: 1 }));
  });
});

describe('runAll results from the reading and the counts', () => {
  const kpiFile = (pass: boolean, value: number | null = 5) =>
    writeFileSync(
      join(root, 'write-kpi.cjs'),
      `require('fs').writeFileSync('autobuild/kpi.json', JSON.stringify({K1:{value:${value},target:'t',pass:${pass}}}))`,
    );

  it('records missed for a command that exits 0 and writes pass: false', async () => {
    state({ S1: 'done' });
    kpiFile(false);
    const res = await run([
      { id: 'k', command: 'node write-kpi.cjs', step: 'S1', timeout: 20, kpi: 'K1' },
    ]);
    expect(res[0]).toMatchObject({ result: 'missed', exitCode: 0, kpi: 'K1' });
    expect(typeof res[0].at).toBe('string');
    expect(new Date(res[0].at).toISOString()).toBe(res[0].at);
    expect(out()[0].result).toBe('missed');
  });

  it('records fail for a KPI command that exits 0 and records no value', async () => {
    state({ S1: 'done' });
    kpiFile(false, null);
    const res = await run([
      { id: 'k', command: 'node write-kpi.cjs', step: 'S1', timeout: 20, kpi: 'K1' },
    ]);
    expect(res[0].result).toBe('fail');
    expect(res[0].tail.split('\n').pop()).toBe('no reading for K1 was recorded');
  });

  it('stores the counts of a browser suite and judges them', async () => {
    state({ S1: 'done' });
    writeFileSync(join(root, 'ok.cjs'), "console.log('  3 passed (1s)')");
    writeFileSync(join(root, 'skip.cjs'), "console.log('  1 skipped\\n  3 passed (1s)')");
    const res = await run([
      { id: 'b1', command: 'node ok.cjs', step: 'S1', timeout: 20, minPassed: 3 },
      { id: 'b2', command: 'node skip.cjs', step: 'S1', timeout: 20, minPassed: 3 },
      { id: 'b3', command: 'node ok.cjs', step: 'S1', timeout: 20, minPassed: 4 },
    ]);
    expect(res.map((r) => r.result)).toEqual(['pass', 'fail', 'fail']);
    expect(res[0].counts).toEqual(counts({ passed: 3 }));
    expect(res[1].tail.split('\n').pop()).toContain('1 skipped');
    expect(res[2].tail.split('\n').pop()).toContain('3 passed, at least 4 required');
  });

  it('gives every entry an at', async () => {
    state({ S1: 'done' });
    const res = await run([
      { id: 'n', command: 'pnpm nothing', step: 'S1', timeout: 20 },
      {
        id: 's',
        command: 'node -e "0"',
        step: 'S1',
        timeout: 20,
        needs: ['ACCEPT_TEST_UNSET_VAR'],
      },
    ]);
    expect(res.map((r) => r.result)).toEqual(['not built', 'skipped']);
    for (const r of res) expect(typeof r.at).toBe('string');
  });
});

describe('main: --only, --strict, --floor', () => {
  const suites = (extra: Suite[] = []) => [
    { id: 'a', command: 'node -e "0"', step: 'S1', timeout: 20 },
    { id: 'b', command: 'node -e "process.exit(2)"', step: 'S1', timeout: 20 },
    { id: 'c', command: 'node -e "0"', step: 'S1', timeout: 20 },
    { id: 'e', command: 'node -e "0"', step: 'S1', timeout: 20, extras: true },
    ...extra,
  ];
  const writeList = (list: Suite[]) => {
    mkdirSync(join(root, 'tools', 'accept'), { recursive: true });
    writeFileSync(
      join(root, 'tools', 'accept', 'suites.json'),
      `${JSON.stringify({ kpiSteps: {}, suites: list }, null, 2)}\n`,
    );
  };
  const call = async (...args: string[]) => {
    const logs: string[] = [];
    const errors: string[] = [];
    const code = await main(args, {
      root,
      install: false,
      log: (m: string) => logs.push(m),
      error: (m: string) => errors.push(m),
    });
    return { code, logs, errors };
  };
  const seed = (entries: unknown[]) => {
    mkdirSync(join(root, 'docs', 'acceptance'), { recursive: true });
    writeFileSync(
      join(root, 'docs', 'acceptance', 'suites.json'),
      `${JSON.stringify(entries, null, 2)}\n`,
    );
  };

  it('--only replaces one entry in place, appends a new one and leaves the others', async () => {
    state({ S1: 'done' });
    writeList(suites());
    const old = [
      { id: 'a', result: 'pass', seconds: 1, extra: 'keep' },
      { id: 'b', result: 'fail', seconds: 2 },
      { id: 'other', result: 'skipped', seconds: 0 },
    ];
    seed(old);
    // list order is a, b, c, e: b is replaced in place, c and e are appended in list order
    const r = await call('--only', 'e,b,c');
    expect(r.code).toBe(0);
    const entries = out();
    expect(entries.map((e: Suite) => e.id)).toEqual(['a', 'b', 'other', 'c', 'e']);
    expect(entries[0]).toEqual(old[0]);
    expect(entries[2]).toEqual(old[2]);
    expect(entries[1]).toMatchObject({ id: 'b', result: 'fail', exitCode: 2 });
    expect(entries[1].at).toBeDefined();
    expect(entries[3]).toMatchObject({ id: 'c', result: 'pass' });
    expect(entries[4]).toMatchObject({ id: 'e', result: 'pass' });
  }, 30000);

  it('--only with no file yet writes only the named suites', async () => {
    state({ S1: 'done' });
    writeList(suites());
    expect((await call('--only', 'c')).code).toBe(0);
    expect(out().map((e: Suite) => e.id)).toEqual(['c']);
  });

  it('an unknown id runs and writes nothing', async () => {
    state({ S1: 'done' });
    writeList(suites());
    const r = await call('--only', 'a,nope');
    expect(r.code).toBe(1);
    expect(r.errors).toContain('accept: unknown suite nope');
    expect(existsSync(join(root, 'docs', 'acceptance', 'suites.json'))).toBe(false);
  });

  it('without --only the file is the run alone, as before', async () => {
    state({ S1: 'done' });
    writeList(suites());
    seed([{ id: 'other', result: 'pass' }]);
    expect((await call()).code).toBe(0);
    expect(out().map((e: Suite) => e.id)).toEqual(['a', 'b', 'c']);
  }, 30000);

  it('--strict exits 1 for missed, fail and not built, 0 for pass and skipped', async () => {
    state({ S1: 'done' });
    writeFileSync(
      join(root, 'write-kpi.cjs'),
      "require('fs').writeFileSync('autobuild/kpi.json', JSON.stringify({K1:{value:5,target:'t',pass:false}}))",
    );
    writeList([
      { id: 'p', command: 'node -e "0"', step: 'S1', timeout: 20 },
      {
        id: 's',
        command: 'node -e "0"',
        step: 'S1',
        timeout: 20,
        needs: ['ACCEPT_TEST_UNSET_VAR'],
      },
      { id: 'm', command: 'node write-kpi.cjs', step: 'S1', timeout: 20, kpi: 'K1' },
      { id: 'f', command: 'node -e "process.exit(1)"', step: 'S1', timeout: 20 },
      { id: 'n', command: 'pnpm nothing', step: 'S1', timeout: 20 },
    ]);
    expect((await call('--only', 'p,s', '--strict')).code).toBe(0);
    expect((await call('--only', 'p,s')).code).toBe(0);
    const missed = await call('--only', 'p,m', '--strict');
    expect(missed.code).toBe(1);
    expect(missed.errors).toContain('accept: not passed: m');
    expect((await call('--only', 'f', '--strict')).code).toBe(1);
    const notBuilt = await call('--only', 'n,f', '--strict');
    expect(notBuilt.code).toBe(1);
    expect(notBuilt.errors).toContain('accept: not passed: f,n');
    expect((await call('--only', 'm')).code).toBe(0);
  }, 60000);

  describe('--floor', () => {
    const entry = (o: Suite = {}) => ({ id: 'b1', result: 'pass', counts: counts(), ...o });
    const setup = (entries: unknown[], minPassed = 96) => {
      writeList([
        { id: 'b1', command: 'node -e "0"', step: 'S1', timeout: 20, minPassed },
        { id: 'plain', command: 'node -e "0"', step: 'S1', timeout: 20 },
      ]);
      seed(entries);
    };

    it('is ok for a passing entry and runs nothing', async () => {
      setup([entry()]);
      const r = await call('--floor');
      expect(r).toMatchObject({ code: 0, logs: ['accept: floor ok'] });
      expect(out()).toHaveLength(1);
    });

    it('fails, with one line per suite, for each failing entry', async () => {
      const cases: [unknown[], string][] = [
        [[], 'b1: no entry'],
        [[entry({ result: 'missed' })], 'b1: result is missed'],
        [[entry({ counts: counts({ passed: 95 }) })], '95 passed, at least 96 required'],
        [[entry({ counts: undefined })], '0 passed'],
        [[entry({ counts: counts({ failed: 1 }) })], '1 failed'],
        [[entry({ counts: counts({ skipped: 1 }) })], '1 skipped'],
        [[entry({ counts: counts({ flaky: 1 }) })], '1 flaky'],
        [[entry({ counts: counts({ didNotRun: 1 }) })], '1 did not run'],
      ];
      for (const [entries, text] of cases) {
        setup(entries);
        const r = await call('--floor');
        expect(r.code).toBe(1);
        expect(r.errors[0]).toContain('accept: floor failed:');
        expect(r.errors[0]).toContain(text);
      }
    });

    it('--raise raises, never lowers, and leaves a failing suite alone', async () => {
      const file = join(root, 'tools', 'accept', 'suites.json');
      writeList([
        { id: 'up', command: 'x', step: 'S1', timeout: 20, minPassed: 10, needs: ['A', 'B'] },
        { id: 'same', command: 'x', step: 'S1', timeout: 20, minPassed: 10 },
        { id: 'plain', command: 'x', step: 'S1', timeout: 20 },
      ]);
      const first = readFileSync(file, 'utf8');
      seed([
        { id: 'up', result: 'pass', counts: counts({ passed: 12 }) },
        { id: 'same', result: 'pass', counts: counts({ passed: 10 }) },
      ]);
      const r = await call('--floor', '--raise');
      expect(r.code).toBe(0);
      expect(r.logs).toContain('accept: raised up: 10 -> 12');
      expect(readFileSync(file, 'utf8')).toBe(
        first.replace('"minPassed": 10,\n      "needs"', '"minPassed": 12,\n      "needs"'),
      );
      expect(raiseFloor({ root })).toEqual([]);

      // a count equal to the number changes nothing, and nothing is ever lowered
      seed([
        { id: 'up', result: 'pass', counts: counts({ passed: 12 }) },
        { id: 'same', result: 'pass', counts: counts({ passed: 10 }) },
      ]);
      const before = readFileSync(file, 'utf8');
      expect((await call('--floor', '--raise')).code).toBe(0);
      expect(readFileSync(file, 'utf8')).toBe(before);

      // a failing suite is left alone, a passing one is still raised
      seed([
        { id: 'up', result: 'fail', counts: counts({ passed: 50 }) },
        { id: 'same', result: 'pass', counts: counts({ passed: 14 }) },
      ]);
      const failed = await call('--floor', '--raise');
      expect(failed.code).toBe(1);
      const list = JSON.parse(readFileSync(file, 'utf8'));
      expect(list.suites.map((s: Suite) => s.minPassed)).toEqual([12, 14, undefined]);
    });

    it('--raise leaves a failing suite alone when its id holds a colon', async () => {
      const file = join(root, 'tools', 'accept', 'suites.json');
      writeList([
        { id: 'test:e2e', command: 'x', step: 'S1', timeout: 20, minPassed: 10 },
        { id: 'test:a11y', command: 'x', step: 'S1', timeout: 20, minPassed: 5 },
      ]);
      seed([
        { id: 'test:e2e', result: 'pass', counts: counts({ passed: 12, failed: 1 }) },
        { id: 'test:a11y', result: 'fail', counts: counts({ passed: 9 }) },
      ]);
      const before = readFileSync(file, 'utf8');
      const r = await call('--floor', '--raise');
      expect(r.code).toBe(1);
      expect(r.errors[0]).toContain('test:e2e: 1 failed');
      expect(r.errors[0]).toContain('test:a11y: result is fail, not pass');
      expect(readFileSync(file, 'utf8')).toBe(before);
      seed([
        { id: 'test:e2e', result: 'pass', counts: counts({ passed: 12 }) },
        { id: 'test:a11y', result: 'fail', counts: counts({ passed: 9 }) },
      ]);
      expect(raiseFloor({ root })).toEqual([{ id: 'test:e2e', from: 10, to: 12 }]);
      const list = JSON.parse(readFileSync(file, 'utf8'));
      expect(list.suites.map((s: Suite) => s.minPassed)).toEqual([12, 5]);
    });

    it('floor() reports the same lines', () => {
      setup([entry({ counts: counts({ passed: 5 }) })]);
      expect(floor({ root })).toEqual(['b1: 5 passed, at least 96 required']);
    });
  });
});

describe('the result missed', () => {
  it('is allowed by --check', async () => {
    state({ S1: 'done' });
    const list = {
      kpiSteps: {},
      suites: [{ id: 'a', command: 'node -e "0"', step: 'S1', timeout: 20 }],
    };
    expect(RESULTS).toContain('missed');
    await runAll({ root, install: false, list: list as never });
    writeFileSync(
      join(root, 'docs/acceptance/suites.json'),
      JSON.stringify([{ id: 'a', result: 'missed' }]),
    );
    expect(check({ root, list: list as never })).toEqual([]);
  });

  it('is the verdict of a reading with a value that misses its target', () => {
    expect(verdictOf({ value: 569.8, pass: false })).toBe('missed');
    expect(verdictOf({ value: 0, pass: true })).toBe('pass');
    expect(verdictOf({ value: null, pass: false })).toBe('fail');
    expect(verdictOf(undefined)).toBe('fail');
    expect(verdictOf({ value: null, pass: false, notBuilt: 'S65' })).toBe('not built (S65)');
    expect(verdictOf({ value: 3, pass: false, notBuilt: 'S65' })).toBe('missed');
  });

  it('is accepted by the report checker for a K3 that has a value and misses', () => {
    const kpi = Object.fromEntries(
      ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8'].map((k) => [
        k,
        { value: null, target: 't', pass: false, notBuilt: 'S1' },
      ]),
    );
    kpi.K3 = { value: 569.8, target: 't', pass: false } as never;
    writeFileSync(join(root, 'autobuild', 'kpi.json'), JSON.stringify(kpi));
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(join(root, 'docs', 'BUILD_REPORT.md'), '| K3 | t | - | fail |');
    expect(checkReport({ root }).join()).toContain('K3 verdict should be "missed"');
  });
});
