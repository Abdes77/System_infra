// Tests of the acceptance wrapper and the report checker. Every file is in a temporary folder.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkReport } from '../../checks/report.mjs';
import { readKpi, repoRoot } from '../../kpi/lib.mjs';
import { check, loadList, runAll, totalSeconds } from '../run.mjs';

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

  it('has extras entries for S093 to S099 and fails --extras without a core or extras entry', async () => {
    const list = loadList(repoRoot);
    const extra = list.suites.filter((s: Suite) => s.extras);
    expect(new Set(extra.map((s: Suite) => s.step))).toEqual(
      new Set(['S093', 'S094', 'S095', 'S096', 'S097', 'S098', 'S099']),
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
  const write = (kpiVerdict: string) => {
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
      ...ids('R', 1, 56).map(
        (r) => `| ${r} | cmd | ${r === 'R30' ? 'met with exception' : 'pass'} |`,
      ),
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
});
