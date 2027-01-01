// @erp/experiments stands alone: relative imports only, no dependency and no Node built-in, because it
// also runs in a browser and at a hosting provider's edge. Each file names its imports with the `.ts`
// extension and uses only erasable TypeScript, so plain `node` loads it by type stripping.
export { checkTest } from './check.ts';
export { drawArm } from './draw.ts';
export {
  drawTestUnit,
  type PageAnswer,
  type PageArm,
  pageArm,
  type TestUnit,
} from './page.ts';
export { nextState } from './state.ts';
export type {
  Draw,
  DueUnit,
  Goal,
  Json,
  OpenTest,
  Outcome,
  Scope,
  Stage,
  TestEvent,
  TestInput,
  TestState,
  TestVersion,
  VersionKey,
} from './types.ts';
