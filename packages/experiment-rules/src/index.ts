// @erp/experiment-rules: relative imports only, each naming its file with the `.ts` extension, and only
// erasable TypeScript (plain `node` loads this file). Every public name is named here, never as a star export.
export type {
  Facts,
  FactValue,
  ForecastInput,
  GoalRules,
  GuardAnswer,
  GuardInput,
  Key,
  Lead,
  LimitAnswer,
  LimitSpec,
  Mode,
  Move,
  MoveInput,
  Origin,
  StaffLimits,
  StageTotals,
  Total,
  Verdict,
  VerdictInput,
} from './contract.ts';
export { forecast } from './forecast.ts';
export { chooseVersion } from './guard.ts';
export { leadOf } from './lead.ts';
export { checkFacts, limitsComplete, missingCodes } from './limits.ts';
export { nextMove } from './move.ts';
export {
  applyRefusal,
  ENGINE_LIMITS,
  engineLimitsHold,
  heldTo,
  leftToStaff,
  mayFinish,
  modeInForce,
  recheckEffect,
  refusalsToJudge,
  touchEffect,
  valueFaults,
  withEngineValues,
} from './policy.ts';
export { verdictOfRates } from './rates.ts';
export { splitIsBroken } from './split.ts';
export { verdictOf } from './verdict.ts';
