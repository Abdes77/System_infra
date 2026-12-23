// Not built: TSI0S03 writes the body.
import type { Act, ActAnswer, AutomationDef, StaffLimits } from './contract.ts';
import { notBuilt } from './not-built.ts';

export function mayAct(def: AutomationDef, limits: StaffLimits, act: Act): ActAnswer {
  return notBuilt('TSI0S03');
}
