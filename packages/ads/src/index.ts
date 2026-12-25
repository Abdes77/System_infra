// The plan format, the difference to what runs, the spending guard and the watchdog of
// design part 41 (14.4, 14.5). The simulated platform is `@erp/ads/simulate`, for tests only.
export { fundedUntil, largestBudget, largestDaily, largestMovableDaily } from './budget.ts';
export type { Capability, EditRule, SpendRule, TextField } from './capabilities.ts';
export { CAPABILITIES } from './capabilities.ts';
export type { Change, ChangeAction, ChangeBasis, LiveObject } from './change.ts';
export { changeKey, objectMarker } from './change.ts';
export type { PlanDiff } from './diff.ts';
export { planChanges, planVersionProblems } from './diff.ts';
export { worstCase } from './funds.ts';
export type {
  GuardAccount,
  GuardInput,
  GuardItem,
  GuardReason,
  GuardVerdict,
  SpendEffect,
  WorstCase,
} from './guard.ts';
export { guardChanges, spendEffect } from './guard.ts';
export { itemAfter } from './item.ts';
export type { ClickIdName, Landing } from './landing.ts';
export { landingUrl, parseLanding } from './landing.ts';
export type {
  AccountOrigin,
  AdPlan,
  AdsPlatform,
  CampaignKind,
  Category,
  Goal,
  PlanAd,
  PlanAdGroup,
  PlanCampaign,
  PlanLeadForm,
  PlanMedia,
  PlanPlace,
  PlanTargeting,
} from './model.ts';
export type { PlanContext, PlanProblem, PlanProblemCode } from './plan.ts';
export { checkPlan, planHash } from './plan.ts';
export type { WatchVerdict } from './watch.ts';
export { watchSpend } from './watch.ts';
