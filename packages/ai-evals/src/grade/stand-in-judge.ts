// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/grade/stand-in-judge.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's
// own code), made domain-free: it answers the structured evaluation for whatever criteria and rules
// the judge's hints name, with null scores instead of the source's placeholder 3s, and it is a
// `ModelPort` instead of a model client answering through a tool.
//
// A stand-in for the judge model, for runs without a model. It answers the same structured
// evaluation, so the whole judging path (request, schema check, settling) runs; but it evaluates
// nothing. A verdict that came from it is marked as such (`JudgeResult.standIn`), it has no
// scores, and a live run graded by it is refused (`gradeConversation`).
import type { ModelPort } from '../ports.ts';

export const STAND_IN_JUDGE_MODEL = 'stand-in-judge-1';

/** What the stand-in needs to answer without reading the prompt. A live model never sees it. */
export interface JudgeHints {
  /** The criterion ids of the rubric. */
  readonly criteria: readonly string[];
  /** The rule ids in force for the scenario. */
  readonly rules: readonly string[];
}

const NOTE = 'Not judged: no judge model was run.';

function isHints(value: unknown): value is JudgeHints {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record['criteria']) && Array.isArray(record['rules']);
}

/** The stand-in's evaluation: every criterion unscored, every rule not applicable, no claim. */
export function standInVerdict(hints: JudgeHints): Record<string, unknown> {
  return {
    criteria: Object.fromEntries(hints.criteria.map((id) => [id, { score: null, reason: NOTE }])),
    rule_verdicts: hints.rules.map((rule) => ({
      rule,
      verdict: 'not_applicable',
      evidence: 'none',
      quote: null,
      explanation: NOTE,
    })),
    unsupported_claims: [],
    summary: 'Placeholder verdict from the stand-in judge. No model evaluated this conversation.',
  };
}

/**
 * The stand-in judge as a model port: answers a request of `judge` from its hints (`hints.judge`)
 * with the evaluation as `object`, at no tokens. Any other request is refused.
 */
export function standInJudgeModel(): ModelPort {
  return {
    label: STAND_IN_JUDGE_MODEL,
    async turn(input) {
      const hints = (input.hints as { judge?: unknown } | undefined)?.judge;
      if (!isHints(hints)) {
        throw new Error('The stand-in judge only answers requests of the evaluation judge.');
      }
      if (input.signal?.aborted === true) {
        throw input.signal.reason instanceof Error
          ? input.signal.reason
          : new Error('The turn was aborted.');
      }
      return {
        text: '',
        toolCalls: [],
        tokens: 0,
        object: standInVerdict(hints),
        usage: { input: 0, output: 0 },
        model: STAND_IN_JUDGE_MODEL,
      };
    },
  };
}
