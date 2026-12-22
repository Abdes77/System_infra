// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/report/html.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: it reads a `RunResult` and the rubric passed in; the labels are the
// ids of the run's scenarios, suites, personas and profiles (the source's businesses, personas
// and profiles are not ported); every value goes through `escapeHtml` of `@erp/print/html`
// (the source's own escaper is not ported); the style uses logical CSS only. Report text is
// English developer output, not product text (docs/DECISIONS.md, TEVLS04c).
//
// One self-contained file: inline style, no script, no outside resource. It leads with the
// verdict, shows the scores per criterion and per scenario and the comparison with the baseline,
// lists what failed and the errors, and then every conversation with its checks and the judge's
// reasons.
import { escapeHtml } from '@erp/print/html';

import { own } from '../own.ts';
import type { ResultRow, TranscriptFile } from '../run/rows.ts';
import type { TranscriptEntry } from '../simulate/transcript.ts';
import type { ReportInput } from './markdown.ts';

const esc = (value: string | number): string => escapeHtml(String(value));
const words = (id: string): string => id.replaceAll('_', ' ');
const score = (value: number | null | undefined): string =>
  value === null || value === undefined ? '–' : value.toFixed(2);
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const anchor = (row: ResultRow): string =>
  `c-${row.scenarioId.replaceAll(/[^a-z0-9]+/gi, '-')}-${row.rep}`;

type StatusKind = 'good' | 'critical' | 'warning' | 'neutral';

/** A status with its icon and its word: never colour alone. */
function status(kind: StatusKind, label: string): string {
  const icon = { good: '✓', critical: '✕', warning: '!', neutral: '✓' }[kind];
  return `<span class="status status-${kind}"><span class="status-icon" aria-hidden="true">${icon}</span>${esc(label)}</span>`;
}

/** In a stand-in run nothing was judged, so "pass" would claim too much: it ran, or it broke a rule. */
function outcome(live: boolean, passed: boolean): { kind: StatusKind; label: string } {
  if (live) return passed ? { kind: 'good', label: 'pass' } : { kind: 'critical', label: 'fail' };
  return passed ? { kind: 'neutral', label: 'ran' } : { kind: 'critical', label: 'rule broken' };
}

const STYLE = `
:root {
  color-scheme: light;
  --page: #f9f9f7; --surface: #fcfcfb; --ink: #0b0b0b; --ink-2: #52514e; --muted: #898781;
  --hairline: #e1e0d9; --axis: #c3c2b7; --border: rgba(11,11,11,0.10);
  --accent: #2a78d6; --accent-track: #cde2fb; --wash: #f0efec;
  --good: #0ca30c; --warning: #fab219; --critical: #d03b3b;
  --good-wash: #e7f6e7; --critical-wash: #fbeaea; --warning-wash: #fef3d6;
  --bot-wash: #eaf2fd; --customer-wash: #f0efec;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --page: #0d0d0d; --surface: #1a1a19; --ink: #f0efec; --ink-2: #c3c2b7; --muted: #898781;
    --hairline: #2c2c2a; --axis: #383835; --border: rgba(255,255,255,0.10);
    --accent: #3987e5; --accent-track: #0d366b; --wash: #262624;
    --good-wash: #12301a; --critical-wash: #3a1a1a; --warning-wash: #3a2e0c;
    --bot-wash: #14263d; --customer-wash: #262624;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-inline-size: 1120px; margin-inline: auto; padding: 24px 16px 64px; }
h1 { font-size: 26px; margin: 0 0 4px; }
h2 { font-size: 19px; margin: 40px 0 6px; }
h3 { font-size: 15px; margin: 20px 0 6px; }
p { margin: 6px 0; }
a { color: inherit; }
.lede, .note { color: var(--ink-2); }
.small { font-size: 13px; color: var(--ink-2); }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; }
.meta { display: flex; flex-wrap: wrap; gap: 4px 20px; font-size: 13px; color: var(--ink-2); margin-block-start: 8px; }
.verdict { margin-block-start: 20px; border-inline-start: 6px solid var(--axis); }
.verdict.ok { border-inline-start-color: var(--good); }
.verdict.bad { border-inline-start-color: var(--critical); }
.verdict.incomplete { border-inline-start-color: var(--warning); }
.verdict h2 { margin: 0 0 6px; font-size: 22px; }
.verdict ul { margin: 6px 0 0; padding-inline-start: 20px; }
.notice { margin-block-start: 16px; background: var(--warning-wash); border: 1px solid var(--border); border-radius: 10px; padding: 12px 16px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-block-start: 16px; }
.tile .label { font-size: 13px; color: var(--ink-2); }
.tile .value { font-size: 28px; font-weight: 600; line-height: 1.2; margin-block-start: 2px; }
.tile .sub { font-size: 13px; color: var(--ink-2); }
.status { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.status-icon { display: inline-flex; align-items: center; justify-content: center; inline-size: 18px; block-size: 18px; border-radius: 50%; font-size: 12px; font-weight: 700; color: #ffffff; background: var(--muted); }
.status-good .status-icon { background: var(--good); }
.status-critical .status-icon { background: var(--critical); }
.status-warning .status-icon { background: var(--warning); color: #0b0b0b; }
.meters { display: grid; gap: 14px; }
.meter-row { display: grid; grid-template-columns: minmax(180px, 280px) 1fr auto; gap: 6px 16px; align-items: center; }
.meters .name { font-weight: 600; }
.meters .ask { font-size: 13px; color: var(--ink-2); font-weight: 400; }
.meter { position: relative; block-size: 8px; border-radius: 4px; background: var(--accent-track); }
.meter .fill { position: absolute; inset-block: 0; inset-inline-start: 0; border-radius: 4px; background: var(--accent); }
.meter .mark { position: absolute; inset-block-start: -4px; inline-size: 2px; block-size: 16px; background: var(--ink); }
.meters .figure { font-variant-numeric: tabular-nums; text-align: end; white-space: nowrap; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; inline-size: 100%; font-size: 14px; }
th, td { text-align: start; padding: 7px 10px; border-block-end: 1px solid var(--hairline); vertical-align: top; }
th { font-weight: 600; color: var(--ink-2); font-size: 13px; }
td.num, th.num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cell-good { background: var(--good-wash); }
.cell-critical { background: var(--critical-wash); }
.cell-none { background: var(--wash); }
details.conversation { margin-block-start: 10px; }
details.conversation > summary { cursor: pointer; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; }
details.conversation > summary .title { font-weight: 600; }
.chat { display: flex; flex-direction: column; gap: 8px; margin-block-start: 10px; }
.bubble { max-inline-size: 78%; padding: 8px 12px; border-radius: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.bubble .who { display: block; font-size: 12px; color: var(--ink-2); margin-block-end: 2px; }
.bubble.customer { align-self: flex-start; background: var(--customer-wash); }
.bubble.bot { align-self: flex-end; background: var(--bot-wash); }
.did, .event { font-size: 13px; color: var(--ink-2); overflow-wrap: anywhere; }
.did { align-self: flex-end; max-inline-size: 78%; text-align: end; }
.event { align-self: center; text-align: center; border-block: 1px solid var(--hairline); padding: 4px 12px; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
ul.plain { margin: 4px 0; padding-inline-start: 18px; }
code { font-size: 13px; }
`;

function verdictBlock({ verdict }: ReportInput): string {
  const kind = verdict.ok ? 'ok' : verdict.exitCode === 3 ? 'incomplete' : 'bad';
  const mark = verdict.ok ? 'good' : verdict.exitCode === 3 ? 'warning' : 'critical';
  return `<section class="card verdict ${kind}">
  <h2>${status(mark, verdict.headline)}</h2>
  <ul>${verdict.reasons.map((reason) => `<li>${esc(reason)}</li>`).join('')}</ul>
</section>
${verdict.notes.map((note) => `<p class="notice">${esc(note)}</p>`).join('\n')}`;
}

function tile(label: string, value: string, sub: string): string {
  return `<div class="card tile"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`;
}

function tiles({ result, rubric }: ReportInput): string {
  const { summary } = result;
  const live = result.mode === 'live';
  const items = [
    tile(
      live ? 'Scenarios passed' : 'Conversations without a broken rule',
      `${summary.passed} of ${summary.scenarios}`,
      live ? `pass score ${rubric.thresholds.passScore}` : 'rules the bot enforces in code',
    ),
    ...(live && summary.overall !== null
      ? [
          tile(
            'Mean overall score',
            summary.overall.mean.toFixed(2),
            summary.overall.halfWidth === null
              ? 'one scenario'
              : `± ${summary.overall.halfWidth.toFixed(2)} (95% interval over scenarios)`,
          ),
        ]
      : []),
    tile(
      'Compliance failures',
      String(summary.complianceFailures),
      live ? 'the target is zero' : 'code-enforced rules only',
    ),
    tile(
      'Not played or judged',
      String(summary.unresolved.length),
      summary.unresolved.length === 0 ? 'every conversation has a result' : 'not scored; see below',
    ),
    // Stand-ins answer in no time; a zero here would not be a measurement.
    ...(live && summary.replyLatencyMs !== null && summary.replyLatencyMs.mean > 0
      ? [
          tile(
            'Time to write a reply',
            seconds(summary.replyLatencyMs.mean),
            `slowest ${seconds(summary.replyLatencyMs.max)}`,
          ),
        ]
      : []),
  ];
  return `<div class="tiles">${items.join('')}</div>`;
}

function criteriaBlock({ result, comparison, rubric }: ReportInput): string {
  if (result.mode !== 'live') return '';
  const rows = rubric.criteria.map((criterion) => {
    const entry = own(result.summary.criteria, criterion.id);
    const mean = entry?.mean ?? null;
    const compared = comparison === null ? undefined : own(comparison.criteria, criterion.id);
    const before = compared?.baseline ?? null;
    const now = compared?.current ?? null;
    const delta = before === null || now === null ? null : now - before;
    const fill = mean === null ? 0 : ((mean - 1) / 4) * 100;
    const mark =
      before === null
        ? ''
        : `<span class="mark" style="inset-inline-start:${(((before - 1) / 4) * 100).toFixed(1)}%" title="Baseline ${before.toFixed(2)}"></span>`;
    const floor = criterion.floor ?? rubric.thresholds.floor;
    return `<div class="meter-row"><div class="name">${esc(criterion.title)}<div class="ask">${esc(criterion.question)}</div></div>
<div class="meter" role="img" aria-label="${esc(criterion.title)}: ${score(mean)} of 5"><span class="fill" style="inline-size:${fill.toFixed(1)}%"></span>${mark}</div>
<div class="figure"><strong>${score(mean)}</strong> / 5${
      delta === null
        ? ''
        : ` <span class="small">(${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(2)} vs baseline)</span>`
    }<div class="small">${entry?.scenarios ?? 0} scenarios, floor ${floor}</div></div></div>`;
  });
  return `<h2>Scores by criterion</h2>
<p class="lede">Each conversation is scored from 1 to 5 per criterion by a judge model${comparison === null ? '' : '; the vertical mark is the saved baseline'}.</p>
<div class="card"><div class="meters">${rows.join('\n')}</div></div>`;
}

function comparisonBlock({ comparison }: ReportInput): string {
  if (comparison === null) return '';
  const overall = comparison.overall;
  return `<h2>Against the baseline</h2>
<p class="lede">Baseline run ${esc(comparison.baselineRunId)} saved ${esc(comparison.baselineSavedAt)}; ${comparison.compared} scenarios in both.${
    overall === null
      ? ''
      : ` Mean overall ${score(overall.baseline)} before, ${score(overall.current)} now.`
  }</p>
${
  comparison.regressions.length === 0
    ? '<p>No drop against the baseline.</p>'
    : `<ul class="plain">${comparison.regressions.map((item) => `<li>${esc(item.detail)}</li>`).join('')}</ul>`
}
${comparison.notes.map((note) => `<p class="small">${esc(note)}</p>`).join('\n')}`;
}

function scenariosBlock(input: ReportInput): string {
  const { result } = input;
  const live = result.mode === 'live';
  const byScenario = new Map<string, ResultRow[]>();
  for (const row of result.rows) {
    byScenario.set(row.scenarioId, [...(byScenario.get(row.scenarioId) ?? []), row]);
  }
  const body = [...byScenario.entries()].map(([id, list]) => {
    const first = list[0];
    if (first === undefined) return '';
    const passed = list.every((row) => row.grade.passed);
    const { kind, label } = outcome(live, passed);
    const overalls = list.map((row) => row.grade.overall).filter((v): v is number => v !== null);
    const mean =
      overalls.length === 0 ? null : overalls.reduce((a, b) => a + b, 0) / overalls.length;
    return `<tr class="cell-${kind === 'neutral' ? 'none' : kind}"><td><a href="#${anchor(first)}">${esc(id)}</a></td><td>${esc(first.suite)}</td><td>${esc(first.persona)}</td><td>${esc(first.profile)}</td><td>${esc(first.channel)}</td><td class="num">${live ? score(mean) : '–'}</td><td>${status(kind, label)}</td></tr>`;
  });
  // A scenario that was not played or judged at all still has its line, as in the source's grid.
  const missing = [...new Set(result.errors.map((error) => error.scenarioId))].filter(
    (id) => !byScenario.has(id),
  );
  for (const id of missing) {
    body.push(
      `<tr class="cell-none" title="Not played or judged"><td>${esc(id)}</td><td>–</td><td>–</td><td>–</td><td>–</td><td class="num">–</td><td>${status('warning', 'no result')}</td></tr>`,
    );
  }
  const groups = (title: string, entries: RunResultGroups): string =>
    Object.keys(entries).length === 0
      ? ''
      : `<h3>${esc(title)}</h3><div class="card scroll"><table><thead><tr><th>Name</th><th class="num">${live ? 'Passed' : 'No rule broken'}</th><th class="num">Mean</th></tr></thead><tbody>${Object.entries(
          entries,
        )
          .map(
            ([name, g]) =>
              `<tr><td>${esc(name)}</td><td class="num">${g.passed}/${g.scenarios}</td><td class="num">${live ? score(g.mean) : '–'}</td></tr>`,
          )
          .join('')}</tbody></table></div>`;
  return `<h2>Scores by scenario</h2>
<div class="card scroll"><table>
<thead><tr><th>Scenario</th><th>Suite</th><th>Persona</th><th>Profile</th><th>Channel</th><th class="num">Overall</th><th>Result</th></tr></thead>
<tbody>
${body.join('\n')}
</tbody></table></div>
${groups('By suite', result.summary.bySuite)}
${groups('By persona', result.summary.byPersona)}
${groups('By profile', result.summary.byProfile)}`;
}

type RunResultGroups = ReportInput['result']['summary']['bySuite'];

function failuresBlock({ result }: ReportInput): string {
  const { summary } = result;
  const live = result.mode === 'live';
  const failing = result.rows.filter((row) => !row.grade.passed);
  const parts: string[] = [];
  if (failing.length > 0) {
    parts.push(`<div class="card scroll"><table>
<thead><tr><th>Conversation</th><th>What failed</th></tr></thead><tbody>
${failing
  .map(
    (row) =>
      `<tr><td><a href="#${anchor(row)}">${esc(row.scenarioId)}</a> <span class="small">run ${row.rep}</span><div class="small">${esc(row.profile)}, ${esc(row.channel)}</div></td><td><ul class="plain">${row.grade.failures.map((failure) => `<li>${esc(failure.detail)}</li>`).join('')}</ul></td></tr>`,
  )
  .join('\n')}
</tbody></table></div>`);
  }
  if (summary.failedChecks.length > 0) {
    parts.push(`<h3>Rules that were broken, by how often</h3>
<div class="card scroll"><table><thead><tr><th>Rule</th><th class="num">Conversations</th></tr></thead><tbody>
${summary.failedChecks.map((check) => `<tr><td>${esc(check.title)}</td><td class="num">${check.conversations}</td></tr>`).join('\n')}
</tbody></table></div>`);
  }
  if (result.errors.length > 0) {
    parts.push(`<h3>Not played or judged</h3>
<p class="lede">These conversations produced nothing to grade${live ? '' : ' or were left unjudged'}. They are not scored; run again to finish them.</p>
<div class="card scroll"><table><thead><tr><th>Conversation</th><th>Cause</th><th>What happened</th><th class="num">Attempts</th></tr></thead><tbody>
${result.errors.map((error) => `<tr><td>${esc(error.scenarioId)} <span class="small">run ${error.rep}</span></td><td>${esc(error.class)}</td><td>${esc(error.message)}</td><td class="num">${error.attempts}</td></tr>`).join('\n')}
</tbody></table></div>`);
  }
  return parts.length === 0 ? '' : `<h2>What failed</h2>\n${parts.join('\n')}`;
}

function chat(entries: readonly TranscriptEntry[]): string {
  const parts: string[] = [];
  for (const entry of entries) {
    if (entry.kind === 'customer') {
      for (const message of entry.messages) {
        parts.push(
          `<div class="bubble customer"><span class="who">Customer · turn ${entry.turn} · ${esc(entry.at)}${entry.source === 'opening' || entry.source === 'scripted' ? ' · fixed line' : ''}</span>${esc(message.text)}${message.attachment === undefined ? '' : `<span class="who">Attachment: ${esc(message.attachment)}</span>`}</div>`,
        );
      }
    } else if (entry.kind === 'bot') {
      for (const action of entry.actions) {
        parts.push(
          `<div class="did">Bot did: ${esc(action.kind)}${action.detail === undefined ? '' : `: ${esc(action.detail)}`}</div>`,
        );
      }
      if (entry.replies.length === 0) {
        parts.push(
          `<div class="did">${esc(entry.status === 'failed' ? `The bot failed to produce a reply${entry.error === null ? '' : `: ${entry.error}`}.` : 'The bot sent nothing.')}</div>`,
        );
      }
      for (const reply of entry.replies) {
        parts.push(
          `<div class="bubble bot"><span class="who">Bot${entry.trigger === 'follow_up' ? ` · follow-up · ${esc(entry.at)}` : ''}${entry.model === null ? '' : ` · ${esc(entry.model)}`}</span>${esc(reply.text)}</div>`,
        );
      }
    } else {
      parts.push(`<div class="event">${esc(words(entry.event))}: ${esc(entry.note)}</div>`);
    }
  }
  return `<div class="chat">${parts.join('\n')}</div>`;
}

function conversationBlock(
  { rubric }: ReportInput,
  row: ResultRow,
  file: TranscriptFile | undefined,
): string {
  const live = row.grade.mode === 'live';
  const { kind, label } = outcome(live, row.grade.passed);
  const criteria = live
    ? `<table><thead><tr><th>Criterion</th><th class="num">Score</th><th>Judge's reason</th></tr></thead><tbody>
${rubric.criteria
  .map((criterion) => {
    const value = own(row.grade.scores, criterion.id) ?? null;
    const given = own(row.judge.scores, criterion.id) ?? null;
    const capped =
      value !== null && value !== given
        ? `<div class="small">The judge gave ${given ?? 'n/a'}; lowered because of the evidence listed under "What failed".</div>`
        : '';
    return `<tr><td>${esc(criterion.title)}</td><td class="num">${value ?? 'n/a'}</td><td>${esc(own(row.judge.reasons, criterion.id) ?? '')}${capped}</td></tr>`;
  })
  .join('\n')}
</tbody></table>`
    : '<p class="note">Not judged: this conversation was played and judged by stand-ins.</p>';
  const checks = `<table><thead><tr><th>Check</th><th>Result</th></tr></thead><tbody>
${row.checks
  .map(
    (check) =>
      `<tr><td>${esc(check.title)} <span class="small">${esc(check.guarantee)}</span></td><td>${check.passed ? status('good', 'passed') : status('critical', 'failed')}${check.detail === null ? '' : ` ${esc(check.detail)}`}</td></tr>`,
  )
  .join('\n')}
</tbody></table>`;
  const evidence = row.grade.failures.map((failure) => `<li>${esc(failure.detail)}</li>`);
  const violations = live
    ? row.judge.violations.map(
        (rule) =>
          `<li>Rule ${esc(rule.rule)}: ${esc(rule.explanation)}${rule.quote === null ? '' : ` "${esc(rule.quote)}"`}</li>`,
      )
    : [];
  return `<details class="card conversation" id="${anchor(row)}"${row.grade.passed ? '' : ' open'}>
<summary><span class="title">${esc(row.scenarioId)}</span>
${status(kind, label)}
${row.grade.overall === null ? '' : `<span>${row.grade.overall.toFixed(2)} / 5</span>`}
<span class="small">run ${row.rep} · ${esc(row.suite)} · ${esc(row.persona)} · ${esc(row.profile)} · ${esc(row.channel)} · ${row.customerTurns} customer turns</span></summary>
${evidence.length === 0 ? '' : `<h3>What failed</h3><ul class="plain">${evidence.join('')}</ul>`}
<div class="cols">
<div><h3>Scores</h3>${criteria}${live && row.judge.summary.length > 0 ? `<p>${esc(row.judge.summary)}</p>` : ''}${violations.length === 0 ? '' : `<ul class="plain">${violations.join('')}</ul>`}</div>
<div><h3>Checks</h3>${row.checks.length === 0 ? '<p class="note">No check applied.</p>' : checks}
<h3>Outcome</h3>
<ul class="plain">
<li>Ended: ${esc(words(row.ended))}${row.leaveReason === null ? '' : ` (customer: ${esc(words(row.leaveReason))})`}</li>
<li>Decision: ${esc(row.outcome === null ? 'none' : words(row.outcome))}${row.expectedOutcomes === null ? '' : `; accepted: ${esc(row.expectedOutcomes.map((value) => (value === null ? 'none' : words(value))).join(' or '))}`}</li>
<li>Recorded: ${esc(row.facts.length === 0 ? 'nothing' : row.facts.join(', '))}</li>
<li>Replies written by: ${esc(row.models.bot.join(', ') || 'no model')}</li>
</ul>
${
  live && row.judge.discarded.length > 0
    ? `<p class="small">${row.judge.discarded.length} finding${row.judge.discarded.length === 1 ? '' : 's'} of the judge not counted: the quoted words are not in the conversation.</p>`
    : ''
}</div>
</div>
<h3>Conversation</h3>
${file === undefined ? '<p class="note">The transcript is missing.</p>' : chat(file.transcript.entries)}
</details>`;
}

/** The whole report as one HTML document. */
export function renderReport(input: ReportInput): string {
  const { result } = input;
  const files = new Map(result.transcripts.map((file) => [`${file.scenarioId}#${file.rep}`, file]));
  // Failures first, then in the run's order.
  const position = new Map(result.rows.map((row, index) => [row, index]));
  const sorted = [...result.rows].sort(
    (a, b) =>
      Number(a.grade.passed) - Number(b.grade.passed) ||
      (position.get(a) ?? 0) - (position.get(b) ?? 0),
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`Evaluation report · ${result.runId}`)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Evaluation report</h1>
<p class="lede">Simulated customers wrote to the bot; this report says how those conversations went.</p>
<div class="meta">
<span>Run ${esc(result.runId)}</span>
<span>${esc(result.startedAt)} to ${esc(result.finishedAt)}</span>
<span>Mode: ${esc(result.mode)}</span>
<span>Bot: ${esc(result.models.bot)}</span>
<span>Customers: ${esc(result.models.customer)}</span>
<span>Judge: ${esc(result.models.judge)}</span>
<span>Rubric ${esc(result.rubricVersion)}</span>
<span>${result.repeats} repeat${result.repeats === 1 ? '' : 's'}</span>
</div>
${verdictBlock(input)}
${tiles(input)}
${criteriaBlock(input)}
${comparisonBlock(input)}
${scenariosBlock(input)}
${failuresBlock(input)}
<h2>Every conversation</h2>
<p class="lede">${result.summary.conversations} conversations, the ones that did not pass first.</p>
${sorted.map((row) => conversationBlock(input, row, files.get(`${row.scenarioId}#${row.rep}`))).join('\n')}
</main>
</body>
</html>
`;
}
