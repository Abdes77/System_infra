# Spec of track TADS: the server core of advertising

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 2, 4, 5 (row and outline TADS), 6 (A1 to A9, A12, A16, A17, A21,
A22), 7, 8.1 to 8.4, 9, 10, 13.3, 14.3 to 14.5 and 14.8, all corrected by section 11. Where the
design and the specs of TADK or TADH differ, **the two specs win**. Step ids: `TADSS01` to
`TADSS33`. Migrations: `4110` to `4116` (block `4110` to `4119`). Branch: `claude/final-build-tads`.
Needs: TADK and TADH in `main`. **Read first** `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks": what the tracks found after this spec was written (the member `endDayMoved` of `GuardItem.since`, Google's budgets below `largestDaily`, end days moved rarely) wins over this file, and the plan says where it differs. The chain rules of this track are `autobuild/CHAIN.md` with the
differences of `autobuild/CHAIN_E.md`.

This track decides what a tenant's advertising may spend and does it: accounts, limits, plans, the
journal of changes, the guard before every change, the figures, the watchdog, the stop switch, and
the first procedures. It calls no advertising platform and no Stripe: every step runs against a
simulated platform. It builds no screen (builder rule 16).

**Words**

- **Account**: one advertising account at a platform. *Managed*: opened and paid by us.
  *Connected*: the tenant's own, reached with the tenant's own sign-in.
- **Item**: a campaign, as the guard sees it (`GuardItem` of `@erp/ads`).
- **Change**: one thing to do at a platform (`Change` of `@erp/ads`). **Journal**: the table
  `tenant.ads_changes`, one row per change.
- **Raising**: a change after which more can be spent (TADK, Q41.120).
- **Safety change**: a change with basis `safety`; it only lowers.
- **Claim**: the transaction in which a change is judged and marked as being sent.
- **In flight**: states `sending` and `unknown`, and `ready` or `waiting` with `partial` true.
- **Mirror**: `tenant.ads_objects`, our copy of what exists at the platform.
- **Binding**: what one platform adds to this core (`AdsBinding`).
- **Step** (of a change): one request. A change has one or more.
- **Figures**: spending, views and clicks per day, as a platform reports them.
- **Settled**: a day whose figures no longer change (TADK, Q41.109).
- **Funds**: advertising money received from the tenant; TADY's ledger, reached through a port.
- **Simulated platform**: `createSimPlatform` of `@erp/ads/simulate` behind TADH's `setFakeWire`.

## Where the track starts

### What must be in `main`, and how step 1 checks it

Step TADSS01 runs a small script (deleted after use) that imports each module and prints the names
it lacks. It needs:

| From | Names |
| --- | --- |
| `@erp/ads` (TADK) | `checkPlan`, `planHash`, `planVersionProblems`, `CAPABILITIES`, `changeKey`, `objectMarker`, `planChanges`, `guardChanges`, `itemAfter`, `worstCase`, `largestDaily`, `largestBudget`, `fundedUntil`, `watchSpend`, `landingUrl`, `parseLanding`; the types of design 14.4 and 14.5 |
| `@erp/ads/simulate` (TADK) | `createSimPlatform` |
| `packages/ads/test/kad1/` (TADK) | `history.ts`, `pipeline.ts`, `cases/`; `tools/kpi/ads-kernel.mjs` |
| `packages/server/src/advertising/transport/index.ts` (TADH) | `sendWire`, `sendDiscovery`, `platformAvailable`, `managerOf`, `setFakeWire`, `noteRate`, `registerPlatformStop`, `sendWireAsPage`, `signedInAccounts`; types `AccountRef`, `SendInput`, `SendAnswer` |
| `transport/wire-types.ts` (TADH) | the first part of the contract file |
| `packages/config/src/features.ts` (TADH) | `advertising.core`, `.google`, `.meta`, `.microsoft`, `.tiktok`, `.linkedin`, `.managed` |
| `packages/api-contract-admin` (TADH) | permissions `advertising.read`, `advertising.money`; router `advertisingManagers` |
| Database (TADH) | `platform.ads_pace`, `ads_holds`, `ads_alarms`, `ads_managers`; `platform_api.ads_alarm_note` |

**A name is missing or differs:** the merged code is the truth. The step looks for the export that
does the same thing, uses its name everywhere, and records the difference in `docs/DECISIONS.md`
("TADS: names that differ from the specs"). If nothing does the same thing, the step stops and
reports to the chain session; it never writes a replacement inside `packages/ads` or `transport/`.
A spec whose *behaviour* differs from this one is reported the same way.

It also looks for four things that may or may not be there, and notes which: `@erp/ads-text` (TADW),
`packages/server/src/advertising/funds/` (TADY), any `packages/ads-wire-*` (the wires), and TINT.

### What exists and is used

- Database: `getTenantDb`, `commitChange`, `writeEvent`, `platformApi` (`@erp/db`), `newId`
  (`@erp/db/id`), `tenant_fn.protect`, the pattern of a route claim in
  `packages/db/migrations/platform/3722_schedule_hook_routes.sql`.
- Jobs: `defineJob`, `defineSchedule`, `onEvent`, `jobEvent`, `enqueueJob` (`@erp/jobs`). A run has
  20 seconds (`RUN_LIMIT_MS`); a queue runs a limited number of jobs per tenant. Jobs of a tenant
  without the job's feature key, or of a closed tenant, are skipped (`packages/jobs/src/run.ts`).
- `SLICE_MS` (`packages/server/src/limits/bulk.ts`); the pattern of a locked counter in
  `workflows/usage.ts`; `tenantAdmins` (`tenant-admins.ts`); `notify`, `defineNotificationKind`
  (`notifications/`); exchange rates through `platform_api.fx_rates_on` and `@erp/money`;
  `canonicalJson` (`@erp/workflow`, subpath `canonical`); `signDownload`
  (`adapters/object-store.ts`); `readConnection` (`connectors/store.ts`).
- Contracts: `packages/api-contract/src/contract/<module>.ts`, handlers in
  `packages/server/src/procedures/<module>.ts`. Staff:
  `packages/api-contract-admin/src/contract.ts`, handlers in
  `packages/server-admin/src/procedures/`, the pattern in `tenant-config.ts`.
- Tests: `packages/server/test/{isolation,isolation-inputs,isolation-jobs}/`,
  `packages/permissions/test/matrix/`, `packages/server/test/billing-stage/matrix.test.ts`,
  `packages/server-admin/test/staff-roles/matrix.test.ts`, `packages/db/test/tenant-rows.ts`.

Not in `main`: the tables of this track, any `advertising.*` procedure or job.

**Folders of this track:** `packages/server/src/advertising/` (files at its root and `core/`,
`accounts/`, `limits/`, `plans/`, `changes/`, `sync/`, `watch/`, `report/`, `locales/`),
`packages/server/src/procedures/advertising/`, `packages/api-contract/src/contract/advertising/`,
`packages/api-contract-admin/src/advertising/`,
`packages/server-admin/src/procedures/advertising/`, `packages/server/test/advertising/` (not its
folders `transport/` and `funds/`).

**Beside this track:** TADY and the five wires may still run. After it: TADM, TADP, TADA, TADI, TADV
wait for it; the bindings wait for TADM.

**Never edited:** `packages/ads*`, `advertising/transport/` (but see Q41.1101),
`advertising/funds/`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`,
`routes/inbox-*.ts`, `templates/crm/**`, `tools/checks/no-crm-code.mjs`, T09F's import code.

**Existing files the track edits.** Step 1 checks the last column again with `git log` over all
remote branches.

| File | Why | Other work there |
| --- | --- | --- |
| `.dependency-cruiser.cjs`, `packages/server/package.json` | `T('ads')` (and `T('ads-text')` when it is in `main`) for `packages/server` | TADW, TADP: one line each |
| `packages/server/src/advertising/transport/wire-types.ts` | One line: it re-exports `../wire.ts` (design 14.3) | TADH, merged |
| `packages/server/src/advertising/transport/{index,connected}.ts`, new `read-back.ts` and `figures-read.ts`, and their tests | TADSS07e alone (leave of the chain session, 29 December 2026): without the feature keys the door also lets out, each for a purpose the caller names and the door checks, the read-back of a pause under way on that one campaign, and the spending figures of an account this workspace holds; nothing else | TADH, closed; TADR edits `{fake,page}.ts` |
| `packages/server/src/advertising/funds/{ledger,types,book,index,staff}.ts`, new `country-fee.ts`, `packages/api-contract-admin/src/advertising/funds.ts` | TADSS22e alone, once TADY is in `main` (rule of the chain session, 30 December 2026): added lines for the kind `country_fee`, which a customer pays as a line of its own. TADSS22f: the kind `fee_back` (our percentage is on the ads only) in new `fee-back.ts`, one call in `sync.ts`, one `export` in `refund.ts` | TADY, closed; chain E fills the port in other files |
| `packages/server/src/jobs/index.ts` | One line for `advertising/jobs.ts`; later tracks add inside that file | TADY has its own line; TINT works there |
| `packages/server/src/procedures/index.ts`, `packages/api-contract/src/contract/index.ts` | One entry `advertising` each | every chain: added lines |
| `packages/server/src/index.ts` | Exports for the staff side | every chain: added lines |
| `packages/jobs/src/registry.ts`, `schedules.ts` | An optional member `due` of a schedule (Q41.1180) | none known; if a branch changes these files, stop and report |
| `packages/api-contract-admin/src/{contract,roles}.ts`, `packages/server-admin/src/procedures/index.ts`, `packages/server-admin/src/audit.ts` | Router, permission, read-only list | TADH merged; TADY: `advertisingFunds` |
| `packages/server-admin/src/procedures/tenants.ts` | `tenants.close` (Q41.1143) | T11F, T12 tracks: small edit |
| `packages/server-admin/src/lifecycle/delete.ts` | One call (Q41.1143) | TADY, chain B's T20E: merge by hand |
| `packages/server-admin/src/fleet/` (the list of rules) | Alert rules (Q41.1183) | TADH merged; T11E: added lines |
| `packages/server-admin/src/restore/outside.ts` | `RESTORE_OUTSIDE` for five tables | several: added lines |
| `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts` | The new tables and functions | many: added lines |
| `packages/i18n/locales/en.json`, `ar-XB.json` | Texts, when the module's own catalog does not hold them | all: added lines |
| `.env.example` | `ADVERTISING_TERMS_READY` | all: added lines |

## Requirements

Money is `bigint` minor units with a currency. A day is `YYYY-MM-DD` in the account's zone, a month
`YYYY-MM`. Paths without a folder are below `packages/server/src/advertising/`. "Alarm" means
Q41.1183.

The requirements of the part (design section 1) this track serves, and where each is mainly met; a
second mention elsewhere only says why a rule exists.

| Part | Here | Part | Here |
| --- | --- | --- | --- |
| Q41.1 budget, start, stop, status, results | Q41.1185 | Q41.7 a versioned plan, only the difference applied | Q41.1163 |
| Q41.3 connected accounts | Q41.1120 | Q41.10 figures daily, at each level | Q41.1170 |
| Q41.5 never over budget or funds; one stop switch | Q41.1135 (limits), Q41.1141 (stop) | Q41.12 every change recorded, undone by staff | Q41.1150 (record), Q41.1165 (undo) |
| Q41.6 guard first, watchdog between, end dates | Q41.1151, Q41.1175, Q41.1164 | Q41.15 one set of figures | Q41.1186 |

### The contract, the binding, one way to send

**Q41.1101 One contract file.** (Part 41, design 14.1 to 14.3) `wire.ts` is
`autobuild/specs/part-41/wire.ts.txt` byte for byte (SHA-256
`c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`). `transport/wire-types.ts`
becomes `export type * from '../wire.ts';` with its comment. A test compares with the contract file:
this copy, and every `packages/ads-wire-*/src/wire.ts` that exists (found by reading the folder, so
a later wire is covered). TADH's own byte test of `wire-types.ts` follows the re-export; the
assertion becomes the stronger one, never a weaker one.

**Q41.1102 The funds port.** `funds-port.ts` holds, word for word, the text of TADY's Q41.523
(`FundsPort`, `registerFundsPort`, `fundsPort`). When TADY is merged first, its file stays and this
track adds nothing. A test compares the interface with design 14.8.

**Q41.1103 The binding.** `binding.ts` holds design 14.8's block and these additions. All added
members are optional, so a platform like the simplest needs none of them:

```ts
export interface AdsBinding {
  platform: AdsPlatform;
  connectorKey: string;
  /** 'advertising.google' and so on. */
  feature: string;
  wire: AdsWire;
  /** Settings the platform wants that the plan does not name. */
  prepare?(ctx: WireContext, action: ChangeAction): ChangeAction;
  leads: { pollMinutes: number } | null;
  results: { waitMinutesAfterClick: number } | null;
  /** The next request of a change, or null when it is finished. Pure. Default: `defaultStep`. */
  nextStep?(
    ctx: WireContext, action: ChangeAction, facts: ApplyFacts, done: readonly StepDone[],
  ): ApplyStep | null;
  /** True: `next` is sent together with `first`, as one change of the platform. Pure. */
  joins?(first: ChangeAction, next: ChangeAction): boolean;
  /** Reads that must agree before a campaign is first switched on. Pure. */
  checksBeforeStart?(ctx: WireContext, facts: ApplyFacts): ApplyStep[];
  /** True when two ids name one object. Default: equal text. */
  sameId?(a: string, b: string): boolean;
  /** Pass `objects` also when the request names the account (Microsoft). Default false. */
  namesAlways?: boolean;
  /** Most days in one figures request. Default 30. */
  figureDays?: number;
  /** The platform's own hard limit can be set today. Default false. */
  capAvailable?(accountId: string): Promise<boolean>;
}
export interface ApplyStep {
  /** ^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$, unique in the change. */
  key: string;
  operation: WireOperation<unknown, unknown>;
  input: unknown;
  /** Platform ids the request names besides the account. */
  objectIds: readonly string[];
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
}
export interface StepDone { key: string; value: Json; at: string }
export interface ApplyFacts {
  goal: WireGoal | null;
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
  marker: string | null; requestId: string;
}
export interface ApplyEnv {
  db: TenantDb; actor: Actor;
  account: AdsAccountRow; binding: AdsBinding;
  changeId: string; facts: ApplyFacts; done: readonly StepDone[];
  now(): string;
  /** Milliseconds this run has left. */
  remainingMs(): number;
  priority: 'normal' | 'safety';
  /** Writes one finished step, in its own transaction, before the next is built. */
  record(step: StepDone): Promise<void>;
}
export function registerAdsBinding(binding: AdsBinding): void;
export function adsBinding(platform: AdsPlatform): AdsBinding | null;
export function applyChange(env: ApplyEnv, change: Change): Promise<
  | { outcome: 'applied'; externalId: string | null; externalIds?: Record<string, string> }
  | { outcome: 'failed' | 'unknown'; error: WireError; step: string }
  /** Nothing is in doubt, but the change is not finished. */
  | { outcome: 'again'; afterMs: number }>;
```

`externalIds` gives the ids of joined changes by their change key. Two bindings of one platform, a
binding with an unknown feature, or one whose `wire.platform` differs throw at start-up. Without a
binding a platform's changes wait and its account cannot be connected (`not_available`).

**Q41.1104 Steps of a change.** (design 11 points 16, 17, 19) `core/steps.ts`, pure: `defaultStep`.
Rules, each a test:
1. The input of a step may use answers of earlier steps. The same `done` gives the same next step.
2. A request that can add spending (`setStatus` active, `setBudget`, `setEndDay`) is **the last
   step** of its change; only `setEndDay` may repeat, once per ad group. `applyChange` enforces this
   for a binding's own `nextStep` too: such a step in a change of another kind, or a further step
   after it, throws before anything is sent.
3. `create_campaign`: find what is missing of places and targets (reads), then `createCampaign`,
   always `paused`. `create_ad_group`: the same for its input. `create_ad`: upload missing pictures
   and videos (`mediaBy` `bytes`, `url`, or `uploadUrl` with `startImageUpload` first), wait for
   `videoState` `ready`, then `createAd`. `create_keywords` and `add_negative_keywords`: parts of at
   most 100, one step per part; each entry's own error is kept.
4. `set_end_day`: one step where the wire takes the whole campaign (Google, Microsoft, LinkedIn);
   one step per ad group at Meta and TikTok, `setEndDay:<n>`, `adGroupIds` with exactly one id. A
   change of which only some steps are done is in flight.
5. `set_status active`: first `checksBeforeStart`, then `setStatus`. The checks are read in the same
   run as the switch; an older `done` entry of a check does not count.
6. `set_budget` goes to the campaign, at LinkedIn to its one ad group (`CAPABILITIES.budgetOn`). Two
   or more ad groups of a budget-on-ad-group campaign: refused with `budget_unclear`.
7. `set_status paused` is one step and needs no other read.
8. Joined changes (`joins`) are sent under the first change. All of them are claimed in one
   transaction and get their state from one outcome.

**Q41.1105 Finding places and targets, and files.** `tenant.ads_assets` keeps what was found or
uploaded per account. `assetKey` = kind + SHA-256 of the canonical description (a place, a facet
with its words, a file id with its ratio). A place: `findTargets`, `kind: 'place'`, query from the
smallest part to the largest, `country` always given; taken only when exactly one answer fits all
parts the plan names, compared without case and marks; else the change fails with `place_unclear`. A
place is never dropped and never widened. A target word without an answer is left out and noted in
the change; when none of a campaign's targets is found, `targets_not_found`. A radius place needs no
search. A file must be a `clean` file of the tenant (`tenant.file_objects`), at most 6 MiB for
`bytes`; a link comes from `signDownload` and lasts one hour. An entry is used for 90 days (places
and targets) or until a create names it `notFound`, then found again.

**Q41.1106 One clock.** `core/clock.ts`: `adsNow()`; every function of this track that decides
anything takes `now`. It can be set only while `APP_ENV=test`. No decision uses `now()` of the
database. A test greps the folders for `Date.now`, `new Date()` and SQL `now()` outside the clock
file, column defaults and lease checks.

**Q41.1107 The one door.** `core/send.ts` is the only file of the product that calls `sendWire` and
`sendWireAsPage`; `accounts/discover.ts` the only one that calls `sendDiscovery`. It exports:
- `runStep(env, step)`, used by `applyChange` only, for any operation;
- `readWire(env, operation, input, objectIds)`: throws when `operation.effect` is not `read`;
- `callWire(env, name, input, objectIds)`: for changes that cannot spend and are not in the journal:
  a closed list by name, `sendResults`, `createConversion`, `subscribeLeads`. Any other name throws.

A test reads all imports, and one proves that each other operation with `effect: 'change'` of a wire
throws in `readWire` and `callWire`. `applyChange` is called by `changes/apply-job.ts` and
`changes/pause-job.ts` only, after a claim.

**Q41.1108 Whose object.** Every call passes `account.load` (reads `ads_accounts` with the tenant's
`db`) and `accountOf` of the wire. `objects` is given when `accountOf` is null **and always at
Microsoft** (`namesAlways`), whose requests may name the account in a header only. `ids` holds every
platform id the step names. `owned(db, accountId, ids)` is true only when **every** id is known for
that tenant and account: a row of `ads_objects` (campaign, ad group, ad, keyword, lead form,
conversion; compared with `sameId`, so Google's `<campaign>~<budget>~<kind>` matches by the number
before the first `~`), the account's `identity_id`, a route of kind `page` or `form` of this
account, an entry of `ads_assets`, or an id that this same change got back in an earlier step. A
Meta dataset and a lead are known through `ads_assets` kinds `dataset` and `lead`, which TADF2 and
TADI write with `noteAsset(tx, …)`. An unknown id is a bug: nothing is sent, alarm `wrong_account`.
An empty list is given only for Meta's `/search` and `/me`. Ids from a job's payload or a
procedure's input are never passed on: they are our ids, and the platform ids are read from the
rows.

**Q41.1109 Reading an outcome.** `core/outcome.ts`, one table, one test per line:

| What happened | Outcome |
| --- | --- |
| `build` throws `TypeError` with a `WireError` as `cause` (Microsoft, TikTok, Meta) | `failed`, that error; nothing was sent |
| `build` throws anything else | our mistake: `failed`, class `invalid`, code `our_mistake`, alarm `our_mistake`; nothing was sent |
| `answered`, `parse` ok | the step is done |
| `answered`, error with `outcome: 'not_applied'` (also Google's `invalid`, which it answers after a harmless read of its own) | `failed` by class (Q41.1155) |
| `answered`, error with `outcome: 'unknown'`; `parse` throws; `lost` | `unknown` |
| The step is a read (or an upload, `after: 'repeat'`) and its answer is lost or unclear | `again` after 1 minute, at most 5 times, then `failed`; nothing at the platform is in doubt |
| `not_sent`, `paced` | `again` after `retryAfterMs`, at least 1 second |
| `not_sent`, `platform_stopped`, `not_available`, `sign_in_again`, `feature_off` | `again` after 10 minutes, the reason stored in `error`; `sign_in_again` also makes the account need the tenant (Q41.1123) |
| `not_sent`, `no_account`, `wrong_account` | `failed`, alarm |

Error class `rate` also calls `noteRate({ platform, accountId, retryAfterMs })` with the platform's
account id. `not_sent` on a later step keeps the finished steps. `WireError.message` is stored for
staff only (1,000 characters) and never given to a tenant procedure, a notification or a log line.

**Q41.1110 Lists with pages.** `sync/pages.ts`, used by every list. An empty page with a
`nextCursor` is not the end. The same cursor back means "not ready": wait 5 seconds or more, by
`again`. The end is `nextCursor: null` only. At most 200 pages in one run and 5,000 in one list,
then `too_large` and an alarm. A list is **complete** only when it reached its end; only a complete
list may say that something is gone.

### Tables

**Q41.1111 Rules for all tables.** Every `tenant.*` table: key starts with `tenant_id`,
`tenant_fn.protect`, `created_at` and `updated_at`, an entry in `TENANT_TABLES` with restore
treatment `keep` (rewinding the journal of money already spent would open the limits), a row factory
in `packages/db/test/tenant-rows.ts`. Foreign ids inside the tenant are checked in code under the
lock. `platform` text is checked against the six keys. Text columns have length checks, `jsonb`
columns a size check (64 KiB; plans 256 KiB). Money is checked ≥ 0. One number per migration file,
so the platform tables of design 7 have numbers of their own.

**Q41.1112 `tenant/4110_ads_accounts.sql`.**
- `tenant.ads_settings` (`tenant_id`): `state` (`off`, `starting`, `on`, `stopping`),
  `only_platform`, `terms_version`, `terms_by`, `terms_at`, `mode` (default `automatic`),
  `budget_minor`, `budget_currency` (what the tenant asked for), `ceiling_minor`,
  `ceiling_currency`, `stopped_at`, `stopped_by`, `stopped_by_staff`, `stop_reason`,
  `domains jsonb`, `bindings jsonb`, `run_role_id` (both for TADI), `version`.
- `tenant.ads_accounts` (`tenant_id, id`): the columns of design 7, and `usable`, `payable`,
  `needs` (code of what the tenant must do, or null), `paused_until_fixed` boolean,
  `spent_archived_minor` (figures older than the kept ones), `opened_at`, `resume_plan jsonb`.
  Unique `(tenant_id, platform, origin)` where active and managed; unique
  `(tenant_id, platform, external_id)` where the account is not closed.

**Q41.1113 `tenant/4111_ads_limits.sql`.** `tenant.ads_limits` (`tenant_id, scope_id`):
`amount_minor`, `currency`, `set_by` (`tenant`, `planner`, `staff`), `set_at`, `peak_month`,
`peak_minor` (highest limit of that month, for Q41.1137). `tenant.ads_months` (`tenant_id, month`):
`currency`, `rates jsonb`.

**Q41.1114 `tenant/4112_ads_changes.sql`.**
- `tenant.ads_plans`, `tenant.ads_plan_versions` (insert only; also `facts jsonb`, the proven claims
  and brands the texts were checked with), columns of design 7.
- `tenant.ads_changes` (`tenant_id, id`), unique `(tenant_id, change_key)`: the columns of design 7,
  and `steps jsonb` (`StepDone[]`), `partial` boolean, `joined_to` (the change it is sent under),
  `raising` boolean, `approved_by`, `approved_at`, `error_message` (staff only), `noted jsonb`.
  Checks: `sent_at` set in `sending`, `unknown` and `applied`; `external_id` only when `applied`.
  Indexes: design 7, and `(tenant_id, account_id) where state in ('sending','unknown')`.

**Q41.1115 `tenant/4113_ads_objects.sql`.** `tenant.ads_objects` and `tenant.ads_budget_days` of
design 7. `ads_objects.kind` also `lead_form`, `conversion`. More columns: `edits jsonb` (instants
of budget edits, last 24 hours), `changed_at` (last change of ours recorded), `first_seen_at`,
`shared_budget_id`, `final_url`, `content_hash`. `tenant.ads_assets`
(`tenant_id, account_id, kind, asset_key`): `platform_id`, `label`, `state` (`ready`, `running`,
`none`), `found_at`; kinds `place`, `target`, `image`, `video`, `dataset`, `lead`.

**Q41.1116 `tenant/4114_ads_figures.sql`.** `tenant.ads_figures` and `tenant.ads_reads` of design 7;
`platform_leads` is `numeric(14,4)` because Google reports fractions. `ads_reads.kind`: `structure`,
`watch`, `daily`, `corrections`; also `wanted_until day` and `complete_at`.

**Q41.1117 `platform/4115_ads_core.sql`.** No role but the owner has rights on the tables;
`erp_client` reaches them through the functions only (`docs/HOWTO.md`, "How to add a definer
function").
- `platform.ads_routes`, `ads_exposure`, `ads_platforms` of design 7. `ads_platforms` also has
  `sealed_at` (Q41.1141) and `breaker_reason`.
- `platform.ads_due` (`tenant_id, kind`): `due_at`; kinds `watch`, `figures`, `structure`,
  `end_days`. A hint only (Q41.1180). `platform.ads_failures` (`id`, `platform`, `tenant_id`, `at`).
- Functions in `platform_api`, each writing only rows of the tenant it is given:
  `ads_route_put(platform, kind, external_id, tenant_id, account_id)` → boolean, false when another
  tenant holds it; for the same tenant the account id is replaced, so a crash between route and row
  cannot lock a tenant out (inside a tenant the unique index of `ads_accounts` decides);
  `ads_route_find(platform, kind, external_id)`;
  `ads_route_remove(platform, kind, external_id, tenant_id)`;
  `ads_due_put(tenant_id, kind, due_at)`; `ads_due_tenants(kind, limit)` → tenant ids, moving each
  `due_at` 10 minutes ahead (`for update skip locked`); `ads_platform_state(platform)` → stopped,
  sealed, breaker, each with the row `all` counted in; `ads_exposure_put(tenant_id, usd_cents)` →
  boolean; `ads_failure_note(platform, tenant_id)` → boolean "the breaker has just opened".
- The closed code list of TADH's `ads_alarm_note` grows by the codes of Q41.1183 (the function is
  replaced with the same signature).
- `RESTORE_OUTSIDE`: `keep` for the five tables. `tenants.delete` removes their rows.

**Q41.1118 `platform/4116_ads_staff_permission.sql`.** Gives `advertising.manage` to the existing
row `owner` of `staff.roles`, once and repeatable, as `1205_fleet_staff_permissions.sql` does.
`support` does not get it.

**Q41.1119 Keeping.** Changes and figures 25 months, reads 90 days, versions of a plan as long as
the plan, plans 25 months after their end. A daily slice of `advertising.end-days` deletes in parts
of 1,000. Before figures of a day are deleted, their account-level sum is added to
`spent_archived_minor` in the same transaction, so that "everything ever spent" never shrinks.
Changes in flight are never deleted.

### Accounts

**Q41.1120 Discover and connect.** (Q41.3) `accounts.discover` reads with `sendDiscovery` and the
connection's row: `listAccounts` (all pages; Google and Microsoft begin with an empty one; at TikTok
also the ids of `signedInAccounts`), then `listIdentities` where the wire has it. The connection
must be the tenant's and of the platform's connector. `accounts.connect` never believes the input:
it reads the account itself (`getAccount` through a discovery request), takes name, currency, zone
and `usable` from the answer, claims the route `account`, then writes the row. Refused:
`account_in_use` (another tenant has the route; the answer names nobody), `not_usable` (closed,
unknown zone), `currency_unknown`. At LinkedIn the zone is `UTC`. A second connect of the same
account gives the same id. The first structure read is queued.

**Q41.1121 Identity.** `accounts.identity` stores the Page, organisation or TikTok identity only
when `listIdentities` of that connection returned it, and claims the route `page` where the platform
is Meta. A Page of another tenant: `account_in_use`.

**Q41.1122 Rows for managed accounts.** `registerManagedAccount(tx, input)` for TADM: the only way a
managed row appears. It refuses a `connectionId`, a second active managed account per platform, a
currency that differs from the tenant's budget, and a route held elsewhere. The route is claimed
before the transaction commits and given back when it rolls back.

**Q41.1123 Life of an account.** `requested` → `active` → `lost_access` → `active`, or `closed`.
Class `auth` or `permission` twice within 10 minutes, or `sign_in_again`: `lost_access`, `needs`
`sign_in`, notification. A connected account in `lost_access` counts in the total with its last
known state (the guard then finds its figures too old). `accounts.disconnect` pauses our campaigns
first and closes the row and gives the route back only when each pause is confirmed; `pausing` says
how many are left. When access is already lost, it closes at once and tells the tenant to pause the
named campaigns by hand. A connected account needs the feature key of its platform; without it the
procedures answer the feature error.

### Limits and money

**Q41.1130 The budget.** (Q41.1) `limits/budget.ts`. `budget.set` stores the wanted amount. It is
**in force** (the row of `ads_limits` with the tenant's id) when: the terms are accepted; and, for
the managed part, the port says `paid`, or `advertising.funds.received` arrives and
`budgetInForce(tx)` gives it. A lower budget is in force at once. The managed part is the budget
less the limits of connected accounts; with no managed account and `advertising.managed` off it is 0
and the port is not called. `setBudget` of the port is called only by a person, only after the terms
are accepted (else it throws `agreement_missing`), outside any transaction. Errors: `ceiling`
(Q41.1134), `below_minimum` (less than 30.4 × the smallest `minDailyUsdCents` of the platforms the
tenant may use, converted, rounded up), `fee_not_set` (from the port, or no port while a managed
part exists), `currency` (the budget's currency differs from the funds or from money spent this
month).

**Q41.1131 Splitting it.** `ads_limits` has one row per account. The sum of the account limits,
converted, is never over the budget: `setAccountLimits(tx, …)` refuses `over_budget`, whoever calls
it (staff, TADP, TADA). When the budget changes, limits keep their shares, rounded down. One account
gets all. A new account gets 0 until somebody splits. A missing row means no limit, so nothing may
spend.

**Q41.1132 Rates of a month.** `ads_months` is written at the first use of a month, in the claim or
the watchdog, from `platform_api.fx_rates_on('ecb', day)`: for each currency of an account the
rate to the budget's currency through the euro, decimal text, 12 digits, rounded **up**. A stored
rate never changes; a currency that appears later is added. No rate younger than 10 days: none is
stored and the guard says `no_rate`. The guard and the watchdog get, per currency, **the higher** of
this and next month's rate.

**Q41.1133 Funds.** Managed accounts read `fundsPort()?.view(tx)` inside the claim, after the locks
of Q41.1151. No port, no funds row, another currency: `funds: null`, and nothing managed may spend.
`budget.get` shows `leftMinor` of the port less what is reported and not booked, never below 0. The
port's months are UTC, ours the account's: nothing here adds the two.

**Q41.1134 The ceiling.** (design 4.9) No own value: 5,000 US dollars a month, converted at today's
rate and rounded down. `budget.set` above it: `ceiling`, and an alarm. Staff with
`advertising.money` set it (`limits.setCeiling`). It is read again in the claim: a budget above a
lowered ceiling counts as the ceiling.

**Q41.1135 What the guard is given.** (Q41.5, Q41.6) `limits/guard-input.ts` builds `GuardInput`
from rows of one transaction. It is the only builder; claim, preview, watchdog and end days use it.
1. `accounts`: every managed account the tenant ever had, closed ones too, and connected accounts
   that are not closed. LinkedIn's zone is `UTC`.
2. `from`: the earliest of the first day not settled and the first day of the week that holds the
   1st of the month. `spentBeforeMinor`: figures before `from` plus `spent_archived_minor`.
3. `items`: one per campaign, `id` = our id of the **campaign's** row also at LinkedIn, whose
   `dailyMinor` and end day come from its ad group and whose status is the campaign's own. A
   LinkedIn campaign group a person made with several campaigns under it: each of those is an item
   of its own, `ours` false. Microsoft's end day is read from the ad groups: the latest one, null
   when one has none. Paused and removed items stay in the list while they have a row in `days` or a
   figure since `from`.
4. `days`, `since`, `edits` are kept with `itemAfter` only (Q41.1153). `since` follows budget
   changes only.
5. A campaign seen for the first time that we did not make: its present budget counts for every day
   since `from`.
6. `figuresReadAt`: `ads_accounts.figures_read_at`, set only by a complete read (Q41.1171).
7. Ads, ad groups and keywords that a change of the list switches on: items without cost,
   `dailyMinor` 0, `lifetimeLeftMinor` 0, `ours` as in the mirror.
8. `inFlight`: every change in flight of the tenant, but not the one being judged, unless one of its
   steps may already have raised. `approved`: keys with `approved_by`.
9. An `objectId` that is null is filled from the journal before the guard runs (`planKey` whole:
   `c1`, `c1/g1`, `c1/g1/a1`; a keyword `c1/g1/<match>:<text>`). The change's key does not change.
10. `funds` of Q41.1133, `total` with rates of Q41.1132.

Shared budgets (`shared_budget_id`) of a person's campaigns count once per campaign, which is the
safe side. A campaign whose budget cannot be read is passed on as unknown, never left out.

**Q41.1136 Exposure.** (design 4.9) For managed accounts, a raising claim converts the tenant's
`fundsNeededMinor` less what is spent (what may still be spent) to US cents, rounded up, and calls
`ads_exposure_put` **before** the claim commits. The function locks the row `all`, refuses when no
ceiling is set or the sum of all tenants would pass it, and writes the higher of old and new. False:
the change goes to `waiting`, reason `exposure`, tried again every 30 minutes, alarm once a day. A
crash leaves the number too high; the daily job writes the exact one, also lower.

**Q41.1137 The breaker.** (design 4.9) Every change that ends `failed` for a class other than
`rate`, `quota`, `auth` and `policy` calls `ads_failure_note`. More than 20 at one platform in 10
minutes over all tenants open the breaker for 60 minutes; one tenant counts for at most 7, so that
no single tenant can stop the others. More than 7 of one tenant stop that tenant's raising changes
at that platform for 60 minutes (read from its own journal). **Any managed account over a limit**
opens the breaker until staff close it: known spending of the month above `peak_minor` of that
month. A connected account over its limit opens it only when all its active campaigns of the month
were ours; otherwise a person spent the money, and only that account is paused. An open breaker is
`stopped` for the guard: lowering goes on. Alarm `breaker`.

### Modes, stops, starting again

**Q41.1140 The tenant's switch.** (Q41.1) `core/state.ts`: `off` → `starting` → `on` → `stopping`
→ `off`. `start` needs the current terms version, a budget wanted, an admin, a billing stage `ok` or
`past_due`, and no stop by staff. It writes the terms (version, person, time) and the audit row in
one transaction, then settles the funds (Q41.1130), then emits `advertising.started { only }`.
`starting` becomes `on` when the budget is in force. A second `start` changes nothing. `stop`
answers at once with the number of campaigns still to pause. `TERMS_VERSION` (`core/terms.ts`) is
`<number>.<fee in basis points>`: a new fee is a new version. The text is a catalog entry marked as
not yet checked by a lawyer; `start` answers `terms_not_ready` in production until
`HUMAN_TODO` 41-11 is done and staff switched it on (`ADVERTISING_TERMS_READY=1`).

**Q41.1141 Stops.** (design 4.7) Levels: tenant, account, platform for all, everything. In one
transaction: note the stop, cancel `proposed`, `waiting` and `ready` changes that are not safety and
not `partial`, write one safety change per active campaign of ours, queue `advertising.pause`. From
that commit on the claim refuses everything but lowering. A `partial` create is finished or left as
it is: it is paused at the platform. A change already sent is read back and, when it switched
something on, answered by a pause. For a platform or everything, the stop is one row in
`ads_platforms`; each tenant's pauses are written by its own next `advertising.watch`, which is made
due at once for every tenant (`ads_due_put` in pages of 100).
**`registerPlatformStop` is not this stop.** TADH's check refuses every request, pauses too. It gets
`sealed_at`: "send nothing at all to this platform", for a leaked credential or an order of the
platform. Sealing with campaigns still running needs a second confirmation flag in the function.

**Q41.1142 Going on after a stop.** A stop by the tenant is ended by an admin of the tenant or
staff; a stop by staff by staff only. Going on: read structure first, then propose
`set_status active` (basis `runner`) for campaigns whose `paused_by` is `safety`, whose plan is
running and who still have an end day ahead (else a new end day first). Each passes the guard like
any raise. Campaigns a person, a policy, the plan or the platform paused stay paused.

**Q41.1143 Unpaid, closed, switched off.** Ads must not run where the tenant cannot stop them.
- Billing stage `restricted` or `shut`: the next `advertising.watch` stops the tenant (cause
  `stopped`, reason `unpaid`); back at `ok`, it may start again. `advertising.stop` and
  `accounts.disconnect` have `lockExempt: true`, so they work in every stage.
- `tenants.close` refuses with `CONFLICT` `advertising_running` while a campaign of ours may be
  active, and makes the staff stop itself, so that a second try a minute later works. The reason:
  jobs of a closed tenant do not run.
- `deleteTenant` calls `advertisingSettled(db)`: no change in flight, nothing active, last figures
  settled; else `advertising_not_settled`, the same code as TADY's.
- A feature key switched off while campaigns run: the next `advertising.watch`, at most 180 minutes
  later, stops the tenant (cause `stopped`, reason `feature_off`) by the same stop as for unpaid: it
  **pauses** the campaigns and never removes one. The alarm `feature_off_running` stands until every
  pause is confirmed. The tenant's own `stop` works without the key. With the key back nothing starts
  by itself: `start` asks the terms, the stage and the money anew, as after `restricted`. Off and on
  again between two watch runs changes nothing. Money that is not spent stays as it is. For the key of
  one platform or of managed accounts the same holds for the accounts that need it. `docs/HOWTO.md`
  still says: stop first, then switch off.
  *(Corrected on 25 December 2026, decision of the chain session. Until then the campaigns ran on to
  their end day with an alarm alone, because the door stopped with the key. In `main` it no longer
  does: a request that only pauses or removes leaves without the key, TADHS16e, `onlyReduces` in
  `transport/reduces.ts`, tested in `send-wire.test.ts` and `managed.test.ts`.)*
- After a database is brought back to an earlier moment: `docs/RUNBOOK.md` gets the order "stop
  everything, read structure, compare, go on".

### The runner

**Q41.1150 The journal.** (Q41.6, Q41.12) `changes/journal.ts`. The only transitions:

| From | To | When |
| --- | --- | --- |
| – | `proposed` | mode `suggest` or `approve` asked for a person |
| – | `ready`, `waiting` | written by a plan, a policy, staff, the runner; `waiting` with a reason (`parent`, `exposure`, `edit_rate`, `limit`, `funds`, `stale`, `account`) |
| `proposed` | `ready`, `cancelled` | approved (never by itself), rejected |
| `waiting` | `ready`, `cancelled` | its reason ended; a stop; the plan moved on |
| `ready` | `sending`, `waiting`, `refused`, `proposed`, `cancelled` | the claim |
| `sending` | `applied`, `failed`, `unknown`, `ready` | the record; `ready` only for `again` |
| `unknown` | `applied`, `ready`, `failed` | the read-back |

Every other one throws. A change with the same key as an existing row is not written again; a row
`failed`, `refused` or `cancelled` may be set back to `ready` only by a new plan version, by staff,
or by the runner of a later day whose basis gives another key. Each transition writes through
`commitChange` with an audit row naming the change, its reason and who decided, never a token or a
platform message. `sending` and `unknown` can never be cancelled.

**Q41.1151 The claim.** (Q41.5, Q41.6; design 4.4) `changes/claim.ts`, one transaction, locks
**always in this order**: `ads_settings` of the tenant `for update`; `ads_months` of this and next
month, as ordered by month; `ads_funding` (through the port's `view`); then `ads_accounts`,
`ads_changes` and `ads_objects` rows by id. Nothing in this track takes them in another order, and a
test records the order of the statements. Then: read the stops, `ads_platform_state`, mode, limits
again; build the guard's input; for a raising change require a fresh copy (Q41.1158); run
`guardChanges` with this change (and its joined ones); exposure. Allowed: `sending`, `attempt + 1`,
`sent_at`, the guard's figures. A change with finished steps that comes back from `again` passes the
claim again. Two workers claiming one change: the second finds it no longer `ready` and stops.

**Q41.1152 The send.** No transaction is open. `advertising.apply` handles the changes of one tenant
one after another. A request is begun only when the run has 17 seconds left (the gate waits 15);
otherwise the job answers `{ again: { afterSeconds: 0 } }`. Safety changes use `priority: 'safety'`
and the job `advertising.pause`. Every finished step is stored before the next is built. A
request that outlives the run (a second try after a `401`) leaves `sending`; Q41.1154 clears it up.

**Q41.1153 The record.** One transaction with the locks of Q41.1151: state, `external_id`, the
mirror row, `ads_budget_days`, `budget_since`, `budget_previous_max`, `edits`, all from
`itemAfter(item, action, { sentAt, confirmedAt, platform, timeZone })` with the stored `sent_at` and
the instant of the answer; event `advertising.change.applied { changeId, accountId, kind }`. The
create of a lead form also claims the route `form`. When this transaction fails, the row stays
`sending` and Q41.1154 finds the truth.

**Q41.1154 Doubt.** (design 4.4) `unknown` after a lost or unreadable answer, or for a row still
`sending` 2 minutes after `sent_at`. The money counts all the time. Read back, by `after` of the
step:
- `marker`: `findByMarker` under the parent, all pages. One: applied with that id. **More than
  one:** the oldest is kept, the others get safety changes `removed`, alarm `created_twice`. None in
  two complete reads at least 60 seconds apart: the step was not done.
- `value`: `getObject` and compare status, budget (a currency without small units may read back
  rounded down at Meta; equal within one whole unit downwards counts) or end day of **every** ad
  group. All as wanted: applied. Some: the missing steps are sent again. An object that a person
  changed meanwhile: `failed`, `changed_outside`.
- `repeat`: send again; the operation only sets a state (places at Microsoft).
- **A pause whose answer was lost is sent again without a look first** (chain session, ruling TADR-E1,
  25 December 2026): once at once, then every minute without an end (Q41.1176), alarm after the third
  try. Only a read that shows it paused makes it done, never the lost answer, and the money counts
  until then; only while the pause is still wanted. Everything that creates, starts, raises or sets a
  budget, an end day or a cap keeps the look before a repeat.

Not done: `ready` with the same key and the steps already finished. At most 5 attempts in all, then
`failed`, alarm `gave_up`. A read-back that fails is tried after 1, 2, 5, 10, then every 30 minutes;
after 24 hours alarm. While a create is `unknown`, nothing under it is sent.

**Q41.1155 After an error.** `rate`: `again` after the wait. `quota`: `again` at the next hour, at
most 24. `transient`: `unknown`, then as above. `auth`, `permission`: Q41.1123, the change waits
(`account`). `billing`: the account's raising changes wait, alarm `billing`. `policy`: `failed`, the
object is marked `rejected` with the reasons, alarm; never sent again unchanged. `invalid`:
`failed`, alarm `our_mistake` when it is a create. `conflict` on a create: read back by marker at
once. `notFound` on a change: read the object's parent list; gone is `failed`, `gone_at_platform`.
Google's partial failure (an ad made, its link not) is `unknown`.

**Q41.1156 Order.** Per tenant: safety first; then lowering; then creates in the order of
`planChanges`; then raising ones, the oldest first. A change whose parent is not there waits
(`parent`). `set_status active` of a new campaign waits until every create under it is at an end,
and is `failed` with `nothing_to_show` unless one ad group has an ad (and a keyword, in search).
`attempt` and age never let a change jump over a stop.

**Q41.1157 When the guard refuses.** `refused` is final for that row. What the runner does next, by
itself, only for its own changes and policies (basis `runner`, `policy`):
- A cut that would allow more (TADK's case E4) or an end day that does not fit: the largest budget
  that fits, `largestBudget`; if that is 0 or below the platform's smallest budget, a pause.
- `next_month_cap` stops an end day from moving: lower the budget to `largestBudget` first, then
  move it.
- A lowering beyond the platform's edit rule: a pause instead. A raise beyond it: `waiting`
  (`edit_rate`) until the rule allows it.
- `no_figures`: `waiting` (`stale`) and a figure read now.

A refusal of a plan's or staff's change is shown with its reasons and the guard's figures, and is
never changed silently. No one, staff included, can lift `refused`.

**Q41.1158 Fresh before raising.** A raising claim needs the campaign's budget, status and end day
read less than 60 minutes ago and figures less than 24 hours old; else it waits (`stale`) and the
read is queued. Before a campaign's first start `checksBeforeStart` runs (Q41.1104, 5): at Microsoft
no campaign goes active before `readTargets` shows the plan's places and `PeopleIn`.

**Q41.1159 Modes and approvals.** (design A9) `automatic` (default), `approve`, `suggest`, per
tenant, overridden per account; only staff set them. A verdict `needs_approval` or `suggested`
makes the row `proposed`. `decideChanges(db, actor, ids, 'approve' | 'reject')`, staff only:
approving sets `approved_by` and `ready`; the guard still decides at the claim. In mode `suggest`
approving is refused (`suggest_only`). A proposal older than 14 days is cancelled.
`proposeChanges(db, actor, changes)` is the one way for TADP, TADA, TADX and staff to hand changes
in: at most 200 at once, each key recomputed with `changeKey` and compared, each account and object
checked to be this tenant's.

### Mirror, plans, end days

**Q41.1160 Reading structure.** `sync/structure.ts`, job `advertising.read-structure`: `getAccount`,
then campaigns, ad groups, ads, keywords, each complete, resumable by `ads_reads.cursor` under a
lease. Microsoft's ad groups are listed per campaign. Rules: a value read is written only when the
list was asked for more than 60 seconds after `changed_at`, and never over a change in flight; an
object missing from a complete list becomes `removed` only after a second complete list 60 seconds
later; an id that differs but is the same object (`sameId`: a person swapped Google's budget)
updates the row and does not make a second one; what we made is recognised by marker **and**
journal, never by name alone, so that a copy a person made is not `ours`. A platform saying
`removed` for archived objects keeps their figures.

**Q41.1161 Changed by somebody else.** Status, budget or end day differ from what the journal last
confirmed. In a **managed** account: cause `changed_outside`, pause the account, alarm; only staff
end it. In a **connected** account: accept it, note it in the account's history, put the new budget
in `days` through `itemAfter`, and set `paused_by` `platform`; a campaign a person paused is never
switched on again by us. A budget raised by a person is judged by the next watchdog run, which is
made due now.

**Q41.1162 Plans.** (Q41.7; design A1) `plans/store.ts`:
`savePlan(db, actor, { planId, plan, facts, source })`: `checkPlan` with the tenant's accounts,
domains (custom domains, sites of `tenant.knowledge_sources`, `ads_settings.domains`) and US dollar
rates; `planVersionProblems` against the version before; `checkAdText` of `@erp/ads-text` for every
ad. Errors are stored with the version and stop a launch, not the saving. The same plan again makes
no version (`planHash`). Without `@erp/ads-text` in `main` every ad has the error
`text_check_missing`; no launch goes round it. `previewPlan`: `planChanges` and the guard's
verdicts, writing nothing.

**Q41.1163 Launch and end.** `launchPlan(db, actor, { planId, version })`: the current version only,
no error, tenant `starting` or `on`. In one transaction: lock `ads_settings`, compute `planChanges`
from the mirror and the journal, write the changes. End days: `fundedUntil` with the plan's
campaigns added as active items, or 35 days ahead for connected accounts. A failed run repeats
without a second object (the keys do not hold the version). `gone_at_platform` is shown, not made
again. `endPlan` pauses what the plan runs and marks it `ended`. One plan runs per tenant and
account at a time.

**Q41.1164 End days.** (design 4.5) `advertising.end-days`, daily per tenant in the hour after 02:00
of the first account's zone, and at `advertising.funds.received`: a running campaign of ours whose
end day is fewer than 21 days ahead gets `set_end_day` to the earlier of `fundedUntil` and 35 days
ahead, never past the plan's own `endDay`, only when that is later than now. Refused: Q41.1157. Null
from `fundedUntil`: pause. `set_end_day` is one change per campaign at every platform. The same job
proposes `set_account_cap` for managed accounts whose binding says `capAvailable`: the account's
share of the funds left, at most once a day and when it differs by 5 % or more; a refusal of the
platform is an alarm and never a reason to raise anything else. It also refreshes exposure
(Q41.1136) and cleans up (Q41.1119).

**Q41.1165 Undo.** (Q41.12) `undoChange(db, actor, changeId)`, staff: from the stored `before`,
basis `undo`, new key. Status, budget, bid and end day are set back; what was created is paused,
never removed; an ad's text is a new ad, so undoing pauses the new one and switches on the old. An
undo passes the mode, so staff's request puts its key into the approved ones; it passes the guard
like every change. Refused: `not_applied`, `changed_since` (a later change of the same object is
applied), `not_undoable` (keywords, caps, lead forms).

### Figures and the watchdog

**Q41.1170 Three kinds of reading.** `sync/figures.ts`, at levels `campaign`, then `ad_group`, `ad`,
`keyword` where the platform has them, in the account's currency.
- `watch`: level `campaign`, from the first day not settled to today; before each watchdog verdict.
- `daily`: after 03:00 of the account's zone: yesterday at all levels, and the last 3 days again.
- `corrections`: weekly the last 28 days; and what was missed, in parts of `figureDays`.

Both ways a wire can work: `readFigures` with pages; or `submitReport`, `pollReport` (wait 20
seconds, then double to 5 minutes, at most 2 hours), `downloadReport` at once, because the link
lives 5 minutes. `done` without a link means no rows. A code "too much data" (Meta `100/1487534`,
`response_too_large`, LinkedIn `truncated`) asks for half of the days, down to one.

**Q41.1171 A complete read.** Rows are staged by `ads_reads.cursor` and written with an upsert by
day, level and id; a day's rows that a **complete** read no longer has are set to 0. Only then
`figures_read_at` = the instant the **first** page was asked for, and `figures_through` the last day
that is over. A read that stopped half-way changes neither. A figure for a campaign not in the
mirror is kept and makes structure due. An unknown currency, a negative or a not whole amount fails
the read.

**Q41.1172 Late and lost days.** (Q41.10) A corrected day replaces the old one. After an
outage: every day since `figures_through`, oldest first, at most 28 days per run. Reports show
`figuresThrough` and never guess.

**Q41.1173 Booking.** For managed accounts, once per settled day, in order, also with 0:
`bookSpend(tx, { accountId, day, spendMinor, currency })` in the transaction that reads the day's
figure; a later correction books again and the port takes the difference. A month's 28-day
correction read comes before its last booking.

**Q41.1175 The watchdog.** (Q41.5; design 4.6) `watch/job.ts`: read `watch` figures and, when older
than 6 hours, structure; build the input; `watchSpend`; act; set `next_watch_at` and `ads_due` from
`nextCheckMinutes` (180, 60 or 15). It runs at once after `advertising.funds.lowered`, a lower
limit, a person's change, and an ended read. When the reading itself fails, `watchSpend` still runs
with the old `figuresReadAt`, so that `blind` is found by the clock and not by a read. `near`: event
`advertising.limit.near { accountId }`, one notification a month and limit.

**Q41.1176 A safety pause.** Verdict `pause`: safety changes for every campaign of ours that may be
active in that account (cause `total`: all accounts; `funds`: all managed ones), written and queued
in one transaction, sent by `advertising.pause` before all other work, with no mode and no fresh
read. A pause that fails or stays unknown is tried again every minute without an end, alarm
`pause_failed` after the third try. A pause is confirmed by reading it back.

**Q41.1177 The end of a safety pause.** `limit`, `total`, `funds`: each watchdog run asks the guard
whether the paused campaigns may start again, one after another; a start needs the worst case to
fit, so it cannot flap within a month. `blind`: when figures are back. `changed_outside`: staff
only. `stopped`: Q41.1142. A paused account is started at most once in 6 hours by itself.

### Jobs, events, alarms

**Q41.1180 Jobs.** `advertising/jobs.ts` registers them; each has the feature `advertising.core`, at
most 4 seconds of work before `again` (a request in progress excepted), and takes only our ids, read
again in the job's own tenant.

| Job | Queue | Started by |
| --- | --- | --- |
| `advertising.pause` | `interactive` | a safety change; every minute while one is open (`runAt`) |
| `advertising.apply` | `automation` | a change that is `ready`; `next_at` of waiting and unknown ones |
| `advertising.watch` | `automation` | due (`watch`) |
| `advertising.end-days` | `automation` | due (`end_days`), `advertising.funds.received` |
| `advertising.read-structure` | `bulk` | due (`structure`, every 6 hours), a raise, a new account |
| `advertising.read-figures` | `bulk` | due (`figures`), one job per tenant, up to 5 accounts at a time |

"Due": `defineSchedule` gets an optional member `due?: (limit: number) => Promise<string[]>`. With
it, a run of the schedule sends jobs only to the tenants it names (still active and with the
feature), at most 200. Without it nothing changes: a test proves existing schedules send the same
jobs. `ads_due` is a hint: a schedule `advertising.sweep` every 30 minutes, without `due`, puts
right for each tenant what is overdue (rows `sending` for 2 minutes, `ready` without a job,
`next_watch_at` in the past). So a lost hint costs 30 minutes at most, and the limits hold without
the watchdog (the guard and the end days).

**Q41.1181 Events.** `advertising.started`, `.stopped { level, cause }`, `.change.applied`,
`.limit.near`: ids and codes only, never an amount, a name or a platform message. Taken by this
track: `advertising.funds.received` (budget in force, end days, waiting starts), `.lowered`
(watchdog), `.failed` (status `needs` `pay`).

**Q41.1182 Notifications.** To `tenantAdmins`, by `defineNotificationKind`, catalog texts in
`locales/en.json`: `advertising.needed` (one thing at a time), `advertising.stopped` (that and why),
`advertising.near` and `advertising.month` (monthly: spent, leads, cost per lead, on the 2nd, only
with complete figures). Payment is TADY's. Each has a `dedupeKey`. No text blames the tenant for a
platform's error, and none holds the platform's own words.

**Q41.1183 Alarms.** `core/alarm.ts`: `adsAlarm(code, { tenantId, platform, accountId, changeId })`:
one log line with ids, TADH's `ads_alarm_note`, and the listener `setAdsAlarm(listener)`, which TADM
connects to its task list. Codes: `wrong_account`, `our_mistake`, `created_twice`, `gave_up`,
`pause_failed`, `breaker`, `over_limit`, `changed_outside`, `ceiling`, `exposure`, `billing`,
`policy`, `lost_access`, `feature_off_running`, `cap_failed`, `too_large`, `place_unclear`. Alert
rules with `defineAlertRule` for `pause_failed`, `over_limit`, `breaker`, `wrong_account` (TADH has
it), `created_twice`, `feature_off_running`; the others are read by TADO.

### Procedures

**Q41.1185 Tenant procedures.** Module `advertising` in `packages/api-contract/src/contract/
advertising/core.ts` and `packages/server/src/procedures/advertising/core.ts`, later tracks add
files beside `core.ts`. Scope tenant, grant `config.edit.workflows`, feature `advertising.core`,
none callable with an API key. "Admin" also checks `tenantAdmins`: the caller must be in the list,
else `FORBIDDEN`. Ids of another tenant: `NOT_FOUND`.

| Procedure | Effect | Input → output |
| --- | --- | --- |
| `budget.get` | read | → `{ budget: { amountMinor, currency } \| null, feeMinor, feePercent, funds: { leftMinor, nextChargeOn, nextChargeMinor } \| null, ceilingMinor, termsVersion }` |
| `budget.set` | spend, admin | `{ amountMinor, currency }` → `{ ok: true, chargeMinor, paymentUrl \| null }` or `ceiling`, `below_minimum`, `fee_not_set`, `currency`, `no_customer` |
| `start` | spend, admin | `{ termsVersion, only? }` → `{ state, paymentUrl \| null }`; `terms_changed`, `terms_not_ready`, `no_budget`, `stopped_by_staff` |
| `stop` | change, lock-exempt | `{ refundNow? }` → `{ state, pausing }`; `refundNow` needs an admin |
| `status` | read | → `{ state, platforms: { platform, state: 'running' \| 'preparing' \| 'waiting_for_you' \| 'not_used' \| 'paused' }[], needs: { code, platform }[], pausedBecause \| null }` |
| `results` | read | `{ from, to, by: 'platform' \| 'day' \| 'ad' }`, ≤ 400 days → `{ rows, figuresThrough, leadsFrom: 'crm' \| 'platform' }` |
| `accounts.connect` | change, admin | `{ connectionId, externalId, parentExternalId \| null }` → `{ accountId }` |
| `accounts.discover` | read | `{ connectionId }` → `{ accounts: { externalId, parentExternalId, name, currency, timeZone, usable, inUse }[], identities: { id, name }[] }`; `inUse` only says "not free" |
| `accounts.identity` | change, admin | `{ platform, connectionId, identityId }` → `{ ok }` |
| `accounts.disconnect` | change, lock-exempt | `{ accountId }` → `{ pausing }` |

`spend` is the effect of that name in `packages/api-contract/src/meta.ts`. `needs` come from the
accounts and from providers (`registerNeeds(provider)`, for TADM and TADY); one per platform, the
most urgent first.

**Q41.1186 The report.** (Q41.15; design A21) `report/report.ts`, one function for tenant and staff:
`ReportRow` has `key`, `label`, `spendMinor`, `feeMinor`, `currency`, `impressions`, `clicks`,
`leads`, `customers`, `costPerLeadMinor`, `costPerCustomerMinor`.
Spending is what the platform charged, unchanged. `by: 'day'` has keys `<day>:<platform>`; views and
clicks are never added over platforms. Rows of another currency are not added; a converted total
exists only with a rate of `ads_months`. Costs are null when the divisor is 0. `feeMinor` is the
fee's percentage of the spending, rounded half away from zero, on managed accounts only. Leads and
customers come from `registerOutcomeFigures(provider)` (TADI, TADC); without it `leadsFrom` is
`platform`, whose fractions are rounded to whole numbers for display and not stored so, and
`customers` is 0. A test adds every row of every view and compares with the account figures: equal
to the last minor unit.

**Q41.1187 Staff procedures.** Router `admin.advertising`; engine functions of `@erp/server` with
`getTenantDb(tenantId)` and the staff actor; the tenant's audit row and the staff audit row. The
staff side holds no key and cannot send: **a staff procedure writes rows and queues a job; it never
waits for a platform.** TADH's `advertisingManagers` and TADY's `advertisingFunds` (when merged) are
mounted here as `managers` and `funds`; the old router names stay as aliases until no caller is
left.

| Procedure | Permission | Does |
| --- | --- | --- |
| `tenant.get` | read | State, budget, limits, accounts, months, needs, worst case |
| `tenant.setMode` | manage | `{ tenantId, accountId?, mode }` |
| `tenant.stop`, `tenant.start` | manage | `{ tenantId, accountId?, reason }`; `start` ends a staff stop or a `changed_outside`; it does not accept terms and does not set a budget |
| `limits.set` | money | `{ tenantId, accountId, amountMinor }`, `over_budget` |
| `limits.setCeiling` | money | `{ tenantId, amountMinor \| null }` |
| `plans.list`, `.get`, `.preview` | read | |
| `plans.save`, `.launch`, `.end` | manage | |
| `changes.list` | read | `{ tenantId, platform?, state?, cursor }`; one tenant (all tenants: TADO) |
| `changes.decide`, `.undo` | manage | |

**Q41.1188 Permission.** `advertising.manage` joins `STAFF_PERMISSIONS` and the role `owner`, with a
label in the staff catalog. It does not give `advertising.money`: who may launch may not raise a
limit. Reads are in `READ_ONLY_PROCEDURES`. Lead values never appear in a staff answer.

**Q41.1189 Exports for later tracks.** `packages/server/src/advertising/index.ts` exports only:
`registerAdsBinding`, `defaultStep`, `applyStep` (a typed maker of `ApplyStep`), `readWire`,
`callWire`, `noteAsset`, `registerManagedAccount`, `setAccountStatus`, `setAccountLimits`,
`proposeChanges`, `decideChanges`, `undoChange`, `savePlan`, `previewPlan`, `launchPlan`, `endPlan`,
`stopAdvertising`, `startAdvertising`, `adsReport`, `figuresOf` (figures by level and days),
`mirrorOf`, `setAdsAlarm`, `registerNeeds`, `registerOutcomeFigures`, `advertisingSettled`,
`adsBinding`. `applyChange`, the claim and `runStep` are not exported; a test proves it.

### Proof

**Q41.1190 The simulated platform.** `packages/server/test/advertising/sim/`: `wire.ts`, an
`AdsWire` for each of the five platforms whose requests go to that platform's real host and name the
account where TADH's second look reads it, with the operation as JSON; `platform.ts`, which reads
the request, keeps names, markers, review and end days, and lets `createSimPlatform` do the
spending. It copies the ways platforms differ, each switchable and each with a test: Google's opaque
ids that change with the budget, one request for ad group and ad, an empty first page; Meta's end
day per ad set, bytes for pictures, budgets read back lower; Microsoft's places in a second request,
end days on ad groups, reports by submit, poll and download, an account named in a header only;
TikTok's cursor stages with the same cursor back, an error inside a `200`, `TypeError` with `cause`;
LinkedIn's budget on the ad group and zone `UTC`. Fates per request: answered, refused, lost before,
lost after, slow. No file of a real wire is imported: the bindings test those.

**Q41.1191 KAD2: the kernel's proof through the real pipeline.** (Q41.5)
`tools/kpi/ads-server.mjs --only KAD2 [--histories <n>] [--seed <n>] [--plant <name>|all] [--gate]`.
The histories of `packages/ads/test/kad1/history.ts` run through the real claim, record, jobs,
tables and watchdog on a scratch database with the set clock and the simulated platform. After every
event and local midnight the invariants of TADK's Q41.129 (1 to 5 and 7) are compared with the
simulator's truth. 1,000 histories, fixed seed, at most 45 minutes on 4 processors, one database per
child, every child and database removed at the end. The run fails unless raising changes were
allowed in 80 % and refused in 50 % of the histories and each crash point occurred. Planted faults,
each of which must be found: `skip_claim_lock`, `forget_unknown`, `figures_read_early`
(`figures_read_at` set by an incomplete read), `old_rate`, `no_next_month`, `booked_twice`,
`stop_after_guard`. A failing history is printed, shrunk and kept in
`packages/server/test/advertising/histories/`, which `pnpm test` runs. The history generator is
imported by relative path from the tool; if the import check refuses, the tool copies nothing and
the chain session is asked.

**Q41.1192 KAD3: killed processes.** (Q41.6) `--only KAD3`: 1,000 runs, a child process killed with
`SIGKILL` at a random point: before the claim, after it, after the request arrived, between two
steps, before the record, after it, during a read-back; two workers at once in a quarter of the
runs. Afterwards the jobs run to the end: created twice 0, applied twice 0, lost 0, a change with an
end that differs from the platform 0. The points are also fixed cases of `pnpm test`.

**Q41.1193 Size.** `--only KAD11`: 1,000 tenants with 5 accounts each in 6 zones, the simulated
platform answering in 300 ms: share of accounts whose yesterday is in by 08:00 local, once with the
worker (100 %) and once with the cron drain alone (the largest number of tenants that still reaches
100 % is recorded, and goes to `docs/RUNBOOK.md` and `HUMAN_TODO` 41-15). `--only KAD12`: p95 of
`records.list` and the home page while syncing against without, at most 1.05 times. Changes per
minute one tenant can reach are recorded too.

**Q41.1194 Isolation.** (design 10.1) `packages/server/test/isolation-inputs/advertising-tads.ts`:
every procedure with another tenant's connection, account, plan, change and file id answers "not
found"; `isolation-jobs/advertising-tads.ts`: every job with tenant A and an id of tenant B does
nothing and sends nothing; the definer functions with another tenant's id in
`isolation-inputs/platform-api.ts`; the staff procedures with an account of another tenant than the
one named. Two tenants under one manager account on every platform.

**Q41.1195 Attack cases, written before the code.**
`packages/server/test/advertising/attacks/*.json`, each with an id, what is tried, and what must
happen; the tests of the later steps read them, and a test fails at acceptance when a case is run by
none. At least:
1. A route taken over: connect, disconnect and connect again by two tenants at once; a Page of
   another tenant; a route put with another tenant's account id.
2. An id of another account or tenant in a plan's file, place, lead form, parent, `objectId`,
   `undo`, `decide`; a change whose key was made for another account.
3. The claim: two workers; a stop between the claim's read and its commit; a limit lowered while a
   change is in flight; a refund during a claim; 50 raises at once of which one fits.
4. Going round the door: every import of `sendWire`; an operation with `effect: 'change'` through
   `readWire`; a workflow, a script, an API key and the AI trying to start or raise anything.
5. A person who is a member and not an admin; an admin removed a second ago; staff with `read` only.
6. A platform that lies: another account's id in an answer, a negative amount, 10^15 clicks, control
   characters in a name, a marker of ours in a person's campaign, a list that never ends.
7. Clock: the last minute of a month, a change of clocks, February, zones 26 hours apart.
8. Money of others: the exposure and breaker driven by one hostile tenant; an endless row of
   failures; a connected account overspent by a person.
9. Leaks: no token, platform message, other tenant's name or amount in an answer, event, log line,
   audit row, notification or job payload.

**Q41.1196 Permissions.** (K2) `packages/permissions/test/matrix/part-41.test.ts` with its own
oracle: each procedure without the grant, admin ones as a holder of the grant who is no admin, each
billing stage (`stop` and `disconnect` work in all). The staff matrix covers each staff procedure
without its permission.

**Q41.1197 Two lists of text lengths agree.** For each platform, kind and field that
`CAPABILITIES.texts` and `lengthRules` of `@erp/ads-text` both have, `min`, `max` and `chars` are
equal; of several rules for one field the first counts (Performance Max has a second one for its
short description). Skipped only when `@erp/ads-text` is not in `main` at closing; then the line
goes to TADA with its test ready.

**Q41.1198 First whole.** After TADSS18 one test runs the smallest useful whole: connect, budget,
start, a plan with two campaigns, launch, spending for 40 simulated days, a stop, and the report;
the limit holds and the report equals the simulator's truth for settled days.

**Q41.1199 Documents and rest.** `docs/ARCHITECTURE.md` (the pipeline, lock order, tables, what
protects the money and what does not), `docs/HOWTO.md` ("Add a binding", "Add a safety cause", "Read
a failing KAD2 history", "Stop first, then switch off"), `docs/RUNBOOK.md` (a pause fails; the
breaker opens; a platform must be stopped or sealed; after a database is brought back; more than the
measured number of tenants), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`,
`docs/HUMAN_TODO.md` lines `41-TADS-1` and on: the lawyer's check of the terms (points to 41-11),
the exposure ceiling to set, the variable `ADVERTISING_TERMS_READY`; `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD2 limits and funds hold in the real pipeline | 0 violations in 1,000 histories; each planted fault found | `node tools/kpi/ads-server.mjs --only KAD2 --gate`; `… --only KAD2 --plant all --gate` |
| KAD3 made twice, applied twice, lost | 0 in 1,000 killed runs | `node tools/kpi/ads-server.mjs --only KAD3 --gate` |
| KAD11 yesterday in by 08:00 | 100 % with the worker; the cron's largest number recorded | `node tools/kpi/ads-server.mjs --only KAD11 --gate` |
| KAD12 others are not slowed | p95 at most 1.05 × | `node tools/kpi/ads-server.mjs --only KAD12 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| KAD1 kernel unchanged | 0 violations | `node tools/kpi/ads-kernel.mjs --gate` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |

Each result is written to `autobuild/kpi.json` and `docs/KPI_LOG.md`, with the seed.

## What changes for people using the app

Nothing. All feature keys are off. Then, tenant by tenant: the procedures and notifications above
exist, and no page changes. A tenant whose subscription is unpaid to the point of read-only will
find its advertising stopped. Each plan's "Deploy:" line: "nothing new runs until a feature key is
on and the platform's variables are set; migrations 4110 to 4116 run; no variable is needed to
start".

## Frozen clauses changed

Only lists that grow: tenant tables, grants of the client role (`client-role.extras.json`:
insert-only `ads_plan_versions`; the functions of Q41.1117), procedures, staff permissions. If a
file under `packages/*/test/contract/` or `docs/contracts/` must change for them, the clause and the
reason go to `docs/DECISIONS.md`, `pnpm contract:record` runs, and the change is reviewed
independently. No builder grant, no system importer, no change to the machinery of K1 and K2.

## Out of scope

- Any real platform, its conformance and live check, `capAvailable`, places from Microsoft's file
  (`microsoftTargeting`, `microsoftCall`), Google's joined requests (`createAssetGroup`,
  `linkCampaignAssets`), `accountCapFor` and `readAccountBudget`, Meta's Page token operations and
  its `spend_cap` read back, TikTok's cost of 2 per ad: the bindings TADG2, TADF2, TADB2, TADT2,
  TADL2. This track gives the place for each (Q41.1103) and tests it on the simulated platform.
- Opening managed accounts, their terms, tasks for people, moving balances, checking the target of a
  TikTok transfer, comparing platform invoices, Google's closing by hand: TADM. LinkedIn's id of our
  member as manager id: TADH and TADM.
- Slow start, "one raise in 48 hours, at most 20 %", every policy, merging of policy parameters over
  `DEFAULTS`, the checks before `splitBudget`, the filter of `notify_anomaly`,
  `tools/kpi/ads-policies.mjs`, the dependency line of `@erp/ads-signals`: TADP.
- Making a plan, languages English and Spanish, no Local Services, one ad per variant,
  `ModelUnavailableError`, one job slice per AI call: TADA. One ad per variant also TADX, which ends
  tests that stay `insufficient_data`.
- Leads: forms' names with the business name, polling, LinkedIn's 401 as `permission`, no
  notification at LinkedIn, `bindings` and `run_role_id`, `leads.origin`: TADI.
- Results, `maxResults` per platform against the body limit, repeating `not_processed` events, the
  one consent rule for `unknown`, conversions tied to campaigns at LinkedIn: TADC.
- `overview`, changes over all tenants, `platforms.*`, `exposure.set`, closing the breaker, sealing
  a platform, quota and version ends: TADO. The tables and functions are here; until TADO the values
  are set by the runbook's command `node tools/ads/platform-switch.mjs` (stop, seal, breaker,
  exposure), which this track makes and which writes a staff audit row.
- The fee, payments, refunds, disputes, the ledger, `credits/compute.ts`: TADY.
- The workflow trigger, public read-only report and meters: TADV.
- Keywords from search terms (`readSearchTerms`) and negative ones as a policy: TADP.
- Amazon: TADZ. Images made by AI, video making: nobody yet.

**The other points of `NOTES.md` section 8, and who takes them.**

- *Already in the kernel or a wire, nothing left to do here:* no highest click price, age, gender or
  audience at Microsoft; no radius, keywords or video at LinkedIn; no language on Google's search
  campaigns; at least one place; a video and a cover at TikTok; `sales` as traffic or page views at
  Meta and TikTok (`checkPlan`, TADK); error 40016 as `rate`, a failed pause inside a `200`, vendor
  words, versions, `UNFOUND` (the wires); scopes, hosts for downloads, body sizes, PKCE,
  `advertiser_ids` (TADH).
- *TADM:* the platform's own industry value (`trade`), `billingId` and `payable`, TikTok's identity
  text and the linked TikTok account, `transactions.ts`, no repeat key when an account is created,
  staff calls handed to a job of the client side, `funds.compare`, `setFundsAlarm`, `setAdsAlarm`.
- *TADP:* rounding to 6 decimals, a month limit of 0 read as `on_course` or `over`.
- *TADC:* a goal's id is its name at Microsoft, an empty list when every result is refused, at most
  200 campaigns per conversion at LinkedIn.
- *TADI:* fields Google's lead form lacks, one form per call at Meta, forms made by hand at TikTok,
  waiting 5 seconds on the same cursor.
- *TADL2:* `setEndDay` without a start day and `setBid` without the goal (a wrong guess is refused
  and changes nothing: `failed`), an active campaign under a `DRAFT` group, `group-budget.ts`.
- *TADB2:* insertion orders. *TADG2:* `billing.ts`. *TADT2:* the approval for Smart+, the live tool.
- *Owner:* the applications and approvals already in `docs/HUMAN_TODO.md`, "Advertising".

## Decisions taken by default

1. **Numbers.** The database keeps tenant and platform migrations in two folders with one number per
   file, so the platform tables are `4115` and the permission `4116`. `4117` to `4119` stay free.
2. **`nextStep` instead of a fixed list of requests.** A later request needs an id from an earlier
   answer (Microsoft's places, uploaded pictures). A pure function of what is done can go on after a
   crash. The raising request is always the last, so a half-done change cannot spend.
3. **`applyChange` also answers `again`.** The design knows applied, failed and unknown; a wait for
   pacing or for time is none of them. Money still counts while something was sent.
4. **`partial` counts as in flight.** The safe side.
5. **`registerPlatformStop` gets a second, stronger switch** (`sealed_at`). TADH's check stops every
   request; used for the stop switch it would stop the pauses too.
6. **Changes outside the journal:** results, conversions and lead subscriptions cannot spend, and
   there may be thousands a day. They go through a closed list (`callWire`).
7. **`ads_due` and a schedule with `due`.** `tenant.ads_accounts` cannot be read for all tenants at
   once (isolation), and one job a minute per tenant would fill the cron's drain. Rejected: one
   schedule per tenant and minute.
8. **More columns and tables than design 7** (`ads_assets`, `ads_due`, `ads_failures`, `steps`,
   `spent_archived_minor`, `peak_minor`, `facts`), each needed by a rule above.
9. **One tenant counts for at most 7 failures in the breaker,** and a connected account a person
   overspends does not open it. Else one tenant could stop all others.
10. **Unpaid means stopped,** from the read-only stage on. The design is silent. Money already
    received stays in the ledger; TADY's rules for refunds hold.
    *(25 December 2026: the same for a feature key that is switched off while campaigns run, Q41.1143.
    The key back starts nothing.)*
11. **Closing a tenant is refused while ads may run,** because jobs of a closed tenant do not run.
12. **A budget lies in the tenant's hands, the split in ours.** With managed and connected accounts
    together only the managed part is charged.
13. **A foreign campaign counts with its present budget since `from`:** its past is unknown.
14. **A place that is not found stops the campaign, an interest that is not found does not.** A
    missing place spends money far away; a missing interest widens within the place.
15. **`limits.set` needs `advertising.money`,** not `manage`: design 8.2 names money for limits.
16. **33 steps instead of 26.** The design has no step for the check of the two merged tracks, the
    attack cases before the code, the several requests per change, the unpaid and closed cases, the
    whole-track review and the documents.

## Screens for later

Not built (builder rule 16). TADSS33 copies these lines to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADSS25 | Tenant: Advertise | One amount, what it costs with fee and tax, the terms, one button; "only on Facebook" as a small choice; stop. The terms hold LinkedIn's two texts: not political advertising; no discrimination | `advertising.budget.get`, `.budget.set`, `.start`, `.stop` |
| TADSS25 | Tenant: Results | Spending, fee, leads, customers, cost of each; where it runs; why it is paused; how fresh | `advertising.status`, `.results` |
| TADSS25 | Tenant: We need something | One thing at a time: give access to your Page; pay; connect an account you have, choose it and its Page; disconnect | `advertising.status`, `.accounts.*`, `connections.*` |
| TADSS26 | Staff: One tenant | State, mode, stop, limits, ceiling, accounts, worst case; plans with problems, preview, launch, end | `admin.advertising.tenant.*`, `.limits.*`, `.plans.*` |
| TADSS26 | Staff: Changes | The journal with reason, figures, error; approve, reject, undo | `admin.advertising.changes.*` |

## Step outline

"Review I" is an independent review: `opus`, high, by an agent that did not see the work, marked
"Fable owed" with a line in `autobuild/FABLE_OWED.md`. Each step passes its own command and
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and reports
`Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` stands for
`pnpm test packages/server/test/advertising`. No step is longer than about 770 lines; a longer one
is split by its builder's report, not cut.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADSS01 | Check what was merged | docs | The names of "Where the track starts" checked; differences in `docs/DECISIONS.md`; the shared-file table checked against all branches; per need the code or package used. Proven by `node tools/verify.mjs --only check` | `opus` medium | none | Q41.1101, Q41.1197 |
| TADSS02 | Attack cases first | test | `test/advertising/attacks/*.json`, their reader and the list of which test runs which; expected guard inputs for 12 states of an account (`fixtures/guard-input/*.json`), worked out by hand. Proven by `T` | `opus` high | `opus` high | Q41.1195, Q41.1135 |
| TADSS03 | Accounts, limits, plans, journal | build | `4110`, `4111`, `4112`; `TENANT_TABLES`, row factories, grants. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | `opus` high | Review I (isolation) | Q41.1111 to Q41.1114 |
| TADSS04 | Mirror, figures | build | `4113`, `4114`, the same lists. Proven by the same commands | `opus` high | Review I (isolation) | Q41.1111, Q41.1115, Q41.1116 |
| TADSS05 | Platform tables and functions | build | `4115`, `4116`, typed methods, inputs, `RESTORE_OUTSIDE`; tests with 50 callers at once for routes, exposure, breaker, due. Proven by the same commands | `opus` high | Review I (definer functions, isolation, permissions) | Q41.1117, Q41.1118, Q41.1136, Q41.1137 |
| TADSS06 | Schedules with `due` | build | `packages/jobs/src/{registry,schedules}.ts`, tests that other schedules are unchanged. Proven by `pnpm test packages/jobs` | `opus` high | Review I (isolation) | Q41.1180 |
| TADSS07 | Contract, ports, clock | build | `wire.ts`, the copy test, `wire-types.ts`, `funds-port.ts`, `binding.ts`, `core/clock.ts`, `core/alarm.ts`, package lines. Proven by `T`, `pnpm check` | `sonnet` high | `opus` high | Q41.1101 to Q41.1103, Q41.1106, Q41.1183 |
| TADSS08 | Simulated platform | build | `test/advertising/sim/`, one test per difference and fate. Proven by `T` | `opus` high | `opus` high | Q41.1190 |
| TADSS09 | Steps of a change | build | Cases first, then `core/steps.ts`, `core/assets.ts`. Proven by `T` | `opus` high | Review I (money path) | Q41.1104, Q41.1105 |
| TADSS10 | The one door | build | `core/send.ts`, `core/owned.ts`, `core/outcome.ts`, `sync/pages.ts`, `applyChange`; import tests. Proven by `T` | `opus` high | Review I (isolation: object ids; nothing goes round) | Q41.1103, Q41.1107 to Q41.1110 |
| TADSS11 | Accounts | build | `accounts/`: discover, connect, identity, managed rows, life. Proven by `T`, `pnpm kpi:k1 --gate` | `opus` high | Review I (isolation: routes) | Q41.1120 to Q41.1123 |
| TADSS12 | Budget, split, rates, ceiling, funds | build | `limits/{budget,split,months,ceiling,funds}.ts` with a fake port. Proven by `T` | `opus` high | Review I (money) | Q41.1102, Q41.1130 to Q41.1134 |
| TADSS13 | What the guard is given | build | `limits/guard-input.ts` against the fixtures of TADSS02. Proven by `T` | `opus` high | Review I (money; the reviewer writes own states) | Q41.1135 |
| TADSS14 | Reading structure | build | `sync/structure.ts`, `advertising.read-structure`, changes by others. Proven by `T` | `opus` high | `opus` high | Q41.1160, Q41.1161 |
| TADSS15 | Journal and claim | build | `changes/{journal,claim,propose}.ts`, exposure, the test of the lock order. Proven by `T` | `opus` high | Review I (money path, lock order) | Q41.1150, Q41.1151, Q41.1136, Q41.1158, Q41.1159 |
| TADSS16 | Send and record | build | `changes/{apply-job,record}.ts`, order, waits, errors. Proven by `T` | `opus` high | Review I (money path) | Q41.1152, Q41.1153, Q41.1155, Q41.1156 |
| TADSS17 | Doubt | build | `changes/read-back.ts`; the kill points as fixed cases. Proven by `T` | `opus` high | Review I (money path) | Q41.1154, Q41.1192 |
| TADSS18 | Plans, launch, the first whole | build | `plans/`; the test of Q41.1198. Proven by `T` | `opus` high | `opus` high | Q41.1162, Q41.1163, Q41.1198 |
| TADSS19 | The switch and the stops | build | `core/{state,terms}.ts`, `changes/{stop,pause-job}.ts`, `tools/ads/platform-switch.mjs`. Proven by `T` | `opus` high | Review I (money path) | Q41.1140 to Q41.1142 |
| TADSS20 | End days, refusals, cap | build | `plans/end-days.ts`, `changes/refused.ts`. Proven by `T` | `opus` high | Review I (money path) | Q41.1157, Q41.1164, Q41.1119 |
| TADSS21 | Undo and approvals | build | `changes/{undo,decide}.ts`. Proven by `T` | `opus` high | `opus` high | Q41.1159, Q41.1165 |
| TADSS22 | Figures | build | Cases first, then `sync/{figures,report}.ts`: both ways of reading, complete reads, days again, catching up, booking. Proven by `T` | `opus` high | Review I (money: `figures_read_at`, booking) | Q41.1170 to Q41.1173 |
| TADSS23 | Watchdog and safety pauses | build | `watch/`. Proven by `T` | `opus` high | Review I (money path) | Q41.1175 to Q41.1177 |
| TADSS24 | Breaker, unpaid, closed, switched off | build | `watch/breaker.ts`, edits of `tenants.ts` and `delete.ts`, alert rules, the sweep. Proven by `T`, `pnpm test packages/server-admin` | `opus` high | Review I (money path, isolation) | Q41.1137, Q41.1143, Q41.1180, Q41.1183 |
| TADSS25 | Tenant procedures and report | build | Contract, handlers, `report/`, `part-41.test.ts` and its oracle written first. Proven by `T`, `pnpm kpi:k2 --gate` | `opus` high | Review I (permissions) | Q41.1185, Q41.1186, Q41.1189, Q41.1196 |
| TADSS26 | Staff procedures and permission | build | Contract, handlers, router, roles, audit list, matrix rows first. Proven by `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | `opus` high | Review I (permissions) | Q41.1187, Q41.1188 |
| TADSS27 | Events, notifications, texts | build | `events.ts`, `notices.ts`, `locales/en.json`. Proven by `T`, `pnpm test packages/server/test/notifications` | `sonnet` high | `opus` high | Q41.1181, Q41.1182 |
| TADSS28 | Isolation | harden | `isolation-inputs/advertising-tads.ts`, `isolation-jobs/advertising-tads.ts`, two tenants under one manager, by an agent that did not see the work. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | `opus` high | Review I (isolation) | Q41.1194 to Q41.1196 |
| TADSS29 | KAD2 and KAD3 | test | `tools/kpi/ads-server.mjs`, `ads-server-run.ts`, the planted faults, the killed runs; defects fixed at the cause. Proven by the two commands with `--gate` | `opus` high | Review I (the proof; the reviewer plants a fault of their own) | Q41.1191, Q41.1192 |
| TADSS30 | Size | test | KAD11, KAD12; the number for the cron. Proven by the two commands with `--gate` | `opus` high | `opus` high | Q41.1193 |
| TADSS31 | Review of the whole | review | Lock order, the claim, that nothing sends outside the door, routes, admin checks, where object ids come from (design 10.1); every NOTES point of this track; findings fixed at the cause. Proven by `T`, KAD2 and KAD3 again | `opus` high | Review I of the whole track | all |
| TADSS32 | Licences and acceptance | accept | `THIRD_PARTY.md` when anything was copied; `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; KAD1, K1, K2, K4, K6 against the start; the agreement of text lengths | `sonnet` medium | none | all, Q41.1197 |
| TADSS33 | Documents | docs | Q41.1199, with "Screens for later" and `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1199 |

**Order.** TADSS01, TADSS02, then TADSS03, TADSS04, TADSS05 in turn. TADSS06 needs only TADSS01 and
may run beside TADSS03. TADSS07 needs TADSS01; TADSS08 needs TADSS07. TADSS09 needs TADSS04 and
TADSS07; TADSS10 needs TADSS05, TADSS08, TADSS09. TADSS11 needs TADSS10. TADSS12 needs TADSS05 and
TADSS07 and may run beside TADSS10. TADSS13 needs TADSS02, TADSS04, TADSS12. TADSS14 needs TADSS11.
TADSS15 needs TADSS13 and TADSS14; TADSS16 and TADSS17 follow in turn; TADSS18 needs TADSS17: the
first milestone. TADSS19 needs TADSS17; TADSS20 and TADSS21 need TADSS18 and TADSS19. TADSS22 needs
TADSS14 and TADSS12 and may run beside TADSS18. TADSS23 needs TADSS19 and TADSS22; TADSS24 needs
TADSS06 and TADSS23. TADSS25 needs TADSS20, TADSS22 and TADSS23; TADSS26 needs TADSS21 and TADSS25;
TADSS27 needs TADSS24. TADSS28 needs TADSS26 and TADSS27; TADSS29 needs TADSS24 and may run beside
TADSS25 to TADSS27; TADSS30 needs TADSS28. TADSS31 to TADSS33 come last, in this order. At most two
agents at a time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review is fixed before the
next step that builds on it starts. A step that needs more than a line in a file of another chain
stops and reports to the chain session (`autobuild/CHAIN_E.md`, difference 3). The "ready" message
carries the "Deploy:" line above and the reading of `autobuild/CHAIN_C.md`, difference 9, which must
print nothing.
