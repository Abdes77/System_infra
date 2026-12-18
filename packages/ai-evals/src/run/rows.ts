// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild, the types
// of packages/evals/src/run/store.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the source's lead, routing, list-price cost and prompt version fields
// became the bot's facts, outcome and actions; the criteria are the rubric's own ids; the store
// itself (`results.jsonl`, `errors.jsonl`, one transcript file per conversation, resuming) and the
// `RunManifest` are replaced by the in-memory `RunResult` and the two files of `./files.ts`.
//
// What a run produces: one row per conversation that was graded, one error row per conversation
// that produced nothing to grade, and the transcripts next to them.
import type { FailureClass } from '../errors.ts';
import type {
  CheckResult,
  CriterionId,
  DiscardedFinding,
  RuleVerdict,
  ScenarioGrade,
  UnsupportedClaim,
} from '../grade/types.ts';
import type { EndReason, Transcript, Usage } from '../simulate/transcript.ts';
import type { RunMode } from '../types.ts';
import type { RunSummary } from './summary.ts';

/** One graded conversation: a scenario played once (repetition `rep`, counted from 1). */
export interface ResultRow {
  readonly scenarioId: string;
  readonly rep: number;
  readonly suite: string;
  readonly persona: string;
  readonly profile: string;
  readonly channel: string;
  readonly checks: readonly CheckResult[];
  readonly judge: {
    /** The model that answered, as the port named it. */
    readonly model: string;
    readonly standIn: boolean;
    /** The scores as the judge gave them, before evidence capped any of them. */
    readonly scores: Readonly<Record<CriterionId, number | null>>;
    readonly reasons: Readonly<Record<CriterionId, string>>;
    readonly rules: readonly RuleVerdict[];
    readonly violations: readonly RuleVerdict[];
    readonly claims: readonly UnsupportedClaim[];
    readonly discarded: readonly DiscardedFinding[];
    readonly summary: string;
  };
  readonly grade: ScenarioGrade;
  readonly ended: EndReason;
  readonly leaveReason: string | null;
  readonly customerTurns: number;
  /** Messages the bot would have sent, over all its turns. */
  readonly botMessages: number;
  /** The bot's decision at the end; null for none. */
  readonly outcome: string | null;
  /** The decisions the scenario accepts (`Expectations.outcomes`); null: not what it is about. */
  readonly expectedOutcomes: readonly (string | null)[] | null;
  /** The fact keys the bot had recorded at the end. */
  readonly facts: readonly string[];
  readonly handedOff: boolean;
  readonly usage: { readonly bot: Usage; readonly customer: Usage; readonly judge: Usage };
  /** The models that answered, as they were named (the port's label when none was named). */
  readonly models: {
    readonly bot: readonly string[];
    readonly customer: readonly string[];
    readonly judge: string;
  };
  /** How long each bot answer took, in milliseconds, in order (turns that sent something). */
  readonly replyLatencyMs: readonly number[];
  /** Times the conversation was played again from the start before this row (Q37.105). */
  readonly replays: number;
  /** From the first attempt's start to the grade, in milliseconds of the run's clock. */
  readonly durationMs: number;
}

/** A conversation that produced nothing to grade. Never a score: reported next to the rows. */
export interface ErrorRow {
  readonly scenarioId: string;
  readonly rep: number;
  readonly class: FailureClass;
  /** A safe message (`failureMessage`): never a request, a response body or a header. */
  readonly message: string;
  /** Times the conversation was played, the last one included (0: it was never started). */
  readonly attempts: number;
  /** ISO 8601, UTC. */
  readonly at: string;
  readonly durationMs: number;
}

/** A conversation as it is kept next to its row: the whole transcript and the full verdict. */
export interface TranscriptFile {
  readonly scenarioId: string;
  readonly rep: number;
  readonly transcript: Transcript;
  readonly row: ResultRow;
}

/** What `runSuite` gives back (replaces the source's `RunManifest` and store). */
export interface RunResult {
  readonly runId: string;
  readonly mode: RunMode;
  /** ISO 8601, UTC, read from the run's clock. */
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly rubricVersion: string;
  /** The labels of the three ports. */
  readonly models: { readonly bot: string; readonly customer: string; readonly judge: string };
  /** Times each scenario was asked to be played. */
  readonly repeats: number;
  /** In the order of the scenarios, then by repetition. */
  readonly rows: readonly ResultRow[];
  readonly errors: readonly ErrorRow[];
  readonly transcripts: readonly TranscriptFile[];
  readonly summary: RunSummary;
}

/** The key of one conversation of a run (`<scenario>#<rep>`). */
export const rowKey = (scenarioId: string, rep: number): string => `${scenarioId}#${rep}`;
