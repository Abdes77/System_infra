// The pure parts of tools/kpi/k3.mjs: the step tag of a log row and the "no reading" row.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { logRow, noReadingRow, runScoped, scopedRow, stepTag } from '../k3.mjs';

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

describe('the scoped row (--scoped)', () => {
  const result = {
    records: 2000000,
    visible: 500000,
    unitIds: 13,
    listP95Ms: 41.2,
    plan: { lookup: 0, walk1: 0, walk2: 0, scan: 200 },
    unitFieldIndexReady: false,
    sizes: [
      { unitIds: 13, listP95Ms: 41.2, policyBuildMs: 0.1 },
      { unitIds: 201, listP95Ms: 45, policyBuildMs: 0.3 },
    ],
  };

  it('has the five columns, the KPI K3 scoped and the note report only', () => {
    const row = scopedRow('2026-12-10', 'T12CS11', result);
    expect(row.split('|')).toHaveLength(7);
    expect(
      row.startsWith('| 2026-12-10 | T12CS11 | K3 scoped | list p95 41.2 ms | report only;'),
    ).toBe(true);
    expect(row).toContain('500000 of 2000000 records visible, 13 unit ids');
    expect(row).toContain('plan scan 200');
    expect(row).toContain('201 ids: list p95 45 ms, policy build 0.3 ms');
  });

  it('is appended to the log and writes no K3 entry', () => {
    logRow(root, scopedRow('2026-12-10', 'T12CS11', result));
    const text = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
    expect(text).toContain('| K3 scoped |');
    expect(existsSync(join(root, 'autobuild', 'kpi.json'))).toBe(false);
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
      date: '2026-12-10',
      tag: 'T12CS11',
    });
    const log = join(root, 'docs', 'KPI_LOG.md');
    return {
      r,
      commands,
      failures,
      kpiUnchanged: readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8') === kpi,
      log: existsSync(log) ? readFileSync(log, 'utf8') : '',
    };
  };

  it('runs the scoped harness instead of k3-run, logs one row and leaves kpi.json as it was', () => {
    const run = scopedRun(`noise\nK3_SCOPED_RESULT ${JSON.stringify(result)}\n`);
    expect(run.commands).toEqual([
      'pnpm perf:seed',
      'pnpm db:migrate --target perf',
      'pnpm db:online --target perf',
      'pnpm exec tsx tools/perf/k3-scoped.ts',
    ]);
    expect(run.failures).toEqual([]);
    expect(run.r).toEqual(result);
    expect(run.kpiUnchanged).toBe(true);
    expect(run.log.trimEnd().split('\n').at(-1)).toBe(scopedRow('2026-12-10', 'T12CS11', result));
  });

  it('records no reading, and no row, without a result line or with an unreadable one', () => {
    const { plan: _plan, ...noPlan } = result;
    for (const out of [
      'k3-scoped: not measured: RECORD_INDEX=off\n',
      'K3_SCOPED_RESULT {not json\n',
      `K3_SCOPED_RESULT ${JSON.stringify(noPlan)}\n`,
      `K3_SCOPED_RESULT ${JSON.stringify({ ...result, sizes: [{ unitIds: 13 }] })}\n`,
    ]) {
      const run = scopedRun(out);
      expect(run.failures).toHaveLength(1);
      expect(run.log).not.toContain('K3 scoped');
      expect(run.kpiUnchanged).toBe(true);
    }
  });
});
