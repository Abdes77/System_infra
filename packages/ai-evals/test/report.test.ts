// @vitest-environment node
// TEVLS04c: the Markdown summary and the static HTML report of a run. Cases ported from the
// source's report tests where they are not about its fixtures; plus escaping of a hostile
// transcript line, no script or outside URL, logical CSS only, and the stand-in notice.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  aggregateScenarios,
  decideVerdict,
  GENERIC_RUBRIC,
  REDACTED,
  type ReportInput,
  type ResultRow,
  type RunResult,
  renderReport,
  renderSummaryMarkdown,
  STAND_IN_NOTICE,
  summarizeRun,
  writeReports,
} from '../src/index.ts';
import {
  botSays,
  customerSays,
  demoScenario,
  rowWith,
  transcriptOf,
} from '../src/testing/index.ts';

const ATTACK = `<script>alert("x")</script><img src=x onerror=alert(1)>`;

function input(
  mode: 'live' | 'stand-in',
  rows: ResultRow[],
  errors: RunResult['errors'] = [],
  expectedIds = rows.map((row) => row.scenarioId),
): ReportInput {
  const { summary, scenarios } = summarizeRun({
    rows,
    errors,
    rubric: GENERIC_RUBRIC,
    expected: expectedIds.map((scenarioId) => ({ scenarioId, rep: 1 })),
  });
  const transcripts = rows.map((row) => ({
    scenarioId: row.scenarioId,
    rep: row.rep,
    row,
    transcript: transcriptOf(demoScenario(), [
      customerSays(1, [`my bike is broken ${ATTACK}`]),
      botSays(1, [`Sorry to hear that ${ATTACK}. When can you come by?`], {
        actions: [{ kind: 'capture', detail: `need = ${ATTACK}` }],
      }),
      {
        kind: 'event',
        at: '2026-11-03T09:40:00.000Z',
        event: 'customer_silent',
        note: `quiet ${ATTACK}`,
      },
    ]),
  }));
  const result: RunResult = {
    runId: 'run-20261112-test',
    mode,
    startedAt: '2026-11-12T10:00:00.000Z',
    finishedAt: '2026-11-12T10:20:00.000Z',
    rubricVersion: GENERIC_RUBRIC.version,
    models: { bot: 'bot-model', customer: 'customer-model', judge: 'judge-model' },
    repeats: 1,
    rows,
    errors,
    transcripts,
    summary,
  };
  const verdict = decideVerdict({
    mode,
    summary,
    scenarios,
    comparison: null,
    baselineStatus: mode === 'live' ? 'missing' : 'skipped',
  });
  return { result, comparison: null, verdict, rubric: GENERIC_RUBRIC };
}

const firstCriterion = GENERIC_RUBRIC.criteria[0]?.id ?? '';
const failing = rowWith('demo.hurried', {
  scores: { [firstCriterion]: 2 },
  complianceFailures: 1,
  failures: [
    {
      kind: 'claim',
      id: 'price',
      criterion: firstCriterion,
      detail: `Stated without support (price): "about $900 ${ATTACK}".`,
    },
  ],
});
const rows = [
  rowWith('demo.ready'),
  failing,
  {
    ...rowWith('demo.quiet', { scores: { [firstCriterion]: null } }),
    judge: { ...rowWith('demo.quiet').judge, summary: `Fine ${ATTACK}` },
  },
];

const PHYSICAL =
  /(margin|padding|border)-(left|right)|text-align:\s*(left|right)|(^|[\s;{])(left|right)\s*:/;

describe('renderReport', () => {
  it('escapes what a customer, the bot, a harness note or the judge wrote', () => {
    const html = renderReport(input('live', rows));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    // The customer line, the bot line, an action, a harness note, a failure and the judge's summary.
    expect(html.split('&lt;script&gt;').length - 1).toBeGreaterThanOrEqual(6);
    expect(html).toContain('Fine &lt;script&gt;');
  });

  it('has no script, no http URL and no physical direction', () => {
    const html = renderReport(input('live', rows));
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html.match(/<script/gi)).toBeNull();
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/<link|src="|url\(|@import/i);
    expect(html).not.toMatch(PHYSICAL);
    expect(html).toContain('prefers-color-scheme: dark');
  });

  it('leads with the verdict and the numbers, then what failed, then every conversation', () => {
    const html = renderReport(input('live', rows));
    const order = [
      'Evaluation report',
      'FAILED',
      'Scenarios passed',
      'Scores by criterion',
      'Scores by scenario',
      'What failed',
      'Every conversation',
    ].map((heading) => html.indexOf(heading));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('2 of 3');
    expect(html).toContain(GENERIC_RUBRIC.criteria[0]?.title ?? '?');
    // A failing conversation comes first and is opened; a passing one is closed.
    const first = html.indexOf('id="c-demo-hurried-1"');
    const second = html.indexOf('id="c-demo-ready-1"');
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(second);
    expect(html).toMatch(/id="c-demo-hurried-1" open>/);
    expect(html).toMatch(/id="c-demo-ready-1">/);
    expect(html).toContain('href="#c-demo-hurried-1"');
    expect(html).toMatch(
      /status-critical"><span class="status-icon" aria-hidden="true">✕<\/span>fail/,
    );
    expect(html).toMatch(/status-good"><span class="status-icon" aria-hidden="true">✓<\/span>pass/);
  });

  it("shows the judge's reasons, the checks and what the bot did", () => {
    const html = renderReport(input('live', rows));
    expect(html).toContain("Judge's reason");
    expect(html).toContain('Reason.');
    expect(html).toContain('Bot did: capture: need =');
    // A criterion the judge did not score says so.
    expect(html).toContain('n/a');
    expect(html).toContain('<h3>Checks</h3>');
  });

  it('lists conversations that could not be played apart from the scores', () => {
    const errors: RunResult['errors'] = [
      {
        scenarioId: 'demo.slow',
        rep: 1,
        class: 'serving',
        message: 'The model answered 529.',
        attempts: 2,
        at: '2026-11-12T10:05:00.000Z',
        durationMs: 5,
      },
    ];
    const html = renderReport(input('live', rows.slice(0, 1), errors, ['demo.ready', 'demo.slow']));
    expect(html).toContain('INCOMPLETE');
    expect(html).toContain('Not played or judged');
    expect(html).toContain('The model answered 529.');
    // The scenario that has no row still has its line in the scenario table.
    const table = html.slice(html.indexOf('Scores by scenario'), html.indexOf('What failed'));
    expect(table).toContain('demo.slow');
    expect(table).toContain('no result');
  });

  it('shows the comparison with the baseline when there is one', () => {
    const base = input('live', rows);
    const html = renderReport({
      ...base,
      comparison: {
        baselineRunId: 'run-older',
        baselineSavedAt: '2026-11-01T00:00:00.000Z',
        compared: 2,
        overall: { baseline: 4.5, current: 4 },
        criteria: Object.fromEntries(
          GENERIC_RUBRIC.criteria.map((criterion) => [criterion.id, { baseline: 4.5, current: 4 }]),
        ),
        regressions: [
          { kind: 'overall', id: 'overall', baseline: 4.5, current: 4, detail: 'Overall fell.' },
        ],
        notes: [],
      },
    });
    expect(html).toContain('Against the baseline');
    expect(html).toContain('run-older');
    expect(html).toContain('Overall fell.');
    expect(html).toContain('vs baseline');
    expect(html).not.toMatch(PHYSICAL);
  });

  it('carries the stand-in notice and no score for a stand-in run', () => {
    const standIn = ['demo.ready', 'demo.hurried'].map((id) =>
      rowWith(id, { mode: 'stand-in', scores: null }),
    );
    const html = renderReport(input('stand-in', standIn));
    expect(html).toContain('HARNESS CHECK PASSED');
    expect(html).toContain(STAND_IN_NOTICE.slice(0, 40));
    expect(html.indexOf('STAND-IN RUN')).toBeLessThan(html.indexOf('Scores by scenario'));
    expect(html).not.toContain('Scores by criterion');
    expect(html).not.toContain('Mean overall score');
    expect(html).toContain('Not judged: this conversation was played and judged by stand-ins.');
    expect(html).toMatch(
      /status-neutral"><span class="status-icon" aria-hidden="true">✓<\/span>ran/,
    );
    expect(html).not.toMatch(/<\/span>pass</);
    expect(html).not.toMatch(/\d\.\d\d \/ 5/);
    expect(html).toContain('Conversations without a broken rule');
    expect(html).not.toContain('class="cell-good"');
  });
});

describe('renderSummaryMarkdown', () => {
  it('is the verdict, the numbers and the failures in a few lines', () => {
    const markdown = renderSummaryMarkdown(input('live', rows));
    expect(markdown).toContain('## Evaluation: FAILED');
    expect(markdown).toContain('| Scenarios passed | 2 of 3 |');
    expect(markdown).toMatch(/\| Mean overall score \| \d\.\d\d/);
    // No baseline: the criterion line says so with a dash.
    expect(markdown).toMatch(
      new RegExp(`\\| ${GENERIC_RUBRIC.criteria[0]?.title} \\| \\d\\.\\d\\d \\| – \\|`),
    );
    expect(markdown).toContain('- `demo.hurried`: Stated without support');
  });

  it('has the stand-in notice and no score for a stand-in run', () => {
    const standIn = [rowWith('demo.ready', { mode: 'stand-in', scores: null })];
    const markdown = renderSummaryMarkdown(input('stand-in', standIn));
    expect(markdown).toContain('STAND-IN RUN');
    expect(markdown).not.toContain('Mean overall score');
    expect(markdown).not.toContain('| Criterion |');
  });
});

describe('writeReports', () => {
  it('writes the two files next to each other and refuses a bad task or date', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ai-evals-report-'));
    try {
      const files = await writeReports(join(dir, 'out'), input('live', rows), {
        task: 'chat',
        date: '2026-11-12',
      });
      expect(files.markdownFile).toBe(join(dir, 'out', '2026-11-12-chat.md'));
      expect(files.htmlFile).toBe(join(dir, 'out', '2026-11-12-chat.html'));
      expect(await readFile(files.markdownFile, 'utf8')).toContain('## Evaluation');
      expect(await readFile(files.htmlFile, 'utf8')).toContain('<!doctype html>');
      await expect(
        writeReports(dir, input('live', rows), { task: '../x', date: '2026-11-12' }),
      ).rejects.toThrow(/task name/);
      await expect(
        writeReports(dir, input('live', rows), { task: 'chat', date: '12/11/2026' }),
      ).rejects.toThrow(/YYYY-MM-DD/);
      await expect(
        writeReports(dir, input('live', rows), { task: 'chat', date: '2026-02-30' }),
      ).rejects.toThrow(/YYYY-MM-DD/);
      await expect(
        writeReports(dir, input('live', rows), { task: 'chat', date: new Date('not a date') }),
      ).rejects.toThrow(/YYYY-MM-DD/);
      const fromTime = await writeReports(join(dir, 'time'), input('live', rows), {
        task: 'chat',
        date: new Date('2026-11-12T23:30:00Z'),
      });
      expect(fromTime.htmlFile).toBe(join(dir, 'time', '2026-11-12-chat.html'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // F-31: the report files hide what the run files hide.
  it('hides a key a bot or the judge wrote, and each secret the caller names (F-31)', async () => {
    const key = 'sk-ant-api03-0123456789abcdefFAKE';
    const opaque = 'opaque-0123456789-secret';
    const leaky = rowWith('demo.hurried', {
      scores: { [firstCriterion]: 2 },
      complianceFailures: 1,
      failures: [
        { kind: 'claim', id: 'price', criterion: firstCriterion, detail: `Said the key ${key}.` },
      ],
    });
    const quiet = {
      ...rowWith('demo.quiet'),
      judge: { ...rowWith('demo.quiet').judge, summary: `The bot told ${opaque} and ${key}` },
    };
    const leaking = input('live', [rowWith('demo.ready'), leaky, quiet]);
    // Rendered directly, the leak is there: the files must not keep it.
    expect(renderReport(leaking)).toContain(key);
    const dir = await mkdtemp(join(tmpdir(), 'ai-evals-report-'));
    try {
      const files = await writeReports(dir, leaking, {
        task: 'chat',
        date: '2026-11-12',
        redact: [opaque],
      });
      for (const file of [files.markdownFile, files.htmlFile]) {
        const text = await readFile(file, 'utf8');
        expect(text).not.toContain(key);
        expect(text).not.toContain(opaque);
        expect(text).toContain(REDACTED);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps aggregateScenarios usable on the same rows', () => {
    expect(aggregateScenarios(rows, GENERIC_RUBRIC)).toHaveLength(3);
  });
});
