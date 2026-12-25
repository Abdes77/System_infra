// From the facts of a lead and the tenant's qualification settings to a score, "qualified" and the
// reasons (TINB4S05, QINB.67). Pure and deterministic: no model, no database, no clock. Ported from
// the owner's Customer-Support repository, `packages/leads/src/assess/assess.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: the source's routing decision, bands, adjustments, report and lead statuses are not
// ported; qualified means every required fact is known, the score reaches `qualifyingScore` and no
// finding disqualifies; the not-a-fit category comes with the call (TINB3's `mark_not_a_fit`); the
// kinds that are never leads are the source's default as a constant; the texts are catalog text.
import type { NotAFitCategory } from '../../ai/contract.ts';
import { inboxText } from '../../text.ts';
import type { LeadAssessment, LeadFact } from '../contract.ts';
import { type InboxLeadSettings, LEAD_REQUIREMENTS, type LeadRequirement } from '../settings.ts';
import {
  type CriterionResult,
  evaluateCriteria,
  type FitFinding,
  notOfferedFinding,
  outOfAreaFinding,
  UNKNOWN_CREDIT,
  usedFacts,
} from './criteria.ts';

/** Kinds that are never leads, whatever their score (the source's `scoring.auto_disqualify`). */
const NEVER_LEADS: ReadonlySet<NotAFitCategory> = new Set([
  'spam',
  'solicitation',
  'job_seeker',
  'wrong_number',
]);

/**
 * The categories a fit rule of the settings decides; the rule applies even when the fact itself
 * was never recorded. `finding` null: the business accepts such a job.
 */
function notAFitRule(
  category: NotAFitCategory,
  settings: InboxLeadSettings,
): { readonly finding: FitFinding | null } | null {
  if (category === 'outside_service_area') {
    const why = inboxText('lead.assess.area.judged');
    return { finding: outOfAreaFinding(settings, why) };
  }
  if (category === 'service_not_offered') return { finding: notOfferedFinding(settings) };
  return null;
}

/** The facts that satisfy a requirement. */
function keysOf(requirement: LeadRequirement): readonly string[] {
  return requirement === 'phone_or_email' ? ['phone', 'email'] : [requirement];
}

export function assessLead(input: {
  readonly facts: readonly LeadFact[];
  readonly settings: InboxLeadSettings;
  readonly notAFit?: NotAFitCategory | null;
}): LeadAssessment {
  const { facts, settings } = input;
  const notAFit = input.notAFit ?? null;
  const { criteria, area } = evaluateCriteria({ facts, settings, notAFit });

  // The weighted share of the facts. With no weight at all nothing is known either way.
  const total = criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  const earned = criteria.reduce((sum, criterion) => sum + criterion.weight * criterion.credit, 0);
  const share = total === 0 ? UNKNOWN_CREDIT : earned / total;
  // Rounded half up after removing floating-point noise (57.5 stays 57.5, not 57.4999...).
  const score = Math.round(Number((share * 100).toFixed(6)));

  const findings = criteria.flatMap((criterion) => criterion.findings);
  const rule = notAFit === null ? null : notAFitRule(notAFit, settings);
  const ruled = rule?.finding;
  if (ruled && !findings.some((entry) => entry.code === ruled.code)) findings.push(ruled);

  const pending = LEAD_REQUIREMENTS.filter(
    (requirement) =>
      settings.requiredFacts.includes(requirement) &&
      !criteria.some((c) => keysOf(requirement).includes(c.key) && c.state === 'known'),
  );
  const label = (requirement: LeadRequirement) => inboxText(`lead.assess.fact.${requirement}`);
  const declined = (requirement: LeadRequirement) =>
    criteria.some(
      (c: CriterionResult) => keysOf(requirement).includes(c.key) && c.state === 'declined',
    );

  // A judgement no fit rule decides: a person looks at it, and until then the lead is not qualified.
  const undecided = notAFit !== null && !NEVER_LEADS.has(notAFit) && rule === null;

  const reasons: string[] = [];
  let disqualifyCode: string | null = null;
  const turnedAway = findings.find((entry) => entry.action === 'disqualify');
  if (notAFit !== null && NEVER_LEADS.has(notAFit)) {
    disqualifyCode = notAFit;
    const category = inboxText(`lead.assess.category.${notAFit}`);
    reasons.push(inboxText('lead.assess.notALead', { category }));
  } else if (turnedAway !== undefined) {
    disqualifyCode = turnedAway.code;
    reasons.push(turnedAway.text);
  } else {
    reasons.push(...findings.map((entry) => entry.text));
    for (const requirement of pending.filter(declined)) {
      reasons.push(inboxText('lead.assess.declined', { detail: label(requirement) }));
    }
    if (undecided) reasons.push(inboxText('lead.assess.review'));
  }

  const reached = score >= settings.qualifyingScore;
  const qualified = disqualifyCode === null && !undecided && pending.length === 0 && reached;
  if (qualified) reasons.push(inboxText('lead.assess.qualified'));
  else if (disqualifyCode === null && pending.length === 0 && !reached) {
    reasons.push(inboxText('lead.assess.scoreTooLow'));
  }

  return {
    facts: usedFacts(criteria),
    score,
    qualified,
    status: disqualifyCode !== null ? 'not_a_fit' : qualified ? 'qualified' : null,
    reasons: [...new Set(reasons)],
    missing: pending.map(label),
    disqualifyCode,
    area,
  };
}
