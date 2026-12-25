// The 34 reply scenarios of the inbox's evaluation (TEVL2S04a, Q37.116): each of the seventeen
// personas at two businesses, as the core selection of the matrix of `@erp/ai-evals`. No `vitest`
// import: tsx loads this file too.
import { buildMatrix, EvalConfigError, type Scenario, selectScenarios } from '@erp/ai-evals';
import type { EvalKind } from '../ai-eval/case.ts';
import { INBOX_BUSINESSES } from './fixtures/businesses.ts';
import { REPLY_PERSONAS } from './fixtures/personas.ts';
import { INBOX_PROFILES } from './fixtures/profiles.ts';

export const SCENARIO_CHANNELS = ['whatsapp', 'widget', 'messenger', 'email', 'instagram'] as const;

/**
 * Persona p plays at the businesses p % 6 and (p + 3) % 6 under profile (p + business) % 6, so
 * **the order of personas, businesses and profiles matters**. With it `off_topic` meets
 * `after_hours` at `electrical` and starts at 20:30 (the after-hours message really is sent),
 * `price_shopper` meets one profile with prices and one without, and `emergency` never meets
 * `after_hours`, under which a message after hours gets the business's own message instead of an
 * answer, unless the model names it an emergency.
 */
export function replyScenarios(): Scenario[] {
  const all = buildMatrix({
    suites: [...INBOX_BUSINESSES.values()].map((business) => business.suite),
    personas: REPLY_PERSONAS,
    profiles: INBOX_PROFILES,
    channels: SCENARIO_CHANNELS,
    date: '2026-11-03',
    defaultStart: '10:15',
  });
  return selectScenarios(all, { core: true });
}

/** What a scenario tests: the kind of its persona. */
export function kindOf(scenario: Scenario): EvalKind {
  const persona = REPLY_PERSONAS.find((item) => item.id === scenario.persona.id);
  if (persona === undefined) {
    throw new EvalConfigError(`Scenario ${scenario.id}: no reply persona.`);
  }
  return persona.kind;
}
