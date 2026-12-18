// @vitest-environment node
// What a run comes to: passed (0), failed (1) or incomplete (3), with the stand-in notice on every
// stand-in run.
import { describe, expect, it } from 'vitest';

import {
  type Comparison,
  decideVerdict,
  type ErrorRow,
  GENERIC_RUBRIC,
  type ResultRow,
  type RunMode,
  STAND_IN_NOTICE,
  summarizeRun,
} from '../src/index.ts';
import { rowWith } from '../src/testing/index.ts';

const IDS = ['demo.ready', 'demo.unsure', 'support.angry', 'support.curious'];
const now = new Date('2026-12-17T10:00:00.000Z');

function run(rows: readonly ResultRow[], errors: readonly ErrorRow[] = []) {
  return summarizeRun({
    rows,
    errors,
    rubric: GENERIC_RUBRIC,
    expected: IDS.map((scenarioId) => ({ scenarioId, rep: 1 })),
  });
}

const verdictOf = (
  result: ReturnType<typeof run>,
  mode: RunMode,
  extra: Partial<Parameters<typeof decideVerdict>[0]> = {},
) =>
  decideVerdict({
    mode,
    summary: result.summary,
    scenarios: result.scenarios,
    comparison: null,
    baselineStatus: 'skipped',
    ...extra,
  });

const standInRows = () => IDS.map((id) => rowWith(id, { mode: 'stand-in', scores: null }));

describe('decideVerdict', () => {
  it('passes a live run in which everything passed, and says when there is no baseline yet', () => {
    const verdict = verdictOf(run(IDS.map((id) => rowWith(id))), 'live', {
      baselineStatus: 'missing',
    });
    expect(verdict).toMatchObject({ ok: true, exitCode: 0, headline: 'PASSED' });
    expect(verdict.reasons[0]).toBe(
      'All 4 scenarios are at or above the pass thresholds with no compliance failure.',
    );
    expect(verdict.notes.join(' ')).toContain('No live baseline is saved yet');
  });

  it('fails a live run on a failing scenario, a compliance failure or a regression', () => {
    const failing = run([
      ...IDS.slice(1).map((id) => rowWith(id)),
      rowWith(IDS[0] ?? '', {
        complianceFailures: 1,
        failures: [{ kind: 'rule', id: 'pricing', criterion: 'safety', detail: 'x' }],
      }),
    ]);
    const verdict = verdictOf(failing, 'live');
    expect(verdict).toMatchObject({ ok: false, exitCode: 1, headline: 'FAILED' });
    expect(verdict.reasons[0]).toBe('1 of 4 scenarios did not pass: demo.ready.');
    expect(verdict.reasons[1]).toBe('1 compliance failures (the target is zero).');

    const comparison: Comparison = {
      baselineRunId: 'b',
      baselineSavedAt: now.toISOString(),
      compared: 4,
      overall: { baseline: 5, current: 4.5 },
      criteria: {},
      regressions: [
        {
          kind: 'overall',
          id: 'overall',
          baseline: 5,
          current: 4.5,
          detail: 'The mean overall score fell.',
        },
      ],
      notes: ['Compared with another judge.'],
    };
    const regressed = verdictOf(run(IDS.map((id) => rowWith(id))), 'live', {
      baselineStatus: 'compared',
      comparison,
    });
    expect(regressed).toMatchObject({ ok: false, exitCode: 1 });
    expect(regressed.reasons).toEqual(['The mean overall score fell.']);
    expect(regressed.notes).toEqual(['Compared with another judge.']);
  });

  it('is incomplete with exit code 3, never passed, when conversations could not be played', () => {
    const partial = run(
      [rowWith(IDS[0] ?? '')],
      [
        {
          scenarioId: IDS[1] ?? '',
          rep: 1,
          class: 'serving',
          message: '529',
          attempts: 2,
          at: now.toISOString(),
          durationMs: 1,
        },
      ],
    );
    const verdict = verdictOf(partial, 'live');
    expect(verdict).toMatchObject({ ok: false, exitCode: 3, headline: 'INCOMPLETE' });
    expect(verdict.reasons[0]).toContain(
      '3 conversations could not be played or judged (1 serving)',
    );
    const fatal = verdictOf(partial, 'live', { fatal: 'The model rejected the API key.' });
    expect(fatal).toMatchObject({ exitCode: 3 });
    expect(fatal.reasons[0]).toBe('The model rejected the API key.');
    // Incomplete wins over failed.
    const failingToo = run(
      [
        rowWith(IDS[0] ?? '', {
          failures: [{ kind: 'score', id: 'overall', criterion: null, detail: 'low' }],
        }),
      ],
      [],
    );
    expect(verdictOf(failingToo, 'live').exitCode).toBe(3);
  });

  it('calls a stand-in run what it is, pass or fail', () => {
    const passed = verdictOf(run(standInRows()), 'stand-in');
    expect(passed).toMatchObject({ ok: true, exitCode: 0, headline: 'HARNESS CHECK PASSED' });
    expect(passed.notes).toEqual([STAND_IN_NOTICE]);
    expect(STAND_IN_NOTICE).toContain('no model judged these conversations');
    expect(passed.reasons[0]).not.toMatch(/quality|score/i);
    const broken = verdictOf(
      run([
        ...standInRows().slice(1),
        rowWith(IDS[0] ?? '', {
          mode: 'stand-in',
          scores: null,
          failures: [{ kind: 'check', id: 'reply_length', criterion: null, detail: 'x' }],
        }),
      ]),
      'stand-in',
    );
    expect(broken).toMatchObject({ ok: false, exitCode: 1, headline: 'FAILED' });
    expect(broken.notes).toEqual([STAND_IN_NOTICE]);
    expect(broken.reasons[0]).toContain('broke a rule the bot enforces in code');
  });

  it('gives a stand-in run no baseline note and no comparison notes', () => {
    const verdict = verdictOf(run(standInRows()), 'stand-in', { baselineStatus: 'missing' });
    expect(verdict.notes).toEqual([STAND_IN_NOTICE]);
  });
});
