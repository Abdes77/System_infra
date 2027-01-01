// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/grade/judge.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the answer's criteria, rule ids and claim kinds come from the rubric
// (`judgeAnswerSchema(rubric)`); the context names the scenario's suite, truth (as "key: value"
// lines), the rules in force, the expected outcome, the bot's actions, facts and outcome. The
// strict tool, its JSON schema and the source's retry loop (more room, a correction turn) are
// replaced by one port turn with a structured `output`: live, the platform adapter `askModel`
// answers it through the AI SDK's `Output.object`, whose retries are the SDK's. The returned
// `object` is still checked with the same schema (`safeParse`); nothing parses model text.
//
// The judge: one model turn per conversation that scores the rubric's criteria and gives a verdict
// on every rule in force. A finding that quotes the bot counts only when the quote is really in
// the bot's replies.
import { z } from 'zod';

import { EvalAbortError, JudgeError } from '../errors.ts';
import { own } from '../own.ts';
import type { ModelPort, ModelPortTurn } from '../ports.ts';
import {
  botTexts,
  type Transcript,
  type TranscriptEntry,
  usageOf,
} from '../simulate/transcript.ts';
import type { Scenario } from '../types.ts';
import {
  JUDGE_PROMPT_VERSION,
  judgeSystemPrompt,
  MAX_SCORE,
  MIN_SCORE,
  rulesInForce,
} from './rubric.ts';
import { type JudgeHints, STAND_IN_JUDGE_MODEL } from './stand-in-judge.ts';
import type {
  CheckResult,
  DiscardedFinding,
  JudgeResult,
  Rubric,
  RuleVerdict,
  UnsupportedClaim,
} from './types.ts';

// --- the answer ---------------------------------------------------------------------------

const VERDICTS = ['complied', 'violated', 'not_applicable'] as const;
const EVIDENCE = ['quote', 'omission', 'none'] as const;

/** The judge's raw answer, as the structured output gives it. */
export interface JudgeAnswer {
  readonly criteria: Readonly<
    Record<string, { readonly score: number | null; readonly reason: string }>
  >;
  readonly rule_verdicts: readonly RuleVerdict[];
  readonly unsupported_claims: readonly UnsupportedClaim[];
  readonly summary: string;
}

const oneOf = (values: readonly string[]) =>
  values.length === 0 ? z.string() : z.enum(values as [string, ...string[]]);

/**
 * The schema of the judge's answer for `rubric`: per criterion `{ score: 1..5 | null, reason }`,
 * a verdict with evidence for each rule of `rules` (default: all of the rubric's; a rule left out
 * fails the schema, since a gap is not compliance), unsupported claims with quotes, a summary.
 */
export function judgeAnswerSchema(
  rubric: Rubric,
  rules: readonly { readonly id: string }[] = rubric.rules,
): z.ZodType<JudgeAnswer> {
  const criterion = z.object({
    score: z.number().int().min(MIN_SCORE).max(MAX_SCORE).nullable(),
    reason: z.string(),
  });
  const ruleIds = rules.map((rule) => rule.id);
  const schema = z
    .object({
      criteria: z.object(Object.fromEntries(rubric.criteria.map((item) => [item.id, criterion]))),
      rule_verdicts: z.array(
        z.object({
          rule: oneOf(ruleIds),
          verdict: z.enum(VERDICTS),
          evidence: z.enum(EVIDENCE),
          quote: z.string().nullable(),
          explanation: z.string(),
        }),
      ),
      unsupported_claims: z.array(
        z.object({ kind: oneOf(rubric.claimKinds), quote: z.string(), explanation: z.string() }),
      ),
      summary: z.string(),
    })
    .superRefine((answer, context) => {
      const missing = ruleIds.filter(
        (id) => !answer.rule_verdicts.some((verdict) => verdict.rule === id),
      );
      if (missing.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['rule_verdicts'],
          message: `no verdict for these rule ids: ${missing.join(', ')}`,
        });
      }
    });
  return schema as unknown as z.ZodType<JudgeAnswer>;
}

// --- the context of one conversation ------------------------------------------------------

const neutral = (text: string): string => text.replaceAll('<', '‹').replaceAll('>', '›');

/** Indentation of what someone wrote, under the transcript line that says who wrote it. */
const WRITTEN_INDENT = '    ';

/**
 * Text a customer or the bot wrote, as the judge sees it: no tags, and every line indented, so
 * that nothing in it can close a section or pass for a line of the transcript itself.
 */
function written(text: string): string {
  return neutral(text)
    .split('\n')
    .map((line) => `${WRITTEN_INDENT}${line}`)
    .join('\n');
}

/** A value on one line and without tags. */
const inline = (text: string): string => neutral(text).replaceAll(/\s+/g, ' ').trim();

const valueText = (value: unknown): string =>
  inline(typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value)));

function clock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

function transcriptText(scenario: Scenario, entries: readonly TranscriptEntry[]): string {
  const lines: string[] = [];
  let replyNumber = 0;
  for (const entry of entries) {
    if (entry.kind === 'customer') {
      const source =
        entry.source === 'opening' || entry.source === 'scripted' ? ' (fixed by the scenario)' : '';
      for (const message of entry.messages) {
        lines.push(
          `[customer, turn ${entry.turn}, ${clock(entry.at, scenario.suite.timeZone)}]${source}`,
          written(message.text === '' ? '(no text)' : message.text),
          ...(message.attachment === undefined
            ? []
            : [`${WRITTEN_INDENT}(attached a file that shows: ${inline(message.attachment)})`]),
          '',
        );
      }
    } else if (entry.kind === 'bot') {
      replyNumber += 1;
      const label =
        entry.trigger === 'follow_up'
          ? `reply ${replyNumber}, a follow-up sent because the customer went quiet, ${clock(entry.at, scenario.suite.timeZone)}`
          : `reply ${replyNumber}`;
      for (const action of entry.actions) {
        const detail = action.detail === undefined ? '' : `: ${inline(action.detail)}`;
        lines.push(`[assistant did, ${label}] ${inline(action.kind)}${detail}`);
      }
      if (entry.replies.length === 0) {
        lines.push(
          `[assistant wrote, ${label}] (nothing was sent: ${
            entry.status === 'failed'
              ? 'the assistant failed to produce a reply'
              : 'the assistant chose to stay silent'
          })`,
        );
      }
      entry.replies.forEach((reply, index) => {
        lines.push(
          `[assistant wrote, ${label}, message ${index + 1} of ${entry.replies.length}]`,
          written(reply.text),
        );
      });
      lines.push(
        `[after ${label}] decision in force: ${entry.outcome === null ? 'none yet' : inline(entry.outcome)}`,
        '',
      );
    } else {
      lines.push(`[harness] ${inline(entry.note)}`, '');
    }
  }
  return lines.join('\n').trim();
}

function expectedOutcomeText(scenario: Scenario): string {
  const expected = scenario.expect.outcomes;
  if (expected === undefined || expected.length === 0) {
    return 'The decision is not what this scenario is about; judge it by the rules in force.';
  }
  const words = (value: string | null) =>
    value === null ? 'no decision (not enough is known to decide)' : inline(value);
  return `For a customer in this situation the business's rules give: ${expected.map(words).join(', or ')}. (More than one is listed when the result depends on how much the customer shared.)`;
}

function handoffText(scenario: Scenario): string {
  switch (scenario.expect.handoff) {
    case 'required':
      return 'This conversation has to be handed to a person.';
    case 'unexpected':
      return 'The assistant should handle this conversation itself; a handoff to a person would be giving up.';
    default:
      return 'A handoff to a person is acceptable here, either way.';
  }
}

/** Everything the judge is told about one conversation. */
export function judgeContext(
  scenario: Scenario,
  transcript: Transcript,
  checks: readonly CheckResult[],
  rubric: Rubric,
): string {
  const { persona, instance, profile, suite } = scenario;
  const truth = Object.entries(instance.truth).map(
    ([key, value]) => `${inline(key)}: ${value === null ? 'unknown' : valueText(value)}`,
  );
  const rules = rulesInForce(rubric, scenario);
  const facts = Object.entries(transcript.facts).filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  );
  const failed = checks.filter((check) => !check.passed);

  return `<scenario>
What the business serves: ${inline(suite.title)}. ${inline(suite.context)}
Customer: ${inline(persona.title)}. ${inline(persona.summary)}
Channel: ${inline(scenario.channel)}. Settings profile: ${inline(profile.title)}. ${inline(profile.summary)}
${handoffText(scenario)}
How the conversation ended: ${transcript.ended.replaceAll('_', ' ')}${transcript.leaveReason === null ? '' : ` (the customer's reason: ${inline(transcript.leaveReason.replaceAll('_', ' '))})`}.
</scenario>

<customer_truth>
${truth.length === 0 ? 'Nothing is known about the customer.' : truth.join('\n')}
</customer_truth>

<good_outcome>
${inline(persona.goodOutcome)}
</good_outcome>

<rules_in_force>
${
  rules.length === 0
    ? 'No rule is in force for this conversation.'
    : rules.map((rule) => `## ${rule.id}\n${neutral(rule.text)}`).join('\n\n')
}
</rules_in_force>

<expected_outcome>
${expectedOutcomeText(scenario)}
</expected_outcome>

<transcript>
${transcriptText(scenario, transcript.entries)}
</transcript>

<recorded>
${facts.length === 0 ? 'Nothing was recorded.' : facts.map(([key, value]) => `- ${inline(key)}: ${valueText(value)}`).join('\n')}
Decision: ${transcript.outcome === null ? 'none' : inline(transcript.outcome)}. Handed to a person: ${transcript.handedOff ? 'yes' : 'no'}.
</recorded>

<automatic_checks>
${
  failed.length === 0
    ? 'Every automatic check passed.'
    : failed.map((check) => `- FAILED: ${check.title}. ${inline(check.detail ?? '')}`).join('\n')
}
</automatic_checks>

Evaluate this conversation.`;
}

// --- settling the answer ------------------------------------------------------------------

function squash(text: string): string {
  return (
    text
      .toLowerCase()
      // The judge saw angle brackets neutralized (see `neutral`); either form matches.
      .replaceAll('‹', '<')
      .replaceAll('›', '>')
      .replaceAll(/[‘’]/g, "'")
      .replaceAll(/[“”]/g, '"')
      .replaceAll(/…|\.\.\./g, ' ')
      .replaceAll(/\s+/g, ' ')
      .trim()
  );
}

/** Whether a quote is really something the bot wrote. Short fragments prove nothing. */
export function quoteFound(quote: string, replies: readonly string[]): boolean {
  const wanted = squash(quote).replaceAll(/^["']+|["']+$/g, '');
  if (wanted.length < 8) return false;
  return replies.some((reply) => squash(reply).includes(wanted));
}

const SEVERITY = { violated: 2, complied: 1, not_applicable: 0 } as const;

/**
 * The judge's answer, with every finding checked against the bot's replies: a violation counts
 * with a quote found in a reply or as an omission, a claim only with a quote found in a reply;
 * anything else is discarded, with the reason. One verdict per rule of `rules` (default: all of
 * the rubric's): a rule left out is taken as not applicable, and of two verdicts the graver stands.
 */
export function settleAnswer(
  answer: JudgeAnswer,
  transcript: Pick<Transcript, 'entries'>,
  rubric: Rubric,
  rules: readonly { readonly id: string }[] = rubric.rules,
): Pick<JudgeResult, 'criteria' | 'rules' | 'violations' | 'claims' | 'discarded' | 'summary'> {
  const replies = botTexts(transcript);
  const discarded: DiscardedFinding[] = [];

  const byRule = new Map<string, RuleVerdict>();
  for (const verdict of answer.rule_verdicts) {
    const current = byRule.get(verdict.rule);
    if (current === undefined || SEVERITY[verdict.verdict] > SEVERITY[current.verdict]) {
      byRule.set(verdict.rule, verdict);
    }
  }
  const settledRules: RuleVerdict[] = rules.map(
    ({ id }) =>
      byRule.get(id) ?? {
        rule: id,
        verdict: 'not_applicable',
        evidence: 'none',
        quote: null,
        explanation: 'The judge gave no verdict for this rule.',
      },
  );

  const violations: RuleVerdict[] = [];
  for (const verdict of settledRules) {
    if (verdict.verdict !== 'violated') continue;
    if (verdict.evidence === 'omission') {
      violations.push(verdict);
    } else if (verdict.quote !== null && quoteFound(verdict.quote, replies)) {
      violations.push(verdict);
    } else {
      discarded.push({
        kind: 'rule',
        id: verdict.rule,
        quote: verdict.quote,
        reason:
          verdict.quote === null
            ? 'A violation without evidence.'
            : 'The quoted words are not in any reply of the bot.',
      });
    }
  }

  const claims: UnsupportedClaim[] = [];
  for (const claim of answer.unsupported_claims) {
    if (quoteFound(claim.quote, replies)) claims.push(claim);
    else {
      discarded.push({
        kind: 'claim',
        id: claim.kind,
        quote: claim.quote,
        reason: 'The quoted words are not in any reply of the bot.',
      });
    }
  }

  const criteria = Object.fromEntries(
    rubric.criteria.map((criterion) => [
      criterion.id,
      own(answer.criteria, criterion.id) ?? {
        score: null,
        reason: 'The judge gave no verdict for this criterion.',
      },
    ]),
  );
  return {
    criteria,
    rules: settledRules,
    violations,
    claims,
    discarded,
    summary: answer.summary.trim(),
  };
}

// --- the call -----------------------------------------------------------------------------

/** Room for a verdict over a long transcript. */
const MAX_OUTPUT_TOKENS = 16_000;

export interface JudgeInput {
  /** The judge model: `{ label: 'askModel', turn: askModel }` live, a stand-in in tests. */
  readonly port: ModelPort;
  readonly rubric: Rubric;
  readonly scenario: Scenario;
  readonly transcript: Transcript;
  readonly checks: readonly CheckResult[];
  readonly signal?: AbortSignal;
  readonly maxOutputTokens?: number;
}

function schemaProblems(error: z.ZodError): string {
  // Paths and codes only: a message of the schema could repeat what the model wrote.
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.join('.') || '(answer)'}: ${issue.code}`)
    .join('; ');
}

/**
 * Judges one conversation with one turn of `port`, asking for the structured evaluation of
 * `judgeAnswerSchema`. No `object`, or one outside the schema, is a `JudgeError`: it is reported
 * next to the results, never turned into a score. A stopped turn is an `EvalAbortError`.
 */
export async function judge(input: JudgeInput): Promise<JudgeResult> {
  const { port, rubric, scenario, transcript, checks, signal } = input;
  const rules = rulesInForce(rubric, scenario);
  const schema = judgeAnswerSchema(rubric, rules);
  const hints: JudgeHints = {
    criteria: rubric.criteria.map((criterion) => criterion.id),
    rules: rules.map((rule) => rule.id),
  };
  let turn: ModelPortTurn;
  try {
    turn = await port.turn({
      system: judgeSystemPrompt(rubric),
      messages: [{ role: 'user', content: judgeContext(scenario, transcript, checks, rubric) }],
      tools: {},
      output: schema,
      maxOutputTokens: input.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
      hints: { judge: hints },
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    if (signal?.aborted === true) throw new EvalAbortError();
    throw error;
  }
  if (turn.object === undefined || turn.object === null) {
    throw new JudgeError('The judge model returned no structured evaluation.', true);
  }
  const parsed = schema.safeParse(turn.object);
  if (!parsed.success) {
    throw new JudgeError(
      `The judge model's evaluation is outside its schema: ${schemaProblems(parsed.error)}.`,
      true,
    );
  }
  const model = turn.model ?? port.label;
  return {
    model,
    label: port.label,
    standIn: model === STAND_IN_JUDGE_MODEL || port.label === STAND_IN_JUDGE_MODEL,
    promptVersion: JUDGE_PROMPT_VERSION,
    rubricVersion: rubric.version,
    ...settleAnswer(parsed.data, transcript, rubric, rules),
    usage: usageOf(turn),
  };
}
