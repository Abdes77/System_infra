// Not built: TSI0S03 writes the body.
import type { AutomationDef } from './contract.ts';
import { notBuilt } from './not-built.ts';

/** Throws on a bad definition. */
export function defineAutomation(def: AutomationDef): AutomationDef {
  return notBuilt('TSI0S03');
}
