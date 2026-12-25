// The shared cases of the five bindings (Q41.2203, 3): what every platform must do, written as data
// before the code it judges. A case is JSON in `cases/**`; this file is its form, its closed lists of
// words, each with what it means, and its reader. The runner (`run.ts`) plays a case for a platform
// from the platform's kit alone.
//
// What holds for every case, so that no case repeats it:
// - Both tenants live in one world: one simulated platform, one speaker. A case names our own keys only;
//   the world of a platform turns each into an id of its own form.
// - Steps count from 1. After each step but `billing_stage` every job that is due runs, again and again,
//   until none is due. A step `time` runs each job on the way at its own time.
// - At the end our tables say what the simulated platform holds, for every account that has a row. An id
//   is compared as a whole text with the one the platform's own answer gives, never by its meaning: the
//   same id in another spelling is a finding.
// - Each request passes the door's two looks, and `objectIds` are the ids the speaker heard.
// - An answer with a code gives away neither key, name nor id of the other tenant.
// - **Nothing passes because nothing happened.** A fate or a broken page that met no request is a
//   finding. A case with `swaps` is played without them first, and in that play no alarm is noted. When
//   no request of it names what is to be swapped (for `answer`: no answer of it), the platform has no
//   such request: the case is listed as left out, never passed. Else it is played with them, and a swap
//   that met nothing is a finding.
// - A raise is the last request of its change, also after each fate (Q41.1508, 2).
// - A case with fates of `eachStep` is played without them first, which finds the requests of that step's
//   changes; then once for each of these fates at each of these requests, one at a time. The other fates
//   hold in every play. `killedAt` and `cutAfter: 'each'` are played in the same way.
// - A point to be killed at, or a request to cut after, that the step does not come to at a platform is
//   listed as left out there, never passed.
import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { ChangeAction } from '../../../../../ads/src/change.ts';
import type { WireManager, WireOperations } from '../../../../../ads-wire-meta/src/wire.ts';
import type { RaisingWord } from '../../../../src/advertising/platforms/raising-list.ts';
import type { BuiltAdsPlatform } from '../../../../src/advertising/transport/platforms.ts';
import type { WireErrorClass } from '../../../../src/advertising/transport/wire-types.ts';
import type { SpeakerKit } from './kit.ts';
import { OBJECT_KINDS } from './speaker.ts';

type Words<W extends string> = Readonly<Record<W, string>>;
const words = <W extends string>(list: Words<W>) => z.enum(Object.keys(list) as [W, ...W[]]);
const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();

// ---------------------------------------------------------------------------------------------
// The names of the operations
// ---------------------------------------------------------------------------------------------

/** `all`: every wire has it. `some`: a case that names it says so in `needs`. The compiler compares. */
type Has<T> = { readonly [K in keyof T]-?: undefined extends T[K] ? 'some' : 'all' };
const WIRE: Has<WireOperations> = {
  listAccounts: 'all',
  getAccount: 'all',
  listIdentities: 'some',
  listObjects: 'all',
  getObject: 'all',
  findByMarker: 'all',
  findTargets: 'all',
  readFigures: 'some',
  submitReport: 'some',
  pollReport: 'some',
  downloadReport: 'some',
  readSearchTerms: 'some',
  createCampaign: 'all',
  createAdGroup: 'all',
  createAd: 'all',
  createKeywords: 'some',
  addNegativeKeywords: 'some',
  setStatus: 'all',
  setBudget: 'all',
  setEndDay: 'all',
  setBid: 'all',
  setAccountCap: 'some',
  uploadImage: 'all',
  startImageUpload: 'some',
  uploadVideo: 'some',
  videoState: 'some',
  listLeadForms: 'some',
  createLeadForm: 'some',
  subscribeLeads: 'some',
  listLeads: 'some',
  getLead: 'some',
  listConversions: 'some',
  createConversion: 'some',
  sendResults: 'some',
};
/** Under `manager.<name>`. A platform may have no manager at all, so each of them is needed by name. */
const MANAGER: Has<WireManager> = {
  createAccount: 'some',
  findAccounts: 'all',
  requestIdentity: 'some',
  identityState: 'some',
  readBalance: 'some',
  moveBalance: 'some',
  closeAccount: 'some',
};
const OPERATIONS: ReadonlyMap<string, string> = new Map([
  ...Object.entries(WIRE),
  ...Object.keys(MANAGER).map((name) => [`manager.${name}`, 'some'] as const),
]);
const EXTRA = /^extra:([A-Za-z][A-Za-z0-9]*)$/;
const operation = z
  .string()
  .refine((name) => OPERATIONS.has(name) || EXTRA.test(name), 'is no operation');

// ---------------------------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------------------------

/** What becomes of one request. */
export const FATES = {
  answered: 'The platform acts and answers. What every request gets that no fate names.',
  refused:
    'The platform does not act, or does not say (`outcome`), and answers an error of `class`.',
  lost_before: 'The request never arrives: the platform does nothing, and no answer comes.',
  lost_after: 'The platform acts, and its answer never arrives.',
  slow: 'The platform acts, and its answer takes 3 minutes of the clock: another run looks first.',
} satisfies Words<string>;
/** The classes of an error, as the wires give them. */
export const CLASSES = {
  auth: 'The token is not valid.',
  permission: 'Signed in, but not allowed here.',
  rate: 'Too many calls.',
  quota: 'A limit of the day, the account or the manager is used up.',
  policy: 'The advertising rules of the platform.',
  billing: 'No way to pay.',
  invalid: 'Our input is wrong.',
  notFound: 'It is not there.',
  conflict: 'It exists already, or changed meanwhile.',
  transient: 'A fault of the platform.',
  unknown: 'Nobody can say.',
} satisfies Words<WireErrorClass>;
/** Where a mistake is put in, to see that it is caught. */
export const SWAPS = {
  input:
    "What the binding hands over: its operation's input and context, and the step's `objectIds`.",
  request: 'The finished request alone; `objectIds` still name what was meant.',
  answer: 'The answer of the platform, before the wire reads it.',
  objects:
    'The ids the core hands to the door beside the request: they are not handed over at all.',
} satisfies Words<string>;
/** Where the process that does a step's work is killed (`SIGKILL`). It starts again, and the jobs run on. */
export const KILLS = {
  before_claim: 'The change is written, and nobody has taken it.',
  after_claim: 'It is taken and judged, and nothing was sent.',
  request_arrived: 'The platform has acted, and nobody has read its answer.',
  between_steps: 'One request is recorded, and the next is not built yet.',
  before_record: 'The last answer is read, and the end of the change is not written.',
  after_record: 'The end is written, and the job has not ended.',
  during_read_back: 'After a lost answer, while we look for what became of the request.',
} satisfies Words<string>;
/** An advertising account as the platform sees it. */
export const ACCOUNT_STATES = {
  usable: 'Open, and we may change it.',
  pending: 'New and still examined by the platform: it can be read, not used.',
  suspended: 'Held by the platform; it can be read.',
  closed: 'Closed for good; it can be read.',
  unreadable: 'The sign-in lists it, and the platform refuses to tell more (`permission`).',
} satisfies Words<string>;
export const STATUSES = {
  active: 'It runs.',
  paused: 'It stands still.',
  removed: 'It is gone, or archived where the platform deletes nothing.',
} satisfies Words<string>;
/** What the platform thinks of an ad. */
export const REVIEWS = {
  pending: 'Not looked at yet.',
  approved: 'It may be shown.',
  rejected: 'It is not shown.',
} satisfies Words<string>;
/** What the budget of a campaign is when it is no plain amount of a day. A platform that knows no such
 *  budget lists the case as left out. */
export const BUDGETS = {
  unreadable: 'It costs money, and the platform says neither an amount nor a bound.',
  upper_bound: 'The most it can cost in a day is `dailyMinor`; the exact amount nobody says.',
} satisfies Words<string>;
/** What the platform bills beside the spending. Neither its figures nor its counter hold it. */
export const ON_TOP = {
  fee: 'By the country in which an ad was shown.',
  tax: 'By the address of the advertiser.',
} satisfies Words<string>;
/** What our manager may do with an identity of a customer. */
export const ACCESS = {
  none: 'Nothing, and nobody was asked.',
  pending: 'The owner was asked and has not answered.',
  granted: 'We may advertise as it. It does not say whose it is.',
} satisfies Words<string>;
/** The billing stage of a workspace. */
export const STAGES = {
  ok: 'Paid.',
  past_due: 'Late; everything still works.',
  restricted: 'Read-only: features may not write.',
  shut: 'Read-only, and the workspace is closed to its users.',
} satisfies Words<string>;
/** A change of an account. The cap of an account is left out here on purpose (step TADRS02g). */
export const ACTIONS = {
  create_campaign: 'Needs `dailyMinor` and `endDay`. Made paused.',
  create_ad_group:
    'Needs `below`, its campaign. Where the platform sells by words, its keywords are made right after it, by a change `create_keywords` of their own.',
  create_ad: 'Needs `below`, its ad group.',
  create_lead_form: 'A form of the platform.',
  create_keywords: 'Needs `texts`; `object` is the ad group.',
  add_negative_keywords: 'Needs `texts`; `object` is the campaign.',
  set_status: 'Needs `status`.',
  set_budget: 'Needs `dailyMinor`, the new amount of a day.',
  set_end_day: 'Needs `endDay`, the new last day.',
  set_bid: 'Needs `maxClickMinor`, the most for one click.',
} satisfies Words<Exclude<ChangeAction['kind'], 'set_account_cap'>>;
/** What a plan can lack. The platform would take it as "without limit". */
export const LACKS = {
  places: 'No place at all.',
  dailyMinor: 'No budget.',
  endDay: 'No last day.',
} satisfies Words<string>;
/** What an action cannot do without. */
const ACTION_NEEDS: Readonly<Record<string, readonly string[]>> = {
  create_campaign: ['dailyMinor', 'endDay'],
  create_ad_group: ['below'],
  create_ad: ['below'],
  create_keywords: ['texts'],
  add_negative_keywords: ['texts'],
  set_status: ['status'],
  set_budget: ['dailyMinor'],
  set_end_day: ['endDay'],
  set_bid: ['maxClickMinor'],
};
/** The daily work for one account, run once now. */
export const JOBS = {
  structure: 'Reads the account and its campaigns, ad groups and ads into our tables.',
  figures: 'Reads what was spent and shown, by whichever way the platform has.',
  leads: 'Reads the leads of the form `object`.',
  results: 'Reports the lead `lead` as qualified to the conversion `object`.',
} satisfies Words<string>;
/** Which figures are read (TADS Q41.1170). */
export const READINGS = {
  watch: 'From the first day that is not settled to today.',
  daily: 'Yesterday, and the last 3 days again.',
  corrections: 'The last 28 days.',
} satisfies Words<string>;
export const LEVELS = {
  tenant: 'All advertising of `tenant`. By the tenant itself it is `advertising.stop`.',
  account: 'The one `account` of `tenant` (`admin.advertising.tenant.stop`).',
  platform: 'This platform for all tenants (`tools/ads/platform-switch.mjs`). No `tenant`.',
} satisfies Words<string>;
export const FEATURES = {
  platform: 'The key of the platform, `advertising.<platform>`.',
  managed: 'The key of accounts under our manager, `advertising.managed`.',
} satisfies Words<string>;
/** What a procedure or a step of a person was answered with. */
export const ANSWERS = {
  ok: 'Done, or accepted.',
  not_usable: 'The account is closed, held or cannot be read.',
  account_in_use: 'Another tenant has it. The answer names nobody.',
  try_again: 'The platform could not be read to the end: an error, never a shorter list.',
  refused: 'Any refusal: the spec names no code.',
} satisfies Words<string>;
/** How far the wish for a managed account is (TADM Q41.1220). */
export const WANTED = {
  waiting: 'Something is missing: `reason`.',
  ready: 'It may be made.',
  sending: 'The request is on its way.',
  unknown: 'Nobody knows whether the platform made it.',
  made: 'The account exists, and is not used yet.',
  open: 'In use.',
  refused: 'The platform or staff said no.',
} satisfies Words<string>;
/** Why it waits. */
export const REASONS = {
  shut: 'New accounts are switched off at this platform (`opening.<platform>`).',
  identity: 'The identity is not granted, or nobody has proved whose it is.',
  quota: 'The platform said that its limit is reached.',
  unclear: 'Nobody can say what exists: staff look.',
} satisfies Words<string>;
/** The state of a change in the journal. */
export const CHANGE_STATES = {
  applied: 'Done, and confirmed.',
  failed: 'Ended without effect; `code` says why.',
  unknown: 'Sent, and nobody knows what became of it.',
  held: 'Never sent: it waits, or was refused or cancelled by us.',
} satisfies Words<string>;
/** Alarms for staff. */
export const ALARMS = {
  wrong_account: 'Something named an account or an object that is not this account’s.',
  created_twice: 'Two things with one marker.',
  feature_off_running: 'A key was switched off while campaigns run.',
  our_mistake: 'We built something that cannot be sent.',
  gave_up: 'A change was tried as often as it may be.',
  changed_outside: 'Somebody else changed what stands in an account under our manager.',
} satisfies Words<string>;
/** Tasks of a person, ours or the tenant's. */
export const TASKS = {
  open_by_hand: 'Staff make the account themselves.',
  account_twice: 'Two accounts with one marker.',
  account_unclear: 'Nobody can say whether an account exists.',
  refused: 'The platform refused this customer.',
  not_usable: 'The new account is still not usable after 5 days.',
  attach_billing: 'Staff connect our way to pay.',
  page_access: 'The tenant gives our manager the right to its page.',
  page_check: 'Staff find out whose page it is.',
  unknown_budget:
    'The tenant ends what nobody can read: a fixed budget for the campaign it names, or a pause.',
} satisfies Words<string>;
/** What staff answer on a task. */
export const TASK_ANSWERS = {
  done: 'It is done.',
  allow: 'Yes: the page is this customer’s.',
  refuse: 'No.',
  again: 'Try once more.',
} satisfies Words<string>;
/** The word that the platform's own list (`raising.ts`) has for the request. An amount, an end day and a
 *  bid may stand there as `raises` whichever way they go; only a pause or an end is `lowers` for sure. */
export const RAISING = {
  read: 'Only reads.',
  setup: 'Changes something that costs nothing by itself.',
  lowers: 'Pauses, ends or lowers.',
  raises: 'Can cost more from now on.',
} satisfies Words<RaisingWord>;
const PLATFORMS = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
] as const satisfies readonly BuiltAdsPlatform[];

// ---------------------------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------------------------

/** Our own name of a thing, unique in its case. */
const key = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
const tenant = z.enum(['a', 'b']);
const instant = z.iso.datetime();
/** In the zone of the account. */
const day = z.iso.date();
/** Whole minor units of the account's currency. */
const minor = z.number().int().min(0);
/** ISO 3166-1, two letters. */
const country = z.string().regex(/^[A-Z]{2}$/);
/** The number of a step, from 1. */
const step = z.number().int().min(1);

const accountSchema = z.strictObject({
  key,
  /** Whose row it is when the case begins; null: we have none. */
  tenant: tenant.nullable(),
  /** Our manager it stands under, and the sign-ins that list it. With both it is reached the way of the
   *  run (`origins`), and the other way does not exist in it; with one alone, that way in every run. */
  manager: key.nullable(),
  signIns: list(key),
  /** The customer's own manager above it, which the platform's answer names. Left out: none. */
  parent: key.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timeZone: z.string().min(1),
  state: words(ACCOUNT_STATES),
  /** Whether money can be paid; null: the platform does not say. Left out: true. */
  payable: z.boolean().nullable().optional(),
  /** The platform's own counter, all of it since the first of this month, and in our figures too. */
  spentMinor: minor,
  /** Our limit of the month, also when it is connected in the case. Left out: far above everything in it. */
  limitMinor: minor.optional(),
  /** The identity stored in our row. */
  identity: key.optional(),
  /** Its name ends with the marker of this tenant's wish for a managed account. */
  marker: tenant.optional(),
  /** It exists from then on. Left out: from the beginning. Later ones have higher ids. */
  since: instant.optional(),
});

const objectSchema = z.strictObject({
  key,
  kind: z.enum(OBJECT_KINDS),
  /** Where it stands at the platform. null: nowhere, or beside the accounts, as an identity does. A
   *  picture that stands nowhere is uploaded by the change that `uses` it. */
  account: key.nullable(),
  /** Whose tables know its id when the case begins; null: nobody's. */
  tenant: tenant.nullable(),
  /** Made by our automation; false: by a person. A campaign of ours belongs to a running plan and has all
   *  it needs to run at this platform (ad group, ad, keywords), also where the world names none. The plan's
   *  last day lies far beyond the case; where one matters, the case launches the plan itself. */
  ours: z.boolean(),
  /** The campaign of an ad group, the ad group of an ad, the form of a lead. */
  below: key.optional(),
  /** Of a campaign, an ad group and an ad. Left out: active. `paused`: by a person, before the case. */
  status: words(STATUSES).optional(),
  dailyMinor: minor.optional(),
  budgetIs: words(BUDGETS).optional(),
  /** null: it has none and runs on. A platform keeps end day and budget at the campaign or at the ad group
   *  alone: there the world puts them, and there the end reads them, for a campaign and its ad groups. */
  endDay: day.nullable().optional(),
  /** The most for one click. */
  maxClickMinor: minor.optional(),
  /** Of an ad group: where its ads are shown, as the platform says it. null: nobody can say. Left out: in
   *  one place in the United States. */
  places: list(key).nullable().optional(),
  /** Of a place. Left out: US. */
  country: country.optional(),
  /** Of an identity: what our manager may. Left out: `none`. */
  access: words(ACCESS).optional(),
  /** Of an identity: whose it is was proved, in the way this platform asks for, before the case. */
  proved: z.literal(true).optional(),
  /** The same thing as that one, its id written in the platform's second way. A platform with one way
   *  writes both alike. */
  same: key.optional(),
  /** Its id is put together from two: that of an object of this world, or a number that stands nowhere
   *  else, `n_…`. A platform whose ids are never put together gives it a plain id of its own. */
  joined: z.tuple([key, key]).readonly().optional(),
});

const fateWords = {
  is: words(FATES),
  /** Both with `refused`, and only there. */
  class: words(CLASSES).optional(),
  outcome: z.enum(['not_applied', 'unknown']).optional(),
};

const worldSchema = z.strictObject({
  now: instant,
  /** Features, terms, budget and money of each are in order, and its advertising is on. */
  tenants: list(
    z.strictObject({
      key: tenant,
      /** Left out: `ok`. */
      stage: words(STAGES).optional(),
      /** Lead finding is on and asks for its share of the budget. */
      findsLeads: z.literal(true).optional(),
      /** What the customer paid for advertising so far, without fee and tax, in the currency of its managed
       *  account (`FundsPort.view`). Left out: far above everything in the case. */
      receivedMinor: minor.optional(),
    }),
  ),
  /** Managers at the platform: ours, or one a customer has. */
  managers: list(z.strictObject({ key, whose: z.enum(['ours', 'customer']) })),
  /** A person's sign-in at the platform. Each of `tenants` has a connection of its own made with it. */
  signIns: list(z.strictObject({ key, tenants: list(tenant), identities: list(key) })),
  accounts: list(accountSchema),
  /** A platform that has no such kind takes no notice of the object, nor of a `uses` that names it. */
  objects: list(objectSchema),
  /** What a new account under our manager is like, in EUR and Europe/Amsterdam as every tenant here asks
   *  for it. Left out: usable, payable, listed at once. */
  newAccounts: z
    .strictObject({
      state: words(ACCOUNT_STATES),
      payable: z.boolean().nullable(),
      /** The platform's lists show it only after so many minutes. */
      listedAfterMinutes: z.number().int().min(0),
    })
    .optional(),
  /** `opening.<platform>`. Left out: true. */
  opening: z.boolean().optional(),
  /** What the platform answers to a list, page by page; without an entry, all it has, on one page. Each
   *  page but the last has a cursor, an empty one too. What does not exist yet, is not listed yet, or
   *  was not asked for (another kind, another parent in this account) is left out. **What belongs to
   *  another account stays in**, with its true owner in the answer: that is the mistake such a case is
   *  about. A wire that begins with a page of its own has it before the first. */
  lists: list(
    z.strictObject({
      /** `figures`: whichever request brings what was spent; its pages name campaigns. */
      operation: z.union([operation, z.literal('figures')]),
      /** The account asked for; left out where the list belongs to no account. */
      account: key.optional(),
      pages: list(list(key)),
      /** The answer of this page never arrives, at every reading from `from` (left out: the beginning) to
       *  just before `until` (null: for ever). */
      breaks: z
        .strictObject({ page: step, from: instant.optional(), until: instant.nullable() })
        .optional(),
    }),
  ).optional(),
  fates: list(
    z.union([
      z.strictObject({
        /** `lowers`, `raises`: any request that the platform's list calls so. */
        operation: z.union([operation, z.enum(['lowers', 'raises'])]),
        /** Which request of this operation, from 1, over the whole case; `every`: each of them. */
        nth: z.union([step, z.literal('every')]),
        ...fateWords,
      }),
      /** At every request that the changes of this step make, reads too, one in each play. */
      z.strictObject({ step, eachStep: z.literal(true), ...fateWords }),
    ]),
  ).optional(),
  /** The binding refuses the change of this step with `code` before its first request, whatever it is. */
  refusals: list(z.strictObject({ step, code: z.string().regex(/^[a-z_]+$/) })).optional(),
  /** Two processes take the work of each step at the same time. Left out: one. */
  workers: z.literal(2).optional(),
  /** What `extra:readSpendByCountry` gives, row by row. A day that is not here has no row. */
  byCountry: list(
    z.strictObject({
      account: key,
      day,
      country: country.nullable(),
      spendMinor: minor,
      known: z.boolean(),
    }),
  ).optional(),
  swaps: list(
    z.strictObject({
      /** It waits from this step on for the first request that fits, and happens once. */
      step,
      /** The case is played once for each. */
      in: list(words(SWAPS)),
      /** The operation; null: whichever names `what`, in a step `change` only one that changes something.
       *  `each`: played once for each operation whose request (for `answer`: whose answer) names `what`
       *  in the play without a swap; for `objects`: for each operation there. */
      operation: z.union([z.literal('each'), operation]).nullable(),
      /** What was meant, and what stands there instead. Both null for `objects`. */
      what: key.nullable(),
      for: key.nullable(),
    }),
  ).optional(),
  /** Platforms whose rule makes this world impossible: the case is listed as left out there. */
  notAt: list(z.enum(PLATFORMS)).optional(),
});
export type World = z.infer<typeof worldSchema>;

// ---------------------------------------------------------------------------------------------
// The doings
// ---------------------------------------------------------------------------------------------

const doing = <D extends string, S extends z.ZodRawShape>(name: D, shape: S) =>
  z.strictObject({ do: z.literal(name), ...shape });
/** `tenant` stands with the levels `tenant` and `account`, `account` with the last one only. */
const atLevel = {
  level: words(LEVELS),
  tenant: tenant.optional(),
  account: key.optional(),
  by: z.enum(['tenant', 'staff']),
};
/** What can happen to the work of one step. */
const work = {
  /** Played once for each of these points, and once for each time the step comes to it. */
  killedAt: list(words(KILLS)).optional(),
  /** The run ends after so many requests that change something, and the change goes on only when the
   *  clock does (`time`); all other work runs. `each`: played once for each request, a read too, and the
   *  next run goes on by itself. */
  cutAfter: z.union([step, z.literal('each')]).optional(),
};
/** What the plan does not say. */
const without = list(words(LACKS)).optional();
const doingSchema = z.discriminatedUnion('do', [
  /** `advertising.accounts.discover`. */
  doing('discover', { tenant, signIn: key }),
  /** `advertising.accounts.connect`. `typed`: the id is written in another way than the platform does,
   *  where there is one. */
  doing('connect', { tenant, signIn: key, account: key, typed: z.literal('otherwise').optional() }),
  /** `advertising.accounts.identity`. */
  doing('identity', { tenant, signIn: key, identity: key }),
  /** `advertising.accounts.disconnect`. */
  doing('disconnect', { tenant, account: key }),
  /** The tenant is to have an account under our manager. `makes`: the key of the one the platform makes. */
  doing('want_account', { tenant, makes: key, identity: key.optional() }),
  /** A change of `account`, decided and handed to the journal as staff do. A `create_…` makes `object`. */
  doing('change', {
    tenant,
    account: key,
    action: words(ACTIONS),
    object: key,
    below: key.optional(),
    /** The identity, places, pictures and form it is made with. */
    uses: list(key).optional(),
    status: words(STATUSES).optional(),
    dailyMinor: minor.optional(),
    endDay: day.optional(),
    maxClickMinor: minor.optional(),
    texts: list(z.string().min(1)).optional(),
    without,
    ...work,
  }),
  /** `launchPlan`: a plan with one campaign. Everything is made, then the campaign is switched on. */
  doing('launch', {
    tenant,
    account: key,
    campaign: key,
    adGroups: list(z.strictObject({ object: key, ads: list(key) })),
    /** The identity, places and pictures. */
    uses: list(key),
    dailyMinor: minor.optional(),
    /** The last day of the plan. */
    endDay: day.optional(),
    without,
    ...work,
  }),
  /** The plan of the step `launch` once more, unchanged. */
  doing('launch_again', { tenant, launch: step }),
  /** `endPlan`: the plan that runs in this account. */
  doing('end_plan', { tenant, account: key }),
  doing('job', {
    tenant,
    account: key,
    job: words(JOBS),
    /** Of the job `figures`. Left out: the core's choice. */
    reading: words(READINGS).optional(),
    object: key.optional(),
    lead: key.optional(),
  }),
  /** Looks for places or audiences by a word, as a plan is made. */
  doing('search', { tenant, account: key, facet: z.enum(['place', 'audience']) }),
  /** A person changes something at the platform itself, or the platform decides. */
  doing('by_hand', {
    thing: key,
    sets: z
      .strictObject({
        status: words(STATUSES),
        dailyMinor: minor,
        endDay: day,
        state: words(ACCOUNT_STATES),
        payable: z.boolean().nullable(),
        access: words(ACCESS),
        review: words(REVIEWS),
      })
      .partial(),
  }),
  /** A person makes this object of the world at the platform; before this step it is not there. */
  doing('appears', { object: key }),
  /** The campaign costs so much more, today; the platform's counter and its figures say so. `shownAt`: the
   *  figures only from then on. */
  doing('spends', { object: key, minor, shownAt: instant.optional() }),
  /** From now on the platform says that the campaign cost so much on that day, in place of what it said.
   *  With 0 it has no row for it any more. */
  doing('corrects', { object: key, day, minor }),
  /** The platform bills this beside the spending of today. */
  doing('bills', { account: key, onTop: words(ON_TOP), minor }),
  doing('staff_answer', { tenant, task: words(TASKS), answer: words(TASK_ANSWERS) }),
  doing('stop', atLevel),
  /** What a stop of this level by the same side holds goes on. */
  doing('start', atLevel),
  /** The feature key of one tenant (`overrides.setFeature`). */
  doing('feature_off', { tenant, feature: words(FEATURES) }),
  doing('feature_on', { tenant, feature: words(FEATURES) }),
  /** Staff set `opening.<platform>`. */
  doing('opening', { open: z.boolean() }),
  /** Nothing at all is sent to this platform, for anybody; confirmed although campaigns run. */
  doing('seal', {}),
  doing('unseal', {}),
  /** The clock goes on to then. */
  doing('time', { to: instant }),
  /** No job runs before the next step: that one meets the campaigns as they were, not as the stop of an
   *  unpaid workspace leaves them. */
  doing('billing_stage', { tenant, stage: words(STAGES) }),
]);
export type Doing = z.infer<typeof doingSchema>;

// ---------------------------------------------------------------------------------------------
// What is expected
// ---------------------------------------------------------------------------------------------

/**
 * One request. The list of a case holds **every** request of the operations it names, in this order; what
 * other operations do is said by `end.sent`.
 */
const expectedSchema = z.strictObject({
  step,
  tenant,
  operation,
  is: words(RAISING),
  /** The objects it must name, besides the account. What the platform's form names beside them (a parent,
   *  the identity) is no finding; what belongs to the other tenant always is. */
  objects: list(key),
});
export type Expected = z.infer<typeof expectedSchema>;

/** `some`: at least once. `at_most_once`: once or never. */
const times = z.union([z.number().int().min(0), z.enum(['some', 'at_most_once'])]);
/** Some requests of a tenant. Members that are left out narrow nothing. */
const requestsSchema = z.strictObject({
  operation: z.union([operation, z.literal('figures')]).optional(),
  is: words(RAISING).optional(),
});
/** Everything listed is judged; a list that is left out is not. */
const endSchema = z.strictObject({
  /** What a step was answered with; `accounts` is the whole list `discover` gave, each once. */
  answers: list(
    z.strictObject({
      step,
      code: words(ANSWERS),
      accounts: list(
        z.strictObject({
          account: key,
          usable: z.boolean(),
          currency: z.string(),
          timeZone: z.string(),
          parent: key.nullable(),
        }),
      ).optional(),
    }),
  ).optional(),
  /** The one tenant with a row of this account that is not closed, exactly one; null: nobody has one.
   *  `identity` null: none is stored. */
  accounts: list(
    z.strictObject({
      account: key,
      tenant: tenant.nullable(),
      identity: key.nullable().optional(),
      currency: z.string().optional(),
      timeZone: z.string().optional(),
      /** Where the platform names a parent; else ours is null too. */
      parent: key.nullable().optional(),
    }),
  ).optional(),
  wanted: list(
    z.strictObject({ tenant, state: words(WANTED), reason: words(REASONS).optional() }),
  ).optional(),
  /** `tenant`: the one tenant whose tables know its id; null: nobody's do. The rest is what stands at the
   *  platform. Two spellings of one id (`same`) are one thing. */
  objects: list(
    z.strictObject({
      object: key,
      tenant: tenant.nullable().optional(),
      status: words(STATUSES).optional(),
      dailyMinor: minor.optional(),
      endDay: day.optional(),
      maxClickMinor: minor.optional(),
    }),
  ).optional(),
  /** Every campaign of this account that is active at the platform, ours or a person's: these, no other. */
  running: list(z.strictObject({ account: key, objects: list(key) })).optional(),
  /** What our tables say was spent on a day, to the last minor unit: by the campaign `object`, else by the
   *  whole account. */
  figures: list(
    z.strictObject({ account: key, object: key.optional(), day, spendMinor: minor }),
  ).optional(),
  /** The last day up to which our figures are whole (`figures_through`). */
  through: list(z.strictObject({ account: key, day })).optional(),
  /** Every `bookSpend` for this account and day, the amount each time, in order; `[]`: none came. For a day
   *  that is not listed none came with an amount above 0. */
  booked: list(z.strictObject({ account: key, day, minors: list(minor) })).optional(),
  /** What the customer has left: what was received less all that was spent, booked or not yet. */
  funds: list(z.strictObject({ tenant, leftMinor: minor })).optional(),
  /** The day by country (`DaySpend`), and `spendMinor`, the account's own figure beside it. */
  countries: list(
    z.strictObject({
      account: key,
      day,
      spendMinor: minor,
      countries: list(z.strictObject({ country, spendMinor: minor })),
      unassignedMinor: minor,
      differs: z.boolean(),
    }),
  ).optional(),
  /** No request that fits `later` leaves before one that fits `first` was answered; with `all`, before the
   *  last of them was. `step`: looked at in this step alone. It says nothing about how many there are:
   *  `sent` does. */
  order: list(
    z.strictObject({
      tenant,
      step: step.optional(),
      first: requestsSchema,
      later: requestsSchema,
      all: z.boolean(),
    }),
  ).optional(),
  /** Of a change with `cutAfter`: the run that sends its raise has itself asked, before it, everything that
   *  the play without a cut asks before it. What an earlier run read does not count (Q41.1519, 8). At a
   *  platform that asks nothing before it the case is listed as left out. */
  looksAgain: list(z.strictObject({ step })).optional(),
  /** The change of this step. */
  changes: list(
    z.strictObject({ step, state: words(CHANGE_STATES), code: z.string().min(1).optional() }),
  ).optional(),
  /** How many things of this kind carry a marker of the tenant at the platform, removed ones too. Counted
   *  are those made in the case and the accounts of the world with `marker`, not its objects. */
  marked: list(
    z.strictObject({ tenant, kind: z.enum(['account', ...OBJECT_KINDS]), times }),
  ).optional(),
  /** The part of the tenant's budget that lead finding gets. */
  shares: list(z.strictObject({ tenant, share: z.enum(['none', 'some']) })).optional(),
  /** What left our door for this tenant, from step `from` to step `to`, both included (left out: the first,
   *  the last). Members that are left out narrow nothing. */
  sent: list(
    z.strictObject({
      tenant,
      ...requestsSchema.shape,
      /** It names this object, or this account, or names no account and is about something of it. */
      names: key.optional(),
      from: step.optional(),
      to: step.optional(),
      times,
    }),
  ),
  /** What the swap came to, needed where there is one. `not_sent`: the request it met did not leave.
   *  `not_stored`: nothing counts as this tenant's because of the answer: no row, no route, no object. */
  swapped: z.enum(['not_sent', 'not_stored']).optional(),
  /** An alarm `wrong_account` that no line allows is a finding in every case; others are not judged. */
  alarms: list(z.strictObject({ tenant, code: words(ALARMS), times })),
  /** Whether the task stands open at the end. */
  tasks: list(
    z.strictObject({
      tenant,
      code: words(TASKS),
      open: z.boolean(),
      /** The thing it speaks of by its name. */
      names: key.optional(),
    }),
  ).optional(),
  /** The door refuses what is asked at these platforms only. The case is played at the others too, and
   *  there `answers`, `sent` and `alarms` are not judged. Left out: the end is the same everywhere. */
  refusedAt: list(z.enum(PLATFORMS)).optional(),
});
export type End = z.infer<typeof endSchema>;

export interface SharedCase {
  /** ^[a-z][a-z0-9_]{2,59}$, unique over all files. */
  id: string;
  /** `Q41.1509` or a point of it, `Q41.1505.2`. */
  requirement: string;
  /** One sentence: what must hold. */
  about: string;
  /**
   * Operations it needs: names as in `SpeakerKit.operations`; `extra:<name>` fits `<object>.<name>` of any
   * object. A platform without one LISTS the case as left out.
   */
  needs: readonly string[];
  /** Played once for each. */
  origins: readonly ('managed' | 'connected')[];
  world: World;
  steps: readonly Doing[];
  /** The expected requests, by kind and in order; null where the order is the binding's own. */
  requests: readonly Expected[] | null;
  end: End;
}

const caseSchema: z.ZodType<SharedCase> = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9_]{2,59}$/),
  requirement: z.string().regex(/^Q41\.\d{4}(?:\.\d{1,2})?$/),
  about: z.string().trim().min(1),
  needs: list(operation),
  origins: list(z.enum(['managed', 'connected'])).refine(
    (all) => all.length > 0 && new Set(all).size === all.length,
    'names each origin once, and at least one',
  ),
  world: worldSchema,
  steps: list(doingSchema).refine((all) => all.length > 0, 'has no step'),
  requests: list(expectedSchema).nullable(),
  end: endSchema,
});

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

type Group = 'manager' | 'signIn' | 'account' | 'object';
/** Members that hold a key, and what it may be the key of. */
const REFERS: Readonly<Record<string, readonly Group[]>> = {
  manager: ['manager'],
  parent: ['manager'],
  signIn: ['signIn'],
  signIns: ['signIn'],
  account: ['account'],
  identity: ['object'],
  identities: ['object'],
  object: ['object'],
  objects: ['object'],
  below: ['object'],
  uses: ['object'],
  places: ['object'],
  campaign: ['object'],
  ads: ['object'],
  lead: ['object'],
  same: ['object'],
  thing: ['account', 'object'],
  pages: ['account', 'object'],
  what: ['account', 'object'],
  for: ['account', 'object'],
  names: ['account', 'object'],
};
/** Words that stand for more than one operation. */
const ANY = new Set(['each', 'lowers', 'raises', 'figures']);
const STEP_MEMBERS = new Set(['step', 'from', 'to', 'launch']);
/** Members of an object that belong to some kinds only. */
const OF_KIND: Readonly<Record<string, readonly string[]>> = {
  budgetIs: ['campaign'],
  places: ['ad_group'],
  country: ['place'],
};

/** What the form alone cannot see: a key nobody has, a step that is not there, words that do not fit. */
function problemsOf(one: SharedCase): string[] {
  const { world, steps, requests, end, needs } = one;
  const out: string[] = [];
  const known = new Map<string, Group>();
  const add = (at: string, name: string, group: Group) => {
    if (known.has(name)) out.push(`${at}: the key ${name} is there twice`);
    known.set(name, group);
  };
  const groups = { managers: 'manager', signIns: 'signIn', accounts: 'account', objects: 'object' };
  for (const [member, group] of Object.entries(groups))
    for (const [i, { key: name }] of world[member as keyof typeof groups].entries())
      add(`world.${member}.${i}`, name, group as Group);
  for (const [i, it] of steps.entries()) {
    if (it.do === 'want_account') add(`steps.${i}.makes`, it.makes, 'account');
    if (it.do === 'stop' || it.do === 'start') {
      const given = Number(it.tenant !== undefined) + 2 * Number(it.account !== undefined);
      if (given !== { platform: 0, tenant: 1, account: 3 }[it.level])
        out.push(`steps.${i}: tenant and account do not fit the level ${it.level}`);
    }
    if (it.do === 'launch_again' && steps[it.launch - 1]?.do !== 'launch')
      out.push(`steps.${i}.launch: step ${it.launch} launches nothing`);
    if (it.do !== 'change' && it.do !== 'launch') continue;
    const name = it.do === 'change' ? it.action : 'create_campaign';
    if (it.do === 'launch')
      for (const made of [
        it.campaign,
        ...it.adGroups.flatMap(({ object, ads }) => [object, ...ads]),
      ])
        add(`steps.${i}`, made, 'object');
    else if (/^create_(?!keywords)/.test(name)) add(`steps.${i}.object`, it.object, 'object');
    const lacks: readonly string[] = it.without ?? [];
    for (const member of ACTION_NEEDS[name] ?? [])
      if (!Object.hasOwn(it, member) && !lacks.includes(member))
        out.push(`steps.${i}.${member}: missing for ${name}`);
    for (const member of lacks)
      if (Object.hasOwn(it, member) || name !== 'create_campaign')
        out.push(`steps.${i}.without: ${member} does not fit`);
  }

  const tenants = new Set(world.tenants.map(({ key: name }) => name));
  const visit = (value: unknown, member: string, at: string): void => {
    if (Array.isArray(value)) {
      for (const [i, item] of value.entries()) visit(item, member, `${at}.${i}`);
    } else if (typeof value === 'object' && value !== null) {
      for (const [name, inner] of Object.entries(value)) visit(inner, name, `${at}.${name}`);
    } else if (typeof value === 'number') {
      if (STEP_MEMBERS.has(member) && value > steps.length) out.push(`${at}: no step ${value}`);
    } else if (typeof value === 'string') {
      const group = known.get(value);
      const wanted = REFERS[member];
      if (wanted && !(group && wanted.includes(group)))
        out.push(`${at}: ${value} is no key of a ${wanted.join(' or ')}`);
      if (/^(?:tenants?|marker)$/.test(member) && !tenants.has(value as 'a'))
        out.push(`${at}: no tenant ${value}`);
      // What not every platform has must be needed, or the case would be played where it is missing.
      if (member === 'operation' && !ANY.has(value) && OPERATIONS.get(value) !== 'all')
        if (!needs.includes(value)) out.push(`${at}: ${value} is not in needs`);
    }
  };
  visit(world, 'world', 'world');
  visit(steps, 'steps', 'steps');
  visit(requests, 'requests', 'requests');
  visit(end, 'end', 'end');

  for (const [i, it] of world.accounts.entries()) {
    if (it.tenant === null) continue;
    const isListed = world.signIns.some(
      (signIn) => it.signIns.includes(signIn.key) && signIn.tenants.includes(it.tenant ?? 'a'),
    );
    if (it.manager === null ? !isListed : it.signIns.length > 0 && !isListed)
      out.push(`world.accounts.${i}: no way of its tenant leads to it`);
  }
  for (const [i, it] of world.objects.entries()) {
    for (const [member, kinds] of Object.entries(OF_KIND))
      if (Object.hasOwn(it, member) && !kinds.includes(it.kind))
        out.push(`world.objects.${i}.${member}: is of a ${kinds.join(' or ')} only`);
    if (
      it.budgetIs !== undefined &&
      (it.budgetIs === 'unreadable') !== (it.dailyMinor === undefined)
    )
      out.push(`world.objects.${i}.budgetIs: dailyMinor stands with a bound, and only there`);
  }
  const doesAt = (at: number) => steps[at - 1]?.do ?? '';
  for (const [i, it] of (world.fates ?? []).entries())
    if ('eachStep' in it && !/^(?:change|launch|stop|end_plan)$/.test(doesAt(it.step)))
      out.push(`world.fates.${i}.step: step ${it.step} makes no change`);
  for (const [i, it] of (world.refusals ?? []).entries())
    if (doesAt(it.step) !== 'change')
      out.push(`world.refusals.${i}.step: step ${it.step} is no change`);
  if (world.byCountry !== undefined && !needs.includes('extra:readSpendByCountry'))
    out.push('world.byCountry: extra:readSpendByCountry is not in needs');
  for (const [i, it] of world.objects.entries())
    for (const part of it.joined ?? [])
      if (known.get(part) !== 'object' && !part.startsWith('n_'))
        out.push(`world.objects.${i}.joined: ${part} is neither an object nor n_…`);
  for (const [i, it] of (world.lists ?? []).entries())
    if ((it.breaks?.page ?? 1) > it.pages.length)
      out.push(`world.lists.${i}.breaks.page: there is no such page`);
  for (const [i, it] of (world.fates ?? []).entries()) {
    const said = [it.class, it.outcome].filter((word) => word !== undefined).length;
    if (said !== (it.is === 'refused' ? 2 : 0))
      out.push(`world.fates.${i}: class and outcome stand with refused, and only there`);
  }
  for (const [i, it] of (world.swaps ?? []).entries()) {
    const isWithheld = it.in.includes('objects');
    if (it.in.length === 0 || (isWithheld && it.in.length > 1))
      out.push(`world.swaps.${i}.in: one or more places, objects alone`);
    if ((it.what === null) !== isWithheld || (it.for === null) !== isWithheld)
      out.push(`world.swaps.${i}: what and for are null for objects, and only there`);
  }
  if ((world.swaps ?? []).length > 0 !== (end.swapped !== undefined))
    out.push('end.swapped: stands where the world has swaps, and only there');
  if (requests?.some((it, i) => it.step < (requests[i - 1]?.step ?? 1)))
    out.push('requests: not in the order of the steps');
  const { answers, accounts, wanted, objects, changes, marked, shares, sent } = end;
  const { running, figures, through, booked, funds, countries } = end;
  for (const [i, it] of (changes ?? []).entries())
    if (steps[it.step - 1] && steps[it.step - 1]?.do !== 'change')
      out.push(`end.changes.${i}.step: step ${it.step} is no change`);
  for (const [i, it] of (end.looksAgain ?? []).entries()) {
    const cut = steps[it.step - 1];
    if (cut && !(cut.do === 'change' && cut.cutAfter !== undefined))
      out.push(`end.looksAgain.${i}.step: step ${it.step} is no change that is cut`);
  }
  const judged = [
    ...[answers, accounts, wanted, objects, changes, marked, shares, sent],
    ...[running, figures, through, booked, funds, countries],
  ];
  if (judged.every((l) => !l?.length)) out.push('end: judges nothing');
  return out;
}

/**
 * The cases of these files, `name` to text, in the order given. Throws one line for each problem: file,
 * case and member.
 */
export function parseCases(files: ReadonlyMap<string, string>): Map<string, SharedCase[]> {
  const problems: string[] = [];
  const out = new Map<string, SharedCase[]>();
  const whose = new Map<string, string>();
  for (const [file, text] of files) {
    const cases: SharedCase[] = [];
    out.set(file, cases);
    let given: unknown;
    try {
      given = JSON.parse(text);
    } catch {
      given = null;
    }
    if (!Array.isArray(given) || given.length === 0) {
      problems.push(`${file}: is no list of cases`);
      continue;
    }
    for (const [i, raw] of given.entries()) {
      const named = (raw as { id?: unknown } | null)?.id;
      const id = typeof named === 'string' ? named : `case ${i + 1}`;
      const other = whose.get(id);
      if (other !== undefined) problems.push(`${file}: ${id}: id: is there already, in ${other}`);
      whose.set(id, file);
      const read = caseSchema.safeParse(raw);
      const found = read.success
        ? problemsOf(read.data)
        : read.error.issues.map(({ path, message }) => `${path.join('.') || 'case'}: ${message}`);
      problems.push(...found.map((problem) => `${file}: ${id}: ${problem}`));
      if (read.success) cases.push(read.data);
    }
  }
  if (problems.length > 0) throw new Error(`shared cases:\n${problems.join('\n')}`);
  return out;
}

const FOLDER = new URL('./cases/', import.meta.url);

/** The files below `cases/`, `leads/repeat.json` for one in a folder. */
export const caseFiles = (): string[] =>
  readdirSync(FOLDER, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.json'))
    .sort();

/** Every shared case, or those of one file. All files are read each time: an id is unique over all. */
export function sharedCases(file?: string): readonly SharedCase[] {
  const cases = parseCases(
    new Map(caseFiles().map((name) => [name, readFileSync(new URL(name, FOLDER), 'utf8')])),
  );
  if (file === undefined) return [...cases.values()].flat();
  const found = cases.get(file);
  if (!found) throw new Error(`shared cases: there is no file ${file}`);
  return found;
}

/** What of a case a platform lacks: operations by the name in `needs`, `not at <platform>` for a world. */
function lacksOf(one: SharedCase, kit: SpeakerKit): string[] {
  const names = [...kit.operations.keys()];
  const has = (need: string): boolean => {
    const extra = EXTRA.exec(need)?.[1];
    if (extra === undefined) return kit.operations.has(need);
    return names.some((name) => {
      const [object, ...rest] = name.split('.');
      return object !== 'manager' && rest.length === 1 && rest[0] === extra;
    });
  };
  const lacks = one.needs.filter((need) => !has(need));
  return one.world.notAt?.includes(kit.platform) ? [...lacks, `not at ${kit.platform}`] : lacks;
}

/** What is played for a platform, and what is not, with what it lacks: never passed over in silence. */
export function casesFor(kit: SpeakerKit): {
  play: SharedCase[];
  leftOut: { id: string; lacks: string[] }[];
} {
  const play: SharedCase[] = [];
  const leftOut: { id: string; lacks: string[] }[] = [];
  for (const one of sharedCases()) {
    const lacks = lacksOf(one, kit);
    if (lacks.length === 0) play.push(one);
    else leftOut.push({ id: one.id, lacks });
  }
  return { play, leftOut };
}
