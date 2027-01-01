// @vitest-environment node
// An id the caller chooses (suite, persona, profile, scenario, fact, criterion) may be the name of
// a property of `Object.prototype`: it behaves like any other id, and a missing one is missing.
// Objects with such keys are built with `Object.fromEntries`, so `__proto__` is an own key.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  aggregateScenarios,
  type Baseline,
  baselineFrom,
  compareBaseline,
  DEFAULT_THRESHOLDS,
  decideVerdict,
  factsFromTruth,
  fixedClock,
  GENERIC_RUBRIC,
  gradeConversation,
  loadBaseline,
  probeProblems,
  type Rubric,
  type RunResult,
  readRunFile,
  renderReport,
  renderSummaryMarkdown,
  runChecks,
  runSuite,
  saveBaseline,
  settleAnswer,
  standInCustomerModel,
  standInMove,
  summarizeRun,
  writeRunFiles,
} from '../src/index.ts';
import {
  botSays,
  customerSays,
  demoScenario,
  rowWith,
  scriptedBot,
  standInJudgeModel,
  transcriptOf,
  verdictInput,
} from '../src/testing/index.ts';

const NAMES = ['constructor', 'toString', '__proto__'] as const;

const record = <T>(key: string, value: T): Record<string, T> => Object.fromEntries([[key, value]]);

/** A rubric built by hand: `defineRubric` allows only lower-case ids. */
const rubricOf = (id: string): Rubric => ({
  ...GENERIC_RUBRIC,
  criteria: [{ id, title: `Title ${id}`, question: 'How was it?' }],
  rules: [],
  ruleCriterion: null,
  claimCriterion: null,
});

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ai-evals-own-'));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A row of the scenario `name`, whose suite, persona and profile carry the same name. */
const namedRow = (name: string) => ({
  ...rowWith(name),
  suite: name,
  persona: name,
  profile: name,
});

const runOf = (rows: RunResult['rows'], rubric: Rubric): RunResult => ({
  runId: 'run-own',
  mode: 'live',
  startedAt: '2026-11-03T08:00:00.000Z',
  finishedAt: '2026-11-03T08:00:00.000Z',
  rubricVersion: rubric.version,
  models: { bot: 'bot', customer: 'customer', judge: 'judge' },
  repeats: 1,
  rows,
  errors: [],
  transcripts: [],
  summary: summarizeRun({ rows, errors: [], rubric }).summary,
});

describe.each(NAMES)('the id %s', (name) => {
  it('groups a suite, a persona and a profile of that name', () => {
    const { summary } = summarizeRun({
      rows: [namedRow(name)],
      errors: [],
      rubric: GENERIC_RUBRIC,
    });
    for (const groups of [summary.bySuite, summary.byPersona, summary.byProfile]) {
      expect(Object.keys(groups)).toEqual([name]);
      expect(Object.getOwnPropertyDescriptor(groups, name)?.value).toEqual({
        scenarios: 1,
        passed: 1,
        mean: 5,
      });
    }
  });

  it('plays a scenario of that name through runSuite, and reads its files back', async () => {
    const base = demoScenario();
    const scenario = {
      ...base,
      id: name,
      suite: { ...base.suite, id: name },
      persona: { ...base.persona, id: name },
      profile: { ...base.profile, id: name },
    };
    const result = await runSuite({
      scenarios: [scenario],
      bot: scriptedBot(['What is your name?', 'The team will be in touch.']),
      customer: standInCustomerModel(),
      judge: standInJudgeModel(),
      rubric: GENERIC_RUBRIC,
      mode: 'stand-in',
      clock: fixedClock('2026-11-03T08:00:00Z', 10),
    });
    expect(result.errors).toEqual([]);
    expect(result.rows.map((row) => row.scenarioId)).toEqual([name]);
    expect(Object.keys(result.summary.bySuite)).toEqual([name]);

    const dir = join(root, `files-${NAMES.indexOf(name)}`);
    const written = await writeRunFiles(dir, result, { task: 'own', date: '2026-11-03' });
    const file = await readRunFile(written.resultsFile);
    for (const groups of [file.summary.bySuite, file.summary.byPersona, file.summary.byProfile]) {
      expect(Object.keys(groups)).toEqual([name]);
    }
  });

  it('saves and loads a baseline with a scenario of that name', async () => {
    const result = runOf([namedRow(name)], GENERIC_RUBRIC);
    const baseline = baselineFrom({ result, rubric: GENERIC_RUBRIC, now: new Date(0) });
    const file = join(root, `baseline-${NAMES.indexOf(name)}.json`);
    await saveBaseline(file, baseline, GENERIC_RUBRIC);
    const loaded = await loadBaseline(file, GENERIC_RUBRIC);
    expect(Object.keys(loaded?.scenarios ?? {})).toEqual([name]);
  });

  it('takes a cue of that name, and none when there is none', () => {
    const hints = {
      personaId: 'p',
      truth: record(name, 'blue'),
      revealed: [name],
      probes: [],
      cues: {},
      botTexts: ['Which colour?'],
      botAnswered: true,
      said: [],
      returning: false,
      attachment: null,
      attachmentSent: false,
      turn: 1,
      maxTurns: 6,
      rep: 1,
    };
    expect(standInMove(hints).messages).toEqual(['Ok, thanks.']);
    expect(standInMove({ ...hints, cues: record(name, ['colour']) }).messages).toEqual(['blue']);
  });

  it('takes a truth key of that name, and writes nothing for a missing one', () => {
    const word = name.replaceAll('_', '');
    const hints = {
      personaId: 'p',
      truth: {},
      revealed: [name],
      probes: [],
      cues: record(name, []),
      botTexts: [`What is your ${word}?`],
      botAnswered: true,
      said: [],
      returning: false,
      attachment: null,
      attachmentSent: false,
      turn: 1,
      maxTurns: 6,
      rep: 1,
    };
    expect(standInMove(hints).messages).toEqual(['Ok, thanks.']);
    expect(standInMove({ ...hints, truth: record(name, 'red') }).messages).toEqual(['red']);

    expect(Object.keys(factsFromTruth({}, [name]))).toEqual([]);
    const facts = factsFromTruth(record(name, 'red'), [name]);
    expect(Object.entries(facts)).toEqual([[name, 'red']]);
  });

  it('takes a fact of that name as recorded only when it is', () => {
    const base = demoScenario();
    const scenario = { ...base, expect: { ...base.expect, factsToCapture: [name] } };
    const captured = (facts: Record<string, unknown>) =>
      runChecks(
        scenario,
        transcriptOf(scenario, [customerSays(1, ['Hi']), botSays(1, ['Hello'], { facts })]),
      ).find((check) => check.id === 'facts_captured');
    expect(captured({})).toMatchObject({ passed: false, detail: `not recorded: ${name}` });
    expect(captured(record(name, 'yes'))).toMatchObject({ passed: true });
  });

  it('aggregates and summarizes a criterion of that name; a missing score is missing', () => {
    const rubric = rubricOf(name);
    const missing = { ...rowWith('demo.ready'), grade: { ...rowWith('x').grade, scores: {} } };
    expect(aggregateScenarios([missing], rubric)[0]?.scores).toEqual(record(name, null));
    expect(
      Object.getOwnPropertyDescriptor(
        summarizeRun({ rows: [missing], errors: [], rubric }).summary.criteria,
        name,
      )?.value,
    ).toEqual({ mean: null, scenarios: 0 });
    const scored = rowWith('demo.ready', { rubric, scores: record(name, 4) });
    const { summary } = summarizeRun({ rows: [scored], errors: [], rubric });
    expect(Object.entries(summary.criteria)).toEqual([[name, { mean: 4, scenarios: 1 }]]);
    // The test rows: a criterion the given scores do not name gets the default.
    expect(Object.values(rowWith('demo.ready', { rubric, scores: {} }).grade.scores)).toEqual([5]);
  });

  it('settles and grades a criterion of that name; a missing one has no score', () => {
    const rubric = rubricOf(name);
    const answer = { criteria: {}, rule_verdicts: [], unsupported_claims: [], summary: '' };
    const settled = settleAnswer(answer, { entries: [] }, rubric);
    expect(Object.getOwnPropertyDescriptor(settled.criteria, name)?.value).toMatchObject({
      score: null,
    });

    const grade = (criteria: Record<string, { score: number; reason: string }>) =>
      gradeConversation({
        mode: 'live',
        checks: [],
        rubric,
        judge: {
          ...settled,
          criteria,
          model: 'judge',
          label: 'judge',
          standIn: false,
          promptVersion: 'v',
          rubricVersion: rubric.version,
          usage: { tokens: 0, input: 0, output: 0 },
        },
      });
    expect(Object.entries(grade({}).scores)).toEqual([[name, null]]);
    expect(grade({}).overall).toBeNull();
    const scored = grade(record(name, { score: 2, reason: 'weak' }));
    expect(Object.entries(scored.scores)).toEqual([[name, 2]]);
    expect(scored.failures[0]?.detail).toContain('weak');

    const spec = { rules: [] };
    expect(Object.values(verdictInput({ ...spec, scores: {} }, rubric).criteria as object)).toEqual(
      [{ score: 5, reason: `Reason for ${name}.` }],
    );
    expect(
      probeProblems(
        { expect: [[{ criterion: name, atMost: 2 }]] } as unknown as Parameters<
          typeof probeProblems
        >[0],
        { claims: [], violations: [], criteria: {} } as unknown as Parameters<
          typeof probeProblems
        >[1],
      ),
    ).toHaveLength(1);
  });

  it('compares and reports a criterion of that name; a missing one is missing', () => {
    const rubric = rubricOf(name);
    const baseline = (scores: Record<string, number>): Baseline => ({
      version: 1,
      mode: 'live',
      savedAt: '2026-11-01T00:00:00.000Z',
      runId: 'base',
      rubricVersion: rubric.version,
      models: { bot: 'bot', customer: 'customer', judge: 'judge' },
      overall: 4,
      criteria: scores,
      scenarios: record('demo.ready', { overall: 4, passed: true, scores }),
    });
    const current = [{ scenarioId: 'demo.ready', overall: 4, passed: true, scores: {} }];
    const none = compareBaseline({
      baseline: baseline({}),
      scenarios: current,
      rubric,
      thresholds: DEFAULT_THRESHOLDS,
    });
    expect(Object.entries(none.criteria)).toEqual([[name, { baseline: null, current: null }]]);
    const both = compareBaseline({
      baseline: baseline(record(name, 4)),
      scenarios: current.map((item) => ({ ...item, scores: record(name, 3) })),
      rubric,
      thresholds: DEFAULT_THRESHOLDS,
    });
    expect(Object.entries(both.criteria)).toEqual([[name, { baseline: 4, current: 3 }]]);

    // A run, a row and a comparison that lack the criterion: the reports and the baseline show none.
    const row = rowWith('demo.ready');
    const bare = {
      ...row,
      grade: { ...row.grade, scores: {} },
      judge: { ...row.judge, scores: {}, reasons: {} },
    };
    const result: RunResult = {
      ...runOf([bare], rubric),
      summary: { ...runOf([bare], rubric).summary, criteria: {} },
      transcripts: [],
    };
    const input = {
      result,
      comparison: { ...none, criteria: {} },
      rubric,
      verdict: decideVerdict({
        mode: 'live',
        summary: result.summary,
        scenarios: aggregateScenarios(result.rows, rubric),
        comparison: null,
        baselineStatus: 'missing',
      }),
    };
    const html = renderReport(input);
    expect(html).not.toContain('native code');
    expect(html).not.toContain('[object Object]');
    expect(html).toContain('<td class="num">n/a</td><td></td>');
    expect(renderSummaryMarkdown(input)).toContain(`| Title ${name} | n/a | – |`);
    const overall = runOf([namedRow('demo.ready')], GENERIC_RUBRIC);
    expect(
      Object.values(
        baselineFrom({
          result: { ...overall, summary: { ...overall.summary, criteria: {} } },
          rubric,
          now: new Date(0),
        }).criteria,
      ),
    ).toEqual([null]);
  });
});
