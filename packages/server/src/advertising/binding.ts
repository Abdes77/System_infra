// The place every advertising platform plugs into (docs/design/part-41.md 14.8; Q41.1103, Q41.1519). What
// a platform needs beyond its wire it says here as a pure function or a fact; the core alone claims,
// judges, sends and records. A platform that needs none of the optional members leaves them out and is
// carried out by the core's own rules.
//
// A binding is registered through a wrapper only: the shared ground of the bindings (`platforms/`) holds
// the rule about places around `nextStep` and says so with `markWrapped`; a bare binding is refused.
import type {
  AdsPlatform,
  ChangeAction,
  PlanAdGroup,
  PlanCampaign,
  PlanPlace,
  SpendEffect,
} from '@erp/ads';
import { isFeatureKey } from '@erp/config';
import type { Actor, Json, TenantDb } from '@erp/db';
import type { AdsAccountRow } from './accounts/rows.ts';
import type { AdsObjectRow } from './core/objects.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './transport/platforms.ts';
import type {
  AdsWire,
  Page,
  Paged,
  WireContext,
  WireError,
  WireErrorClass,
  WireGoal,
  WireOperation,
} from './wire.ts';

// ---------- a binding ----------

export interface AdsBinding {
  platform: AdsPlatform;
  connectorKey: string;
  /** 'advertising.google' and so on. */
  feature: string;
  wire: AdsWire;
  /** Settings the platform wants that the plan does not name. */
  prepare?(ctx: WireContext, action: ChangeAction): ChangeAction;
  leads: {
    pollMinutes: number;
    /** How the platform is made to tell us of new leads of a Page. Left out: it has no such subscription. */
    subscription?: LeadSubscription;
  } | null;
  results: { waitMinutesAfterClick: number } | null;
  /** The next request of a change, or null when it is finished. Pure. Default: `defaultStep`. */
  nextStep?(
    ctx: WireContext,
    action: ChangeAction,
    facts: ApplyFacts,
    done: readonly StepDone[],
  ): ApplyStep | null;
  /** True: `next` is sent together with `first`, as one change of the platform. Pure. */
  joins?(first: ChangeAction, next: ChangeAction): boolean;
  /** Reads that must agree before a campaign is switched on: before every start, not only the first. Pure. */
  checksBeforeStart?(ctx: WireContext, facts: ApplyFacts): ApplyStep[];
  /** True when two ids name one object. Default: equal text. */
  sameId?(a: string, b: string): boolean;
  /** Pass `objects` also when the request names the account (Microsoft). Default false. */
  namesAlways?: boolean;
  /** Most days in one figures request. Default 30. */
  figureDays?: number;
  /** The platform's own hard limit can be set today. Default false. Needs `capCounter` and `capTraits`. */
  capAvailable?(accountId: string): Promise<boolean>;
  /** What an error means here, before its class is read. Pure. null: the core's own rule. */
  onError?(
    error: WireError,
    at: { operation: string; effect: 'read' | 'change'; origin: 'managed' | 'connected' },
  ): ErrorVerdict | null;
  /** How a request of this platform writes one of our stored ids (`12~3~S`: `12`, `3`): each text stands in
   *  the id as a whole. Pure. Default: `[id]`. Also for the stored identity. */
  namedAs?(id: string): readonly string[];
  /** Which id belongs to which `planKey`, when one request made several objects. Pure. */
  idsOf?(
    done: readonly StepDone[],
    joined: readonly ChangeAction[],
  ): Readonly<Record<string, string>>;
  /** Used instead of `findTargets` for a place. null: the list is not ready, asked again in 1 minute.
   *  `refused`: the change ends with this code, as with `refuse(…)`. `label` is the platform's own text,
   *  word for word, never the plan's. */
  findPlace?(
    db: TenantDb,
    query: { accountId: string; place: PlanPlace },
  ): Promise<{ id: string; label: string; country?: string | null }[] | { refused: string } | null>;
  /** Reads the platform's own country out of the one answer that was taken for a place, or refuses the
   *  place. Pure. `country` null: the answer does not say; a managed account then refuses a place of kind
   *  `platform`. */
  placeFound?(
    found: { id: string; label: string },
    asked: { place: PlanPlace; origin: 'managed' | 'connected' },
  ): { country: string | null } | { refused: string };
  /** A code when this identity may not be used in this account, else null. */
  identityRefusal?(
    stored: string,
    at: {
      origin: 'managed' | 'connected';
      parentExternalId: string | null;
      ourManagerId: string | null;
    },
  ): string | null;
  /** A read that gives names for identities, only to show them; its `keep` gives `{ id, name }[]`.
   *  Called with at most 50 ids. */
  identityNames?(ids: readonly string[]): ApplyStep;
  /** Minutes between the two complete reads that prove an ad was not made. Default: 1. */
  markerSettleMinutes?: number;
  /** A failed check before a start pauses the campaign in the same transaction, whatever our copy says:
   *  where one that was meant to be paused may be running (TikTok). LinkedIn must not set it. */
  pauseAfterFailedCheck?: true;
  /** Ties a result target of ours to an ad group. A change that cannot spend. */
  tieConversion?: WireOperation<{ adGroupId: string; conversionId: string }, { id: string }>;
  /** What an account spent by country and day, for the platform's own fee, in one of the two ways of the
   *  figures: pages, or a report that is asked for and fetched. `days`: the most in one request. */
  countrySpend?: {
    days: number;
    wire:
      | { read: WireOperation<CountrySpendInput, CountrySpendPage> }
      | {
          submit: WireOperation<CountrySpendDays, { reportId: string }>;
          poll: WireOperation<
            { reportId: string },
            { state: 'running' | 'done' | 'failed'; downloadUrl: string | null }
          >;
          download: WireOperation<CountrySpendDays & { downloadUrl: string }, CountrySpendRow[]>;
        };
  };
  /** The smallest amount the platform bills, in minor units: by so much a value read back may be lower than
   *  the one that was sent. Pure. Default: 1. */
  billedUnitMinor?(currency: string): number;
  /** May change until TADSS13b. A read of the counter the platform holds against the account's limit and of
   *  the limit that stands there; its `keep` gives a `CapReading`. */
  capCounter?(ctx: WireContext, facts: ApplyFacts): ApplyStep;
  /** May change until TADSS13b. How the platform's limit behaves. All pure. */
  capTraits?: {
    /** What an account without any limit may spend. */
    withoutLimit: 'endless' | 'nothing';
    /** How far our figures may be behind the counter. */
    figuresLagMinutes: number;
    /** How long after a limit was set the one before it may still be at work. */
    worksAfterMinutes: number;
    /** The least limit that can be written; below it nothing is written. */
    leastLimitMinor(currency: string): number;
    /** The next instant at which the counter begins anew by itself, or null. Left out: never. */
    restartsAt?(now: string, timeZone: string): string | null;
  };
}

/** Read, then judge: both or neither. */
export interface LeadSubscription {
  /** The read that shows which notices our app gets of this Page, to be sent like any other read. Pure. */
  read(identityId: string): ApplyStep;
  /** What to do after that reading. Pure. */
  next(reading: LeadSubscriptionReading): LeadSubscriptionStep;
}
export interface LeadSubscriptionReading {
  identityId: string;
  /** What the operation of `read` answered, unchanged, and not what `keep` made of it. The binding alone
   *  knows its form. */
  answer: unknown;
  /** The instant of the reading. */
  readAt: string;
}
export type LeadSubscriptionStep =
  | { kind: 'nothing' }
  /** `subscribeLeads` is sent with this input within 60 seconds of `readAt`; later it is read again. `seen`:
   *  what was read, which the write must keep. The binding alone knows its form; it is handed on unread. */
  | { kind: 'subscribe'; input: { identityId: string; seen: unknown }; readAt: string }
  /** Also the answer to every unclear reading: nothing is written then. */
  | { kind: 'need'; code: 'lead_subscription' };

export type ErrorVerdict =
  /** A known limit of the platform: `failed` with its code, no `our_mistake`, not counted by the breaker. */
  | { kind: 'plan_limit' }
  /** Somebody must do something; no `our_mistake`, not counted by the breaker. `wait`: the change waits
   *  (`account`), tried again when the need ends, else once in 24 hours. `holds: 'account'`: no other
   *  change of the account but lowering ones is claimed. */
  | {
      kind: 'person';
      who: 'tenant' | 'staff';
      need: string;
      then: 'fail' | 'wait';
      holds: 'change' | 'account';
    }
  /** Says nothing about the account's sign-in: never a step toward `lost_access`. A change ends `failed`. */
  | { kind: 'not_the_account' };

/** The first and the last day asked for, in the account's zone. */
export interface CountrySpendDays {
  from: string;
  to: string;
}
export interface CountrySpendInput extends CountrySpendDays, Page {}
export interface CountrySpendRow {
  /** As the platform writes it; null: it names none. */
  country: string | null;
  day: string;
  spendMinor: number;
  /** Whether a rate may be taken by `country`. False counts as not assigned, at the dearest rate. */
  known: boolean;
}
export interface CountrySpendPage extends Paged<CountrySpendRow> {
  /** What the platform itself says it could assign to no country. */
  unassigned?: readonly { day: string; unassignedMinor: number }[];
}

/** May change until TADSS13b. The counter and the limit of an account as the platform gives them. */
export interface CapReading {
  /** Another id is another counter. */
  counterId: string;
  counterMinor: number;
  /** null: no limit stands there. */
  limitMinor: number | null;
}

// ---------- a step of a change ----------

export type ObjectIdKind =
  | 'campaign'
  | 'ad_group'
  | 'ad'
  | 'keyword'
  | 'lead_form'
  | 'conversion'
  | 'identity'
  | 'place'
  | 'target'
  | 'image'
  | 'video'
  | 'dataset'
  | 'lead'
  | 'report'
  | 'task'
  | 'billing_setup'
  | 'account_budget'
  | 'extension'
  | 'call_to_action';
/** An id of the platform with what it is the id of. */
export interface ObjectId {
  kind: ObjectIdKind;
  id: string;
}

export interface ApplyStep {
  /** ^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$, unique in the change. For one of several objects our id of
   *  the object follows the colon, never a position. */
  key: string;
  operation: WireOperation<unknown, unknown>;
  input: unknown;
  /** Platform ids the request names besides the account, each with its kind. */
  objectIds: readonly ObjectId[];
  /** How a lost answer is cleared up. */
  after: 'marker' | 'value' | 'repeat';
  /** What is kept of the answer: ids and states only, at most 4 KiB. */
  keep(value: unknown): Json;
  /** For a read that proves something: false ends the change as `failed`, `not_confirmed`. */
  expect?(value: unknown): boolean;
  /** An error of one of these classes counts as done. */
  fineWhen?: readonly WireErrorClass[];
  /** Meta: send with this Page's own token. */
  pageId?: string;
  /** Pacing cost; default 1. */
  cost?: number;
  /** The operation's name in `raising.ts`. Must be given for an extra: a `WireOperation` has no name. */
  name?: string;
  /** Must be given, with `name`, when `operation.effect` is `change` and it is not one of `wire.operations`:
   *  true raises spending. Left out: the core throws before anything is sent. */
  raises?: boolean;
  /** `after: 'value'`, and `after: 'repeat'` where it is given (a pause): the read that shows whether this
   *  step took effect; its `expect` decides. Default: `getObject` of the object that **this step** names, not
   *  of the change's. */
  readBack?: ApplyStep;
  /** The read-back is made after a good answer too, and the step is done only when it says yes. It is part of
   *  the step, so nothing follows a raising request. */
  confirm?: true;
  /** When `fineWhen` ended this step: the alarm for staff (a code of the core's list). */
  whenFine?: { alarm: string };
  /** Milliseconds to wait before the same read is asked again; null: go on. The step is not recorded. */
  waitWhen?(value: unknown): number | null;
  /** The answer becomes a row of `ads_assets`, in the transaction that stores the step. */
  asset?: {
    kind: string;
    key: string;
    label: string;
    /** Else the id in `keep`. */
    platformId?: string;
  };
  /** Held in memory for this run only and given as `facts.carried[key]`; never stored, logged or shown. */
  carry?(value: unknown): string;
  /** May change until TADSS13b. The limit this step sets. Every changing step of `set_account_cap` must give it. */
  limitMinor?: number;
}
export interface StepDone {
  key: string;
  value: Json;
  at: string;
}

// ---------- what a step is built from ----------

export interface FactPlace {
  kind: 'platform' | 'radius';
  /** The platform's id; null for a radius. */
  id: string | null;
  /** The platform's own stored answer, never the plan's text. */
  label: string;
  /** The platform's own word, never the plan's; null: nobody can say. */
  country: string | null;
  planCountry: string;
  latitude: number | null;
  longitude: number | null;
  km: number | null;
  excluded: boolean;
}
export interface GroupPlaces {
  /** The platform's id, as in the wire and in `externalId` of the row. null: still to be made. */
  adGroupId: string | null;
  /** null: it is of no plan of ours. */
  planKey: string | null;
  /** null: nobody can say what was sent, and a binding refuses a managed row then. */
  places: readonly FactPlace[] | null;
}

/**
 * Read from the tenant's own rows. `campaign`, `account`, `effect`, `places` and `foundPlaces` are filled
 * before the first `nextStep`; an optional member only for the kinds of change that need it.
 */
export interface ApplyFacts {
  goal: WireGoal | null;
  /** Before the first `nextStep`, with `targeting.places` as the plan has them. */
  campaign: Omit<PlanCampaign, 'adGroups'> | null;
  group: Omit<PlanAdGroup, 'ads'> | null;
  /** Mirror rows: the campaign, its ad groups that are not removed, the object of the change. */
  campaignRow: AdsObjectRow | null;
  adGroupRows: readonly AdsObjectRow[];
  objectRow: AdsObjectRow | null;
  /** Found before: places, targets, pictures, videos, lead forms. Key: `assetKey`. */
  assets: Readonly<Record<string, string>>;
  /** Address or bytes of a file of the tenant, by `fileId`. */
  media: Readonly<Record<string, { mime: string; url: string | null; bytes: Uint8Array | null }>>;
  /** Marker and first 32 characters of the change key. */
  marker: string | null;
  requestId: string;
  /** Before the first `nextStep`, for every kind of change. `spentMinor`: our own figures; 0 when no campaign
   *  ever ran; null: a day is missing. `shareLeftMinor`: the account's share of the funds left, **after** the
   *  reserve for the platform's own fee, so a binding takes nothing off again; null: unknown, or a connected
   *  account. */
  account: {
    origin: 'managed' | 'connected';
    currency: string;
    spentMinor: number | null;
    shareLeftMinor: number | null;
  };
  /** Before the first `nextStep`: what the change does to spending, the kernel's word as the claim kept it;
   *  nobody works it out again. null: nobody judged it, which is the strict side. */
  effect: SpendEffect | null;
  /** Before the first `nextStep`, for a create, a start, a budget and an end day: **every** ad group of the
   *  campaign that is not removed, also one that is still to be made. */
  places?: readonly GroupPlaces[];
  /** Before the first `nextStep`: the platform's own stored answer for each place, by the platform's id. An id
   *  that is not in it has none, and is refused. */
  foundPlaces: Readonly<Record<string, { label: string; country: string | null }>>;
  /** null: nobody told us. Never a guess. `payerName`: from the staff settings, null while there are none. */
  advertiser?: { legalName: string | null; payerName: string | null };
  /** The actions sent together with this one (`joins`). */
  joined?: readonly ChangeAction[];
  /** The plan's language, its part before the first `-`. */
  language?: string;
  /** Different phone numbers of the campaign's ads. */
  phones?: readonly string[];
  /** What `carry` of an earlier step of this run gave, by the step's key. */
  carried?: Readonly<Record<string, string>>;
  /** Our result targets at this account: rows of `ads_assets`, kind `dataset`, key `results:…` (LinkedIn). */
  conversions?: readonly { id: string; kind: 'qualified' | 'won' }[];
  /** May change until TADSS13b. Of the newest complete reading at this claim; `counterAt`: when the counter was
   *  read. null: there is none. */
  cap?: (CapReading & { counterAt: string }) | null;
}

export interface ApplyEnv {
  db: TenantDb;
  actor: Actor;
  account: AdsAccountRow;
  binding: AdsBinding;
  changeId: string;
  facts: ApplyFacts;
  done: readonly StepDone[];
  now(): string;
  /** Milliseconds this run has left. */
  remainingMs(): number;
  priority: 'normal' | 'safety';
  /** Writes one finished step, in its own transaction, before the next is built. */
  record(step: StepDone): Promise<void>;
}

const STEP_KEY = /^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$/;

/** An `ApplyStep` whose functions are checked against the operation's own types. Throws for a key that is none. */
export function applyStep<I, O>(
  step: Omit<ApplyStep, 'operation' | 'input' | 'keep' | 'expect' | 'waitWhen' | 'carry'> & {
    operation: WireOperation<I, O>;
    input: I;
    keep(value: O): Json;
    expect?(value: O): boolean;
    waitWhen?(value: O): number | null;
    carry?(value: O): string;
  },
): ApplyStep {
  if (!STEP_KEY.test(step.key)) throw new TypeError(`no key of a step: ${step.key}`);
  return step;
}

// ---------- registering ----------

export type AdsBindingFault =
  /** It did not go through a wrapper. */
  | 'bare_binding'
  | 'registered_twice'
  /** `ADS_PLATFORMS` has no such platform. */
  | 'not_built'
  | 'unknown_feature'
  | 'other_feature'
  | 'other_connector'
  | 'other_wire'
  | 'figure_days'
  | 'marker_settle_minutes'
  | 'country_spend_days'
  | 'tie_conversion_effect'
  | 'lead_subscription_incomplete'
  | 'cap_incomplete'
  | 'cap_minutes';

/** A binding that may not be registered. It stops the start of the process. */
export class AdsBindingError extends Error {
  readonly code: AdsBindingFault;
  constructor(code: AdsBindingFault, platform: AdsPlatform) {
    super(`advertising binding ${platform}: ${code}`);
    this.name = 'AdsBindingError';
    this.code = code;
  }
}

const bindings = new Map<AdsPlatform, AdsBinding>();
const bareOnes = new WeakMap<AdsBinding, AdsBinding>();

/** For the wrapper of `platforms/` alone: `wrapped` holds `bare` and may be registered. */
export function markWrapped(wrapped: AdsBinding, bare: AdsBinding): void {
  // Else a binding could call itself its own wrapper.
  if (wrapped === bare) throw new AdsBindingError('bare_binding', bare.platform);
  bareOnes.set(wrapped, bare);
}

/** The binding under its wrapper: what a step in doubt is read back with. One without a wrapper, which only a
 *  test can have put there, is its own. */
export function bareOf(binding: AdsBinding): AdsBinding {
  return bareOnes.get(binding) ?? binding;
}

const isWithin = (value: number, least: number, most: number): boolean =>
  Number.isInteger(value) && value >= least && value <= most;

/** Why this binding may not be registered, or null. */
function faultOf(binding: AdsBinding): AdsBindingFault | null {
  const { platform, feature, capTraits } = binding;
  if (!Object.hasOwn(ADS_PLATFORMS, platform)) return 'not_built';
  const known = ADS_PLATFORMS[platform as BuiltAdsPlatform];
  if (!isFeatureKey(feature)) return 'unknown_feature';
  if (feature !== known.feature) return 'other_feature';
  if (binding.connectorKey !== known.connector) return 'other_connector';
  if (binding.wire.platform !== platform) return 'other_wire';
  if (!isWithin(binding.figureDays ?? 30, 1, 90)) return 'figure_days';
  if (!isWithin(binding.markerSettleMinutes ?? 1, 1, 60)) return 'marker_settle_minutes';
  if (!isWithin(binding.countrySpend?.days ?? 1, 1, 90)) return 'country_spend_days';
  if ((binding.tieConversion?.effect ?? 'change') !== 'change') return 'tie_conversion_effect';
  const subscription: Partial<LeadSubscription> | undefined = binding.leads?.subscription;
  if (subscription && !(subscription.read && subscription.next))
    return 'lead_subscription_incomplete';
  // May change until TADSS13b: the two lines about the cap.
  if (binding.capAvailable && !(binding.capCounter && capTraits)) return 'cap_incomplete';
  const minutes = capTraits ? [capTraits.figuresLagMinutes, capTraits.worksAfterMinutes] : [];
  return minutes.every((one) => isWithin(one, 0, 1440)) ? null : 'cap_minutes';
}

/** Called once for each platform at start-up, with a wrapped binding. Throws `AdsBindingError`. */
export function registerAdsBinding(binding: AdsBinding): void {
  const { platform } = binding;
  if (!bareOnes.has(binding)) throw new AdsBindingError('bare_binding', platform);
  if (bindings.has(platform)) throw new AdsBindingError('registered_twice', platform);
  const fault = faultOf(binding);
  if (fault !== null) throw new AdsBindingError(fault, platform);
  bindings.set(platform, binding);
}

/** null: the platform has no binding. Its changes wait and its accounts answer `not_available`. */
export function adsBinding(platform: AdsPlatform): AdsBinding | null {
  return bindings.get(platform) ?? null;
}

/**
 * Test seam: puts this binding, wrapped or not, in the place of the platform's, or removes it with `null`.
 * Refused unless APP_ENV is `test`.
 */
export function setAdsBindingForTests(platform: AdsPlatform, binding: AdsBinding | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setAdsBindingForTests: only with APP_ENV=test');
  }
  if (binding === null) bindings.delete(platform);
  else bindings.set(platform, binding);
}
