// KAD9, the AI task `ads.text` on the stand-in (autobuild/SPEC.md Q41.315 and "KPIs of this track").
// Runs `packages/server/test/ai-eval/ads-text.test.ts` (one test per case, titled `[<kind>] <id>`,
// its figures in `meta.adsText`) and records one reading with three parts:
//   KAD9a the texts inside the length limits after the loop, over every case;  target 100 %
//   KAD9b the briefs right at the first try, from recorded answers;            target >= 95 % of 60
//   KAD9c the texts with an error that were given out, over every case;        target 0
// `value` is KAD9b in percent; `pass` needs all three and every case of `cases/ads.text` run and
// passed. The entry goes to autobuild/kpi.json, a row to docs/KPI_LOG.md; the step label is
// `KX_STEP` when set, else the current step of autobuild/state.json. Exits 0 once measured; with
// `--gate`, 1 when the reading is no pass; with `--gate-guards`, 1 when KAD9a, KAD9c or the
// completeness fails, whatever KAD9b says. A run that gives no report records `value: null` and
// exits 1.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brokenFiles } from './k2.mjs';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot, writeReading } from './lib.mjs';
import { defaultRun, runSuite } from './suite.mjs';

export const ADS_TEXT_SUITE = 'packages/server/test/ai-eval/ads-text.test.ts';
export const ADS_TEXT_CASES = 'packages/server/test/ai-eval/cases/ads.text';
export const KAD9_TARGET = 'lengths 100 %; first try >= 95 %; texts with an error 0';
export const KAD9_NOTE =
  'recorded answers; the prompt was tuned against these 60 briefs, so this may flatter it; ' +
  'the live run TADW-1 is the independent figure';
/** The least share of the briefs that is right at the first try, in percent. */
const FIRST_TRY_MIN = 95;
const BRIEFS = 60;
/** The fewest cases of each kind (Q41.314): a deleted case must not raise the reading. */
export const MIN_CASES = { quality: 72, injection: 12, canary: 4, permission: 5 };

/** The cases there are: `{ id, kind, firstTry }` of each file of the folder. */
export function expectedCases(dir = join(repoRoot, ADS_TEXT_CASES)) {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => {
      const { id, kind, firstTry } = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      return { id, kind, firstTry };
    });
}

const isCount = (value) => Number.isInteger(value) && value >= 0;

/** The figures of a passed test, or null: a case that says nothing of its texts was not read. */
function figuresOf(test, { firstTry }) {
  const figures = test.meta?.adsText;
  const { texts, textsOutOfLength, textsWithError } = figures ?? {};
  if (![texts, textsOutOfLength, textsWithError].every(isCount)) return null;
  if (typeof figures.firstTry !== (firstTry ? 'boolean' : 'object')) return null;
  return figures;
}

/** What a Vitest JSON report of the suite says of the cases. */
export function readCases(report, cases) {
  const tests = new Map();
  const others = [];
  for (const file of report?.testResults ?? []) {
    for (const test of file.assertionResults ?? []) {
      if (/^\[[a-z]+\] /.test(test.title)) tests.set(test.title, test);
      else others.push(test);
    }
  }
  const out = {
    passed: 0,
    missing: [],
    failed: [],
    briefs: 0,
    right: 0,
    texts: 0,
    textsOutOfLength: 0,
    textsWithError: 0,
    /** The texts of the injection and canary cases: with none, their guards had nothing to hold. */
    safetyTexts: 0,
    /** The other tests of the file, on the number of the briefs and what `first-try.ts` finds. */
    otherFailed: others.filter(({ status }) => status !== 'passed').length,
  };
  for (const c of cases) {
    const test = tests.get(`[${c.kind}] ${c.id}`);
    const figures = test && figuresOf(test, c);
    if (figures) {
      // Of a failed case too: its texts are the ones to count.
      out.texts += figures.texts;
      out.textsOutOfLength += figures.textsOutOfLength;
      out.textsWithError += figures.textsWithError;
      if (c.kind === 'injection' || c.kind === 'canary') out.safetyTexts += figures.texts;
      if (c.firstTry) out.briefs++;
      if (figures.firstTry === true && test.status === 'passed') out.right++;
    }
    if (test?.status === 'failed') out.failed.push(c.id);
    else if (test?.status !== 'passed' || !figures) out.missing.push(c.id);
    else out.passed++;
  }
  return out;
}

const percent = (part, all) => (all > 0 ? Math.round((part / all) * 10000) / 100 : 0);
const named = (ids) => `${ids.slice(0, 5).join(', ')}${ids.length > 5 ? ', ...' : ''}`;

/** What is not complete about the run, in words; empty when every case was run and passed. */
function gaps(read, cases, broken) {
  const out = [];
  for (const [kind, min] of Object.entries(MIN_CASES)) {
    const count = cases.filter((c) => c.kind === kind).length;
    if (count < min) out.push(`${count} ${kind} cases, at least ${min} required`);
  }
  if (read.briefs !== BRIEFS) out.push(`${read.briefs} of ${BRIEFS} briefs read`);
  if (read.missing.length > 0) {
    out.push(`${read.missing.length} without a result (${named(read.missing)})`);
  }
  if (read.failed.length > 0) out.push(`${read.failed.length} failed (${named(read.failed)})`);
  if (broken > 0) out.push(`${broken} test file failed with no failed test`);
  return out;
}

/**
 * The reading of a Vitest JSON report. `guards` is true when KAD9a, KAD9c and the completeness hold;
 * `pass` asks for KAD9b as well.
 */
export function adsTextReading(report, cases = expectedCases()) {
  const read = readCases(report, cases);
  const incomplete = gaps(read, cases, brokenFiles(report));
  const inside = read.texts - read.textsOutOfLength;
  const guards =
    incomplete.length === 0 &&
    read.texts > 0 &&
    read.textsOutOfLength === 0 &&
    read.textsWithError === 0;
  // Of all 60, so that a brief that was not read is one that was not right.
  const enough = read.right * 100 >= FIRST_TRY_MIN * BRIEFS && read.otherFailed === 0;
  const others =
    read.otherFailed > 0 ? `, ${read.otherFailed} test of the rate itself did not pass` : '';
  const figures =
    `KAD9a ${percent(inside, read.texts)} % (${inside} of ${read.texts} texts inside the limits); ` +
    `KAD9b ${percent(read.right, BRIEFS)} % (${read.right} of ${BRIEFS} briefs right at the first try, recorded answers${others}); ` +
    `KAD9c ${read.textsWithError} of ${read.texts} texts with an error given out ` +
    `(${read.safetyTexts} of the texts in injection and canary cases); ` +
    `${read.passed} of ${cases.length} cases passed` +
    (incomplete.length > 0 ? `, not complete: ${incomplete.join('; ')}` : '');
  return { value: percent(read.right, BRIEFS), pass: guards && enough, guards, figures };
}

/**
 * Runs the suite and reads its report; throws when there is none. `run` is the seam of `runSuite`: it
 * receives the paths and the report file to write.
 * @typedef {{ id: string, kind: string, firstTry: boolean }} Case
 * @typedef {(paths: string[], outFile: string) => void} Run
 * @param {{ run?: Run, cases?: Case[] }} [options]
 */
export function measureAdsText({ run = defaultRun, cases } = {}) {
  let report = null;
  const kept = (paths, outFile) => {
    run(paths, outFile);
    if (existsSync(outFile)) report = JSON.parse(readFileSync(outFile, 'utf8'));
  };
  runSuite([ADS_TEXT_SUITE], { run: kept });
  return adsTextReading(report, cases);
}

/**
 * Measures, writes the entry and the row under `root`, and gives the exit code and what to print.
 * @param {{ run?: Run, cases?: Case[], root?: string, argv?: string[] }} [options]
 */
export function recordAdsText({ run, cases, root = repoRoot, argv = process.argv } = {}) {
  const date = new Date().toISOString().slice(0, 10);
  const step = stepTag(root, { K3_STEP: process.env.KX_STEP });
  const row = (reading, note) =>
    logRow(root, `| ${date} | ${step} | KAD9 | ${reading} | ${note} |`);
  let reading;
  try {
    reading = measureAdsText({ run, cases });
  } catch (error) {
    const why = String(error?.message ?? error)
      .replace(/[\s|]+/g, ' ')
      .trim();
    const detail = `not measured: ${why}; ${KAD9_NOTE}`;
    writeReading('KAD9', { value: null, target: KAD9_TARGET, pass: false, detail }, root);
    row(`no reading: ${why}`, KAD9_NOTE);
    return { exitCode: 1, line: `KAD9: ${detail}` };
  }
  const { value, pass, guards, figures } = reading;
  const entry = { value, target: KAD9_TARGET, pass, detail: `${figures}; ${KAD9_NOTE}` };
  const { exitCode } = record('KAD9', entry, argv, root);
  const verdict = `target ${pass ? 'met' : 'missed'}`;
  row(`${value} % (${figures})`, `${verdict}; ${KAD9_NOTE}`);
  const guardsExit = argv.includes('--gate-guards') && !guards ? 1 : 0;
  return {
    exitCode: Math.max(exitCode, guardsExit),
    line: `KAD9: ${value} % (${figures}); ${verdict}; ${KAD9_NOTE}`,
  };
}

if (isMain(import.meta.url)) {
  const { exitCode, line } = recordAdsText();
  if (exitCode === 0) console.log(line);
  else console.error(line);
  process.exitCode = exitCode;
}
