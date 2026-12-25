// @erp/automations is pure: relative imports only, each naming its file with the `.ts` extension,
// no clock, no chance, no process (test/pure.test.ts). Plain `node` loads this file by type
// stripping, so use only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter
// properties; `import type` / `export type` for types. Every public name is here, never as a star
// export. This file is final: a later step fills the function in its own file.
export { choose, drawOpen } from './choose.ts';
export { checkContent, differences } from './content.ts';
export type {
  Act,
  ActAnswer,
  AutomationDef,
  AutomationState,
  Choice,
  ChooseInput,
  Content,
  ContentProblem,
  FigureDef,
  FigureFacts,
  FigureStage,
  LimitDef,
  NextStep,
  PartDef,
  PartValue,
  ReturnCause,
  ReturnFacts,
  SplitCount,
  StaffLimits,
  StageFacts,
  StageRule,
  StageTotals,
  TenantFigure,
  Total,
  VersionRow,
  VersionState,
} from './contract.ts';
export { defineAutomation } from './define.ts';
export { harm } from './harm.ts';
export { mayAct } from './limits.ts';
export { tenantOrder } from './order.ts';
export { burstLeast, shouldReturn } from './return.ts';
export { splitByChance, splitLeast } from './split.ts';
export { nextStep, STAGES, stageMost } from './stages.ts';
export { harmOfTenants, tenantsOnNew } from './tenants.ts';
