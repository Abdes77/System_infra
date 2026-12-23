// One evaluation per fact of a lead: what is known, how much of the weight it earns and what a fit
// rule makes of the answer (TINB4S05, QINB.67). Ported from the owner's Customer-Support
// repository, `packages/leads/src/assess/criteria.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: the criteria are the facts of this inbox (service, address, urgency, budget, who can
// approve the work and the three ways to know and reach the customer), with the weights and lists of
// `InboxLeadSettings`; a fact counts only with a quote of the conversation; the budget is an amount
// in minor units held against `budgetFloor`; the credit for an unknown answer and the minimum
// confidence are the source's defaults as constants; `accept` gives no finding, and who can approve
// the work counts only for a business that uses it. The source's other criteria (job scope, property
// type, insurance, financing, photos, custom ones), its budget bands and its emergency escalation
// are not ported.

import type { NotAFitCategory } from '../../ai/contract.ts';
import { amountText } from '../../ai/prompt/text.ts';
import { inboxText } from '../../text.ts';
import {
  LEAD_FACT_KEYS,
  type LeadFact,
  type LeadFactKey,
  type ServiceAreaCheck,
} from '../contract.ts';
import { assessedFacts, type FitAction, type InboxLeadSettings } from '../settings.ts';
import { checkServiceArea } from './service-area.ts';
import { mentions } from './text.ts';

/** An answer the model inferred with less confidence than this counts as unknown. */
export const MIN_CONFIDENCE = 0.5;
/** The share of a fact's weight a lead earns while the fact is unknown. */
export const UNKNOWN_CREDIT = 0.5;

/**
 * known: a usable answer. declined: the customer would not or could not say. unconfirmed: a guess
 * below `MIN_CONFIDENCE`. missing: not said, without a quote, or a budget in another currency.
 */
export type CriterionState = 'known' | 'declined' | 'unconfirmed' | 'missing';

/** What a fit rule made of an answer. `unverified`: the team has to check it. */
export interface FitFinding {
  readonly action: Exclude<FitAction, 'accept'> | 'unverified';
  readonly code: string;
  /** Built-in text, never customer text. */
  readonly text: string;
}

export interface CriterionResult {
  readonly key: LeadFactKey;
  readonly weight: number;
  readonly state: CriterionState;
  /** Share of the weight earned, 0 to 1. */
  readonly credit: number;
  /** The fact when its state is `known`. */
  readonly fact: LeadFact | null;
  readonly findings: readonly FitFinding[];
}

export interface CriteriaResult {
  readonly criteria: readonly CriterionResult[];
  /** The service-area check, when an address is known or the area was judged. */
  readonly area: ServiceAreaCheck | null;
}

export function hasQuote(fact: LeadFact): boolean {
  return fact.quote !== null && fact.quote.trim().length > 0;
}

/** A quoted value firm enough to be used. */
export function counts(fact: LeadFact, minimum = MIN_CONFIDENCE): boolean {
  return fact.value !== null && fact.confidence >= minimum && hasQuote(fact);
}

/** The currency a budget must be stated in to count. */
export function budgetCurrency(settings: InboxLeadSettings): string {
  return settings.budgetFloor?.currency ?? settings.currency;
}

function stateOf(fact: LeadFact, settings: InboxLeadSettings): CriterionState {
  if (!hasQuote(fact)) return 'missing';
  if (fact.value === null) return 'declined';
  if (typeof fact.value === 'object' && fact.value.currency !== budgetCurrency(settings)) {
    return 'missing';
  }
  return fact.confidence < MIN_CONFIDENCE ? 'unconfirmed' : 'known';
}

const RANK: Readonly<Record<CriterionState, number>> = {
  known: 0,
  declined: 1,
  unconfirmed: 2,
  missing: 3,
};

/** The fact of one key. Of several, the best by state, then confidence: never by their order. */
function view(
  facts: readonly LeadFact[],
  key: LeadFactKey,
  settings: InboxLeadSettings,
): { readonly state: CriterionState; readonly fact: LeadFact | null } {
  const [best] = facts
    .filter((fact) => fact.key === key)
    .map((fact) => ({ fact, state: stateOf(fact, settings), tie: JSON.stringify(fact) }))
    .sort(
      (a, b) =>
        RANK[a.state] - RANK[b.state] ||
        b.fact.confidence - a.fact.confidence ||
        (a.tie < b.tie ? -1 : a.tie > b.tie ? 1 : 0),
    );
  if (best === undefined) return { state: 'missing', fact: null };
  return { state: best.state, fact: best.state === 'known' ? best.fact : null };
}

export function outOfAreaFinding(settings: InboxLeadSettings, why: string): FitFinding | null {
  const action = settings.serviceArea.outOfAreaAction;
  if (action === 'accept') return null;
  return { action, code: 'out_of_area', text: inboxText('lead.assess.outOfArea', { why }) };
}

export function notOfferedFinding(settings: InboxLeadSettings): FitFinding {
  return {
    action: settings.services.notOfferedAction,
    code: 'service_not_offered',
    text: inboxText('lead.assess.serviceNotOffered'),
  };
}

/** The verdict when the model itself judged the job outside the area. */
export function judgedOutside(): ServiceAreaCheck {
  return { verdict: 'outside', why: inboxText('lead.assess.area.judged'), zip: null, state: null };
}

interface Evaluation {
  readonly credit: number;
  readonly findings: readonly FitFinding[];
}

const FULL: Evaluation = { credit: 1, findings: [] };

function service(text: string, settings: InboxLeadSettings, notAFit: NotAFitCategory | null) {
  const { offered, notOffered } = settings.services;
  const named = (list: typeof offered) =>
    list.some((entry) => Object.values(entry.label).some((label) => mentions(text, label)));
  if (notAFit === 'service_not_offered' || named(notOffered)) {
    return { credit: 0, findings: [notOfferedFinding(settings)] };
  }
  if (offered.length > 0 && !named(offered)) {
    return {
      credit: 0.5,
      findings: [
        {
          action: 'unverified' as const,
          code: 'service_unlisted',
          text: inboxText('lead.assess.serviceUnlisted'),
        },
      ],
    };
  }
  return FULL;
}

function budget(
  amount: { amountMinor: number; currency: string },
  settings: InboxLeadSettings,
): Evaluation {
  const floor = settings.budgetFloor;
  const action = settings.budgetFloorAction;
  if (floor === null || action === 'accept' || amount.amountMinor >= floor.amountMinor) return FULL;
  const text = inboxText('lead.assess.budgetBelowMinimum', {
    amount: amountText(amount.amountMinor, amount.currency),
    minimum: amountText(floor.amountMinor, floor.currency),
  });
  return { credit: 0, findings: [{ action, code: 'budget_below_minimum', text }] };
}

/** Whether this customer can approve the work. */
function decisionMaker(role: string, settings: InboxLeadSettings): Evaluation {
  const { acceptedRoles, notDecisionMakerAction: action } = settings.decisionMaker;
  if (action === 'accept' || (acceptedRoles as readonly string[]).includes(role)) return FULL;
  const text = inboxText('lead.assess.notDecisionMaker');
  return { credit: 0, findings: [{ action, code: 'not_decision_maker', text }] };
}

/** The order the findings are read in: the first that disqualifies gives the reason. */
const ORDER: readonly LeadFactKey[] = [
  'service',
  'address',
  'urgency',
  'decisionMaker',
  'budget',
  'name',
  'phone',
  'email',
];

export function evaluateCriteria(input: {
  readonly facts: readonly LeadFact[];
  readonly settings: InboxLeadSettings;
  readonly notAFit?: NotAFitCategory | null;
}): CriteriaResult {
  const { facts, settings } = input;
  const notAFit = input.notAFit ?? null;
  let area: ServiceAreaCheck | null = null;

  const evaluate = (key: LeadFactKey, value: LeadFact['value']): Evaluation => {
    if (typeof value === 'object') {
      return key === 'budget' && value !== null ? budget(value, settings) : FULL;
    }
    if (key === 'service') return service(value, settings, notAFit);
    if (key === 'decisionMaker') return decisionMaker(value, settings);
    if (key === 'urgency') {
      const { ideal, acceptable } = settings.urgency;
      const given = (list: readonly string[]) => list.includes(value);
      return { credit: given(ideal) ? 1 : given(acceptable) ? 0.5 : 0, findings: [] };
    }
    if (key === 'address') {
      const check =
        notAFit === 'outside_service_area' ? judgedOutside() : checkServiceArea(value, settings);
      area = check;
      if (check.verdict === 'outside') {
        const finding = outOfAreaFinding(settings, check.why);
        return finding === null ? FULL : { credit: 0, findings: [finding] };
      }
      if (check.verdict === 'unverified') {
        return {
          credit: UNKNOWN_CREDIT,
          findings: [{ action: 'unverified', code: 'area_unverified', text: check.why }],
        };
      }
    }
    return FULL;
  };

  const used = assessedFacts(settings);
  const criteria = ORDER.filter((key) => used.includes(key)).map((key): CriterionResult => {
    const { state, fact } = view(facts, key, settings);
    const outcome =
      fact === null ? { credit: UNKNOWN_CREDIT, findings: [] } : evaluate(key, fact.value);
    return { key, weight: settings.weights[key], state, fact, ...outcome };
  });

  if (area === null && notAFit === 'outside_service_area') area = judgedOutside();
  return { criteria, area };
}

/** The known facts of `criteria`, in `LEAD_FACT_KEYS` order. */
export function usedFacts(criteria: readonly CriterionResult[]): LeadFact[] {
  return LEAD_FACT_KEYS.flatMap((key) => {
    const fact = criteria.find((entry) => entry.key === key)?.fact;
    return fact ? [fact] : [];
  });
}
