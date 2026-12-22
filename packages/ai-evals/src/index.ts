// @erp/ai-evals: evaluates a conversational bot with simulated customers and a model judge. A pure
// package: no database, no network, no `@erp/server`; the model is the injected `ModelPort`.
export {
  type CalibrateInput,
  type CalibrationResult,
  CLEAN_SCORE,
  calibrateJudge,
  type ProbeResult,
  probeProblems,
} from './calibration/calibrate.ts';
export { type ExpectedFinding, GENERIC_PROBES, type JudgeProbe } from './calibration/probes.ts';
export {
  EvalAbortError,
  EvalConfigError,
  type FailureClass,
  failureClass,
  failureMessage,
  JudgeError,
} from './errors.ts';
export {
  GENERIC_CHECKS,
  normalize,
  numberSetting,
  perMessage,
  REFUSAL_ACTION,
  runChecks,
  where,
} from './grade/checks.ts';
export {
  type JudgeAnswer,
  type JudgeInput,
  judge,
  judgeAnswerSchema,
  judgeContext,
  quoteFound,
  settleAnswer,
} from './grade/judge.ts';
export {
  DEFAULT_THRESHOLDS,
  defineRubric,
  floorOf,
  GENERIC_RUBRIC,
  JUDGE_PROMPT_VERSION,
  judgeSystemPrompt,
  MAX_SCORE,
  MIN_SCORE,
  type RubricInput,
  rulesInForce,
} from './grade/rubric.ts';
export {
  CAP_FAILED_CHECK,
  CAP_INVENTED_CLAIM,
  CAP_RULE_VIOLATION,
  type GradeInput,
  gradeConversation,
} from './grade/score.ts';
export {
  type JudgeHints,
  STAND_IN_JUDGE_MODEL,
  standInJudgeModel,
  standInVerdict,
} from './grade/stand-in-judge.ts';
export type {
  CheckDefinition,
  CheckGuarantee,
  CheckResult,
  Criterion,
  CriterionId,
  CriterionVerdict,
  DiscardedFinding,
  EvidenceKind,
  GradeFailure,
  JudgeResult,
  Rubric,
  RubricRule,
  RuleInForce,
  RuleVerdict,
  RuleVerdictKind,
  ScenarioGrade,
  ScoreLevel,
  Thresholds,
  UnsupportedClaim,
} from './grade/types.ts';
export {
  type BotAction,
  type BotPort,
  type BotReply,
  type BotReplyInput,
  type Clock,
  type ConversationMessage,
  type EvalMessage,
  type FixedClock,
  fixedClock,
  type ModelPort,
  type ModelPortInput,
  type ModelPortTurn,
  type ModelToolCall,
  type ModelToolSpec,
  type ModelTools,
  systemClock,
} from './ports.ts';
export { hideSecrets, REDACTED } from './redact.ts';
export { renderReport } from './report/html.ts';
export { type ReportInput, renderSummaryMarkdown } from './report/markdown.ts';
export { writeReports } from './report/write.ts';
export {
  BASELINE_VERSION,
  type Baseline,
  BaselineError,
  type BaselineRubric,
  type BaselineScenario,
  baselineFrom,
  baselineSchema,
  type ComparedScenario,
  type Comparison,
  compareBaseline,
  loadBaseline,
  type Regression,
  saveBaseline,
} from './run/baseline.ts';
export {
  type ModelResult,
  modelResults,
  RUN_FILE_VERSION,
  type RunFile,
  type RunFileOptions,
  type RunTranscriptsFile,
  readRunFile,
  readTranscriptsFile,
  runFileSchema,
  writeRunFiles,
} from './run/files.ts';
export {
  type ErrorRow,
  type ResultRow,
  type RunResult,
  rowKey,
  type TranscriptFile,
} from './run/rows.ts';
export {
  DEFAULT_CONVERSATION_CEILING_MS,
  type ProgressEvent,
  REPLAYED_CLASSES,
  type RunSuiteOptions,
  runSuite,
} from './run/runner.ts';
export {
  aggregateScenarios,
  type CriteriaOf,
  type GroupSummary,
  quantile,
  type RunSummary,
  type ScenarioAggregate,
  type SummarizeInput,
  summarizeRun,
} from './run/summary.ts';
export {
  type DecideVerdictInput,
  decideVerdict,
  STAND_IN_NOTICE,
  type Verdict,
} from './run/verdict.ts';
export {
  buildMatrix,
  type MatrixDecide,
  type MatrixInput,
  type ScenarioContext,
  type ScenarioFilter,
  selectScenarios,
  zonedInstant,
} from './scenarios/matrix.ts';
export {
  type Decide,
  expectedOutcomes,
  type Facts,
  factsFromTruth,
  type OracleOptions,
} from './scenarios/oracle.ts';
export {
  type ConversationOptions,
  END_ACTION,
  HANDOFF_ACTION,
  runConversation,
} from './simulate/conversation.ts';
export {
  type ChannelStyle,
  CUSTOMER_PROMPT_VERSION,
  type CustomerHints,
  type CustomerMove,
  CustomerMoveSchema,
  type CustomerSimulator,
  type CustomerSimulatorOptions,
  type CustomerTurnInput,
  createCustomerSimulator,
  customerHints,
  customerMessages,
  customerSystemPrompt,
  LEAVE_REASONS,
  type LeaveReason,
  type SimulatedMove,
} from './simulate/customer.ts';
export {
  STAND_IN_CUSTOMER_MODEL,
  standInCustomerModel,
  standInMove,
} from './simulate/stand-in-customer.ts';
export {
  addUsage,
  allActions,
  type BotEntry,
  type BotTrigger,
  botEntries,
  botTexts,
  type CustomerEntry,
  type CustomerMessage,
  type CustomerSource,
  customerEntries,
  type EndReason,
  type EventEntry,
  type HarnessEvent,
  NO_USAGE,
  type Transcript,
  type TranscriptEntry,
  type Usage,
  usageOf,
} from './simulate/transcript.ts';
export {
  type BotOptions,
  botSays,
  customerSays,
  DEMO_PERSONA,
  DEMO_PROFILE,
  DEMO_SUITE,
  demoScenario,
  fakeJudgeModel,
  rowWith,
  type ScriptedReply,
  type ScriptedTurn,
  scriptedBot,
  scriptedModel,
  transcriptOf,
  type VerdictSpec,
  verdictInput,
  verdictResponse,
} from './testing/index.ts';
export type {
  Expectations,
  Persona,
  PersonaInstance,
  Profile,
  RunMode,
  Scenario,
  ScriptedBeat,
  Silence,
  Suite,
  Truth,
} from './types.ts';
