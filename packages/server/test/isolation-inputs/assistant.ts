// Isolation inputs of `assistant.*` (TAS8S09r). The settings are the caller's own row: no input
// names a user or a tenant, so there is nothing of tenant B to swap in.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'assistant.settingsGet': { input: () => undefined, swap: {} },
  'assistant.settingsSet': { input: () => ({ speakAnswers: true }), swap: {} },
};
