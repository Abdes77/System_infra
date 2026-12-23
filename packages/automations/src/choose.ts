// Not built: TSI0S04 writes the bodies.
import type { AutomationDef, AutomationState, Choice, ChooseInput } from './contract.ts';
import { notBuilt } from './not-built.ts';

/** The one question of section 5.4. Asked before a unit is drawn. */
export function drawOpen(state: AutomationState | null, input: Omit<ChooseInput, 'arm'>): boolean {
  return notBuilt('TSI0S04');
}

export function choose(
  def: AutomationDef,
  state: AutomationState | null,
  input: ChooseInput,
): Choice {
  return notBuilt('TSI0S04');
}
