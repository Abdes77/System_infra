// The qualification settings of a tenant's leads (TINB4S02, QINB.64; docs/design/part-36.md D15):
// one zod schema for `tenant.inbox_settings.leads`. Ported from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/settings/src/registry/{qualification,
// scoring}.ts`): the settings the rules of `packages/leads/src/assess` read for a fact this inbox
// keeps (`QUALIFICATION_FACTS`), as camelCase keys with the source's defaults, bounds and choices.
// Labels and help text are not ported (no screen yet), nor the registry machinery
// (`defineCategory`, `setting`, `f.*`): the pattern and its zod parts are those of
// `../ai/settings.ts`. What is left out and why: docs/DECISIONS.md, TINB4S02.
//
// Every string and list is bounded, and the whole value, stored as jsonb, is at most
// `LEAD_SETTINGS_MAX_BYTES` bytes of `leads::text` (the check of migration 3630). That limit comes
// before the length of the lists: about 1,700 postal codes fit beside the defaults.
import { LANGUAGE_PATTERN } from '@erp/config';
import { packFor } from '@erp/country-packs';
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { z } from 'zod';
import { currency, issuesOf, jsonbTextBytes, money, stringList, text } from '../ai/settings.ts';

/** The most bytes of `tenant.inbox_settings.leads` as jsonb text (`octet_length(leads::text)`). */
export const LEAD_SETTINGS_MAX_BYTES = 16_384;

/** US state code → English name (with DC and Puerto Rico), from the US country pack. */
export const US_STATES: Readonly<Record<string, string>> = usStates();
function usStates(): Readonly<Record<string, string>> {
  const us = packFor('US');
  const regions = us.ok ? us.pack.tax?.regions : undefined;
  if (!regions) throw new Error('the US country pack has no regions');
  return Object.freeze(Object.fromEntries(regions.map((r) => [r.code, r.name])));
}

// ---------- shared shapes ----------

const code = (value: string) => ({ message: value, params: { code: value } });
const int = (min: number, max: number) => z.number().int().min(min).max(max);
/** Different values of `values`, at least `min` of them (the source's `f.multiSelect`). */
const choices = <const T extends readonly [string, ...string[]]>(values: T, min = 0) =>
  z
    .array(z.enum(values))
    .min(min)
    .max(values.length)
    .refine((list) => new Set(list).size === list.length, code('duplicate'));

/** What a rule makes of an answer that does not fit (the source's fit actions). */
export const FIT_ACTIONS = ['accept', 'lower_score', 'contact_later', 'disqualify'] as const;
export type FitAction = (typeof FIT_ACTIONS)[number];
const fitAction = z.enum(FIT_ACTIONS);

// ---------- the sections ----------

/** The facts a lead is qualified by. */
export const QUALIFICATION_FACTS = [
  'name',
  'phone',
  'email',
  'address',
  'service',
  'urgency',
  'budget',
  'decisionMaker',
] as const;
export type QualificationFact = (typeof QUALIFICATION_FACTS)[number];

/** A fact that must be known, or `phone_or_email`: one way to reach the customer, whichever. */
export const LEAD_REQUIREMENTS = [...QUALIFICATION_FACTS, 'phone_or_email'] as const;
export type LeadRequirement = (typeof LEAD_REQUIREMENTS)[number];

/** A service by its name in each language, English always (the configuration's language map). */
const service = z.strictObject({
  label: z
    .record(z.string().max(20).regex(LANGUAGE_PATTERN), text(1, 120))
    .refine((label) => Object.hasOwn(label, 'en'), code('en_missing'))
    .refine((label) => Object.keys(label).length <= 10, code('too_big')),
});
const serviceList = z.array(service).max(80);

/** Source: `qualification.service_type.*`. */
const services = z.strictObject({
  /** Services that are a match; empty: any service is, unless it is in `notOffered`. */
  offered: serviceList.default([]),
  /** Services that are never a match. */
  notOffered: serviceList.default([]),
  notOfferedAction: z.enum(['lower_score', 'contact_later', 'disqualify']).default('disqualify'),
});

const POSTAL_CODE = /^\d{5}$/;
const postalCode = z.string().regex(POSTAL_CODE);
const postalCodes = stringList({ max: 2000, itemMax: 5 }).pipe(z.array(postalCode));
const stateCode = z.string().refine((s) => Object.hasOwn(US_STATES, s), code('state'));

/** The source's 500 miles. */
const MAX_RADIUS_KM = 805;

/**
 * Source: `qualification.service_area.*`. `mode` says what a location is held against: `none`,
 * the postal codes served, or a radius (which no rule can measure, as in the source: the location
 * stays unverified). The excluded postal codes, states and places apply in every mode, as in the
 * source; with none of them and mode `none`, every location is accepted.
 */
const serviceArea = z
  .strictObject({
    mode: z.enum(['none', 'postal_codes', 'radius']).default('none'),
    postalCodes: postalCodes.default([]),
    excludedPostalCodes: postalCodes.default([]),
    states: stringList({ max: Object.keys(US_STATES).length, itemMax: 2 })
      .pipe(z.array(stateCode))
      .default([]),
    /** Cities and counties served. */
    places: stringList({ max: 300 }).default([]),
    /** `center`: the postal code the radius is measured from. */
    radius: z
      .strictObject({ center: postalCode, km: int(1, MAX_RADIUS_KM) })
      .nullable()
      .default(null),
    outOfAreaAction: fitAction.default('disqualify'),
  })
  .superRefine((area, ctx) => {
    const missing = (path: string) =>
      ctx.addIssue({ code: 'custom', ...code('required'), path: [path] });
    if (area.mode === 'postal_codes' && area.postalCodes.length === 0) missing('postalCodes');
    if (area.mode === 'radius' && area.radius === null) missing('radius');
  });

const weight = int(0, 100);
/**
 * Source: `qualification.<criterion>.weight`: how much each fact counts, relative to the others.
 * The source scores no name, phone or email, so they start at 0. `decisionMaker` starts at 0 too
 * (10 in the source): a business asks for it, or it is not used (`assessedFacts`).
 */
const weights = z.strictObject({
  name: weight.default(0),
  phone: weight.default(0),
  email: weight.default(0),
  address: weight.default(15),
  service: weight.default(20),
  urgency: weight.default(15),
  budget: weight.default(10),
  decisionMaker: weight.default(0),
} satisfies Record<QualificationFact, z.ZodType>);

/**
 * The source's timelines as four levels: `emergency`; `this_week` is `high`; `this_month` is
 * `normal`; `one_to_three_months` and everything later is `low`.
 */
export const URGENCY_LEVELS = ['low', 'normal', 'high', 'emergency'] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];

/** Source: `qualification.timeline.ideal` (full weight) and `acceptable` (half of it). */
const urgency = z.strictObject({
  ideal: choices(URGENCY_LEVELS, 1).default(['emergency', 'high', 'normal']),
  acceptable: choices(URGENCY_LEVELS).default(['low']),
});

/** What the customer is to the property (the source's roles). */
export const DECISION_ROLES = [
  'homeowner',
  'landlord',
  'property_manager',
  'business_owner',
  'tenant_with_permission',
  'tenant',
  'other',
] as const;
export type DecisionRole = (typeof DECISION_ROLES)[number];

/** Source: `qualification.decision_maker.*`; no part of it applies while the fact is not used. */
const decisionMaker = z.strictObject({
  /** The roles that can approve the work. */
  acceptedRoles: choices(DECISION_ROLES, 1).default([
    'homeowner',
    'landlord',
    'property_manager',
    'business_owner',
  ]),
  /** For every other role. The source's `ask_for_owner`, its default, is `contact_later` here. */
  notDecisionMakerAction: z
    .enum(['accept', 'contact_later', 'disqualify'])
    .default('contact_later'),
});

/** `tenant.inbox_settings.leads`. Every key has a default, so `{}` parses to the defaults. */
export const inboxLeadSettingsSchema = z.strictObject({
  /** Source: the criteria marked `required`. A lead qualifies only when all of these are known. */
  requiredFacts: choices(LEAD_REQUIREMENTS).default(['address', 'service', 'urgency']),
  services: services.prefault({}),
  serviceArea: serviceArea.prefault({}),
  /** Source: `qualification.budget.minimum_usd`; null: no minimum. */
  budgetFloor: money.nullable().default(null),
  /** Source: `qualification.budget.below_minimum_action`. */
  budgetFloorAction: fitAction.default('lower_score'),
  /** The currency a stated budget is read in when no `budgetFloor` names one. */
  currency: currency.default('USD'),
  weights: weights.prefault({}),
  /** Source: `scoring.thresholds.hot`, the band that books a meeting. */
  qualifyingScore: int(0, 100).default(70),
  urgency: urgency.prefault({}),
  decisionMaker: decisionMaker.prefault({}),
});

export type InboxLeadSettings = z.output<typeof inboxLeadSettingsSchema>;
export type InboxLeadSettingsInput = z.input<typeof inboxLeadSettingsSchema>;

/**
 * The facts the leads of a business are assessed by. Who can approve the work counts only for a
 * business that turned it on: the fact is required, or it has a weight. For any other it is not
 * offered to the model, not read, and gives no reason.
 */
export function assessedFacts(
  settings: Pick<InboxLeadSettings, 'requiredFacts' | 'weights'>,
): QualificationFact[] {
  const { requiredFacts, weights } = settings;
  const on = requiredFacts.includes('decisionMaker') || weights.decisionMaker > 0;
  return QUALIFICATION_FACTS.filter((key) => key !== 'decisionMaker' || on);
}

// ---------- parse and read ----------

/**
 * `value` as `InboxLeadSettings`, every missing key filled with its default. Refused with a
 * `ValidationError` whose issues carry the dotted path: a bad value, an unknown key, or a value
 * larger than `LEAD_SETTINGS_MAX_BYTES` once stored (path '', code `too_large`).
 */
export function parseLeadSettings(value: unknown): InboxLeadSettings {
  const tooLarge = (): ValidationError =>
    new ValidationError([
      { path: '', code: 'too_large', message: `over ${LEAD_SETTINGS_MAX_BYTES} bytes` },
    ]);
  // The stored form is never smaller than the compact input: refuse before parsing a huge value.
  if (Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') > LEAD_SETTINGS_MAX_BYTES) {
    throw tooLarge();
  }
  const parsed = inboxLeadSettingsSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(issuesOf(parsed.error));
  if (jsonbTextBytes(parsed.data) > LEAD_SETTINGS_MAX_BYTES) throw tooLarge();
  return parsed.data;
}

export interface LeadSettingsState {
  settings: InboxLeadSettings;
  /** Why the stored value was not used; empty when it was (or when none is stored). */
  issues: ValidationIssue[];
}

/**
 * The tenant's qualification settings. Never throws for a bad stored value: it answers the
 * defaults and the issues. A tenant without a settings row has the defaults. Their version is
 * `tenant.inbox_settings.version`, shared with the bindings and the AI settings.
 */
export async function readLeadSettings(db: TenantDb): Promise<LeadSettingsState> {
  const [row] = await db.read((tx) =>
    tx.query<{ leads: unknown }>(
      'select leads from tenant.inbox_settings where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  try {
    return { settings: parseLeadSettings(row?.leads ?? {}), issues: [] };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { settings: parseLeadSettings({}), issues: error.issues };
  }
}
