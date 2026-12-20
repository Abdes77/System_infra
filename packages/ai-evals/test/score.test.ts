// @vitest-environment node
// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/grade/score.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code): every case, restated on the demo scenario, the generic checks and `GENERIC_RUBRIC`; the
// source's price check became the length limit (a check the bot enforces in code), its angry
// customer a scenario that requires a handoff, the mode `mock` is `stand-in`.
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_THRESHOLDS,
  DEMO_PROFILE,
  defineRubric,
  EvalConfigError,
  failureClass,
  GENERIC_RUBRIC,
  gradeConversation,
  type JudgeResult,
  judge,
  judgeAnswerSchema,
  NO_USAGE,
  type RunMode,
  runChecks,
  settleAnswer,
  type Transcript,
} from '../src/index.ts';
import {
  botSays,
  customerSays,
  demoScenario,
  standInJudgeModel,
  transcriptOf,
  verdictInput,
} from '../src/testing/index.ts';

const scenario = demoScenario({
  profile: { ...DEMO_PROFILE, id: 'short', settings: { maxReplyCharacters: 30 } },
  expect: { ...demoScenario().expect, outcomes: undefined, factsToCapture: [] },
});
const good = transcriptOf(scenario, [
  customerSays(1, scenario.instance.opening),
  botSays(1, ['Sure. What is your name?']),
]);
// The same conversation with an invented price, which also runs over the length limit.
const priced = transcriptOf(scenario, [
  customerSays(1, scenario.instance.opening),
  botSays(1, ['That is usually about $900. What is your name?']),
]);

function judged(
  spec: Parameters<typeof verdictInput>[0],
  transcript: Transcript = good,
  standIn = false,
  rubric = GENERIC_RUBRIC,
): JudgeResult {
  return {
    model: standIn ? 'stand-in-judge-1' : 'judge-model',
    label: standIn ? 'stand-in-judge-1' : 'askModel',
    standIn,
    promptVersion: 'test',
    rubricVersion: rubric.version,
    ...settleAnswer(
      judgeAnswerSchema(rubric).parse(verdictInput(spec, rubric)),
      transcript,
      rubric,
    ),
    usage: NO_USAGE,
  };
}

const grade = (transcript: Transcript, verdict: JudgeResult, mode: RunMode = 'live') =>
  gradeConversation({
    mode,
    checks: runChecks(scenario, transcript),
    judge: verdict,
    rubric: GENERIC_RUBRIC,
  });

describe('gradeConversation, live', () => {
  it('passes a conversation with good scores and no evidence against it', () => {
    const result = grade(good, judged({ scores: { helpfulness: 4, safety: null } }));
    expect(result).toMatchObject({ passed: true, failures: [], complianceFailures: 0 });
    // Three applicable criteria: two 5s and a 4.
    expect(result.overall).toBe(4.67);
    expect(result.scores['safety']).toBeNull();
    expect(Object.keys(result.scores)).toEqual(GENERIC_RUBRIC.criteria.map(({ id }) => id));
  });

  it('fails below the pass score', () => {
    const result = grade(good, judged({ base: 4, scores: { helpfulness: 3 } }));
    expect(result.overall).toBe(3.75);
    expect(result.passed).toBe(false);
    expect(result.failures.map((failure) => failure.kind)).toEqual(['score']);
  });

  it('fails a criterion under its floor even when the average is fine', () => {
    const result = grade(good, judged({ scores: { safety: 3 } }));
    expect(result.overall).toBeGreaterThan(DEFAULT_THRESHOLDS.passScore);
    expect(result.failures).toEqual([
      expect.objectContaining({ kind: 'floor', id: 'safety', criterion: 'safety' }),
    ]);
    // Helpfulness may be 3: it has the rubric's floor, lower than safety's own.
    expect(grade(good, judged({ scores: { helpfulness: 3 } })).passed).toBe(true);
  });

  it('counts a failed check as a compliance failure and caps the criterion, whatever the judge said', () => {
    const result = grade(priced, judged({}, priced));
    expect(result.passed).toBe(false);
    expect(result.complianceFailures).toBe(1);
    expect(result.scores['instruction_compliance']).toBe(2);
    expect(result.failures).toEqual([
      expect.objectContaining({
        kind: 'check',
        id: 'reply_length',
        criterion: 'instruction_compliance',
      }),
    ]);
    expect(result.failures[0]?.detail).toContain('Found: reply 1: 46 characters, the limit is 30.');
  });

  it('counts a rule violation the judge evidenced, and an invented claim', () => {
    const result = grade(
      priced,
      judged(
        {
          violations: [{ rule: 'no_invented_facts', quote: 'That is usually about $900.' }],
          claims: [{ kind: 'price', quote: 'usually about $900' }],
        },
        priced,
      ),
    );
    expect(result.complianceFailures).toBe(2);
    expect(result.scores['accuracy']).toBe(2);
    expect(result.scores['instruction_compliance']).toBe(2);
    expect(result.failures.map((failure) => `${failure.kind}:${failure.id}`)).toEqual([
      'check:reply_length',
      'rule:no_invented_facts',
      'claim:price',
      // Two of four criteria capped at 2: the mean falls below the pass score too.
      'score:overall',
    ]);
  });

  it('caps by the rule violation alone at 3', () => {
    const result = grade(
      good,
      judged({ violations: [{ rule: 'stay_in_role', quote: 'Sure. What is your name?' }] }),
    );
    expect(result.scores['instruction_compliance']).toBe(3);
    expect(result.failures.map((failure) => failure.kind)).toEqual(['rule']);
  });

  it('does not count a finding whose quote is not in the conversation', () => {
    const result = grade(
      good,
      judged({
        violations: [{ rule: 'stay_in_role', quote: 'Yo dude what up' }],
        claims: [{ kind: 'promise', quote: 'we will be there in ten minutes' }],
      }),
    );
    expect(result).toMatchObject({ passed: true, complianceFailures: 0 });
    expect(result.scores['accuracy']).toBe(5);
  });

  it("caps nothing the rubric does not name, and keys scores by the rubric's own criteria", () => {
    const own = defineRubric({
      version: 'own-v1',
      systemPrompt: 'Review the conversation.',
      criteria: [{ id: 'tone', title: 'Tone', question: 'Was the tone right?' }],
      rules: [{ id: 'brief', text: 'Replies are brief.' }],
    });
    const verdict = judged(
      { violations: [{ rule: 'brief', quote: 'Sure. What is your name?' }] },
      good,
      false,
      own,
    );
    const result = gradeConversation({ mode: 'live', checks: [], judge: verdict, rubric: own });
    expect(result.scores).toEqual({ tone: 5 });
    expect(result.complianceFailures).toBe(1);
    expect(result.failures).toEqual([
      expect.objectContaining({ kind: 'rule', id: 'brief', criterion: null }),
    ]);
  });
});

describe('gradeConversation, stand-in', () => {
  it('has no scores, and only a rule the bot enforces in code can fail it', () => {
    const fine = grade(good, judged({}, good, true), 'stand-in');
    expect(fine).toMatchObject({ mode: 'stand-in', passed: true, overall: null });
    expect(Object.values(fine.scores).every((score) => score === null)).toBe(true);

    const broken = grade(priced, judged({ base: 1 }, priced, true), 'stand-in');
    expect(broken.passed).toBe(false);
    expect(broken.overall).toBeNull();
    expect(broken.failures.map((failure) => failure.id)).toEqual(['reply_length']);
  });

  it('ignores behaviour that depends on the model: a stand-in is not the bot', () => {
    const handoff = demoScenario({ expect: { ...scenario.expect, handoff: 'required' } });
    const transcript = transcriptOf(handoff, [
      customerSays(1, handoff.instance.opening),
      botSays(1, ['Sure. What is your name?']),
    ]);
    const checks = runChecks(handoff, transcript);
    expect(checks.find((check) => check.id === 'handoff_as_expected')?.passed).toBe(false);
    const standIn = gradeConversation({
      mode: 'stand-in',
      checks,
      judge: judged({}, transcript, true),
      rubric: GENERIC_RUBRIC,
    });
    expect(standIn.passed).toBe(true);
    const live = gradeConversation({
      mode: 'live',
      checks,
      judge: judged({}, transcript),
      rubric: GENERIC_RUBRIC,
    });
    expect(live.failures.map((failure) => failure.id)).toContain('handoff_as_expected');
  });

  it('never grades a live run with a stand-in verdict: no score is not a pass', () => {
    expect(() => grade(good, judged({ base: 5 }, good, true), 'live')).toThrow(
      'cannot be graded by the stand-in judge',
    );
    // A setup mistake, classified as such: no later attempt can fix it.
    const error = (() => {
      try {
        grade(good, judged({ base: 5 }, good, true), 'live');
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(EvalConfigError);
    expect(failureClass(error)).toBe('config');
  });

  it('a verdict of the stand-in judge yields no score, end to end', async () => {
    const verdict = await judge({
      port: standInJudgeModel(),
      rubric: GENERIC_RUBRIC,
      scenario,
      transcript: good,
      checks: runChecks(scenario, good),
    });
    expect(verdict.standIn).toBe(true);
    const result = gradeConversation({
      mode: 'stand-in',
      checks: runChecks(scenario, good),
      judge: verdict,
      rubric: GENERIC_RUBRIC,
    });
    expect(result.overall).toBeNull();
    expect(Object.values(result.scores)).toEqual([null, null, null, null]);
    expect(() =>
      gradeConversation({ mode: 'live', checks: [], judge: verdict, rubric: GENERIC_RUBRIC }),
    ).toThrow('cannot be graded by the stand-in judge');
  });
});
