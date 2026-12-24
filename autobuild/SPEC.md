# Spec of track TADM: managed advertising accounts

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 3.1, 4.8, 5 (row and outline TADM), 6 (A12, A15, A16, A17, A23,
A24, A25), 7 (rows 4120), 8.2 (row TADM), 10.1 (row TADM) and 11 ("How to read what section 14
has"). Where the design and this spec differ, **this spec wins**; "Decisions taken by default" says
where. Step ids: `TADMS01` to `TADMS33`. Migrations: `4120`, `4121`, `4122` (block `4120` to
`4129`; TADS has `4110` to `4116`). Branch: `claude/final-build-tadm`. Needs: TADS in `main` (and
with it TADK and TADH). TADT (the TikTok wire) is needed by TADMS07 only, TADY (the money) by
TADMS25 only. The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md` wins over both.

**What the track session reads:** `CLAUDE.md`, this file, and the design sections named above.
What it needs from other documents is quoted here. No requirement sends it elsewhere.

This track opens one advertising account per tenant and platform under our own manager accounts,
keeps the list of what people must still do, asks for access to the tenant's Page, moves money to
TikTok in small steps, compares the platforms' invoices, and ends an account when a customer leaves.
It calls no platform and no Stripe: every step runs against a simulated platform and the Stripe
stand-in. It builds no screen.

**Words**

- **Managed account**: an advertising account we open and pay, one per tenant and platform.
- **Manager**: our own top account at a platform (`managerOf(platform).externalId`): Google's
  manager customer, Meta's business, Microsoft's customer, TikTok's Business Center. LinkedIn has
  none: there it is the id of our signed-in member.
- **Request**: the row that says a tenant should have an account at a platform, with its state.
- **Marker**: 12 characters of `a-z2-7` at the end of an account's name, `… [abcdefghijkl]`. The
  only way to find an account again whose creation was not answered.
- **Slot**: one place under a platform's growth limit (Google allows 50 active accounts at first).
- **Task**: one thing a person must do. For **staff** or for the **tenant**.
- **Identity**: the Page, organisation or TikTok account an advertisement appears as.
- **Deposit**: money moved between our TikTok Business Center and a tenant's TikTok account.
  **In** goes to the account, **back** returns to us.
- **Put in**: what we must take as having gone to a TikTok account and not come back: the highest
  of three counts (Q41.1240).
- **In doubt**: sent, and we do not know whether the platform did it.
- **Binding**: what one platform adds to the server (TADG2, TADF2, TADB2, TADT2, TADL2; they come
  after this track).

## Where the track starts

### What must be in `main`, and how step 1 checks it

On 22 December 2026 only TADF, TADL and TADN were in `main`. What is said below about the others is
taken from their branch or spec, and is marked: **[TADH branch]** (`claude/final-build-tadh` at
`69885049`; its `sendManager` was still open, step TADHS15), **[TADS spec]**, **[TADY branch]**,
**[TADY spec]**, **[TADK branch]**, **[TADT branch]**, **[TADG branch]**, **[TADB branch]**. Step
TADMS01 imports each name with a small script (deleted after use) and prints what is missing.

| From | Names |
| --- | --- |
| `packages/server/src/advertising/transport/` [TADH branch] | `sendManager`, `managerOf`, `platformAvailable`, `noteRate`, `setFakeWire`; the fixed table `MANAGER_CALLS` in `transport/accounts.ts`; the import test that lets only `advertising/managed/` import `sendManager` |
| `packages/server/src/advertising/index.ts` [TADS spec, Q41.1189] | `registerManagedAccount`, `setAccountStatus`, `readWire`, `adsBinding`, `setAdsAlarm`, `registerNeeds`, `advertisingSettled`, `stopAdvertising`, `figuresOf` |
| Inside `packages/server/src/advertising/` [TADS spec] | `core/clock.ts` (`adsNow`), `core/alarm.ts` (`adsAlarm`), `core/state.ts`, `limits/guard-input.ts` (the one builder of `GuardInput`), `sync/pages.ts` (lists with pages), `accounts/`, `jobs.ts`, `funds-port.ts` |
| Database [TADS spec] | `tenant.ads_settings`, `ads_accounts`, `ads_limits`, `ads_months`, `ads_figures`; `platform.ads_routes`, `platform.ads_due`; `platform_api.ads_route_put`, `ads_route_find`, `ads_due_put`, `ads_due_tenants`, `ads_platform_state` |
| `@erp/ads` [TADK branch] | `CAPABILITIES` (`managed`, `minDailyUsdCents`), `objectMarker`, `worstCase`, types `GuardInput`, `AdsPlatform` |
| `packages/config/src/features.ts` [TADH branch] | `advertising.core`, `.managed`, `.google`, `.meta`, `.microsoft`, `.tiktok`, `.linkedin`. **This track adds no feature key** |
| `packages/api-contract-admin/src/roles.ts` | `advertising.read`, `.money` [TADH branch], `.manage` [TADS spec]. **This track adds no permission** |
| `advertising/planner/` (TADA) and `advertising/policies/` (TADP) | Nothing is needed to build this track; who connects `registerWantedPlatforms` is said in Q41.1217. Both specs were written on the same day as this one (branch `claude/friendly-knuth-ssi1kl`); either may be merged before or after |

**A name is missing or differs:** the merged code is the truth. The step looks for the export that
does the same thing, uses its name everywhere and records it in `docs/DECISIONS.md` ("TADM: names
that differ from the specs"). If nothing does the same thing and the piece is small (an export, an
optional member), this track adds it in TADS's folder, in the step that needs it. A missing
behaviour of the claim, the guard or the transport stops the step, which reports to the chain
session.

### What the other tracks hand over, word for word

[TADH branch, `transport/index.ts`; `sendManager` from TADH's spec, Q41.420]

```ts
export function sendManager(input: {
  platform: AdsPlatform; tenantId: string; hosts: readonly string[];
  request: WireRequest; accountOf(request: WireRequest): string | null;
}): Promise<SendAnswer>;
export function managerOf(platform: AdsPlatform):
  Promise<{ externalId: string; billingId: string | null } | null>;
export type SendAnswer =
  | { kind: 'answered'; response: WireResponse }
  | { kind: 'not_sent'; reason: 'not_available' | 'feature_off' | 'no_account' | 'wrong_account'
      | 'sign_in_again' | 'paced' | 'platform_stopped'; retryAfterMs: number | null }
  | { kind: 'lost'; code: string };
```

What it does: takes the token of our manager only; needs `advertising.core`, `advertising.managed`
and `advertising.<platform>` of the given tenant and takes that tenant's share of the pace; lets out
only calls of `MANAGER_CALLS`; compares `accountOf` with the manager's id. **It does not check whose
account a TikTok transfer or a closing names: this track must** (Q41.1211). In the staff app it
always answers `not_available`, because the staff side holds no key: a staff procedure writes a row
and queues a job.

[contract file `autobuild/specs/part-41/wire.ts.txt`, the same in every wire]

```ts
export interface CreateAccountInput {
  /** Ends with ' [<marker>]'. */
  name: string;
  marker: string; currency: string; timeZone: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  advertiser: {
    legalName: string; websiteUrl: string; trade: string; street: string; city: string;
    region: string; postalCode: string; phone: string | null;
  };
  identityId: string | null;
  billingId: string | null;
}
export interface WireManager {
  createAccount?: WireOperation<CreateAccountInput, { accountId: string }>;
  findAccounts: WireOperation<Page & { marker: string | null }, Paged<WireAccount>>;
  requestIdentity?: WireOperation<{ identityId: string }, { ok: true }>;
  identityState?: WireOperation<{ identityId: string }, { state: 'granted' | 'pending' | 'none' }>;
  readBalance?: WireOperation<{ accountId: string }, { balanceMinor: number }>;
  moveBalance?: WireOperation<
    { accountId: string; deltaMinor: number; requestId: string }, { ok: true }>;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
}
export interface WireAccount {
  accountId: string; managerId: string | null; name: string; currency: string; timeZone: string;
  usable: boolean; payable: boolean | null;
  cap: { amountMinor: number; spentMinor: number } | null;
}
```

[TADY branch, `advertising/funds/index.ts`] `setFundsAlarm(next)`: one listener per process; codes
`invoice_mismatch`, `paid_without_money`, `refund_failed`, `dispute`, `fee_missing`; the alarm holds
`tenantId` (or null) and ids, no amounts. [TADY spec] `ledgerSpendOf(db, { accountId, month })` →
`{ spentMinor, currency }`; staff procedure `funds.compare { lines: [{ tenantId, accountId, month,
invoicedMinor, currency }] }`, at most 500 lines, which writes nothing; a line is right when the
difference is at most 1 % of the invoiced amount. Events with ids and codes only:
`advertising.funds.received`, `.lowered`, `.failed`. **TADY knows nothing of money lying at a
platform.** Its refund goes out 30 days after a stop (7 when the tenant asks).

[TADS spec] `FundsPort.view(tx)` → `{ receivedMinor, currency } | null`: money received, with what
we absorbed, less refunds and disputes. Lock order: `ads_settings`, `ads_months`, `ads_funding`,
then rows of accounts and changes. Jobs of a tenant that is closed or lacks the feature key do not
run. `ads_due` is a hint: a schedule with `due` starts jobs only for the tenants it names.

### What the five wires really do with accounts

Read in the code: Meta and LinkedIn in `main`, the others on their branches.

| | Google [TADG branch] | Meta (`main`) | Microsoft [TADB branch] | TikTok [TADT branch] | LinkedIn (`main`) |
| --- | --- | --- | --- | --- | --- |
| `createAccount` uses | name, currency, zone | name, currency, zone, `billingId` | legal name, address, country, trade, currency, zone; `billingId` **must be null** | legal name, country, website, trade (TikTok's number), currency, zone, phone, `billingId` | name, currency, identity |
| Name | must end ` [marker]`, 12 of `a-z2-7` | must end ` [marker]` | at most 90; marker exactly 12 | at most 100 | cut to 200 bytes |
| The new account may be missing from the list | "some minutes"; `notFound` for about 5 | not confirmed | 5 minutes | not confirmed; a short list is the error `answer_incomplete` | not confirmed |
| `usable` | enabled | not in review, and our user has a right on it | `Draft` until payment is checked | only when approved | active and not held |
| `payable` | always null | known | known | always null | known |
| Identity operations | none | both | none | none (only `listIdentities` of the account) | both |
| Balance | none | none | none | both | none |
| `closeAccount` | refuses `not_supported` | absent | absent | absent | works, final |
| `accountOf` of these | the manager | the manager | the manager; null for the list | the manager, also for a transfer | null; the account for closing |
| `managerId` in the answer | – | – | the account's **own** customer, needed by every later call | the Business Center | null |

A page may be empty and still have a `nextCursor`. A refusal while building is a `TypeError`, at
Microsoft and TikTok with a `WireError` as `cause`, at Meta, LinkedIn and Google without one. **No
wire can read an invoice, a transaction list or the smallest transfer.**

### The vendors' rules this track rests on

Read by the managed-accounts research (`docs/research/advertising-managed-accounts.md`) and the wire
tracks on 21 and 22 December 2026. "Open" means found nowhere.

| Fact | Page |
| --- | --- |
| Google: a manager may create accounts after more than 1,000 dollars of spending; currency and zone can never change; 50 active accounts until one month reaches 10,000 dollars, then 2,500; without invoicing 15 billing setups a week; the payments profile is attached by hand | `developers.google.com/google-ads/api/docs/account-management/create-account`; `support.google.com/google-ads/answer/7526520`, `/6372658` |
| Meta: 5 accounts by API for one business; code 3979 limit reached, 3980 an account in bad standing blocks new ones; an account can never be removed from our business; a card is added by hand without a credit line | `developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts` |
| Microsoft: creating needs the aggregator role; the address is then **ours**; without invoicing one card pays for at most 20 accounts; an account can never be unlinked | `learn.microsoft.com/en-us/advertising/guides/account-hierarchy-permissions` |
| TikTok: each account is reviewed and may be rejected; one currency per Business Center; 10,000 accounts per user; managing Upgraded Smart+ needs an approval **per advertising account** | `business-api.tiktok.com/portal/docs?id=1739939020318721` |
| TikTok transfers: a smallest amount for money in (`min_transferable_amount`); money back only after 3 hours without spending and at most `transferable_amount`; `request_id` protects against repeats for 30 minutes and only for approved partners; TikTok may keep up to 10 % when it suspends an account | `…/docs?id=1739939095321601`, `…?id=1739939106470913`; `ads.tiktok.com/resources/help/article/how-to-manually-adjust-the-balance-for-your-ad-accounts` |
| TikTok's transaction list: `GET /open_api/v1.3/bc/account/transaction/get/`, filter by at most 100 account ids and by time (the zone of the account or of the Business Center), pages of at most 50; it does not carry our `request_id`. Read again for this spec on 22 December 2026 | `…/docs?id=1792849810925569` |
| TikTok closing: `POST /open_api/v1.3/bc/advertiser/disable/`, one id; final; refused with `DELIVERING`, `UNPAID_BILL`, `SUSPENDED`, `UNFINISHED_TRANSFER`, `AUTOPAY_UNBILLED` inside `failed_infos`, with `code` 0; 3 days without delivery; the balance goes back to the Business Center | `…/docs?id=1752349244331009` |
| LinkedIn: an account's payment method is added by hand; an account needs a Page and our member's right on it | `learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts` |
| No platform documents a key against repeats for creating an account. How soon a new account appears in a list is open at Meta, TikTok and LinkedIn | the wire tracks' notes |

### What exists and is used

`tenant.legal_entities` (`legal_name`, `country`, `address` with `line1, line2, postalCode, city,
region`, `base_currency`, `time_zone` default `UTC`; `packages/db/migrations/tenant/
1410_money_legal_entities.sql`; reader `defaultEntity(db)` in `packages/records/src/store/
entities.ts`). `tenant.knowledge_sources` (website addresses) and `platform.tenant_domains`.
`customerOfTenant` (`packages/server/src/billing/store.ts`) and the Stripe client of
`billing/stripe.ts`. `defineJob`, `defineSchedule`, `onEvent`, `enqueueJob` (`@erp/jobs`; a run has
20 seconds; `enqueueJob` has **no** protection against doubles). `CronJob` in
`packages/server/src/cron.ts` (the route calls each entry once per active tenant; the pattern of an
entry for the whole installation is TADH's `transport/managers-job.ts`). `platform.job_cursors`.
`commitChange`, `writeEvent`, `platformApi` (`@erp/db`). `defineAlertRule`
(`packages/server-admin/src/fleet/alerts.ts`). `staffTenantContext`
(`packages/server-admin/src/procedures/tenant-config.ts`). `tenantAdmins`. `scratchQueue`,
`createFromScratchTemplate` (`packages/db/src/testing.ts`), `tools/kpi/{lib,limits,fleet}.mjs`,
`tools/perf/fleet-seed.ts`. `docs/HOWTO.md`: "Add a tenant table", "Add a table that names a tenant
outside schema tenant", "How to add a definer function", "Add a job", "Add an alert rule".

**Does not exist** (searched on 22 December 2026): any field or list for a tenant's trade, a phone
number of the tenant, a task or to-do table for staff or tenants, a staff inbox, a switch that turns
a feature off for all tenants at once.

**Folders of this track:** `packages/server/src/advertising/managed/`,
`packages/server/test/advertising/managed/`, files `managed.ts` beside TADS's `core.ts` in the
contract and procedure folders of `advertising`, `packages/server-admin/src/procedures/advertising/
managed.ts`, `tools/kpi/ads-managed.mjs` and `ads-managed-run.ts`.

**Beside this track:** TADP, TADA, TADI, TADV. **After it:** the five bindings and TADO.

**The folder `advertising/accounts/` is shared with TADI. This track makes no file in it** and
edits two places: the file of `accounts.identity` (one call of `registerIdentityTaker`), and, only
if TADS's `registerManagedAccount` takes no id, that optional member. TADI edits the closing of an
account and the change of an identity there. Whoever is merged second keeps both.

**Alarm codes:** this track adds none; what staff must do is a task. The closed list of
`ads_alarm_note` is not touched.

**Never edited:** `packages/ads`, `packages/ads-signals`, `packages/ads-text`, every wire but the
one file of Q41.1212, `advertising/transport/` but the rows of Q41.1212, `advertising/funds/`,
`features.ts`, `roles.ts`, `connectors/**`, `templates/crm/**`, `tools/checks/no-crm-code.mjs`.

**Existing files the track edits.** Step 1 checks the last column again.

| File | Why | Other work there |
| --- | --- | --- |
| `advertising/jobs.ts`, `advertising/index.ts` | The jobs and exports of this track | TADP, TADA, TADI, TADV: added lines |
| `advertising/accounts/` (the file of `accounts.identity`), the handler of `advertising.status`, the file of `advertising.sweep` | The ports of Q41.1230, Q41.1222 and Q41.1270 | TADS, merged |
| `advertising/limits/guard-input.ts` | One port, `registerHeldFunds` (Q41.1240). **It moves a money limit: Fable review 3** | TADS, merged; TADP, TADA do not edit it |
| `packages/server/src/cron.ts` | One entry (Q41.1261) | TADH, merged |
| `advertising/transport/accounts.ts` | Three rows in `MANAGER_CALLS` (Q41.1212) | TADH, merged; nobody else |
| `packages/ads-wire-tiktok/src/{transactions,index,notes}.ts` | Q41.1212 | TADT, merged; TADT2 starts after this track |
| `packages/api-contract/src/contract/advertising/`, `packages/server/src/procedures/advertising/`, `packages/api-contract-admin/src/advertising/`, `packages/server-admin/src/procedures/advertising/` | One file and one line each | TADP, TADA, TADI: own files |
| `packages/server-admin/src/procedures/{tenants,delete}.ts` | One call each (Q41.1253); new platform rows | T06D, T09A, T20E: merge by hand |
| `packages/server-admin/src/{audit.ts,restore/outside.ts}`, `src/fleet/alert-rules.ts` | Read-only names; restore class; three rules | several: added lines |
| `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/src/schema/{platform,tenant}.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/`, `isolation/world.ts`, `isolation/client-functions.test.ts` | The new tables and functions | many: added lines |

## Requirements

Money is in minor units with a currency. Paths without a folder are below
`packages/server/src/advertising/managed/`. "Alarm" is TADS's `adsAlarm`. The clock is TADS's
`adsNow()`; no decision reads another one.

### Ground

**Q41.1201 `tenant/4120_ads_managed.sql`.** (design 7) Four tables; key starts with `tenant_id`,
`tenant_fn.protect`, `created_at`, `updated_at`, `TENANT_TABLES` with restore treatment `keep`, row
factories. Text has length checks, `jsonb` at most 16 KiB.
- `tenant.ads_advertisers` (`tenant_id`): `legal_name`, `country`, `street`, `city`, `region`,
  `postal_code`, `phone`, `website_url`, `time_zone`, `trade`, each nullable; `sources jsonb` (per
  member: `tenant`, `entity`, `stripe`, `knowledge`, `staff`); `confirmed_by`, `confirmed_at`,
  `trade_allowed` (the trade staff allowed), `version`.
- `tenant.ads_account_requests` (`tenant_id, platform`): the columns of design 7 (`account_id`,
  `marker`, `state`, `attempt`, `sent_at`, `missing_reads`, `advertiser jsonb` = what was sent,
  `error jsonb`), and `round smallint`, `reason`, `wanted_by` (`choice`, `asked`), `external_id`,
  `parent_external_id`, `made_how` (`api`, `hand`), `hold` boolean, `identity_id`, `identity_state`
  (`none`, `asked`, `granted`), `identity_proof` (`signed_in`, `staff`), `billing_ready_at`,
  `extra_ready_at`, `first_read_at`, `next_at`, `made_at`, `opened_at`, `leave_at`,
  `passed_over_at`, `barred_at`; and for the Page `identity_proved_from`, `identity_signed_from`,
  `identity_signed_at`, `identity_staff_at`, `identity_missing_at`, `identity_changed_at`
  (Q41.1234).
- `tenant.ads_balances` (`tenant_id, account_id`), the last look at the money of one TikTok
  account: `balance_minor`, `balance_read_at`, `seen_minor`, `max_back_minor`, `out_minor`,
  `base_month`, `base_minor` (Q41.1240), `transfers_read_at` (the start of the last complete read
  of the list). It belongs to the account, so a new round with its new account never touches it.
- `tenant.ads_deposits` (`tenant_id, id`): `account_id`, `delta_minor` (never 0; below 0 is back),
  `moved_minor` (TikTok's own amount, tax included; null until found in the list), `currency`,
  `cause` (`top_up`, `lower`, `idle`, `stopped`, `leaving`, `staff`, `outside`, `loss`), `state`
  (`ready`, `sending`, `unknown`, `done`, `failed`), `request_id`, `sent_at`, `balance_minor` (read
  before), `transaction_id`, `failed_how` (`answer`: the platform said no; `silence`: nothing was
  found; `staff`), `reads smallint`, `next_at`, `error jsonb`. Unique `(tenant_id, account_id)`
  where `state in ('ready','sending','unknown')`: **one open deposit per account**. Unique
  `(tenant_id, account_id, transaction_id)` where not null.

`account_id` is made with `newId()` when the request is written. The route of the Page uses it, and
`registerManagedAccount` gets it, so that the row has it later. Step 1 checks that TADS's function
takes an id; if not, this track adds the optional member.

**Q41.1202 `platform/4121_ads_slots.sql` and `platform/4122_ads_tasks.sql`.** No role but the owner
has rights on the tables; the client app reaches them through functions in `platform_api`, the staff
app reads them directly.
- 4121: `platform.ads_managed_settings` (`key`): `value jsonb`, `version`, `set_by` (Q41.1204).
  `platform.ads_slots` (`id`): `platform`, `tenant_id` (null: a second account, or the tenant is
  deleted), `state` (`waiting`, `held`, `used`, `freed`), `by_hand`, `asked_at`, `seen_at`,
  `taken_at`, `freed_at`, `external_id`, `listed_at`, `need_minor`, `need_at`, `left_minor`,
  `left_currency`, `left_at`. Unique `(platform, tenant_id)` where state is not `freed`; unique
  `(platform, external_id)`.
- 4122: `platform.ads_tasks` (`id`): the columns of design 7, and `count`, `last_at`, `opened_at`,
  `done_at`, `answer`, `note` (staff, at most 500 characters), `subject` (text, default empty).
  `tenant_id` and `platform` may be null. Unique open `(coalesce(tenant_id, zero uuid),
  coalesce(platform, ''), code, subject)`. `subject` is the external id of the account for
  `money_left`, `close_by_hand`, `account_unknown`, `account_gone`, `account_twice` and
  `deposit_outside`, so that two accounts never share one task; empty for every other code. Index
  `(state, "for", opened_at)`. `platform.ads_invoice_lines` (`platform, month, external_id`):
  `tenant_id`, `account_id`, `invoiced_minor`, `tax_minor`, `currency`, `ledger_minor`, `ok`,
  `compared_at`, `set_by`. The kinds of `platform.ads_due` grow by `accounts` and `deposits`. That
  is a closed list which TADP's `4132`, TADA's `4142` and TADI's `4152` (kind `leads`) rewrite, and
  on a fresh database those run after this file. So the kinds belong into TADS's `4115`, which was
  not built when this was written (asked of the chain session). When they are not there, 4122 adds
  them, and step TADMS05 looks at those of the three that are in `main`: when one of them leaves
  these two out, the list is written once more in a file with a number above them, which the chain
  session gives.
- Functions for one tenant, each writing only rows of the tenant it is given:
  `ads_slot_take(platform, tenant_id, by_hand)` → `taken`, `wait`, `shut` (Q41.1227);
  `ads_slot_used(platform, tenant_id, external_id)` → boolean, false when **any other slot row**
  has that id, also one whose tenant is deleted; `ads_slot_extra(platform, external_id)` (a `used`
  slot without a tenant, for the second of two accounts); `ads_slot_free(platform, tenant_id)`;
  `ads_need_put(platform, tenant_id, minor)`; `ads_task_put(platform, tenant_id, for, code, params,
  subject)`; `ads_task_end(platform, tenant_id, code, how, subject)`; `ads_tasks_of(tenant_id)` →
  open tenant tasks (code, platform, params); `ads_managed_setting(key)` → jsonb or null.
- Functions for the daily look (Q41.1261). **None ever answers a tenant or an id the caller did not
  give:** `ads_unknown_accounts(platform, external_ids text[])` → those of at most 500 ids that no
  slot has; `ads_look_note(platform, run_at, external_ids text[])` stamps `listed_at`;
  `ads_look_end(platform, run_at)` writes the task `account_gone` for each `used` slot older than 2
  days and not stamped, and answers two numbers: slots gone, slots used; `ads_need_sum(platform)` →
  one number.
- `RESTORE_OUTSIDE`: `keep` for the four tables. `deleteTenant` removes the tenant's tasks and
  invoice lines. **Before that, in the same transaction**, for each account at which money may
  still lie (`putIn` with its losses added back, above known spending, unless a balance of 0 was
  read after the last deposit ended and after the last pause **and** no deposit in is `sending`,
  `unknown` or `failed` by `silence`) it writes that difference to `left_minor` of the slot, and
  the staff task `money_left` with a null tenant and the external id as `subject`. An open
  `close_by_hand` is written again without a tenant. Then `tenant_id` of its slots becomes null, so
  that an account is never given to another customer and still counts under the limit.
  `accounts.list` shows slots with `left_minor`; staff end the task with a note after looking at
  TikTok's page, and that clears `left_minor` of the slot with this external id and of no other.

**Q41.1203 Rules per platform.** `rules.ts`, constants with the page each comes from:

| | google | meta | microsoft | tiktok | linkedin |
| --- | --- | --- | --- | --- | --- |
| `identity`: needed | no | before creating | no | after creating | before creating |
| `readBack`: list read before the row is made | no | no | **yes** (`managerId`) | no | no |
| `billingBy` | staff, unless `billingId` | staff, unless `billingId` | staff | deposit | staff |
| `extra`: a further staff task before opening | – | – | – | `smart_plus` | – |
| `closes` | staff | staff | leave | api | leave |
| `reusable`: a freed slot counts no more | yes | no | no | no | no |
| `slots`: active, per 7 days (defaults) | 50, 15 | 5, 5 | 20, 20 | 1,000, 100 | 1,000, 25 |

At TikTok `billingId` is **never** passed on, because an account with a payment portfolio, shared or
not, has no balance of its own. Microsoft's is never passed either (its wire refuses it).

**Q41.1204 Settings of the staff.** `settings.ts`, read in the transaction that uses them, never
cached: `opening` (`{ all: boolean, <platform>: boolean }`), `slots` (per platform `active` and
`perWeek`), `deposits` (`{ on: boolean }`), `heldTrades` (list), `tiktokTrades` (trade → TikTok's
number), `ourAddress` (for Microsoft), `centerCurrency` (TikTok), `leaveAfterDays`. A key that is
not set: `opening` false for `all` and each platform, `deposits.on` false, `slots` and `heldTrades`
as in this spec, `leaveAfterDays` 90, the rest null. So **nothing opens and no money moves until
staff say so.**

**Q41.1205 Trades.** `trades.json`: 40 to 70 trades of small firms to choose from, each `{ key,
label, held, microsoft }`. `microsoft` is one of the 20 values of that wire (`src/manager.ts`:
`Automotive`, `FoodServices`, `Retail`, `Services` …). Held by default (design A25): locksmith,
garage doors, finance, health, legal claims, gambling, alcohol, weapons, adult, and **`other`**, so
that nobody avoids the check by not saying. A trade without a TikTok number gives the staff task
`trade_value`, never a guess. TADA's file of the same name is another thing: words that sort a
business into four kinds for the plan. Neither replaces the other, and this one lies in `managed/`.

**Q41.1206 Extras.** What a platform can do beside `WireManager` comes through a port, because the
server does not import a wire before its binding exists:

```ts
export interface ManagedExtras {
  platform: AdsPlatform;
  /** The account a finished manager request moves money of or closes. Read from the request. */
  targetOf?(request: WireRequest): string | null;
  listTransfers?: WireOperation<
    Page & { accountId: string; from: string; to: string },
    /** `deltaMinor` without tax, `outOfCenterMinor` with it. */
    Paged<{
      id: string; accountId: string; deltaMinor: number; outOfCenterMinor: number; at: string;
    }>>;
  /** Smallest amount in, largest back; null: the platform does not say. */
  transferRoom?: WireOperation<
    { accountId: string }, { minInMinor: number | null; maxBackMinor: number | null }>;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
  listTrades?: WireOperation<Page, Paged<{ id: string; name: string; parentId: string | null }>>;
}
export function registerManagedExtras(extras: ManagedExtras): void;
```

Two registrations for one platform throw at start-up. A wire with `moveBalance` or `closeAccount`
and no `targetOf`: these two are refused with `not_available`. TADT2 registers TikTok's.

### The door

**Q41.1210 One way to our manager.** `door.ts` is the only file that calls `sendManager`. It
exports `askManager(env, name, input)` with a closed list of names (the seven of `WireManager`, the
four of `ManagedExtras`). It builds `ctx` itself: `accountId` = `managerOf(platform).externalId`,
`managerId` = the same (null at LinkedIn), currency and zone of the request or account. No caller
can give a manager id, a path or a request. Outcomes are read by the table of TADS's
`core/outcome.ts`: a `TypeError` while building means nothing was sent; `lost`, `outcome:
'unknown'` and an unreadable answer are in doubt; an unclear **read** is asked again. A `rate`
error calls `noteRate` with the **manager's id**, never null: null would stop the whole platform,
pauses included.

**Q41.1211 Whose account.** (design 10.1) Before `readBalance`, `moveBalance`, `transferRoom`,
`listTransfers` and `closeAccount` the account row is read by **our** id with the tenant's own
`db`; it must be managed, of that platform, and have a slot with the same `external_id` whose
tenant is this one, or is null while the tenant's own row of that account is `closed` (after
`force`). For a closed account only `readBalance`, `transferRoom`, `listTransfers`, `closeAccount`
and a transfer **back** are allowed. For a transfer and a closing, `targetOf(request)` must equal
the row's `external_id` after the request is built. In each account a list answers, only the asked
one is used. Anything else: nothing is sent, alarm `wrong_account`. A test swaps the id in the
input, in the built request and in the answer, for each of the five operations.

**Q41.1212 What TikTok's wire lacks.** `packages/ads-wire-tiktok/src/transactions.ts` exports
`managedExtras: ManagedExtras` (the type is written out there; a wire imports nothing of the
server): `targetOf` (the `advertiser_id` or the one entry of `advertiser_ids` of the body, null for
every other request), `listTransfers` (only `INCREASE_BALANCE`, `DECREASE_BALANCE` and the types
step 1 confirms as transfers; `deltaMinor` from `subtotal`, `outOfCenterMinor` from `amount`),
`transferRoom` (`min_transferable_amount.cash_amount` and `transferable_amount` of
`/advertiser/balance/get/`, asked with `page_size` 1 and `fields`), `closeAccount`
(`/bc/advertiser/disable/`; an id in `failed_infos` is a refusal although `code` is 0),
`listTrades` (`/bc/industry/get/?lang=en`, only selectable rows). Fixtures first, each naming its
page and date; notes with `confirmed: false`. `wire.ts` does not change. `MANAGER_CALLS` of
`transport/accounts.ts` gets three rows: `GET /open_api/v1.3/bc/account/transaction/get/` and `POST
/open_api/v1.3/bc/advertiser/disable/` with `target: { role: 'account', always: true }`, `GET
/open_api/v1.3/bc/industry/get/` with `target: null`; the reading of `advertiser_ids` and of
`filtering.account_ids` in the "second look" covers one id and refuses two. TADH's tests for the
table get one sample per row and its swapped form.

### What we know of the customer

**Q41.1215 The customer's data, once.** (design A23) `details.ts`. Order of sources per member:
what the tenant or staff saved; the default legal entity; the Stripe customer's name and address
(read once, only when something is missing, never stored elsewhere); for the website the tenant's
first custom domain, then the first address in `knowledge_sources`. `UTC` of a legal entity counts
as **not known**, because Google's zone can never be changed. Complete means: legal name, country,
street, city, region and postal code (US and CA), website (`https`, or `http` for TikTok), a time
zone `Intl` knows with the form `Region/City`, and a trade. What is missing is one tenant task
`advertiser_data` with the names of the missing members, never one task per member. The currency is
always the budget's (`ads_settings.budget_currency`). The sent address is the customer's, except at
Microsoft, where the aggregator's own is wanted: `ourAddress`, and `advertiser jsonb` notes `ours:
true`. Missing `ourAddress`: staff task `our_address`. What was sent is kept in the request. A
later change of the data never changes an account that exists: staff task `details_changed`.

**Q41.1216 Trade check.** A held trade: the request waits (`trade_check`) and staff get the task.
Staff answer `allow` or `refuse` with a note. Allowed counts for this tenant and trade
(`trade_allowed`); another trade is checked again. Refused: `refused`, and the tenant's need is
`not_possible`, without a reason that blames.

**Q41.1217 Which accounts to open.** (Q41.2; design A15, A17, A25) Which platforms suit a business
is TADA's decision (`choosePlatforms`, the order by kind of business, one, two or three platforms
by budget, `platforms.setOrder`). **This track does not decide it a second time.** It decides what
*can* be opened and opens what is wanted. `choose.ts`:
1. `canOpen(db, platform)`: `CAPABILITIES[p].managed.possible`; the tenant's keys
   `advertising.managed` and `advertising.<p>`; `opening.all` and `opening.<p>`;
   `platformAvailable(p)`; a manager whose state is ready; no connected account of the tenant on
   `p`; at TikTok the budget's currency is `centerCurrency`; not `barred_at`; and
   `createAccount.build` with the customer's data does not refuse (a `TypeError`, or
   `not_supported`), tested without sending once the data is complete. What a reason or a task of
   ours can still bring (the trade's number, `ourAddress`, the identity) is filled with a valid
   sample for this test: only country, currency, zone and texts are judged. So TikTok falls out for
   France, Brazil, Mexico, China and Hong Kong before a slot is taken.
2. `accountStates(db)` → per platform `{ id, platform, state: 'ready' | 'preparing' |
   'not_possible' }`: the shape TADA's `choosePlatforms` takes.
   - `ready`: an open managed account, or an active connected one (`id` = its account id).
   - `preparing`: a request in `sending`, `unknown` or `made`, **whatever `canOpen` says now**; or
     one in `waiting` or `ready` that `canOpen` and is not passed over (`id` = the request's
     `account_id`).
   - `not_possible`: every other platform for which `canOpen` says no, or that is passed over. The
     rest is left out.

   A request in `waiting` is **passed over** (`passed_over_at`) when it has waited 24 hours for
   `slot`, `quota`, `manager`, `by_hand` or a staff task, or 7 days for a task of the tenant. It
   stays open, and passed over, until its own reason has ended or it is `refused` or `left`. When
   every platform that `canOpen` is passed over, none counts as passed over.
3. `registerWantedPlatforms(provider: (db) => Promise<readonly AdsPlatform[] | null>)`: TADA's
   `choosePlatforms` with the inputs of the tenant's last planner run and, as `accounts`, one entry
   for **every platform that is not `not_possible`, given as `ready`**: its `use`, in its order, is
   the list. So the list is never longer than the number of platforms the budget allows, and a
   platform being prepared keeps its place. Null before the first run. **Whichever of TADM and TADA
   is merged second connects it**, with one test through both. TADMS01 checks whether
   `advertising/planner/` is in `main`: if it is, TADMS13 writes the connection; if not,
   `docs/DECISIONS.md` gets the line for TADA.
4. `accountsToOpen(db)`, deterministic. Nothing unless the tenant is `starting` or `on`. `only`
   set: that platform. Else the provider's list. **Without a provider, or when it answers null for
   24 hours:** the first of `google`, `microsoft` that is not `not_possible`; when both are passed
   over, both. These two need nothing from the tenant, and search is what plans use today (TADA's
   decision 12). Everything else comes by `wantAccount(db, actor, platform, source)` (staff, TADA,
   TADP). When the answer is empty and no request is open: the need `platform_not_possible` and the
   staff task `nothing_to_open` (it ends by itself when a platform can be opened), so that no
   tenant pays and waits unseen.
5. **Places.** `places` = the length of that answer, at least 1. `filled` = requests in `sending`,
   `unknown`, `made`, `open`, and active connected accounts. **For a platform of the answer a
   request is written, and one that is `left` or `refused` begins again, only while `filled` <
   `places`** (with `wantAccount` this is not asked): else a request would end and begin without
   end. The claim (Q41.1223) tests it under its locks: a request that nobody asked for with
   `wantAccount` is sent only while `filled` < `places`, whether or not its platform is still in
   the list. So of several that wait the first that becomes `ready` is made. When it is `ready` and
   `filled` ≥ `places`, it ends (`left`) before its claim: so no second account opens months later.

A test with 12 written tenants fixes each answer, with and without a provider, among them: Google
full for a month; `opening.google` set after Microsoft was opened; a manager that must sign in
again while an account is `made`; a connected account. It runs again when a budget, a setting, a
task, the planner's answer or a request's state changes, and never closes an account that is made
or open.

### The request

**Q41.1220 States.** (design outline 3) `request.ts`. The only transitions, each through
`commitChange` with an audit row; every other one throws. A test walks every row and every pair that
is not in the table.

| From | To | When |
| --- | --- | --- |
| – | `waiting` | chosen or wanted |
| `waiting` | `ready` | none of the reasons holds any more |
| `ready` | `waiting` | a reason came back |
| `waiting`, `ready` | `refused` | trade refused; the platform cannot take this customer (`unsupported`); staff answer `give_up` |
| `ready` | `sending` | the claim (Q41.1223) |
| `sending` | `ready` | certainly nothing was made and it may be tried again: `not_sent`, `rate`, `transient` with `not_applied`; with `next_at`; `attempt` counts only what was sent |
| `sending` | `made`, `unknown`, `waiting`, `refused` | the answer |
| `unknown` | `made`, `ready`, `waiting` | the read-back (Q41.1224) |
| `waiting`, `ready`, `unknown` | `made` | made by hand, or found by the marker (Q41.1226) |
| `made` | `open` | Q41.1225 |
| `made` | `refused` | staff answer `give_up` on `not_usable`; `leaving` starts by itself |
| `made`, `open` | `leaving` | Q41.1250 |
| `leaving` | `open`, `made` | the leaving is cancelled, before its step (4) only |
| `leaving` | `left` | done |
| `waiting`, `ready`, `refused` | `left` | no account exists |
| `waiting`, `ready`, `refused` | `leaving` | an account exists |
| `unknown` | `left` | staff, `force` (Q41.1253) |
| `left`, `refused` | `waiting` | wanted again, and no managed account of the platform is not `closed`: `round + 1`, a new marker, a new account |

`reason` of `waiting` is the first that holds. *Hand* means that only a person's answer ends it.

| Reason | Holds while |
| --- | --- |
| `not_started` | the tenant is not `starting` or `on`, or has not accepted the terms |
| `stopped` | a stop at any level (TADS), or the platform is sealed |
| `shut` | `opening` or a key says no |
| `details`, `trade_check`, `trade_value` | Q41.1215, Q41.1216, Q41.1205 |
| `identity` | Meta, LinkedIn: not `granted` |
| `funds` | no money received yet: `view(tx)` is null or 0 |
| `manager` | no manager, or it must sign in again, or it lacks the right (*hand*: task `manager_access`) |
| `old_account` | a managed account of this platform is not `closed` |
| `billing`, `mistake`, `unclear` | the platform refused for payment (`attach_billing`), for an input of ours (`our_mistake`), or nobody knows what exists (`account_unclear`). *Hand*: answers `again` or `give_up` |
| `by_hand` | `hold` is set, or staff make the account (task `open_by_hand`) |
| `quota` | the platform said its limit is reached: 24 hours |
| `slot` | `ads_slot_take` said `wait` |

A reason that a person can end has its task; the task ends when the reason does. `unknown` is never
cancelled except by `force`. There, staff's `again` on `account_unclear` reads the list at once and
never creates, and `give_up` is answered with `use_force`.

`barred_at` is set when a request becomes `refused`, by `give_up`, and by `accounts.close`, with or
without `force`. It stays through `leaving` and `left`, and only `wantAccount` clears it. The
answer `again` on the task `refused` is a `wantAccount` by staff: it clears `barred_at`, and the
last row of the table applies. A leaving that the job began after `leaveAfterDays`, and a request
that ended by Q41.1217 point 5, do not set it. The last row of the table applies by itself only
while `barred_at` is null: so an account that staff closed is not opened again by the machine,
which would use up a place for good.

**Q41.1221 What starts it.** Job `advertising.accounts` (feature `advertising.managed`, queue
`automation`): on `advertising.started`, `advertising.funds.received`, `advertising.stopped`, a
finished task, saved details, and when due (`ads_due` kind `accounts`, from `next_at`). It works
all requests of one tenant, slices of at most 4 seconds, `again` between them. Requests and tasks
appear at `advertising.started`, so the questions are asked before the money arrives; creating
waits for the money.

**Q41.1222 What others see.** `registerNeeds` of TADS gets this track's provider: open tenant tasks
as `{ code, platform }`: `advertiser_data`, `page_choose`, `page_access`, `tiktok_link`,
`verification`, `not_possible`, `platform_not_possible`. A second provider
`registerPlatformStates(provider)`, made by this track beside it, gives `preparing` (from `waiting`
for us to `made`), `waiting_for_you` (a tenant task is open) or `not_used` for platforms without an
account row; `advertising.status` asks both. Event `advertising.account.changed { accountId | null,
platform, state }` with states `open`, `refused`, `left` (`left` only when an account existed):
TADA plans again on it.

**Q41.1223 Creating once.** (Q41.2, KAD17) `create.ts`.
1. **Look first.** Before every create, `findAccounts({ marker })` is read to its end. One hit is
   adopted (Q41.1226), so that an account staff made a minute ago is not made again.
2. Claim, one transaction, locks in the order `ads_settings`, `ads_months`, `ads_funding` (through
   `view`), `ads_accounts`, `ads_account_requests`, `ads_deposits`, then the platform's functions.
   Under the locks **every** reason of Q41.1220 is tested again. Then `ads_slot_take`. Then
   `sending`, `sent_at`, `attempt + 1`, the marker, what will be sent.
3. The marker is `objectMarker(tenantId, 'managed_account', '<platform>/<round>', null)`: the same
   for every attempt of a round. The name is the legal name, control characters and brackets
   removed, cut so that the whole is at most 90 characters, then ` [<marker>]`.
4. The call, with no transaction open, only with 17 seconds left in the run.
5. Record, one transaction: `ads_slot_used`, `registerManagedAccount` (which claims the route),
   `made`. `ads_slot_used` false, a route held elsewhere, or any refusal of `registerManagedAccount`
   (the budget's currency changed): `waiting`, `unclear`, the task, and for a foreign id the alarm
   `wrong_account`; the account is used by nobody, and its id stays in `external_id`.
6. Microsoft (`readBack`): the id is kept in the request; the row is made after `findAccounts` gave
   `managerId`, stored as `parent_external_id`. Elsewhere it is the manager's id, at LinkedIn null.

After an error that certainly made nothing: `quota`, or Meta's `account_limit`: `waiting`, `quota`,
task `open_by_hand`; `permission`, `auth`: `manager`; `policy`: `refused`, task `refused`; `rate`,
`transient` and every `not_sent`: `ready` with `next_at`; `billing`: `billing`; `invalid`:
`mistake`; `not_supported` or a build that refuses: `unsupported`, so `refused` with the need
`platform_not_possible`, and `accountsToOpen` runs again; `conflict`: read back at once.
`ads_slot_free` is called only when it is certain that no account exists **and** the request goes
to `refused` or `left`, or waits for a reason other than `slot`, `quota`, `billing`, `mistake`,
`manager`, `unclear` and `by_hand`. Going between `ready`, `sending` and the reason `slot` never
calls it, so nobody loses its place in the queue.

**Q41.1224 Doubt.** `find.ts`. `unknown` after a lost or unreadable answer, or when a row is
`sending` 2 minutes after `sent_at`. `findAccounts({ marker })`, all pages, by TADS's rules for
lists (an empty page with a cursor is not the end; a list that ends early proves nothing). Read 5,
15 and 60 minutes, 6 and 24 hours after `sent_at`, then daily.
- **One account** whose name ends with our marker, with the currency we sent: it is ours; record it
  as in step 5. Another currency: `waiting`, `unclear`.
- **More than one**: the one with a route, else the lowest id as a number; each other one gets
  `ads_slot_extra`, the alarm `created_twice` and the task `account_twice` with its id.
- **None** in at least three complete reads, the last one at least 24 hours after `sent_at`:
  `ready`, the same marker. At most 3 attempts in one round, then `waiting`, `unclear`.
- **No complete read** (TikTok's `answer_incomplete`, or a sealed platform): nothing is concluded
  and no new attempt is made. After 24 hours in which reading was allowed: `account_unclear` as a
  task, while the state stays `unknown` and the daily read goes on. Hours under a seal, a stop of
  the manager or a switched-off key do not count.

Money is never at risk here; a second account wastes a slot that cannot be given back.

**Q41.1225 From made to open.** The account is read by `readWire` `getAccount` after 5, 15 and 60
minutes, then hourly for 14 days, then daily. `notFound` in the first hour means "not yet". It
opens when all hold: `usable`; money can be paid: `payable` true, or null and staff ended
`attach_billing`, or TikTok; the identity is granted where the platform needs one, and stored in
the row; the `extra` task is done. Then `setAccountStatus(active)`, `open`, the event, and the
tasks end. `payable` false or null without the task: task `attach_billing` with a link to the
platform's page for it. Not usable after 5 days: task `not_usable` (in review, rejected, or our own
user lacks a right on it; the wires cannot tell these apart), answers `again` (asked again after 14
days) or `give_up`. The limit of a new account is what TADS gives it (the whole budget for the only
one, else 0 until the planner or staff split it).

**Q41.1226 Made by hand.** (design 8.2 `accounts.enter`; attack "a hand-entered account") Where a
platform's limit is reached or its approval is missing, staff make the account themselves.
`accounts.hold { tenantId, platform, on }` sets `hold` first, so that the machine does not make one
at the same time; `accounts.get` shows the exact name to type, the currency and the zone. The proof
is the marker: `accounts.enter { tenantId, platform, externalId }` sets `hold`, writes the id and
queues the job, from `waiting`, `ready` or `unknown`, and the job accepts it only when
`findAccounts({ marker })` answers exactly this id, under our manager, **with this tenant's marker
in the name** and the right currency. Else the answer in the request is `not_under_manager`,
`name_mismatch`, `currency_mismatch` or `account_in_use` (a slot or route of another; it names
nobody). There is no way round the name: staff rename the account at the platform. The place is
taken with `by_hand` true.

**Q41.1227 Slots.** (design 3.1 "Growth caps") `ads_slot_take(platform, tenant_id, by_hand)`:
- It takes `pg_advisory_xact_lock` on a key made of the platform, because a setting that nobody set
  has no row to lock. It reads `slots.<platform>` or gets the defaults of Q41.1203.
- **A tenant whose row is `held` gets `taken` at once**: it is its own place.
- It notes the tenant as `waiting` when it is new, and sets `seen_at`; `asked_at` never changes. A
  waiting row counts only while `seen_at` is younger than 36 hours; the job asks every 12 hours. So
  a tenant that is no longer ready holds nobody up.
- `ads_slot_free` **deletes** a row that never had an account (`waiting`, `held`); only a `used`
  row becomes `freed`. So a request that never made one costs no place for ever.
- In use = `held` + `used`, and `freed` where the platform's slots are not `reusable`. The places
  taken in 7 days are counted from `taken_at` of the rows that exist. `taken` when the waiting rows
  that count and are older than this one are fewer than the **lower** of `active` − in use and
  `perWeek` − taken in the last 7 days. So the oldest comes first under both limits.
- `by_hand`: only `opening` is tested. The place counts and may pass both limits, because the
  platform itself lets people open more (Meta after payments, Google with invoicing).
- `shut`: `opening` says no. 50 callers at once for the last place: exactly one gets it.

### The Page

**Q41.1230 Where the identity comes from.** (design 3.1, outline 6; attack "Page access of another
tenant")
- **By sign-in, the main way.** The tenant signs in once and picks its Page with TADS's
  `advertising.accounts.identity`, which stores it only when that sign-in listed it: proof that the
  Page is theirs. When the tenant has no connected account on that connection, TADS hands it to
  `takeIdentity(tx, { platform, identityId, name, proof: 'signed_in' })` of this track (a port
  `registerIdentityTaker`, added in TADS's file). Until then the task is `page_choose`.
- **By staff**, `identities.enter`, `proof: 'staff'`: the customer told them the Page.

First the route `page` is claimed with `ads_route_put` for the platform, the id, the request's
`account_id` and `adsNow()`. Another tenant gets a route only 2 minutes after its release (TADI's
Q41.1604): a claim that is refused is tried once more by the job after 2 minutes before it answers.
Held by another tenant: `account_in_use`, nothing is stored. When the one who asks has the proof
`signed_in` and the holder only `staff`, staff also get `page_check` for the holder: the wrong one
may have it. The caller learns nothing of this. A tenant that takes another identity gives the
route of the old one back.

**Q41.1231 Asking for access.** Meta and LinkedIn: `identityState` first. `none`: `requestIdentity`
once, then the task `page_access`. `pending`: the task. **`granted` or `pending` before this
request asked** (this round has no `requestIdentity` of its own), and the proof is not `signed_in`:
somebody was asked for this Page or gave it earlier, perhaps for another customer: staff task
`page_check`, and the identity is not used, also when it becomes `granted` meanwhile, until staff
answer. `allow`: granted. `refuse`: the Page is given up as in "Lost" of Q41.1234, and the tenant
is asked again (`page_choose`). Read again hourly for 7 days, then daily; `none` after `pending`
(refused or lapsed): the task stays, and we ask again only when the tenant or staff press for it,
because reports of unwanted requests can lock us. Meta's 3944 (`conflict`) counts as asked. An
unreadable or cut list says nothing.

**Q41.1232 Access withdrawn.** Once a day for each open account that needs a Page: `none` in two
reads 60 minutes apart: first `stopAdvertising` at the level of this account (TADS counts a lost
account but does not pause it), then `setAccountStatus(lost_access)`, `identity_state` `none`,
`identity_changed_at`, task `page_access`. `granted` again **and proved again (Q41.1234)**:
`active`, and the stop is ended. Granted again alone is not enough: the Page may have a new owner
who gave us access for a reason of their own. Not granted for 30 days: the Page is lost, as in
Q41.1234.

**Q41.1233 TikTok's account.** The tenant's TikTok account must be linked to our Business Center by
its owner; no interface asks for it. After the advertising account is made: staff task
`link_tiktok` (send the invitation) and tenant task `tiktok_link`. `listIdentities` of an account
shows **every** TikTok account linked to our Business Center, other tenants' too: so the job never
takes one by itself. Staff name it with `identities.enter` (`BC_AUTH_TT:<id>:<bc_id>`); the job
accepts it only when that list has it and the route is free. An identity of the type with our own
name and picture (`CUSTOMIZED_USER`) is refused: TikTok no longer shows it.

**Q41.1234 Proof that the Page is still theirs.** (one text with TADI's Q41.1615; also its
Q41.1604, Q41.1613, Q41.1614) Our manager's access can outlive the tenant's: `granted` says what
**we** may do, never whose Page it is. So `page-proof.ts` proves it again and notes when.
- **What proves it.** `signed_in`: one of the tenant's connections for this platform lists the Page
  now (`listIdentities` through `sendDiscovery`, read to its end). All working connections are
  asked, the one that listed it last first, until one has it. **"A complete list without the Page"
  means, everywhere in this requirement, that every working connection gave a complete list and
  none had it.** One that breaks off makes the answer unclear. `staff`: staff answer `allow` on
  `page_check`, with a note; it holds 180 days. TikTok's accounts have only the second way, and
  must stand in the list of Q41.1233. When the proof can only come from staff (TikTok, or no
  connection of the tenant for this platform), `page_check` is opened as soon as the identity is
  `granted` (TikTok: found in the list), and again 30 days before the 180 days end; the 30 days
  under "Unclear" do not apply to these.
- **When.** Before the first use; every 20 hours for each request in `made`, `open` or `leaving`
  that has an identity and whose tenant has a working connection for the platform, **whatever
  `identity_proof` says**; a list that breaks off or is not sent is asked for again every hour
  until one is complete; and at once after a **change**, which sets `identity_changed_at`: another
  identity, a connection that was made anew, removed or refused, an access that was withdrawn and
  came back, a route that was released, a tenant that comes back after a stop of 30 days or a new
  round, and another tenant that names the same Page.
- **Proved.** A proof has the instant at which its list was asked for (`signed_in`:
  `identity_signed_at`) or staff answered (`identity_staff_at`). The first proof of the present
  hold sets `identity_proved_from`; a hold ends only by "Lost" or by another identity. When it
  ends, `identity_proved_from`, `identity_signed_from`, `identity_signed_at`, `identity_staff_at`
  and `identity_missing_at` are set to null in the transaction that clears or replaces the
  identity, and `identity_changed_at` to now. So no instant of one Page is ever read for another.
- **The chain.** `identity_signed_from` is the start of the sign-in proofs that follow each other
  without a gap. **A gap is more than 48 hours without a sign-in proof, a complete list of the
  sign-in's Pages without this one, or a time in which only staff vouched for the Page.** The next
  sign-in proof after a gap sets `identity_signed_from` anew: a later sign-in never proves the time
  before it. Reckoned from the columns, a sign-in proof at `t` begins a new chain when
  `identity_signed_at` is null or more than 48 hours before `t`, or when `identity_missing_at` or
  `identity_staff_at` is later than `identity_signed_at`. Else the chain goes on. Staff who answer
  `allow` for a tenant whose sign-in works make the job ask for a sign-in proof at once. The first
  complete list without the Page sets `identity_missing_at` and ends the chain at once, also when
  the second list has the Page again.
- **Lost**: two complete lists 60 minutes apart without the Page, or staff answer `refuse`. At once
  and in this order: when the account exists, `stopAdvertising` at its level; TADI's
  **`giveUpPage(db, { platform, scopeId, cause })`**; in the request the identity is cleared,
  `identity_state` becomes `none` and the hold ends; when the account exists, `lost_access`.
  Without an account the request is `waiting` with the reason `identity`. A step that fails does
  not keep the later ones from being done; the job repeats what is missing. `giveUpPage` makes no
  last read of leads, because what comes in now may be the next owner's; it ends the hold
  (`ads_route_remove` with `p_lost`, so that also the same tenant begins a new hold), gives the
  `form` routes of the Page back, clears the Page in **every** account of the tenant that names it,
  and makes the need `page_choose`. While TADI is not in `main`, this track does what exists then
  by itself: `ads_route_remove` for `page`, the clearing in every account, the need. The tenant
  gets the Page again only by naming it anew. When a Page named anew, the same or another, is
  `granted` and proved, the identity is written to the account, `setAccountStatus(active)`, and the
  stop that this rule or Q41.1232 made is ended by the job. A stop that anybody else made stays.
- **Unclear** (no connection, a list that breaks off, an error): nothing is lost. The tenant gets
  `page_choose` (sign in again). After 30 days without proof staff get `page_check`; without their
  answer in 14 more days it counts as lost.
- **A lead is judged by its own time.** The rules are TADI's (Q41.1615); this track answers its
  port, word for word:

```ts
export interface PageProof {
  /** The first proof of the present hold. */
  from: string;
  /** Since when sign-in proofs follow each other without a gap; null: no sign-in proof now. */
  signedFrom: string | null;
  /** The last proof. */
  until: string;
}
/** Null: no proof now. `after`: a sign-in proof must come from a list asked for later. */
export function pageProof(
  db: TenantDb, input: { platform: AdsPlatform; identityId: string; after?: string },
): Promise<PageProof | null>;
```

  - **Each proof is judged alone.** A sign-in proof counts when `identity_signed_at` is not older
    than 48 hours and later than both `identity_changed_at` and `identity_missing_at` (where they
    are set). An answer of staff counts when `identity_staff_at` is not older than 180 days and
    later than both.
  - **The sign-in proof counts**: `signedFrom` = `identity_signed_from`, `until` =
    `identity_signed_at`.
  - **Only the answer of staff counts**: `signedFrom` null, `until` = `identity_staff_at`.
  - **Neither counts: null.** Then nothing is read, and the leads stay at the platform.
  - `from` = `identity_proved_from` in both cases.
  - **`after`**: when `identity_signed_at` is not later than it, the list is asked for now and the
    answer is the proof of that list. A list that breaks off gives null, and `identity_signed_at`
    stays. When only staff can prove the Page, `after` changes nothing. A call with `after` sends a
    request: it is never made inside a transaction, and begins only with 17 seconds left in the
    run, else it answers null. Two callers at once share one list (a lease on the request row).

  What follows, in TADI's words: a lead from `signedFrom` to `until` is taken when its form is
  read; one after `until` is held back until a newer proof covers it, but only when `signedFrom` is
  not null; **any other time counts only for a form that is ours by its marker with an ad of this
  tenant in `ads_objects`.** So leads from a time when only staff vouched for the Page, or nobody,
  are never taken by a later sign-in, unless the person answered this tenant's own advertisement.

  Advertising goes on meanwhile, except when the Page is lost.
- **Staff release** (TADI's `leads.releaseScope`): it calls `giveUpPage` itself. The daily look
  finds that the route of an identity is no longer held by this tenant (`ads_route_since` null) and
  does the rest of "Lost". Nothing puts the route `page` of a managed account back but a new claim
  of this track.
- **TADI's hourly clean-up gives back routes that no open account uses.** This track claims a Page
  weeks before its account may exist. So `pageHolders(db)` → `{ platform, identityId, accountId
  }[]` names the identities of requests that are not `refused` or `left`; TADI's `matchRoutes`
  counts them as in use.

**Who connects it.** Whichever of TADM and TADI is merged second registers `pageProof` and
`pageHolders` with TADI's `registerPageProof`, lets "Lost" call `giveUpPage`, and adds the test
through both. In each case the platform's lead has a form that A's admin had confirmed, and nothing
is stored for A:
1. A keeps the route and our manager keeps its access, A's sign-in no longer lists the Page, B's
   lead arrives.
2. The same an hour after a good proof.
3. A loses the Page and gets it back a month later: the leads of that month.
4. Only staff vouched for the Page; it is sold on day 10 and comes back on day 30; A signs in on day
   35: the leads of day 0 to 35.
5. A does not sign in for 40 days, the Page is sold and comes back in that time, then A signs in:
   the leads of the 40 days.

In 4 and 5 a lead of A's own form with A's own ad is stored. Three more, in which A's leads must
**not** be lost: one list breaks off on a day between two good ones; A has two sign-ins and one of
them loses the Page; staff vouched first and A signed in later.

**What both specs accept:** a Page that is sold and comes back between two good sign-in proofs, at
most 48 hours apart, is not noticed; and when a platform or our manager is out of reach for more
than 48 hours, leads of forms that were only confirmed are lost for that time, own forms with own
ads are not.

### Money at TikTok

**Q41.1240 Put in, not balance.** (Q41.5; design 4.8) `deposit-amount.ts`, pure. A platform reports
spending up to a day late, so the balance falls before the figures rise. Therefore what may still be
sent is counted from **our own list of deposits**. Amounts are of one currency: the funds', the
Business Center's and the account's are the same (Q41.1217).
- `putIn(a)` = the highest of three:
  1. *our rows*: deposits in that are `done`, `sending`, `unknown`, **or `failed` by `silence`**,
     less those back that are `done` and the losses that stand. A deposit back in doubt counts as
     not returned. For money in the higher, for money back the smaller of `delta_minor` and
     `moved_minor` counts;
  2. the account's booked or reported spending;
  3. *what is seen*: `seen_minor` = the spending known at the last reading of the balance plus that
     balance, plus deposits in claimed since, less those back that became `done` since.

  When the third is above the other two, money lies there that no row explains: the list is read
  again from the account's first day, and what it does not explain is the task `deposit_outside`.
  An advertising credit that TikTok gives counts like money, the strict side.
- `cost(b)` = what a managed account without deposits can cost: spent and still possible up to its
  end days, as the kernel sums it for the funds: `spentBeforeMinor`, the figures of settled days,
  and `untilEndMinor` of `worstCase`. Never below booked or reported spending. Changes in flight
  count.
- `free` = `receivedMinor` (as `view(tx)` gives it) − Σ `cost` of all managed accounts without
  deposits − Σ `putIn` of all TikTok accounts the tenant ever had. One figure unknown: `free` is 0.
- `month` = the account's limit − `spentMonth` − balance; when the 7 days reach into the next
  month, plus that month's limit. `spentMonth` = the higher of this month's figures and (`putIn` −
  balance) now − `base`. `base` is (`putIn` − balance) at the last reading before this month began.
  Each reading of the balance stores `out_minor` = `putIn` − balance, where money in that is in
  doubt counts as not arrived and money back in doubt as returned; the first reading of a month
  copies the old `out_minor` to `base_minor` before it writes the new one. A `loss` lowers both by
  its amount in the same transaction. Without a `base`: the
  known spending before this month. So a gap of an old month (tax, rounding, money TikTok kept) is
  never counted again as spending of a new one.
- `need` = the most the running campaigns can cost up to and including the 7th day, today counted:
  `worstCase` of the guard's input with every end day, also those in `inFlight`, cut to that day:
  `untilEndMinor`, less what was already read on days that are not settled. Null: nothing is sent.
- **in** = the lowest of `need` − balance, `month`, `free`; 0 when below 1.

A balance below 0 counts as 0. When the result is above 0 and below `minInMinor`: the smallest
amount is sent only when `month` and `free` both allow it, else nothing, and after 24 hours the
staff task `deposit_small`. `minInMinor` null: 1 is used and a refusal gives the same task.

**The other platforms must see the money too.** The guard counts TikTok as spent and still
possible; money that lies there unused is neither. So this track adds a port to TADS's
`limits/guard-input.ts`:

```ts
/** Per TikTok account: what was put in. Called inside the transaction of the input. */
export function registerHeldFunds(
  provider: (tx: TenantWriteTx) => Promise<{ accountId: string; putInMinor: number }[]>,
): void;
```

The builder, which has the guard's figures, computes per account `held` = `putIn` less (spent +
`untilEndMinor`), never below 0; with unknown figures `putIn` less known spending. It lowers
`funds.receivedMinor` by the `held` of the accounts that count:
- **Judging a change** (claim, preview, `largestBudget`): every account but those the judged changes
  belong to. The account that holds the money may use it.
- **`fundedUntil`**: the accounts without an active campaign; campaigns the caller adds as active
  count as active. A campaign that is extended uses its own account's money first. The claim of
  each `set_end_day` is judged by the rule above all the same.
- **`watchSpend`**: an account counts only when another managed account has an active campaign.

Without a provider nothing changes, and TADS's KAD2 must stay green. The provider is registered at
the start of the client app, the worker and the staff app. Worked states, all part of TADMS02
(money received 1,000; Google spent 500; TikTok got 400, spent 300, is paused): Google may still
cost 100, not 200 (500 + 100 + 400 = 1,000); TikTok may start again with a worst case of 200 (500 +
300 + 200 = 1,000), of which 100 lie there; with TikTok alone, 400 received, 300 spent and 100
there, a start with a worst case of 100 is allowed.

**What holds.**
- **I1**, tested inside every claim that sends money in: afterwards Σ `putIn` + Σ `cost` of the
  others ≤ money received, as read in that transaction. The port keeps it true for every later raise
  elsewhere.
- **I2**: when the left side is higher for a reason outside us (a refund, a dispute, a transfer
  made by hand, a corrected figure), no money goes in, and money back is asked for within one run
  and again until the difference is 0, the balance is 0, or `deposit_stuck` is open. While a
  deposit is in doubt this time stands still; within one run after its end money back is asked for.

**Q41.1241 Sending money in.** `deposit-job.ts`, job `advertising.deposits` (feature
`advertising.managed`): daily per account after 03:00 of its zone, on `advertising.change.applied`,
`advertising.funds.received`, `.lowered`, `advertising.stopped`, `advertising.account.changed`.
`readBalance` and `transferRoom` first, stored in `ads_balances`; at the claim at most 10 minutes
old **and asked for after the last deposit of this account ended**, else they are read again first.
The claim takes the locks of Q41.1223 and tests again: `deposits.on`, the tenant `on` and not
stopped at any level, the platform not stopped, the account open, no open deposit, the amount
computed **inside** the transaction. (`opening` is not asked: it stops new accounts, not running
ones.) The row is `sending` with a new `request_id` before the call, which is begun only with 17
seconds left in the run. `{ ok: true }`: `done`. Certainly not done and not worth repeating:
`failed` by `answer`; the next run computes anew. `paced` and every other `not_sent`; `transient`
and `rate` **only with `not_applied`**; and a Business Center without money: back to `ready` with
`next_at`, no new row. Every other `transient` is in doubt. A row still `sending` 2 minutes after
`sent_at` is `unknown`; none goes back to `ready` from there. At most 4 deposits in, a day and
account, that are `done`, `sending` or `unknown`. A `ready` row holds nothing up: the next claim
gives it the amount, direction and cause that are right then, or makes it `failed`. `billing` with
`shared_portfolio` or `payment_portfolio`: no deposit at all for this account, task `portfolio`;
its balance is then no hard limit.

**Q41.1242 Doubt about money, and the list.** A lost or unclear transfer is **never sent again.**
- *The daily look*: `listTransfers` of each account from 48 hours before the last complete read,
  once a week from 35 days back, and for closed accounts as Q41.1243 says. All entries of a
  complete read are matched in the order of their time, each to one row and never to two:
  1. by `transaction_id`;
  2. else by amount and direction, among the rows without an id that were sent at most 10 minutes
     after the entry's time: first those that are `sending`, `unknown` or `done`, the one sent
     nearest to it;
  3. **only when there is none of these**, a row that is `failed` by `silence` or `staff`, the
     nearest one sent at most 35 days before the entry. It becomes `done`: the only way out of
     `failed`.

  A row the platform refused with a certain answer (`failed` by `answer`) is never matched. No row:
  `outside`, state `done`, task `deposit_outside`. `deltaMinor` or `outOfCenterMinor` may match,
  because TikTok's amount can hold tax; `outOfCenterMinor` is written to `moved_minor`.
- *In doubt*: the same read 5, 15 and 60 minutes, 6 and 24 hours after `sent_at`. Found: `done`.
  Not found in at least three complete reads, the last one 24 hours after `sent_at`, **and no
  reading of the balance since is higher than `balance_minor`** (for money back: lower by the
  amount): `failed` by `silence`. Else task `deposit_unclear`, and staff say `done` or `failed`
  with a note. Hours in which reading was not allowed do not count.
- **Silence is not proof.** Money in that is `failed` by `silence` holds up no other deposit, but
  stays in `putIn` until it is found or staff settle it as `failed` with a note (task
  `deposit_unclear`). So the next transfer is paid from money the tenant has paid besides it, and
  if both arrive, no more left than was paid in. A tenant without spare funds waits for staff: that
  is the price, and rare.

While it is open the account gets nothing more: with seven days inside, its ads go on.

**Q41.1243 Bringing money back.** The same job and claim, below 0. When, and how much:
- the tenant stopped or the account is leaving (`stopped`, `leaving`): all;
- no campaign of the account ran for 3 days (`idle`): all, because it is held from the others;
- `month` or `free` is below 0 (`lower`): as much as the lower of the two is below 0;
- staff ask (`deposits.back`): the amount named, or all.

For "all" every campaign must be confirmed paused and 3 hours have passed since the last pause. The
amount is at most `maxBackMinor` and the balance; the claim sets it. It works while the tenant is
stopped, while `deposits.on` is false and while the platform is stopped for new spending; only the
seal and a switched-off feature key hold it. Still there after 7 days: task `deposit_stuck`. A
closed account at which money still lies is asked for it weekly for 90 days. The tenant's refund
(TADY) does not wait for it.

**A loss is ours.** What left the balance and is in no figure 7 days later, or what TikTok keeps
from a suspended account, stays in `putIn` until staff write it off: `deposits.writeOff`
(`advertising.money`, a note): a row `loss`, `done`, never more than deposits in less deposits
back, known spending and balance. For a `closed` account whose balance could not be read for 7 days
(refused, not found), or whose task `close_by_hand` staff ended, the balance counts as 0 in this
limit, and *what is seen* is left out of `putIn`: else the customer could never use that part of
what it pays later. A reading that succeeds afterwards brings both back and reverses the loss.
**The same limit holds afterwards**: at every reading of the balance or the figures, and for every
deposit back that is found, when the losses of the account together are above it, a reversing row
`loss` with the opposite sign is written in the same transaction for the difference. So money that
appears after all is not subtracted twice. The task `deposit_loss` names it from 1 % of the month's
deposits on. A closed account's balance (while it can be read) and list are read daily for 7 days,
then weekly until 90 days after closing. The rest is written off by itself after 7 days, only when
the figures of every day up to the last pause are complete; what appears later reverses it. So it
never lowers the customer's funds.

**Q41.1244 Our own money.** A refusal because our Business Center has too little: task
`center_empty`, once, for the platform and no tenant; tried again hourly. Each daily run notes what
the account needs for the next day (`ads_need_put`), and the daily look puts `ads_need_sum` into the
task's params as a number of whole units of `centerCurrency`, so that staff can pay in before it
happens.

### Leaving, closing, deleting

**Q41.1250 When a customer leaves.** (design A24) `leave.ts`, `leaveManaged(db, actor, { platform |
null, cause })`: by staff (`accounts.close`), or by the job when the tenant has been stopped for
`leaveAfterDays`; a stop alone is not leaving. In this order, each step only after the one before
is true: (1) our campaigns are confirmed paused; (2) spending is settled: last figures complete for
every day up to the stop, TADS booked them; (3) TikTok: money back until the balance is 0 or
`deposit_stuck` is open; (4) the platform's own way; (5) TADI's `beforeClose`, when it is in
`main`, says that the last leads are read (it waits at most 1 hour); the row is `closed` with
`setAccountStatus`, `ads_slot_free`, `left`, the event.

**Q41.1251 The platform's own way.** `closes` of Q41.1203. `api` (TikTok): `closeAccount` at least
3 days after the last delivery, begun only with 17 seconds left; `failed_infos` names what is
missing, tried daily, after 10 days the task `close_by_hand`. A lost or unclear answer:
`getAccount` is read; not usable is done, else it is tried the next day. The balance that comes
back by itself is written as a deposit back by the last look at the list. `staff` (Google, Meta):
task `close_by_hand`; at Google the text says that the account can go to the customer with its
history ("Change who pays"), at Meta that it stays with us. `leave` (Microsoft, LinkedIn): nothing
is sent; the account stays paused with us. Where we have access to a Page: task `page_release` for
staff and a line for the tenant how to remove us. The routes go back when the account closes, as
TADI does it for every account (its Q41.1613: the last read of leads first, then the routes). That
an account is never used for another customer rests on its **slot**, which keeps the id for good,
and on the marker in its name. When TADI is not in `main`, this track gives the route `page` back
at closing. **A request that ends (`left`, `refused`) without an account gives it back in the same
transaction**, so that no Page stays blocked for its real owner. For the Page: our access may still
exist then, so whoever brings this Page next finds it `granted` before we asked, and `page_check`
(Q41.1231) decides, unless its own sign-in proves it.

**Q41.1252 A tenant that comes back.** `wantAccount` after `left`: a new round, a new account;
`start` does the same only while `barred_at` is null. Before `left` the running leaving is
cancelled by `wantAccount`, and by `start` only while `barred_at` is null, and by both only while
step (4) was not sent. A `wantAccount` that comes later is kept (`wanted_by` `asked`) and applies
at `left`.

**Q41.1253 Closing and deleting the tenant.** Jobs of a closed tenant do not run, so everything that
needs a platform must be over before.
- `managedIdle(db)`, which reads rows only and works in the staff app → null, or the first of
  `opening` (a request `sending` or `unknown`), `money_out` (an open deposit; or `balance_minor` of
  `ads_balances` above 0; or a balance read more than 24 hours ago while `putIn` is above settled
  spending; accounts that are `closed`, or whose `deposit_stuck` is open, do not count),
  `account_open` (an account not `closed`).
- `tenants.close` starts leaving on every platform and refuses with `CONFLICT` and the code while
  it is `opening` or `money_out`. For every account whose campaigns are confirmed paused and, at
  TikTok, whose balance is 0 or `deposit_stuck` is open, the closing transaction itself writes
  `closed`, frees the slot, writes `left`, gives the route `page` back and leaves the task
  `close_by_hand`: nothing has to be sent for it. **For every TikTok account the tenant ever had,
  also one closed earlier, at which money may still lie by the rule of Q41.1202, it also writes
  `left_minor` and the task `money_left`**, because no job looks afterwards.
- `deleteTenant` refuses while `managedIdle` answers a code. After such a closing it answers null.
- **The way out that always works:** `accounts.close { force: true, note }` (`advertising.money`)
  does all its writes in the staff transaction and sends nothing and waits for nothing (no
  `beforeClose`): also for a closed tenant, with the key off, and from `unknown`. The row becomes
  `closed`, the request `left`, the route `page` goes back. **Nothing is written off by `force`**:
  an open deposit stays open and counted, and money that may lie there stays in `putIn`. The looks
  of Q41.1242 and money back (Q41.1243) go on for the closed account while the tenant's jobs run;
  for a closed tenant `left_minor` and `money_left` are written instead. Staff who want the funds
  free at once use `deposits.writeOff`. The slot stays `used`, with its id if it has one, and loses
  its `tenant_id`, as after a deletion, so that the tenant can come back; the marker stays in the
  daily look. The task `close_by_hand` stays open for the platform.

### Tasks, checks, invoices

**Q41.1260 Tasks.** (design outline 5) `tasks.ts`; the closed list of codes with who, what ends it
and its text key. `put` for an open task of the same tenant, platform, code and `subject` raises
`count` only. `params` hold ids, codes and member names; never a name, an address, an amount or a
platform's message. A task that a state made ends by itself when the state is over; staff can end
only those marked *hand*.

| For | Codes |
| --- | --- |
| Staff, *hand* | `trade_check`, `trade_value`, `manager_access`, `our_mistake`, `not_usable`, `refused`, `account_unclear` (these answer `again` or `give_up`; `manager_access` only `again`), `deposit_unclear` (by `deposits.settle`), `deposit_loss` (by `deposits.writeOff`), `money_left`, `attach_billing`, `smart_plus`, `link_tiktok`, `page_check`, `page_release`, `account_twice`, `account_unknown`, `close_by_hand`, `details_changed`, `compare_invoices`, `invoice_mismatch`, `paid_without_money`, `refund_failed`, `dispute`, `fee_missing`, `deposit_outside`, every `alarm_<code>` |
| Staff, by itself | `nothing_to_open`, `our_address`, `open_by_hand`, `account_gone`, `portfolio`, `deposit_small`, `deposit_stuck`, `center_empty` |
| Tenant | `advertiser_data`, `page_choose`, `page_access`, `tiktok_link`, `verification`, `not_possible`, `platform_not_possible` |

`connectAdsTasks()` connects `setAdsAlarm` (TADS's codes become `alarm_<code>`) and, when TADY is
there, `setFundsAlarm`. Both take **one** listener per process, so it is called once at the start of
the client app, the worker and the staff app. A listener that fails never fails its caller. Alert
rules for the staff: `ads_task_old` (a staff task open for more than 3 days, warning),
`ads_deposit_unclear` (critical), `ads_account_twice` (warning).

**Q41.1261 A daily look at the whole list.** `daily-check.ts`, an entry `ads-managed-check` of
`cron.ts`. Once a day per platform (cursor in `platform.job_cursors`), in slices: `findAccounts({
marker: null })`, all pages; for each page `ads_look_note` and `ads_unknown_accounts`. An account
of ours that no slot knows: task `account_unknown` without a tenant. After a **complete** list
`ads_look_end` makes `account_gone`. Two accounts of one page run with one marker: `account_twice`.
The entry is called for every tenant each minute and returns from memory at once when nothing is
due; a due run sends as the tenant it was called for when that tenant has an open managed account
on the platform, else it waits for the next one. It uses the functions of Q41.1202 and no others,
so it learns ids it already has and numbers, never a tenant. On the 5th of a month it makes
`compare_invoices` for each platform with used slots, and it tends `center_empty`.

**Q41.1262 Invoices.** (design 4.11, last point) No wire reads an invoice, so staff put the
platform's monthly lines in: `invoices.put { platform, month, lines: { externalId, invoicedMinor,
taxMinor, currency }[] }`, at most 500, again allowed, each line replacing the one before.
`externalId` leads to the tenant through its slot; an unknown one is answered as `unknown`. Each
line is compared with `ledgerSpendOf`, by the rule of `funds.compare` (1 %; tax apart; another
currency is wrong); not right: task `invoice_mismatch` for that tenant. `invoices.get` answers sums
and the wrong lines, and, 100 slots at a time by a cursor, the accounts that spent in that month
and have no line. Nothing is booked: a difference is corrected by staff in TADY.

### Procedures

**Q41.1265 Tenant.** `advertising.details.get` (read) → the data of Q41.1215 with `source` and
`missing`, and the trades with labels; `advertising.details.set` (change, admin) → `{ ok, missing }`
or `VALIDATION` per member. Both: scope tenant, grant `config.edit.workflows`, feature
`advertising.managed`, no API key; "admin" also means the caller is in `tenantAdmins`. After an
account exists, `set` answers `{ ok: true, laterOnly: true }`. No other tenant procedure is added.

**Q41.1266 Staff.** Router `admin.advertising`, contract `advertising/managed.ts`. Each change
leaves the tenant's audit row and the staff audit row; each that needs a platform writes a row and
queues the job.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `accounts.list` | read | `{ platform?, state?, cursor }` over all tenants → tenant, platform, state, reason, since; from slots and tasks, at most 100 |
| `accounts.get` | read | `{ tenantId }` → requests with the name to type, accounts, deposits, tasks |
| `accounts.request` | manage | `{ tenantId, platform }`: `wantAccount` |
| `accounts.hold`, `accounts.enter`, `accounts.close` | manage (`force`: money) | Q41.1226, Q41.1250, Q41.1253 |
| `identities.enter` | manage | `{ tenantId, platform, identityId }` |
| `details.set` | manage | `{ tenantId, … }`, source `staff` |
| `tasks.list` | read | `{ for?, code?, platform?, tenantId?, state, cursor }`, oldest first, at most 100 |
| `tasks.done` | manage | `{ taskId, answer?, note }`; `trade_check` and `page_check` want `allow` or `refuse`; the others of Q41.1260 `again` or `give_up` |
| `tasks.add` | manage | `{ tenantId, platform, code: 'verification' \| 'page_access' }`; documents go from the customer to the platform's own link and are never kept here |
| `managedSettings.get`, `.set` | read; manage (`deposits`, `slots`: money) | `{ key, value, version }`, `CONFLICT` on an old version |
| `deposits.list` | read | `{ tenantId }` |
| `deposits.back`, `deposits.settle`, `deposits.writeOff` | money | `{ tenantId, accountId, amountMinor \| null }` (null: all); `{ tenantId, depositId, was: 'done' \| 'failed', note }`; `{ tenantId, accountId, amountMinor, note }` |
| `invoices.put`, `invoices.get` | money; read | Q41.1262 |

No answer holds a credential, a lead's value or a platform's raw message. `accounts.get` shows the
error's class and code.

**Q41.1267 Exports for later tracks.** From `managed/index.ts`: `wantAccount`, `accountStates(db)`,
`registerWantedPlatforms`, `pageProof` and `pageHolders` (Q41.1234, for TADI),
`advertiserDetails(db)` (the data of Q41.1215; TADA reads the website, country and address there,
so that a tenant that told us once is not asked again), `leaveManaged`, `managedIdle`,
`registerManagedExtras`, `putAdsTask`, `endAdsTask` (codes of the closed list only),
`managedSetting`, `connectAdsTasks`. `askManager`, the claims and `takeIdentity` are not exported;
a test proves it.

### Scale, failure, switching off

**Q41.1270 5,000 tenants.** No job runs for a tenant without work: `advertising.accounts` and
`.deposits` start from events and from `ads_due`. TADS's half-hourly `advertising.sweep` gets a
port, `registerSweep((db) => Promise<void>)`, in its own file, and this track's provider puts right
what is overdue here (a hint lost costs 30 minutes at most). Every list a person or a job reads has
an index and a limit. What happens when 5,000 tenants start on one day: 5,000 requests are written,
the growth limits let the first 50 (Google) through, the rest wait in order, and staff see one
number and not 5,000 tasks: the reasons `slot` and `quota` make **one** task `open_by_hand` for the
platform, with the number of waiting, not one per tenant.

**Q41.1271 Killed or run twice.** Every job can be killed at any point and run twice at once: state
changes happen in transactions under the tenant's lock, a row says `sending` before a call leaves,
and nothing in doubt is sent again before it was looked for, and money in doubt never. Proof: KAD17
and KAD22.

**Q41.1272 The app's normal pages cost nothing.** No page, no session answer and no record list asks
this track anything; no code of it is in the browser bundle. Only `advertising.status` asks its two
providers, with at most two queries.

**Q41.1273 Switching off without a deployment.**
- One tenant: the key `advertising.managed` off (staff `overrides.setFeature`; seen within 30
  seconds): no job, no call. **Stop first**, else campaigns run to their end day and money at TikTok
  stays there; `docs/HOWTO.md` says so.
- All tenants: `opening.all` false: no new account; `deposits.on` false: no money out; both from
  the next claim on. Money back, checks and leaving go on. `opening.<platform>` does it for one
  platform.
- Running accounts keep getting money while only `opening` is false.
- Everything at once, pauses too: TADS's seal. When it is lifted, nothing is sent twice and no
  request is stuck: the hours under it are not counted (Q41.1224, Q41.1242).

### Proof

**Q41.1280 The simulated platforms.** `packages/server/test/advertising/managed/sim/`: the manager
side of the five platforms behind TADH's `setFakeWire`, with the differences of the table "What the
five wires really do", each switchable and each with a test: lists that show a new account up to 20
hours late or never complete, Google's `notFound` for 5 minutes, Meta's limit of 5, Microsoft's own
customer id, TikTok's review, transfers that arrive after a lost answer, the smallest amount, the 3
hours, a suspended account that keeps 10 %, and identities of other tenants in one list. Fates per
request: answered, refused, lost before, lost after, slow. It counts what really exists.

**Q41.1281 KAD17: no account twice, none for two tenants.** `node tools/kpi/ads-managed.mjs --only
KAD17 [--runs <n>] [--seed <n>] [--plant <name>|all] [--gate]`: 1,000 runs, a worker process killed
with `SIGKILL` before the claim, after it, after the platform has it, before and after the record
and during the read-back; two workers at once in a quarter of them; several tenants under one
manager. At the end: accounts with one marker 0 above one, accounts of two tenants 0, slots over
the limit 0, requests without an end 0. Planted faults, each of which must be found:
`resend_after_lost`, `list_page_is_end`, `slot_after_send`, `marker_per_attempt`.

**Q41.1282 KAD22: money moved once and never too much.** `--only KAD22`: 1,000 histories of 60 days
over a month's turn, with TikTok **and a second managed platform**, random limits, funds, refunds,
disputes, spending, figures up to 24 hours late, tax taken from the balance, transfers made by
hand, certain refusals followed by the same amount, answers lost for good, transfers that arrive or
are listed up to 5 days late, suspensions that are lifted after a write-off, closed accounts that
can no longer be read, two jobs at once, kills, accounts that close with money in them, tenants
that come back, are forced closed and are deleted. Counted: claims after which I1 does not hold 0;
raises elsewhere that break it 0; histories in which I2 does not come to its end 0; transfers made
twice 0; transfers the platform has and our list lacks 8 days later 0; **money at TikTok that no
row, `left_minor` or open task shows 8 days later 0; more really sent than was paid in, less the
highest losses booked so far, 0; a loss that still stands although its money was seen again 0**;
what a wrong answer of staff costs is counted apart; money left at a customer who left 0 (but what
the platform keeps); accounts that get nothing for 3 days although limit, funds and need allow it
0; a paused campaign that its own account's money could pay and that is refused 0. The simulated
staff answer `deposit_unclear` after 1 to 3 days. Planted faults: `trust_balance`, `resend_lost`,
`forget_unknown`, `back_counts_early`, `no_held_funds`, `held_counts_itself`, `old_gap_again`,
`match_failed_first`, `silence_is_proof`, `loss_not_reversed`, `stale_balance`, `delete_forgets`.
The timelines below are fixed cases of `pnpm test` (`managed/attacks/money-*.json`). While this
spec was corrected the rules of Q41.1240 to Q41.1243 were run in a small random model of one TikTok
account (not in the repository; no second platform, no refunds): 0 of 9,000 histories sent more
than was paid; with `match_failed_first` 111, with `silence_is_proof` 3,214, with `trust_balance`
8,458 did. It is a sketch and no proof; KAD22 is. A sample of 40 runs is in `pnpm test`.

Fixed timelines, each with what must come out (all in one currency; "out" is what really left):
1. Paid 200. In 100, 20 spent, back 80 refused with an answer, back 80 done. One entry of −80: it
   goes to the second row; `putIn` 20. In 180, 90 spent and not reported: nothing more goes. Out
   200.
2. Paid 100. In 50 refused with an answer, in 50 done: `putIn` 50, not 100.
3. Paid 50. In 50, no answer, nothing found: `failed` by silence, `putIn` 50, nothing more goes; it
   arrives at hour 75: `done`. Out 50.
4. Paid 100. In 100, 60 spent, suspended, 40 written off, 40 appears again and comes back: the loss
   is reversed, `putIn` 60. In 40: out 100.
5. Paid 100. In 50 arrived without an answer, `force`, the tenant comes back: the new account gets
   at most 50 until the first 50 is found and brought back.
6. Paid 100. In 100, 60 spent, 40 stuck, the tenant is closed and deleted: `left_minor` 40 and an
   open `money_left` remain.

**Q41.1283 KAD23, KAD24, KAD25.** `--only KAD23`: 5,000 tenants with 2 accounts each on a scratch
database, simulated platforms answering in 300 ms. TADH's `setFakeWire` leaves the pacing out, so
the simulator calls TADH's `takeSlot` itself, with the real rates (requests a second for our whole
app: TikTok 8, Google 8, Microsoft 5, LinkedIn 5, Meta 20; one tenant at most a fifth), and TADS's
daily reads of figures run beside it. 5,000 TikTok accounts × 4 calls at 8 a second are 42 minutes
at best. A second part runs the queue for 30 simulated days: 5,000 tenants ask for 50 places, 10 %
of the waiting stop being ready. `--only KAD24`: the home page and `records.list` beside the first
part. `--only KAD25`: the switches of Q41.1273 while 200 tenants are being opened and paid in, and
a seal of 48 hours in the middle. The set clock makes days short; each command runs its parts at
the same time where they do not share a database.

**Q41.1284 Isolation and attacks.** (K1; design 10.1) Cases written before the code in
`test/advertising/managed/attacks/*.json`; a test fails at acceptance when a case is run by none:
1. Another tenant's account id, request, deposit, task and identity in every procedure and every job
   payload: "not found", nothing sent.
2. A hand-entered account of another tenant, with another tenant's marker, with none, outside our
   manager, entered by two tenants at once.
3. A Page of another tenant: claimed first by the wrong one, granted before we asked, asked for and
   still `pending`, or left over from a customer who went, and entered for the next one, no longer
   the tenant's while our access and the route are still there, sold and back while only staff
   vouched for it or nobody signed in, entered by staff for the wrong tenant; a TikTok account of
   another tenant in the list.
4. A transfer and a closing whose id is swapped in the input, the request or the answer.
5. A platform that lies: another account's id for our marker, our marker in a foreign account, an
   endless list, a negative balance, 10^15.
6. One tenant that asks for a hundred accounts, stops and starts in a loop, or changes its trade
   after the check.
7. Leaks: no name, address, amount, token or platform message in a task, event, log line, job
   payload or another tenant's answer.
8. A member who is no admin; staff with `read` only; `manage` without `money` for `deposits.*`.

`isolation-inputs/advertising-tadm.ts`, `isolation-jobs/advertising-tadm.ts`, the definer functions
in `isolation-inputs/platform-api.ts`; `packages/permissions/test/matrix/part-41.test.ts` gets the
two tenant procedures, the staff matrix all of Q41.1266.

**Q41.1285 Documents.** `docs/ARCHITECTURE.md` (states, slots, "put in, not balance", who may end
what), `docs/HOWTO.md` ("Open a platform for managed accounts", "Add a task code", "Switch managed
accounts off": stop first), `docs/RUNBOOK.md` (an account in doubt; a transfer in doubt; money
stuck; the Business Center is empty; a customer leaves), `docs/THREAT_MODEL.md`,
`docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `autobuild/UI_DEFERRED.md`,
`docs/HUMAN_TODO.md` lines `41-TADM-1` and on: (1) after each approval, per platform: set
`opening`, slots and our address (10 minutes); (2) after TikTok's first sign-in: match our trades
to TikTok's numbers; (3) once a month: put in the invoice lines; (4) before `deposits.on`: the live
check of one smallest transfer in and back, which TADT2 builds. Existing lines 41-1 to 41-15 are
named, not repeated.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD17 accounts created twice, or one account for two tenants | 0 of 1,000 killed runs; each planted fault found | `node tools/kpi/ads-managed.mjs --only KAD17 --gate`; `… --only KAD17 --plant all --gate` |
| KAD22 transfers made twice; money in although I1 would not hold; I2 without an end; an account starved | 0 each, in 1,000 histories with kills; each planted fault found | `… --only KAD22 --gate`; `… --plant all --gate` |
| KAD23 5,000 tenants | The daily work of all is done at most 4 hours after it is due, with one worker and the real pacing (calls per platform and the busiest second are reported; the largest number the cron alone carries goes to `docs/RUNBOOK.md`); a minute with nothing due starts 0 jobs and costs at most 50 ms; `tasks.list` and `accounts.list` p95 at most 200 ms with 20,000 tasks; `ads_slot_take` p95 at most 20 ms with 5,000 slots; a place free while somebody ready waits: 0 longer than 48 hours, and 0 longer than 12 hours when nobody ahead stopped being ready; order broken: 0 | `… --only KAD23 --gate` |
| KAD24 the app's normal pages | p95 of the home page and `records.list` at most 1.05 × while KAD23's work runs; 0 queries of this track in both; no file of `managed/` in the browser bundle, K6 not worse | `… --only KAD24 --gate`; `pnpm kpi:k6 --gate` |
| KAD25 switching off | From 60 seconds after the switch: 0 new accounts and 0 money out, for one tenant and for all (calls already under way are counted apart, at most one per worker); money back still arrives after `deposits.on` is false; after a seal of 48 hours 0 requests stuck and 0 sent twice | `… --only KAD25 --gate` |
| KAD2 of TADS, because the guard's input gets a port | 0 violations, as before | `node tools/kpi/ads-server.mjs --only KAD2 --gate` |
| KAD13 leaks | 0 | `pnpm verify` |
| K1, K2, K4 | pass, not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

KAD22 to KAD25 are new ids: TADI took KAD18 and KAD19, TADV KAD20 and KAD21. Each result goes to
`autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing: the keys are off and the settings say "closed". Later, for a tenant with the keys: after
it sets a budget and starts, it may be asked once for its data and once for its Page. Staff get
procedures, no screen. "Deploy:" line: "migrations 4120, 4121 and 4122 run; no variable is needed;
nothing opens until staff set `opening` and `deposits`".

## Frozen clauses changed

Only lists that grow: tenant tables, client functions (`client-functions.test.ts`), procedures. If
a file under `packages/*/test/contract/` or `docs/contracts/` must change for them, the clause and
the reason go to `docs/DECISIONS.md`, `pnpm contract:record` runs, and an independent review
follows. The fixed table `MANAGER_CALLS` of TADH grows by three rows; it is no frozen contract, but
its change is reviewed as one.

## Out of scope

- Any real platform and every live check: the bindings. This track is proven on the simulated ones.
- The guard, limits, exposure, breaker, stops, pauses, figures, booking, and the platform's own
  account cap (`set_account_cap`, renewed daily): TADS. Google's `accountCapFor`,
  `readAccountBudget` and `billing.ts`: TADG2. Meta's cap, its read-back, `two-tier.ts` and
  `instagram.ts`: TADF2. Microsoft's insertion orders: TADB2. LinkedIn's `group-budget.ts`: TADL2.
- Which platforms suit a business, how many, their order (`platforms.setOrder`), the split between
  accounts and the plan: TADA (its spec, Q41.1409, Q41.1410, Q41.1427). Rules and pace: TADP.
- Reading an invoice by interface (Google's `InvoiceService` with invoicing): nobody yet.
- Overview over tenants, exposure, version ends, seal and breaker procedures: TADO.
- The tenant's refund, fee, disputes and correction of the ledger: TADY.
- Handing a Google account to the customer, verification papers: people, by the tasks.
- Closing a LinkedIn account by interface: it is final, and design A24 leaves the account paused.

**Every point of the running tracks' notes that touches this track or managed accounts, and what
the bindings must still do** (`autobuild/specs/part-41/NOTES.md` section 8), so that nobody has to
read it again:

| Point | Answer |
| --- | --- |
| TADT: ads run only under a linked TikTok account | Q41.1233 |
| TADT: `createAd` lacks `call_to_action_id`; the portfolio operations | Out: TADT2, first step |
| TADT: Smart+ is approved per advertising account | Task `smart_plus` before `open`: Q41.1203, Q41.1225 |
| TADT: any payment portfolio makes the balance doubtful | Never passed on (Q41.1203); found: no deposits, task `portfolio` (Q41.1241) |
| TADT: `budget_auto_adjust_strategy` missing; read-back of `setBudget`; a stop answered `unknown` | Out: TADT2, TADS |
| TADT: Promote, TopView, Branded Mission, GMV Max are not in the object list | Out: TADS, TADO. No harm here: `putIn` counts money, not campaigns |
| TADT: the transaction list is needed before a transfer; no operation reads it | Q41.1212, Q41.1242 |
| TADT: creating an account or an ad has no repeat key | Q41.1223, Q41.1224; the ad: TADS |
| TADT: `accountOf` of a transfer answers our Business Center | Q41.1211 |
| TADT: `trade` is TikTok's number | Q41.1205, `listTrades` |
| TADT: 40100 names no wait | Out: TADT2 |
| TADF: the account's cap is null without one, `spentMinor` from TADS's figures | Out: TADS, TADF2 |
| TADF: only an invoice group or `invoice` in `billingId`; no trade field; `UNFOUND` | In the wire; `billingId` is the manager's (Q41.1203) |
| TADF: European payor and beneficiary before the first European ad set | Out: TADF2. This track's data has the legal name for it (`ads_advertisers`) |
| TADF: no secret name for a Page's token; `sendWireAsPage` | Out: TADF2 |
| TADF: nothing managed is spent at Meta before live check TADF-1 | `opening.meta` is false until staff set it (Q41.1204); the runbook names the check |
| TADL: days times budget is no limit; no cap | Out: TADL2, TADK |
| TADL: `identityState` does not compare the member with ours | The question already asks for our member's roles only; the comparison: TADL2, with a case in the simulator here |
| TADL: LinkedIn's manager id is our member's; zone `UTC` | Q41.1210; the account's zone is stored as TADS says |
| TADL: a larger picture; `DATE_TOO_EARLY`; redirects of `uploadImage` | Out: TADL2 |
| TADG: `closeAccount` refuses; `setAccountCap` refuses | Q41.1251 (task); TADG2 |
| TADG: currency and zone are permanent; `notFound` for minutes | Q41.1215; Q41.1225 |
| TADG: Google's opaque ids, joined requests | Out: TADG2 |
| TADB: 5 minutes until an account is listed; `Draft` until payment; never unlinked | Q41.1224, Q41.1225, Q41.1203 |
| TADB: the account's own customer id is needed later | Q41.1223 point 5 |
| TADB: places in a second request (`microsoftTargeting`); `objects` for every call | Out: TADS, TADB2 |
| TADF, TADG, TADT, TADH: Meta's `spend_cap` read back and pictures as bytes; Google's asset group in one request; TikTok's cost of 2 per ad; `figureDays`, `nextStep` | Out: TADF2, TADG2, TADT2 (the places for them are TADS's) |
| TADH: the staff side cannot send; the key `advertising.managed` exists | Q41.1210, Q41.1266; no key is added |
| TADH: Meta's 613 codes must not stop pauses | Out: TADS, TADF2. Here: `noteRate` never with null (Q41.1210) |
| TADH: `accounts.ts` does not check Meta's `fields` | Out: TADF2. The manager calls of this track take no field from an input |
| TADY: `setFundsAlarm`, `funds.compare` | Q41.1260, Q41.1262 |
| TADY: every account-day up to the stop must be booked | TADS books; leaving waits for it (Q41.1250) |
| TADS: `registerManagedAccount`, `setAdsAlarm`, `registerNeeds`, `advertising.started`, limit 0 | Q41.1223, Q41.1260, Q41.1222, Q41.1221, Q41.1225 |
| TADS: closing a TikTok account, comparing invoices, the transfer's target | Q41.1251, Q41.1262, Q41.1211 |
| TADK: a tenant's total waits for the month to turn; `since`; `largestMovableDaily` | Out: TADS, TADP. `need` uses `worstCase` as it is |
| TADP, TADA: held trades in a table of this track, no waiting for `ads_defaults` | Q41.1204 (`heldTrades`) |
| TADA: `wanted`, `accounts[].state` | Q41.1217 |
| TADP, TADA: new alarm codes (`rule_note`, `rule_last_ad`, `brief_incomplete`, `plan_invalid`, `plan_waiting`) | They become tasks like every code (Q41.1260) |
| TADI, TADV: `accounts/` is shared; the others' alarm codes stay; `beforeClose`; routes of a closed account | "Where the track starts"; none is added; Q41.1250, Q41.1251 |
| TADI: a managed tenant's control of its Page is proved again; `scope_lost`, `leads.releaseScope`; 2 minutes between two holders; `adsNow()` for routes; `signedFrom`, `after`, `giveUpPage` | Q41.1230, Q41.1234 |
| TADG: new refusal codes (`gender_not_supported` …), `maxResults` | Out: TADG2, TADC |
| Part 44: versions of rules, the planner's instruction | Out: TADP, TADA |

## Decisions taken by default

1. **Three migrations, `4120` tenant, `4121` and `4122` platform**: one number per file, and the
   slots are reviewed apart from the tasks. `4123` to `4129` stay free. The design puts both tables
   in 4120.
2. **More tables than design 7** (`ads_advertisers`, `ads_deposits`, `ads_slots`,
   `ads_managed_settings`, `ads_invoice_lines`), each needed by a rule above.
3. **The staff's settings have a table of their own.** The design keeps the held trades in
   `ads_defaults`, which is TADP's (4130). TADP runs beside this track, so nothing here may wait for
   it; TADP's and TADA's specs say the same.
4. **The money to TikTok is counted from our own deposits, and the guard is told of it** (a port in
   TADS's file). Design 4.8 says "never above the account's share" and does not say how. Counted
   from the balance, a late figure would let twice the customer's money leave: 50 in, 50 spent,
   balance 0, no figure yet, 50 more.
5. **After a lost answer 24 hours are waited** before an account is created again, and a transfer is
   never repeated. The design names no time. A day late is cheap; a Meta slot is gone for good.
6. **Accounts made by hand carry the marker in their name.** The design checks "under our manager"
   and "in use", which does not stop staff from giving tenant A the account made for tenant B.
7. **A Page that was granted before we asked is checked by staff**, unless the tenant proved it by
   its own sign-in.
8. **The Page comes from the tenant's own sign-in**, although the design's route A knows only
   "accept our request". Without it nobody proves whose Page it is. Staff may enter it instead.
9. **Money first, then the account.** A slot is scarce; a customer that never pays shall not take
   one. The questions are asked at once all the same.
10. **Leaving starts 90 days after a stop**, a setting. A new account loses its history, and
    closing at TikTok is final.
11. **LinkedIn stays paused** (A24), although its wire could close it.
12. **`tenants.close` refuses while money lies at TikTok**, because jobs of a closed tenant do not
    run.
13. **One tenant procedure pair is added** (`advertising.details.*`). Design 8.1 calls its list
    complete, but the trade, the website and the zone have no other place to be told.
14. **`other` is a held trade.** The check is worth nothing when "other" passes.
15. **`transactions.ts` and three rows of TADH's table are written here**, not by TADT2: the notes
    say so, and the money rules cannot be proven without them.
16. **The daily check borrows a tenant's share of the pace**, because `sendManager` wants a tenant.
17. **The choice of platforms is left to TADA**, whose spec has it already; the design's outline
    gives this track "which platforms a tenant can have", and that is what `canOpen` answers.
    Without TADA only Google or Microsoft open by themselves.
18. **Models and reviews follow the owner's plan of 22 December 2026** (pull request 121), not the
    older line "no step runs on `fable`" and "Fable owed" of the writers' brief.
19. **A loss at TikTok is written off by staff**, not by itself, because nobody can tell a late
    figure from a lost one; only closing does it alone.
20. **A hand-made account may pass our growth limits**, because the platform's own page lets people
    do what the interface refuses.
21. **A transfer that nobody can find stays counted until a person says it failed.** The other way,
    taking silence for proof, lets twice the money leave when it arrives late. A tenant without
    spare funds waits for staff in that case.
22. **The proof of a Page is the tenant's own sign-in, daily**, and 180 days for a word of staff,
    which opens only the tenant's own forms with its own ads. No platform tells us that a customer
    lost its Page.
23. **33 steps instead of 12.** The design's outline has no step for the attack cases, the wire's
    missing operations, the simulated platforms, the door with its table, invoices, the settings,
    the four reviews on Fable, the size at 5,000 tenants and the documents; it counts moving money
    as one step, which is three, and no step may pass 770 lines.

## Screens for later

Built by this track since the owner's word of 23 December 2026 (docs/REQUIREMENTS.md section 23): the first in TADMS34, the
staff's tasks and accounts in TADMS35, the invoices in TADMS36. No row goes to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADMS11 | Tenant: We need something | One thing at a time: complete your data (already filled in as far as known); choose your Page; accept our request; link your TikTok account | `advertising.details.*`, `advertising.status`, `advertising.accounts.identity` |
| TADMS26 | Staff: Tasks | Oldest first, by kind and platform; what to do, the link, the name to type; end it with a note | `admin.advertising.tasks.*` |
| TADMS26 | Staff: Accounts | All tenants and platforms with state and reason; request, enter, close; deposits; settings and places left | `.accounts.*`, `.identities.*`, `.deposits.*`, `.managedSettings.*` |
| TADMS27 | Staff: Money (a part of TADY's) | Put in the platform's invoice, see what differs and what is missing | `.invoices.*` |

## Step outline

**Models** (the owner's plan of 22 December 2026). A build step that follows this spec in one
package with its tests named: `sonnet`, medium. One across packages, on the database, on
concurrency, or one that failed once: `opus`, high. The review of a step, by an agent that did not
see the work: `opus`, high. **`fable`, high, is required for the four review steps TADMS10,
TADMS17, TADMS22 and TADMS31** (tenant isolation, permissions, code that moves or limits money),
before the track is ready. If more than 70 % of the week's Fable use is spent: do it on `opus`
high, write the step into `autobuild/FABLE_OWED.md`, and repeat it on Fable after the reset. In a
review step the reviewer reports, and a builder (`opus`, high) repairs at the cause and adds the
case.

Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and reports `Verify: exit 0`; one full `pnpm verify` in TADMS32. No step is longer
than about 770 lines of code and tests. `T` stands for
`pnpm test packages/server/test/advertising/managed`. Each step's report names the existing code or
package it used and what it searched for (builder rules 14 and 15); this track needs no new package.
Fixtures and expected results are written before the code. No step calls a platform.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADMS01 | Check what was merged | docs | The names of "Where the track starts"; differences in `docs/DECISIONS.md`; the shared-file table checked against all branches; TikTok's four paths read again, and which transaction types are transfers. Proven by `node tools/verify.mjs --only check` | `opus` high | none | Q41.1206 |
| TADMS02 | Attack cases and expected results first | test | `managed/attacks/*.json` with their reader; 12 tenants for the accounts to open; 30 worked states for the deposit amount, a month's turn and a second platform among them; the six timelines of Q41.1282. Proven by `T` | `opus` high | `opus` high | Q41.1284, Q41.1217, Q41.1240 |
| TADMS03 | Tenant tables | build | `4120`, lists, row factories. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | `opus` high | `opus` high | Q41.1201 |
| TADMS04 | Slots and settings | build | `4121`, typed methods, inputs, restore class, delete; 50 callers at once for the last place, the order under both limits. Proven by the same commands | `opus` high | `opus` high | Q41.1202, Q41.1227 |
| TADMS05 | Tasks, invoice lines, the daily look's functions | build | `4122`, the same lists. Proven by the same commands | `opus` high | `opus` high | Q41.1202 |
| TADMS06 | Rules, settings, trades, extras | build | `rules.ts`, `settings.ts`, `trades.json`, `trades.ts`, `extras.ts`. Proven by `T` | `sonnet` medium | `opus` high | Q41.1203 to Q41.1206 |
| TADMS07 | What TikTok's wire lacks | build | `transactions.ts`, fixtures, notes. Proven by `pnpm test packages/ads-wire-tiktok` | `sonnet` medium | `opus` high | Q41.1212 (wire) |
| TADMS08 | The simulated platforms | build | `managed/sim/`, one test per difference and fate. Proven by `T` | `sonnet` medium | `opus` high | Q41.1280 |
| TADMS09 | The door | build | Three rows in `transport/accounts.ts` with samples; `door.ts`, `target.ts`; import test. Proven by `T`, `pnpm test packages/server/test/advertising/transport` | `opus` high | `opus` high | Q41.1210 to Q41.1212 |
| TADMS10 | **Fable review 1: isolation** | review | Steps 03, 04, 05, 09: tables, functions, the door, swapped ids; own cases of the reviewer. Proven by `T`, `pnpm kpi:k1 --gate` | – | **`fable` high** | Q41.1201, Q41.1202, Q41.1210 to Q41.1212, Q41.1227 |
| TADMS11 | The customer's data | build | `details.ts`, the two tenant procedures, their matrix rows first. Proven by `T`, `pnpm kpi:k2 --gate` | `opus` high | `opus` high | Q41.1215, Q41.1265 |
| TADMS12 | Tasks, alarms, needs, states | build | `tasks.ts`, `connectAdsTasks`, the two providers, alert rules, `locales/en.json`. Proven by `T`, `pnpm test packages/server-admin` | `opus` high | `opus` high | Q41.1222, Q41.1260 |
| TADMS13 | Accounts to open, and the request | build | `choose.ts`, `request.ts` (the table first, as a test), trade check, the job's frame, events. Proven by `T` | `opus` high | `opus` high | Q41.1216, Q41.1217, Q41.1220, Q41.1221 |
| TADMS14 | Creating once | build | `create.ts`: look, claim, call, record, errors; the order of locks tested. Proven by `T` | `opus` high | `opus` high | Q41.1223 |
| TADMS15 | Doubt, opening, by hand | build | `find.ts`, `open.ts`, `by-hand.ts`; the kill points as fixed cases; the first milestone. Proven by `T` | `opus` high | `opus` high | Q41.1224 to Q41.1226 |
| TADMS16 | The Page | build | `identity.ts`, `page-proof.ts`, the port in TADS's file, daily look at access, TikTok's account. Over 770 lines it becomes TADMS16A and TADMS16B (the proof) in the plan. Proven by `T` | `opus` high | `opus` high | Q41.1230 to Q41.1234 |
| TADMS17 | **Fable review 2: isolation** | review | Steps 11 to 16: one tenant per account, hand-made accounts, Pages, slots, the tenant procedures. Proven by `T` | – | **`fable` high** | Q41.1215 to Q41.1234, Q41.1265 |
| TADMS18 | How much money | build | `deposit-amount.ts` against the states of TADMS02, property tests (`fast-check`, in the catalog). Proven by `T` | `sonnet` medium | `opus` high | Q41.1240 |
| TADMS19 | Money in, and what the guard sees | build | `deposit-job.ts`: claim, call, record; `registerHeldFunds` in `limits/guard-input.ts`. Proven by `T`, `pnpm test packages/server/test/advertising`, KAD2 with `--gate` | `opus` high | `opus` high | Q41.1240, Q41.1241 |
| TADMS20 | Doubt and the list of transfers | build | `deposit-find.ts`. Proven by `T` | `opus` high | `opus` high | Q41.1242 |
| TADMS21 | Money back, losses, our own money | build | `deposit-back.ts`. Proven by `T` | `opus` high | `opus` high | Q41.1243, Q41.1244 |
| TADMS22 | **Fable review 3: money** | review | Steps 18 to 21; the reviewer writes own histories without seeing the builder's, a second platform and a refund among them. Proven by `T` | – | **`fable` high** | Q41.1240 to Q41.1244 |
| TADMS23 | Leaving and closing | build | `leave.ts`, calls in `tenants.ts` and `delete.ts`, `force`. Proven by `T`, `pnpm test packages/server-admin` | `opus` high | `opus` high | Q41.1250 to Q41.1253 |
| TADMS24 | The daily look, the sweep | build | `daily-check.ts`, the entry in `cron.ts`, `registerSweep`. Proven by `T` | `opus` high | `opus` high | Q41.1261, Q41.1270 |
| TADMS25 | Invoices | build | `invoices.ts`. When TADY is not in `main`, this step comes last before TADMS31. Proven by `T`, `pnpm test packages/server-admin` | `opus` high | `opus` high | Q41.1262 |
| TADMS26 | Staff procedures: accounts, Pages, tasks, settings | build | Contract, handlers, audit list, matrix rows first, exports. Proven by `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | `opus` high | `opus` high | Q41.1266, Q41.1267 |
| TADMS27 | Staff procedures: money | build | `deposits.*`, `invoices.*` (these move to TADMS25 when that step waits), their matrix rows first. Proven by the same commands | `opus` high | `opus` high | Q41.1266 |
| TADMS28 | Look for what breaks it | harden | By an agent that did not see the work: isolation inputs and jobs, all attack cases, leaks. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `T` | `opus` high | `opus` high | Q41.1284 |
| TADMS29 | KAD17 and KAD22 | test | `tools/kpi/ads-managed.mjs`, `ads-managed-run.ts`, planted faults; defects fixed at the cause. Proven by both commands with `--gate` | `opus` high | `opus` high | Q41.1271, Q41.1281, Q41.1282 |
| TADMS30 | Size, normal pages, switching off | test | KAD23, KAD24, KAD25. Proven by the three commands with `--gate` | `opus` high | `opus` high | Q41.1270, Q41.1272, Q41.1273, Q41.1283 |
| TADMS31 | **Fable review 4: permissions, leaving, the proof** | review | Steps 23 to 30, **and every change to `deposit-*.ts` and the guard's port since TADMS22**; the reviewer plants a fault of their own. Proven by `T`, KAD17, KAD22 | – | **`fable` high** | Q41.1240 to Q41.1273, Q41.1281, Q41.1282 |
| TADMS32 | Licences and acceptance | accept | `THIRD_PARTY.md` when anything was copied; `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; K1, K2, K4, K6 against the start | `opus` high | none | all |
| TADMS33 | Documents | docs | Q41.1285. Proven by `node tools/verify.mjs --only check` | `sonnet` medium | none | Q41.1285 |

**Order.** TADMS01 to TADMS05 in turn. TADMS06 needs TADMS04. TADMS07 needs TADMS01 and TADT in
`main`, and may run beside any. TADMS08 needs TADMS06; TADMS09 needs TADMS05, TADMS07 and TADMS08;
TADMS10 follows. TADMS11 and TADMS12 need TADMS05 and TADMS06 and may run beside TADMS08 and
TADMS09. TADMS13 needs both; TADMS14 needs TADMS10 and TADMS13; TADMS15, TADMS16, TADMS17 in turn.
TADMS15 ends the first milestone with a test of its own: a tenant on the simulated platforms goes
from "started" to an open account. TADMS18 needs TADMS02 only; TADMS19 needs TADMS17 and TADMS18;
TADMS20 to TADMS33 in turn, but TADMS24 and TADMS25 may run beside each other. At most two agents
at a time. A finding is repaired before the next step that builds on it starts. If TADT is late,
everything but TADMS07 and the three rows of TADMS09 can be built on the simulator.

**Ready.** The track opens no pull request. It sends the chain session one message: the head,
"ready", at most 6 lines, with the "Deploy:" line above and the output of `git diff --name-status
--diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must be empty.
