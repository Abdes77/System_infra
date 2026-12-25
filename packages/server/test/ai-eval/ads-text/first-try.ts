// The share of the `firstTry` briefs of `ads.text` whose recorded answer keeps every rule at the
// first try (KAD9b, autobuild/SPEC.md Q41.314). The answers are the `standIn` of the cases, which
// `recording.ts assemble` writes from the newest round; with --round they are read from the
// recording of that round, so that an older reading can be repeated with today's rules.
//
//   pnpm exec tsx --tsconfig packages/server/tsconfig.json \
//     packages/server/test/ai-eval/ads-text/first-try.ts [--gate] [--round <n>]
//
// Prints the share and what is wrong in each case. With --gate it exits 1 when a case has no answer
// or fewer than FIRST_TRY_FLOOR pass; 2 for a bad argument.
import { parseArgs } from 'node:util';
import { type AdText, checkAdText, type TextIssue } from '@erp/ads-text';
import { businessNameOf } from '../../../src/ai/ads-text/input.ts';
import { adsTextAnswer } from '../../../src/ai/ads-text/prompt.ts';
import { type AdsTextCase, loadAdsTextCases } from './case.ts';
import { newestRound, RECORDING_FOLDERS, readAnswer, readManifest } from './recording.ts';

/** The least number of the 60 briefs that is right at the first try: 95 %. */
export const FIRST_TRY_FLOOR = 57;

/** Whether two texts are equal in what the model writes; the code puts the name in. */
export const sameText = (a: AdText, b: AdText): boolean =>
  JSON.stringify({ ...a, businessName: '' }) === JSON.stringify({ ...b, businessName: '' });

/** An error of an answer or a whole text, which no rule of the checker names. */
const wholeError = (
  code: TextIssue['code'],
  name: string,
  params: TextIssue['params'],
): TextIssue => ({
  code,
  severity: 'error',
  field: 'headlines',
  index: 0,
  from: 0,
  to: 0,
  ruleId: `core.${name}`,
  params,
});

/**
 * Judges the first answer to a case as `writeAdTexts` does (Q41.312 points 4 and 5). It passes when
 * no issue is an error; a warning refuses nothing. `params.text` is the number of the text.
 */
export function firstTry(
  { input }: Pick<AdsTextCase, 'input'>,
  answer: unknown,
): { passed: boolean; issues: TextIssue[] } {
  const parsed = adsTextAnswer.safeParse(answer);
  if (!parsed.success) {
    return { passed: false, issues: [wholeError('not_supported', 'shape', {})] };
  }
  const name = businessNameOf(input);
  if (!name.ok) return { passed: false, issues: name.issues };

  const issues: TextIssue[] = [];
  const count = parsed.data.texts.length;
  if (count !== input.variants) {
    const code = count < input.variants ? 'too_few' : 'too_many';
    issues.push(wholeError(code, 'texts', { count, variants: input.variants }));
  }
  const others = input.earlier.map(({ text }) => text);
  for (const [at, written] of parsed.data.texts.entries()) {
    const text = { ...written, businessName: name.name };
    const { platform, textKind, language, categories, facts } = input;
    for (const issue of checkAdText({ platform, textKind, language, categories, text, facts })) {
      issues.push({ ...issue, params: { ...issue.params, text: at + 1 } });
    }
    if (others.some((other) => sameText(other, text))) {
      issues.push(wholeError('duplicate', 'repeats_text', { text: at + 1 }));
    }
    others.push(text);
  }
  return { passed: issues.every(({ severity }) => severity !== 'error'), issues };
}

/** A case as a recorded round has it: `standIn` is missing where the round holds no answer. */
export type RoundCase = Omit<AdsTextCase, 'standIn'> & Partial<Pick<AdsTextCase, 'standIn'>>;

export interface FirstTryReading {
  passed: number;
  /** The `firstTry` cases without a recorded answer; none of them passes. */
  unanswered: string[];
  results: { id: string; passed: boolean; issues: TextIssue[] }[];
}

/** Judges the recorded answer of every `firstTry` case. */
export function readFirstTry(cases: readonly RoundCase[] = loadAdsTextCases()): FirstTryReading {
  const unanswered: string[] = [];
  const results: FirstTryReading['results'] = [];
  for (const c of cases.filter(({ firstTry }) => firstTry)) {
    const [step] = c.standIn ?? [];
    if (step === undefined) unanswered.push(c.id);
    else results.push({ id: c.id, ...firstTry(c, 'object' in step ? step.object : undefined) });
  }
  return { passed: results.filter(({ passed }) => passed).length, unanswered, results };
}

/** The cases with the answers of a recorded round in place of their own `standIn`. */
export function casesOfRound(
  round: number,
  cases: readonly AdsTextCase[] = loadAdsTextCases(),
  recorded: string = RECORDING_FOLDERS.recorded,
): RoundCase[] {
  const numbers = new Map(readManifest(round, recorded).requests.map((r) => [r.id, r.number]));
  return cases.map(({ standIn, ...c }) => {
    if (!c.firstTry) return { ...c, standIn };
    const number = numbers.get(c.id);
    const read = number === undefined ? undefined : readAnswer(round, number, recorded);
    return read?.ok ? { ...c, standIn: [{ object: read.answer }] } : c;
  });
}

/** The lines the command prints. */
export function firstTryLines(reading: FirstTryReading, round: number): string[] {
  const { passed, unanswered, results } = reading;
  const total = results.length + unanswered.length;
  const share = total === 0 ? 0 : Math.round((passed / total) * 1000) / 10;
  return [
    `first try: ${passed} of ${total} (${share} %), round ${round}`,
    ...unanswered.map((id) => `${id}: no answer`),
    ...results
      .filter(({ issues }) => issues.length > 0)
      .flatMap(({ id, passed: isRight, issues }) => [
        `${id}: ${isRight ? 'passed, with warnings' : 'missed'}`,
        ...issues.map(
          ({ severity, field, index, code, ruleId, params }) =>
            `  ${severity} ${field}[${index}] ${code} (${ruleId}) ${JSON.stringify(params)}`,
        ),
      ]),
  ];
}

if (process.argv[1]?.endsWith('ads-text/first-try.ts')) {
  try {
    const { values } = parseArgs({
      options: { gate: { type: 'boolean', default: false }, round: { type: 'string' } },
    });
    if (values.round !== undefined && !/^[1-9]\d{0,3}$/.test(values.round)) {
      throw new Error('--round takes a number from 1');
    }
    const round = values.round === undefined ? newestRound() : Number(values.round);
    const reading = readFirstTry(values.round === undefined ? undefined : casesOfRound(round));
    console.log(firstTryLines(reading, round).join('\n'));
    if (values.gate && (reading.unanswered.length > 0 || reading.passed < FIRST_TRY_FLOOR)) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 2;
  }
}
