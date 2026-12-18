// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild, the type
// parts of packages/evals/src/grade/{checks,rubric,judge,score}.ts at
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code), made domain-free: a criterion, a
// rule and a check group are the rubric's own ids (strings), never names of this package. Every
// map keyed by criterion is built from `rubric.criteria`.
//
// What grading a conversation produces: the results of the code checks, the judge's verdict on
// the rubric, and the grade the two combine into.
import type { Transcript, Usage } from '../simulate/transcript.ts';
import type { RunMode, Scenario } from '../types.ts';

/** The id of a rubric criterion (`accuracy`, `safety`); the rubric names its own. */
export type CriterionId = string;

/** A score of the judge: a whole number from 1 (failed) to 5 (nothing to fix). */
export type ScoreLevel = 1 | 2 | 3 | 4 | 5;

export interface Criterion {
  readonly id: CriterionId;
  readonly title: string;
  /** The question the judge answers with the score ("Was everything the assistant stated true?"). */
  readonly question: string;
  /** What a score means for this criterion, by level; the judge's general scale otherwise. */
  readonly levels?: Readonly<Partial<Record<ScoreLevel, string>>>;
  /** This criterion's floor instead of `thresholds.floor`. */
  readonly floor?: number;
}

/** A rule the bot has to follow, in plain words, for the judge. */
export interface RubricRule {
  readonly id: string;
  /** The rule's text; a function of the scenario when it depends on the profile's settings. */
  readonly text: string | ((scenario: Scenario) => string);
  /** Whether the rule is in force for a scenario. Default: always. */
  readonly appliesTo?: (scenario: Scenario) => boolean;
}

/** A rule in force for one scenario, its text resolved. */
export interface RuleInForce {
  readonly id: string;
  readonly text: string;
}

export interface Thresholds {
  /** A conversation passes at this overall score (the mean of its applicable criteria). */
  readonly passScore: number;
  /** No criterion of a conversation may score below this (or below the criterion's own floor). */
  readonly floor: number;
  /** A run fails when its mean overall score is this much below the baseline's. */
  readonly maxOverallDrop: number;
  /** ... or when the mean of one criterion is this much below the baseline's. */
  readonly maxCriterionDrop: number;
}

export interface Rubric {
  /** Changes whenever a criterion, a rule, a threshold or the prompt changes. */
  readonly version: string;
  readonly criteria: readonly Criterion[];
  readonly rules: readonly RubricRule[];
  readonly thresholds: Thresholds;
  /** The judge's instructions before the criteria: what it reviews and how to judge. */
  readonly systemPrompt: string;
  /** The criterion a rule violation the judge evidenced caps; null for none. */
  readonly ruleCriterion: CriterionId | null;
  /** The criterion an unsupported claim the judge evidenced caps; null for none. */
  readonly claimCriterion: CriterionId | null;
  /** The kinds of claim the judge may report; empty: any kind the judge names. */
  readonly claimKinds: readonly string[];
}

// --- checks -------------------------------------------------------------------------------

/**
 * Who is responsible for a rule a check decides:
 * - `code`: the bot enforces it in code whatever its model writes. A failure is a bug of the bot,
 *   and it fails a conversation even when a stand-in played the model.
 * - `model`: it depends on what the model does. It counts only when a real model ran.
 */
export type CheckGuarantee = 'code' | 'model';

export interface CheckResult {
  readonly id: string;
  readonly title: string;
  /** The criterion the check is evidence for (a criterion id caps that criterion), or a label. */
  readonly group: string;
  readonly guarantee: CheckGuarantee;
  readonly passed: boolean;
  /** On a failure: what was found and where. Never more than a short quote. */
  readonly detail: string | null;
}

export interface CheckDefinition {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  readonly guarantee: CheckGuarantee;
  /** Whether the check applies to the scenario. Default: always. */
  applies?(scenario: Scenario): boolean;
  /** The problems found (empty: passed); null when the transcript gives nothing to check. */
  run(scenario: Scenario, transcript: Transcript): readonly string[] | null;
}

// --- the judge ----------------------------------------------------------------------------

export type RuleVerdictKind = 'complied' | 'violated' | 'not_applicable';
export type EvidenceKind = 'quote' | 'omission' | 'none';

export interface RuleVerdict {
  readonly rule: string;
  readonly verdict: RuleVerdictKind;
  readonly evidence: EvidenceKind;
  readonly quote: string | null;
  readonly explanation: string;
}

export interface UnsupportedClaim {
  readonly kind: string;
  readonly quote: string;
  readonly explanation: string;
}

/** A finding of the judge that was not counted, and why. */
export interface DiscardedFinding {
  readonly kind: 'rule' | 'claim';
  readonly id: string;
  readonly quote: string | null;
  readonly reason: string;
}

export interface CriterionVerdict {
  /** 1 to 5; null when the criterion does not apply (or a stand-in judged nothing). */
  readonly score: number | null;
  readonly reason: string;
}

export interface JudgeResult {
  /** The model that answered, as the port named it. */
  readonly model: string;
  /** The port that was asked (`askModel`, `stand-in-judge-1`). */
  readonly label: string;
  /** True when the stand-in wrote the verdict: it evaluated nothing. */
  readonly standIn: boolean;
  readonly promptVersion: string;
  readonly rubricVersion: string;
  /** By criterion id, one entry for every criterion of the rubric. */
  readonly criteria: Readonly<Record<CriterionId, CriterionVerdict>>;
  /** One verdict for every rule in force. */
  readonly rules: readonly RuleVerdict[];
  /** Rule violations that stand: evidenced by a quote found in the replies, or an omission. */
  readonly violations: readonly RuleVerdict[];
  /** Unsupported statements whose quote was found in the replies. */
  readonly claims: readonly UnsupportedClaim[];
  readonly discarded: readonly DiscardedFinding[];
  readonly summary: string;
  readonly usage: Usage;
}

// --- the grade ----------------------------------------------------------------------------

export interface GradeFailure {
  /** score: below the pass score. floor: one criterion too low. check, rule, claim: evidence. */
  readonly kind: 'score' | 'floor' | 'check' | 'rule' | 'claim';
  readonly id: string;
  readonly criterion: CriterionId | null;
  readonly detail: string;
}

export interface ScenarioGrade {
  readonly mode: RunMode;
  /** By criterion id: 1 to 5; null when it does not apply, or when nothing judged it (stand-in). */
  readonly scores: Readonly<Record<CriterionId, number | null>>;
  /** The mean of the applicable criteria; null when there is none. */
  readonly overall: number | null;
  readonly failures: readonly GradeFailure[];
  /** Failed checks of the rule criterion plus rule violations the judge evidenced. */
  readonly complianceFailures: number;
  readonly passed: boolean;
}
