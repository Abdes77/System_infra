// What the assessment of a lead takes and answers (TINB4S05, QINB.67). Ported from the owner's
// Customer-Support repository, `packages/core/src/contracts/lead.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: a fact is a key of this inbox with a value and a `quote` (the source's `evidence`), and
// no time stamp; every string is bounded; a budget is an amount in minor units with its currency;
// the assessment has no routing decision, band, report or system fields. The list of facts and the
// urgency levels and the roles are those of `settings.ts`, not a second copy.
import { z } from 'zod';
import { money, text } from '../ai/settings.ts';
import { DECISION_ROLES, QUALIFICATION_FACTS, URGENCY_LEVELS } from './settings.ts';

/** The facts a lead can be assessed by; which of them a business uses: `assessedFacts`. */
export const LEAD_FACT_KEYS = QUALIFICATION_FACTS;
export type LeadFactKey = (typeof LEAD_FACT_KEYS)[number];

export const MAX_VALUE_CHARACTERS = 500;
export const MAX_QUOTE_CHARACTERS = 300;
const MAX_TEXT_CHARACTERS = 300;

/** The facts whose value is one of a list. */
const CHOICES: Readonly<Partial<Record<LeadFactKey, readonly string[]>>> = {
  urgency: URGENCY_LEVELS,
  decisionMaker: DECISION_ROLES,
};

/**
 * One thing the customer said. `value` null: asked, and the customer would not say. A budget is
 * `{ amountMinor, currency }`, an urgency one of `URGENCY_LEVELS`, a decision maker one of
 * `DECISION_ROLES`, every other value a text.
 */
export const LeadFact = z
  .strictObject({
    key: z.enum(LEAD_FACT_KEYS),
    value: z.union([text(1, MAX_VALUE_CHARACTERS), money, z.null()]),
    /** 0 = a guess, 1 = stated outright. */
    confidence: z.number().min(0).max(1),
    /** The words of the conversation that support the value; without them it does not count. */
    quote: text(1, MAX_QUOTE_CHARACTERS).nullable(),
  })
  .superRefine((fact, ctx) => {
    const { key, value } = fact;
    if (value === null) return;
    const fits =
      key === 'budget'
        ? typeof value === 'object'
        : typeof value === 'string' && (CHOICES[key]?.includes(value) ?? true);
    if (!fits) ctx.addIssue({ code: 'custom', message: 'value', path: ['value'] });
  });
export type LeadFact = z.infer<typeof LeadFact>;

/**
 * Is the job inside the service area? `why` is built-in text and never repeats the customer's
 * words, the place or the area.
 */
export const ServiceAreaCheck = z.strictObject({
  verdict: z.enum(['inside', 'outside', 'no_restriction', 'unverified']),
  why: z.string().max(MAX_TEXT_CHARACTERS),
  zip: z.string().max(5).nullable(),
  state: z.string().max(2).nullable(),
});
export type ServiceAreaCheck = z.infer<typeof ServiceAreaCheck>;
export type AreaVerdict = ServiceAreaCheck['verdict'];

const shortTexts = z.array(z.string().min(1).max(MAX_TEXT_CHARACTERS)).max(20);

export const LeadAssessment = z.strictObject({
  /** The facts the rules used (quoted, firm enough, with a value), in `LEAD_FACT_KEYS` order. */
  facts: z.array(LeadFact).max(LEAD_FACT_KEYS.length),
  score: z.number().int().min(0).max(100),
  qualified: z.boolean(),
  /** Null: leave the lead's status as it is. */
  status: z.enum(['qualified', 'not_a_fit']).nullable(),
  reasons: shortTexts,
  /** The required facts not known yet. */
  missing: shortTexts,
  disqualifyCode: z.string().max(40).nullable(),
  /** Null: no address is known and nothing else settled the service area. */
  area: ServiceAreaCheck.nullable(),
});
export type LeadAssessment = z.infer<typeof LeadAssessment>;
