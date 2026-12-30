// The automations whose code this process has: the definition and what the platform may ask that
// code. Each is registered where its jobs are (`registerKnowledgeJobs`), never by an import.
import type { AutomationDef } from '@erp/automations';
import type { AutomationServer } from './contract.ts';

export interface RegisteredAutomation {
  def: AutomationDef;
  server: AutomationServer;
}

const registered = new Map<string, RegisteredAutomation>();

/** The same definition again changes nothing; another one with the same key throws. */
export function registerAutomation(def: AutomationDef, server: AutomationServer): void {
  const there = registered.get(def.key);
  if (there === undefined) registered.set(def.key, { def, server });
  else if (there.def !== def) {
    throw new Error(`registerAutomation "${def.key}": another definition has this key`);
  }
}

export function automationByKey(key: string): RegisteredAutomation | undefined {
  return registered.get(key);
}

export function registeredAutomations(): RegisteredAutomation[] {
  return [...registered.values()];
}

export function resetAutomationsForTests(): void {
  registered.clear();
}
