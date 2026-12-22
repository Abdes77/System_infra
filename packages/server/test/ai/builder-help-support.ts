// Helpers of the builder help suites that need no database (`builder-help.test.ts`,
// `builder-help-matrix.test.ts`): the stand-in without any AI setting, one scripted proposal, and
// what the model was given in a step, read through the adapter's step listener.
import { vi } from 'vitest';
import type { ModelTurn, StepPrompt } from '../../src/adapters/model.ts';

/** Every AI setting empty: the stand-in answers, no request leaves the process. */
export function standIn(): void {
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_MODEL',
    'AI_FALLBACK_MODEL',
    'AI_TASK_OVERRIDES',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
    'AI_BEDROCK_FALLBACK_MODEL',
  ]) {
    vi.stubEnv(name, '');
  }
}

/** A fixed id. */
export const id = (n: number): string => `0190f9e0-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** A step that calls `propose_ops`. */
export const propose = (ops: unknown[], summary = 'Adds a page.') => ({
  toolCalls: [{ name: 'propose_ops', input: { ops, summary } }],
});

export interface Seen {
  turn: ModelTurn;
  prompt: StepPrompt;
}

/** Everything the model was given in a step: system text, user texts and tool results. */
export function shown(prompt: StepPrompt): string {
  const parts: unknown[] = [prompt.system];
  for (const m of prompt.messages) {
    if (m.role === 'user' || m.role === 'tool' || m.role === 'system') parts.push(m.content);
  }
  return JSON.stringify(parts);
}
/** The tool results of the last step's prompt, by tool name. */
export function toolResults(prompt: StepPrompt): { name: string; output: unknown }[] {
  const out: { name: string; output: unknown }[] = [];
  for (const m of prompt.messages) {
    if (m.role !== 'tool') continue;
    for (const part of m.content) {
      if (part.type === 'tool-result') out.push({ name: part.toolName, output: part.output });
    }
  }
  return out;
}

/** The value of a tool's JSON answer; undefined for none. */
export const answerOf = (answer: { output: unknown } | undefined): unknown =>
  (answer?.output as { value: unknown } | undefined)?.value;
