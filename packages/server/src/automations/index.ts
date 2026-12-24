export type {
  AutomationServer,
  PickedVersion,
  UnitFigure,
  UnitOutcome,
  UnitResult,
  UnitRow,
} from './contract.ts';
export { AUTOMATION_DEFINITIONS } from './definitions.ts';
export { baseSha256, contentSha256 } from './hash.ts';
export { noted, noteQuiet } from './note.ts';
export {
  automationByKey,
  type RegisteredAutomation,
  registerAutomation,
  registeredAutomations,
  resetAutomationsForTests,
} from './registry.ts';
export { meanBefore, putTotals } from './totals.ts';
export {
  automationHooks,
  resetAutomationMemoryForTests,
  VersionFailure,
  withVersion,
} from './with-version.ts';
