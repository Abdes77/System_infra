// The pure parts of tools/kpi/k3.mjs: the step tag of a log row, the "no reading" row and the
// scoped reading (its verdict, row, file and --gate).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  logRow,
  noReadingRow,
  runScoped,
  scopedExitCode,
  scopedPass,
  scopedRow,
  stepTag,
} from '../k3.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'k3-tag-test-'));
  mkdirSync(join(root, 'autobuild'));
  mkdirSync(join(root, 'docs'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const writeState = (text: string) => writeFileSync(join(root, 'autobuild', 'state.json'), text);

describe('stepTag', () => {
  it('is K3_STEP when it is set, before the state file', () => {
    writeState(JSON.stringify({ current: { id: 'T01BS06' } }));
    expect(stepTag(root, { K3_STEP: 'S099' })).toBe('S099');
  });

  it('is the current step id of autobuild/state.json when K3_STEP is unset or empty', () => {
    writeState(JSON.stringify({ current: { id: 'T01BS06', phase: 'build' } }));
    expect(stepTag(root, {})).toBe('T01BS06');
    expect(stepTag(root, { K3_STEP: '' })).toBe('T01BS06');
  });

  it('is manual without a state file, with an unreadable one or without a current step', () => {
    expect(stepTag(root, {})).toBe('manual');
    writeState('not json');
    expect(stepTag(root, {})).toBe('manual');
    writeState(JSON.stringify({ current: null }));
    expect(stepTag(root, {})).toBe('manual');
    writeState(JSON.stringify({ current: { id: '' } }));
    expect(stepTag(root, {})).toBe('manual');
  });
});

describe('the no-reading row', () => {
  it('has the five columns and the reason', () => {
    expect(noReadingRow('2026-12-08', 'T01BS06', 'the seed failed')).toBe(
      '| 2026-12-08 | T01BS06 | K3 | no reading: the seed failed | |',
    );
  });

  it('keeps one line and the table intact whatever the reason holds', () => {
    const row = noReadingRow('2026-12-08', 'manual', 'a | b\nc   d');
    expect(row).toBe('| 2026-12-08 | manual | K3 | no reading: a / b c d | |');
    expect(row.split('|')).toHaveLength(7);
  });

  it('is appended to the log with its header', () => {
    logRow(root, noReadingRow('2026-12-08', 'manual', 'no K3_RESULT'));
    const lines = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
      .trimEnd()
      .split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('| 2026-12-08 | manual | K3 | no reading: no K3_RESULT | |');
  });
});

describe('the scoped reading (--scoped)', () => {
  const size = (unitIds: number, listP95Ms: number, policyBuildMs = 0.2) => ({
    unitIds,
    visible: 520611,
    listP95Ms,
    policyBuildMs,
    plan: { lookup: 0, walk1: 0, walk2: 210, scan: 0 },
  });
  const sizes = (last: number, build = 3.9) => [
    size(13, 41.2),
    size(201, 45, 0.3),
    size(2000, 120, 0.9),
    size(10000, last, build),
  ];
  // The result line of the harness: the members of T12CS11 (of orgUnitsBelow) and the scopes.
  const lineOf = (over: Record<string, unknown> = {}, below = sizes(250)) => ({
    records: 2000000,
    pageSize: 50,
    visible: 520611,
    unitIds: 13,
    listP95Ms: 41.2,
    plan: { lookup: 0, walk1: 0, walk2: 210, scan: 0 },
    unitFieldIndexReady: true,
    sizes: below,
    targetMs: 300,
    scopes: [
      { scope: 'orgUnits', sizes: sizes(200) },
      { scope: 'orgUnitsBelow', sizes: below },
    ],
    worstListP95Ms: 250,
    pass: true,
    ...over,
  });

  describe('pass', () => {
    it('is true when the field is ready and every size of both scopes is within the target', () => {
      expect(scopedPass(lineOf())).toBe(true);
      expect(scopedPass(lineOf({}, sizes(296.1, 3.9)))).toBe(true);
    });

    it('is false by one size over the target', () => {
      expect(scopedPass(lineOf({}, sizes(300.1, 0)))).toBe(false);
      const one = lineOf();
      (one.scopes[0] as { sizes: { listP95Ms: number }[] }).sizes[1] = size(201, 301);
      expect(scopedPass(one)).toBe(false);
    });

    it('is false when the policy build tips a size over the target', () => {
      expect(scopedPass(lineOf({}, sizes(298, 1.9)))).toBe(true);
      expect(scopedPass(lineOf({}, sizes(298, 2.1)))).toBe(false);
    });

    it('is false when the unit field is not ready, or a scope has no size', () => {
      expect(scopedPass(lineOf({ unitFieldIndexReady: false }))).toBe(false);
      expect(scopedPass(lineOf({ scopes: [] }))).toBe(false);
      expect(scopedPass(lineOf({ scopes: [{ scope: 'orgUnits', sizes: [] }] }))).toBe(false);
    });
  });

  describe('the row', () => {
    it('has the five columns, both scopes, the worst p95 and the verdict', () => {
      const row = scopedRow('2026-12-11', 'TPERFS02a', lineOf());
      expect(row.split('|')).toHaveLength(7);
      expect(
        row.startsWith(
          '| 2026-12-11 | TPERFS02a | K3 scoped | worst list p95 250 ms (both scopes) | target met',
        ),
      ).toBe(true);
      expect(row).toContain('my units (orgUnits): 13 ids: list p95 41.2 ms');
      expect(row).toContain('my units and below (orgUnitsBelow): 13 ids');
      expect(row).toContain(
        '10000 ids: list p95 250 ms + policy build 3.9 ms, plan walk2 210, 520611 visible',
      );
      expect(row).toContain('unit field index ready');
      expect(row).not.toContain('report only');
      expect(row).not.toContain('never index candidates');
      expect(scopedRow('2026-12-11', 'x', lineOf({ pass: false }))).toContain('| target missed');
    });

    it('is appended to the log and writes no K3 entry', () => {
      logRow(root, scopedRow('2026-12-11', 'TPERFS02a', lineOf()));
      const text = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
      expect(text).toContain('| K3 scoped |');
      expect(existsSync(join(root, 'autobuild', 'kpi.json'))).toBe(false);
    });
  });

  // The --scoped run with its commands replaced: what it runs, what it writes and what it leaves.
  const scopedRun = (out: string) => {
    const kpi = `${JSON.stringify({ K3: { value: 37.1, pass: true } }, null, 2)}\n`;
    writeFileSync(join(root, 'autobuild', 'kpi.json'), kpi);
    const commands: string[] = [];
    const failures: string[] = [];
    const r = runScoped({
      root,
      exec: (cmd: string, args: string[]) => {
        commands.push([cmd, ...args].join(' '));
        return args.includes('tools/perf/k3-scoped.ts') ? out : '';
      },
      fail: (reason: string) => {
        failures.push(reason);
        return undefined;
      },
      date: '2026-12-11',
      tag: 'TPERFS02a',
      at: '2026-12-11T10:00:00.000Z',
    });
    const log = join(root, 'docs', 'KPI_LOG.md');
    const file = join(root, 'docs', 'acceptance', 'k3-scoped.json');
    return {
      r,
      commands,
      failures,
      kpiUnchanged: readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8') === kpi,
      log: existsSync(log) ? readFileSync(log, 'utf8') : '',
      file: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null,
    };
  };
  const lineText = (r: unknown) => `noise\nK3_SCOPED_RESULT ${JSON.stringify(r)}\n`;

  it('runs the scoped harness, writes the reading and one row, and leaves kpi.json', () => {
    const run = scopedRun(lineText(lineOf({ pass: 'ignored', worstListP95Ms: 1 })));
    expect(run.commands).toEqual([
      'pnpm perf:seed',
      'pnpm db:migrate --target perf',
      'pnpm db:online --target perf',
      'pnpm exec tsx tools/perf/k3-scoped.ts',
    ]);
    expect(run.failures).toEqual([]);
    // targetMs, worstListP95Ms and pass are computed by the run, not taken from the line.
    expect(run.r).toEqual(lineOf());
    expect(run.kpiUnchanged).toBe(true);
    expect(run.log.trimEnd().split('\n').at(-1)).toBe(
      scopedRow('2026-12-11', 'TPERFS02a', lineOf()),
    );
    expect(run.file).toEqual({
      step: 'TPERFS02a',
      at: '2026-12-11T10:00:00.000Z',
      targetMs: 300,
      records: 2000000,
      unitFieldIndexReady: true,
      scopes: [
        { scope: 'orgUnits', sizes: sizes(200) },
        { scope: 'orgUnitsBelow', sizes: sizes(250) },
      ],
      worstListP95Ms: 250,
      pass: true,
    });
  });

  it('puts the scopes in order and writes pass false when a size misses', () => {
    const missed = lineOf({}, sizes(310));
    const run = scopedRun(lineText({ ...missed, scopes: [...missed.scopes].reverse() }));
    expect(run.file.scopes.map((s: { scope: string }) => s.scope)).toEqual([
      'orgUnits',
      'orgUnitsBelow',
    ]);
    expect(run.file).toMatchObject({ pass: false, worstListP95Ms: 310 });
    expect(run.log).toContain('| target missed');
  });

  it('records no reading, no row and no file without a result line or with an unreadable one', () => {
    const { plan: _plan, ...noPlan } = lineOf();
    const one = lineOf();
    for (const out of [
      'k3-scoped: not measured: RECORD_INDEX=off\n',
      'K3_SCOPED_RESULT {not json\n',
      lineText(noPlan),
      lineText({ ...one, sizes: [{ unitIds: 13 }] }),
      lineText({ ...one, scopes: undefined }),
      lineText({ ...one, scopes: [one.scopes[1]] }),
      lineText({ ...one, scopes: [one.scopes[0], { scope: 'orgUnits', sizes: sizes(1) }] }),
      lineText({ ...one, scopes: [one.scopes[0], { scope: 'orgUnitsBelow', sizes: [] }] }),
      lineText({
        ...one,
        scopes: [one.scopes[0], { scope: 'orgUnitsBelow', sizes: [{ ...size(13, 1), plan: {} }] }],
      }),
    ]) {
      const run = scopedRun(out);
      expect(run.failures).toHaveLength(1);
      expect(run.log).not.toContain('K3 scoped');
      expect(run.file).toBeNull();
      expect(run.kpiUnchanged).toBe(true);
    }
  });

  it('--gate exits 1 when the target is missed; without it a measured run exits 0', () => {
    expect(scopedExitCode({ pass: false }, ['node', 'k3.mjs', '--scoped', '--gate'])).toBe(1);
    expect(scopedExitCode({ pass: true }, ['node', 'k3.mjs', '--scoped', '--gate'])).toBe(0);
    expect(scopedExitCode({ pass: false }, ['node', 'k3.mjs', '--scoped'])).toBe(0);
    expect(scopedExitCode({ pass: true }, ['node', 'k3.mjs', '--scoped'])).toBe(0);
  });
});
