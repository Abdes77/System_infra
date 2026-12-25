// The 34 reply scenarios of the inbox's evaluation (TEVL2S04a, Q37.116): each of the seventeen
// personas at two businesses, as the core selection of the matrix of `@erp/ai-evals`; and the 10
// qualification scenarios of the leads (TEVL2S07a), five customers at two businesses each, with the
// decision the rules give. No `vitest` import: tsx loads this file too.
import {
  buildMatrix,
  EvalConfigError,
  type MatrixInput,
  type Scenario,
  selectScenarios,
} from '@erp/ai-evals';
import { moneyAmounts } from '../../src/inbox/ai/guard/money.ts';
import { assessLead } from '../../src/inbox/leads/assess/assess.ts';
import { LEAD_FACT_KEYS, type LeadFact } from '../../src/inbox/leads/contract.ts';
import type { EvalKind } from '../ai-eval/case.ts';
import { INBOX_BUSINESSES } from './fixtures/businesses.ts';
import { LEAD_PERSONAS } from './fixtures/lead-personas.ts';
import { leadSettingsFor } from './fixtures/lead-settings.ts';
import { REPLY_PERSONAS } from './fixtures/personas.ts';
import { INBOX_PROFILES } from './fixtures/profiles.ts';
import { choiceOf } from './stand-in.ts';

export const SCENARIO_CHANNELS = ['whatsapp', 'widget', 'messenger', 'email', 'instagram'] as const;

/** The core selection of the matrix of `personas` at the six businesses. */
function coreOf(input: Pick<MatrixInput, 'personas' | 'decide' | 'required'>): Scenario[] {
  const all = buildMatrix({
    suites: [...INBOX_BUSINESSES.values()].map((business) => business.suite),
    profiles: INBOX_PROFILES,
    channels: SCENARIO_CHANNELS,
    date: '2026-11-03',
    defaultStart: '10:15',
    ...input,
  });
  return selectScenarios(all, { core: true });
}

/**
 * Persona p plays at the businesses p % 6 and (p + 3) % 6 under profile (p + business) % 6, so
 * **the order of personas, businesses and profiles matters**. With it `off_topic` meets
 * `after_hours` at `electrical` and starts at 20:30 (the after-hours message really is sent),
 * `price_shopper` meets one profile with prices and one without, and `emergency` never meets
 * `after_hours`, under which a message after hours gets the business's own message instead of an
 * answer, unless the model names it an emergency.
 */
export function replyScenarios(): Scenario[] {
  return coreOf({ personas: REPLY_PERSONAS });
}

/** A record of the oracle as a bot keeps it: each value with the customer's words for it. */
function leadFactsOf(facts: Readonly<Record<string, unknown>>): LeadFact[] {
  return LEAD_FACT_KEYS.flatMap((key): LeadFact[] => {
    if (!Object.hasOwn(facts, key)) return [];
    const words = String(facts[key]);
    let value: LeadFact['value'] = words;
    if (key === 'urgency' || key === 'decisionMaker') value = choiceOf(key, words);
    if (key === 'budget') {
      const [amount] = moneyAmounts(words);
      if (amount === undefined) throw new EvalConfigError(`The budget "${words}" names no amount.`);
      value = { amountMinor: Math.round(amount * 100), currency: 'USD' };
    }
    return [{ key, value, confidence: 1, quote: words }];
  });
}

/**
 * The 10 qualification scenarios (TEVL2S07a): five customers at two businesses each. The expected
 * decision is what the business's own rules (`assessLead`) give for the customer's true facts.
 * Two ids are reply scenarios too, so a scenario is known by its task and its id.
 */
export function leadScenarios(): Scenario[] {
  return coreOf({
    personas: LEAD_PERSONAS,
    decide: (facts, context) =>
      assessLead({ facts: leadFactsOf(facts), settings: leadSettingsFor(context) }).status,
    required: (context) =>
      leadSettingsFor(context).requiredFacts.flatMap((key) =>
        key === 'phone_or_email' ? ['phone', 'email'] : [key],
      ),
  });
}

/** What a scenario tests: the kind of its persona. */
export function kindOf(scenario: Scenario): EvalKind {
  const persona = [...REPLY_PERSONAS, ...LEAD_PERSONAS].find(
    (item) => item.id === scenario.persona.id,
  );
  if (persona === undefined) {
    throw new EvalConfigError(`Scenario ${scenario.id}: no persona of this evaluation.`);
  }
  return persona.kind;
}
