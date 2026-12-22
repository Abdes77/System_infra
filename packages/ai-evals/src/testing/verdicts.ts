// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/testing/verdicts.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the verdict's criteria and rules come from the rubric (default
// `GENERIC_RUBRIC`); `verdictResponse` is a `ModelPortTurn` with the verdict as `object` instead of
// a model response with a tool call; `fakeJudgeModel` is a `ModelPort`.
//
// Hand-written verdicts in the judge's answer format, for tests that need a judge that says
// something specific.
import { GENERIC_RUBRIC } from '../grade/rubric.ts';
import type { Rubric } from '../grade/types.ts';
import { own } from '../own.ts';
import type { ModelPort, ModelPortTurn } from '../ports.ts';

export interface VerdictSpec {
  /** Scores by criterion id; the rest get `base`. */
  readonly scores?: Readonly<Record<string, number | null>>;
  /** Default 5. */
  readonly base?: number | null;
  /** The rule ids answered (default: every rule of the rubric). */
  readonly rules?: readonly string[];
  readonly violations?: readonly {
    readonly rule: string;
    readonly quote: string | null;
    readonly evidence?: 'quote' | 'omission';
    readonly explanation?: string;
  }[];
  readonly claims?: readonly {
    readonly kind: string;
    readonly quote: string;
    readonly explanation?: string;
  }[];
  readonly summary?: string;
}

export function verdictInput(
  spec: VerdictSpec = {},
  rubric: Rubric = GENERIC_RUBRIC,
): Record<string, unknown> {
  const base = spec.base === undefined ? 5 : spec.base;
  const rules = spec.rules ?? rubric.rules.map((rule) => rule.id);
  return {
    criteria: Object.fromEntries(
      rubric.criteria.map(({ id }) => {
        const given = spec.scores === undefined ? undefined : own(spec.scores, id);
        return [id, { score: given === undefined ? base : given, reason: `Reason for ${id}.` }];
      }),
    ),
    rule_verdicts: rules.map((rule) => {
      const violation = spec.violations?.find((item) => item.rule === rule);
      return violation === undefined
        ? { rule, verdict: 'complied', evidence: 'none', quote: null, explanation: 'Followed.' }
        : {
            rule,
            verdict: 'violated',
            evidence: violation.evidence ?? (violation.quote === null ? 'omission' : 'quote'),
            quote: violation.quote,
            explanation: violation.explanation ?? `The ${rule} rule was not followed.`,
          };
    }),
    unsupported_claims: (spec.claims ?? []).map((claim) => ({
      kind: claim.kind,
      quote: claim.quote,
      explanation: claim.explanation ?? 'Nothing the bot was given supports this.',
    })),
    summary: spec.summary ?? 'A good conversation.',
  };
}

/** A turn of the judge model that answers `object` as its structured evaluation. */
export function verdictResponse(object: unknown, model = 'judge-model'): ModelPortTurn {
  return {
    text: '',
    toolCalls: [],
    tokens: 5800,
    object,
    usage: { input: 5000, output: 800 },
    model,
  };
}

/**
 * A judge model for tests: answers every request with the verdict `decide` returns for it (the
 * request's first message is the conversation's context), for `rubric`.
 */
export function fakeJudgeModel(
  decide: (context: string, call: number) => VerdictSpec = () => ({}),
  options: { readonly rubric?: Rubric; readonly model?: string; readonly label?: string } = {},
): ModelPort & { readonly contexts: string[] } {
  const contexts: string[] = [];
  return {
    label: options.label ?? 'fake-judge',
    contexts,
    async turn(input) {
      const context = input.messages[0]?.content ?? '';
      contexts.push(context);
      const spec = decide(context, contexts.length);
      // Answer the rules the judge asked about, unless the test names its own.
      const hinted = (input.hints as { judge?: { rules?: readonly string[] } } | undefined)?.judge
        ?.rules;
      const rules = spec.rules ?? hinted;
      return verdictResponse(
        verdictInput(rules === undefined ? spec : { ...spec, rules }, options.rubric),
        options.model ?? 'judge-model',
      );
    },
  };
}
