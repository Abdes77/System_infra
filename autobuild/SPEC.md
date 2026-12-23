# Spec of track TADA: the advertising planner, from what we know of the business

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; released as
designed by the owner's plan of 22 December 2026). Design sections to read:
`docs/design/part-41.md` 3.1, 4.5, 4.9, 6 (A5 to A7, A9, A15, A17, A21, A25), 14.4, 14.7, 14.9.
Step ids: `TADAS01` to `TADAS18`. Migrations: `4140` to `4142` (block `4140` to `4149`).
Requirements: `Q41.1401` to `Q41.1433`. Branch: `claude/final-build-tada`. Needs: TADW and TADS.
The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`; what a step needs from them is quoted under "Rules for the session".

A tenant sets a budget and clicks "advertise". This track does the thinking that follows: it
gathers what the platform already knows of the business, chooses one to three advertising
platforms by rule, splits the budget by rule, asks the AI for campaign ideas, has the ad texts
written and checked, builds a plan, and hands it to TADS, which saves and launches it through the
kernel's guard. No person takes part unless something is missing. **The AI gives words and never a
number that moves money.**

**Words**

- **Brief**: what we know of the business, as `AdBrief`.
- **Idea**: what the AI answers for one account: themes, keywords, what each ad should say.
- **Run**: one pass of the planner for one tenant, kept as one row, done in stages.
- **Stage**: one part of a run whose result is stored before the next begins.
- **Plan, version, launch**: TADS's (`savePlan`, `launchPlan`).
- **Full daily**: the daily budget a whole month of the account's limit allows (`pace.ts`).
- **Young account**: a campaign of ours first ran there less than 7 days ago, or never.
- **Page**: an address of the tenant's own website that our crawler has read.

## Where the track starts

State read on 22 December 2026. **[spec]** means: not in `main` yet, taken from that track's spec
or branch.

| What | Where | State |
| --- | --- | --- |
| Knowledge | `packages/server/src/knowledge/items.ts`: `listItems(db, { category?, includeArchived? })`; `sources.ts`: `listSources(db)`; table `tenant.knowledge_crawl_pages` (`url`, `state`); feature `knowledge.core`; at most 500 facts. No language and no approval state on a fact; `origin` is `manual`, `website` or `import` | in `main` |
| Business | `listEntities(db)` of `@erp/records/entities` (default entity: `name`, `legalName`, `country`, `address`, `timeZone`); `platform.tenants.name`; `domainsOf(tenantId)` (`packages/server/src/custom-domains.ts`). **Not there:** a trade, a telephone number, a language of the tenant | in `main` |
| AI | `askModel` (`packages/server/src/adapters/model.ts`: `system`, `messages`, `output`, `timeoutMs`, `maxRetries`), `AI_TASKS`, `AI_TASK_SETTINGS` (`src/ai/tasks.ts`), `countDaily` (`src/ai-limit.ts`, 200 requests a tenant and day unless its limit says otherwise), `ModelUnavailableError`, `setMockFixtures` | in `main` |
| Ad text | `checkAdText`, `CHECKED_LANGUAGES` (`en`, `es`), `lengthRules` of `@erp/ads-text`; `writeAdTexts(db, actor, input)`, `ADS_TEXT_TOTAL_MS` 17,000 in `packages/server/src/ai/ads-text/index.ts`; the evaluation of `ads.text` in `packages/server/test/ai-eval/ads-text/` as the pattern | [spec] branch `claude/final-build-tadw` |
| Kernel | `checkPlan`, `CAPABILITIES`, `largestMovableDaily`, `worstCase`, plan types of `@erp/ads` | [spec] branch `claude/final-build-tadk`; `largestMovableDaily` not built there yet |
| Server core | `savePlan`, `previewPlan`, `launchPlan`, `setAccountLimits`, `mirrorOf`, `registerNeeds`, `adsAlarm`, `adsNow`, `adsBinding` in `packages/server/src/advertising/` | [spec] TADS |
| Files | `tenant.file_objects` (`status` `clean`, `content_type`); no width or height stored; `imageDimensionsFromData` of `image-dimensions` (MIT, in the catalog) | in `main` |
| Jobs, features, staff side | `defineJob`, `defineSchedule`, `onEvent` (`packages/jobs`); `packages/config/src/features.ts`; `adminProcedure`, `READ_ONLY_PROCEDURES` | in `main`; schedules with `due` [spec] TADS |

TADAS01 checks every name with a small script (deleted after use). **A name differs:** the merged
code wins; the step uses the name that does the same thing and writes the difference to
`docs/DECISIONS.md`. **Nothing does it:** the step stops and reports to the chain session. It also
reads `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks": what stands there
wins over this file.

**Its own folders:** `packages/server/src/advertising/planner/`,
`packages/server/test/advertising/planner/`, `packages/server/test/ai-eval/ads-plan/` and
`cases/ads.plan/`, `packages/server-admin/src/procedures/advertising/planner.ts`,
`packages/api-contract-admin/src/advertising/planner.ts`.

**Beside this track** TADP (the rules), TADM, TADI and TADV may run. Two files are in this spec
and in TADP's: `pace.ts` (Q41.1411) and `refresh-port.ts` (Q41.1426). Whichever track is merged
second takes the file from `main`, deletes its own copy and runs its own tests against it.

**The key `advertising.planner` is switched on for no real tenant before TADP is in `main`.** TADP
puts the limits of pace into the claim and raises budgets after the slow start. Without it this
track is safe (it changes no budget of a running campaign, Q41.1412) but its campaigns stay at
half of the budget. The "Deploy:" line says so.

**Existing files the track edits**, each by a line or one call:

| File | Edit | Others there |
| --- | --- | --- |
| `packages/server/src/ai/tasks.ts`, `packages/server/test/ai/tasks.test.ts` | the task `ads.plan` | TADW (merged), chain B: added lines, merge by hand |
| `packages/server/test/ai-eval/cli.ts` | one early branch, as `ads.text` has | the same |
| `packages/server/src/ai/ads-text/index.ts` | its two private helpers `askOnce` and `withoutContent` move unchanged to `packages/server/src/ai/ask-once.ts`; one import instead (Q41.1415) | nobody after TADW |
| `advertising/plans/` (launch; and the save, if Q41.1420's exception for `dates` is missing) | `launchPlan` takes `keepBudgets` (Q41.1412) | TADP: preview and launch also list what pace holds back; merge by hand |
| `advertising/limits/budget.ts`, `advertising/accounts/` (life of an account) | one line each: `plan` is due (Q41.1424) | nobody |
| `advertising/category-rules.ts` (new, one file of two tracks) | platforms and the categories they do not take (Q41.1409) | TADB2: its binding reads it |
| `advertising/jobs.ts`, `advertising/index.ts` | registration, exports | TADP, TADM: added lines |
| `packages/config/src/features.ts` | `advertising.planner` | all: added lines |
| `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts` | the new tables and function | many: added lines |
| `packages/api-contract-admin/src/advertising/`, `packages/server-admin/src/procedures/advertising/`, `packages/server-admin/src/audit.ts` | router entries, read-only list | TADP, TADM: added lines |

**Never edited:** `packages/ads*`, `packages/knowledge`, `packages/server/src/knowledge/`,
`advertising/transport/`, `advertising/funds/`, `advertising/policies/`, `advertising/changes/`.

## Rules for the session

Quoted so that no other document is needed for them.

- Work and push only on the track's branch. Open no pull request, merge nothing into `main`.
  Report to the chain session. Ask nobody: take the default and write one line in
  `docs/DECISIONS.md`.
- Gate of each step: its own command, then `node tools/verify.mjs --only typecheck`, `--only
  lint`, `--only check`, and the report line `Verify: exit 0` of a full `pnpm verify`. No step
  closes on a red run. At most two agents at once; during a full run nothing else runs.
- Never: a deploy, a hosted migration, a call to an advertising platform, spending, a weaker test
  or check, a new screen, a missing variable that stops the app from starting.
- Models, by the owner's rule of 22 December 2026: a step that follows this spec in one package
  with tests named: Sonnet, medium. Across packages, on the database, on concurrency, or failed
  once: Opus, high. The review of a step, by an agent that did not see the work: Opus, high.
  **Required on Fable, high:** the review of a change to isolation, sign-in or permissions, and of
  code that moves or limits money. While the account's Fable usage of the week is 70 % or more,
  that review is done on Opus, written to `autobuild/FABLE_OWED.md`, and done again on Fable after
  the reset.
- Migrations only add. Tenant rows only through `getTenantDb`, writes only through `commitChange`,
  ids from `newId()`. No CRM word in `packages/*/src` (`tools/checks/no-crm-code.mjs`).

## Requirements

Paths without a folder are below `packages/server/src/advertising/planner/`. Time comes from
`adsNow()` of TADS. Money is whole minor units.

### Tables and switches

**Q41.1401 `tenant/4140_ads_briefs.sql`.**
- `tenant.ads_briefs` (`tenant_id, id`), one row per run: `brief jsonb`, `status text` (`open`,
  `needs`, `done`, `failed`, `dropped`), `plan_id`, `error text`; and `cause text` (those of
  Q41.1424), `stage text`, `work jsonb` (what the stages gave, ≤ 256 KiB), `brief_hash`,
  `instruction_hash`, `asks int` (AI requests), `lease_until`, `attempt smallint`. Unique
  `(tenant_id)` where `status = 'open'`: one run at a time.
- `tenant.ads_planner_state` (`tenant_id`), what outlives a run: `values jsonb` (parts of
  `AdBrief` staff set, ≤ 32 KiB), `media jsonb` (Q41.1422), `version int`, `set_by uuid` (for
  these two); `pending jsonb` (causes that wait: `{ cause, key, at }`, at most 50, equal ones
  once), `last jsonb` (what the last finished run was made from: brief hash, accounts, budget, and
  per campaign the facts it came from), `refreshed jsonb` (ad key and day, last 14 days),
  `split_open boolean`; `claims jsonb` (what each text that may still run states, and from which
  facts, Q41.1433, ≤ 256 KiB).
- Both: `tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory.

**Q41.1402 `platform/4141_ads_planner.sql`.** `platform.ads_planner` (one row, `id = 1`): `on
boolean` (true), `platform_order jsonb`, `version int`, `set_by uuid`; definer function
`platform_api.ads_planner_settings()` → `on`, `platform_order`. It takes no tenant.

**Q41.1403 `platform/4142_ads_planner_lists.sql`.** Two closed lists of TADS and TADH grow:
`platform.ads_due.kind` by `decide` and `plan`, beside `accounts` and `deposits` (TADM) and
`leads` (TADI), which this file must not drop; the alarm codes by `rule_note`, `rule_last_ad`,
`brief_incomplete`, `plan_invalid`, `plan_waiting`. TADP's `4132` writes the same two full lists,
so the order of the two merges does not matter. The step takes the list as it is in `main` and
adds these; when all are there already, the file is left out.

### The brief

**Q41.1404 One way to the knowledge base.** `knowledge.ts` is the only file of this track that
reads knowledge, and this function the only one that is called:

```ts
export interface BusinessFact {
  id: string; category: string; title: string; content: string;
  /** True: written or changed by a person of the tenant. */
  byPerson: boolean;
}
export interface BusinessKnowledge {
  facts: BusinessFact[];
  website: { url: string; host: string } | null;
  /** Pages the crawler read, https, at most 200, shortest path first. */
  pages: { url: string }[];
}
export type ReadBusiness = (db: TenantDb, input: { categories: readonly string[] }) => Promise<BusinessKnowledge>;
export const readBusiness: ReadBusiness;
```

Today it is made of `listItems`, `listSources` and one query on `knowledge_crawl_pages` (`state`
`read` or `unchanged`). When TWS5 (part 45, one way to read the knowledge base) exists, its body
is swapped and nothing else. A test reads the imports: no other file of the folder imports
`knowledge/`. Archived facts are never read. Feature `knowledge.core` off: no facts.

**Q41.1405 `gatherBrief(db)`.** (Q41.8; design 14.9) `brief.ts`. Asks nobody. The type, word for
word:

```ts
export interface AdBrief {
  what: string; where: PlanPlace[]; customers: string; goal: Goal;
  language: string; websiteUrl: string;
  offer: string | null; phone: string | null; proven: string[]; brands: string[]; otherBrands: string[];
  categories: Category[]; fileIds: string[];
  /** Where each value came from, for staff. */
  sources: Readonly<Record<string, 'knowledge' | 'organization' | 'crm' | 'staff' | 'guess'>>;
}
```

A value staff set (`ads_planner_state.values`) always wins. Else:

| Member | From |
| --- | --- |
| `what` | facts `services`, their titles, then contents, at most 2,000 characters |
| `where` | facts `service_area` and the address of the default legal entity (Q41.1406) |
| `customers` | facts `differentiators`, `reviews` (what kind of customer, never a person's name), else the word for the kind of business of Q41.1408 (`guess`) |
| `goal` | `leads`; `sales` when the business sells directly (Q41.1408); `calls` or `visits` only when staff set it (`calls` with a `phone`) |
| `language` | the language most facts are written in, found by the 60 most frequent words of English and Spanish; no clear answer: `en` for a tenant in an English-speaking country, else unknown |
| `websiteUrl` | the website of the knowledge source, `https` |
| `offer` | a fact of `pricing` or `financing` that names an offer, word for word, else null |
| `phone` | staff only: no such field exists today |
| `proven` | phrases with a number, a price, a year, a licence or a superlative, copied **word for word** from facts of `licenses`, `warranties`, `pricing`, `reviews`, `differentiators`, `hours`; at most 100 |
| `brands` | name, legal name, facts `brands` |
| `otherBrands` | staff only |
| `categories` | Q41.1408 |
| `fileIds` | the files of `media`, staff only (Q41.1422) |

Nothing is read from the CRM (decision 13). No name, address or message of a person enters the
brief: in every text the brief or a request to the AI carries, the sentence that holds a person's name,
an e-mail address or a telephone number is left out, by one function (`persons.ts`); the business's own
names and brands stay. What is left empty counts as missing. It holds the ids of the facts used, so that staff see where a sentence comes from.

**Q41.1406 Places.** `places.ts`. A place needs a country and a region, a city or a postal code.
The country is always the default entity's. The entity's address gives one place. Places named in
`service_area` are found by the AI in the first idea request (Q41.1415), each with the exact words
it was read from. Code takes one only when those words stand in that fact and every name it gives
stands in those words; else it is dropped. So no place comes from the model's own knowledge. A
city without a region gets the entity's region. In a restricted category the postal code is taken
off first; what is left must still have a region or a city, else the place is dropped: a bare
country is never targeted, unless staff set it. A radius or coordinates only when staff set them.
At most 100. TADS searches each place at the platform and fails the campaign when one is not clear
(`place_unclear`).

**The plan holds English names.** Microsoft finds a place by its English name only. The proof is made
with the name as the fact writes it ("Nueva York"); then `place-names.ts` gives the English one from
a closed table of ours ("New York", "FL": "Florida"), for the address too. A name whose English form
is not known for certain drops the place; it is never guessed, and the model never translates.

**Q41.1407 What is missing stops the run.** (design 14.9) No website, no service, no place; a
language other than English or Spanish; a trade that is `political`. The run ends with status
`needs` and the codes `website_missing`, `services_missing`, `place_missing`,
`language_not_supported`, `political`: alarm `brief_incomplete` for staff, and for the first three
`registerNeeds` gives the tenant's status one need, "tell us about your business"; alarm and need
name the first platform of the order. `place_missing` is decided before any AI request when there
is neither an address with a country and a region or city, nor a country and a fact
`service_area`; else after the first idea request, when no place was taken. `ai_off` (Q41.1415)
and `advertising.text` off also end in `needs`, code `ai_off`, before any request and without a
need of the tenant. The planner is due again after 24 hours. Nothing starts on a guess about
these. A test feeds each hole and finds no plan.

**Q41.1408 What kind of business.** `trades.json`, our own list, English and Spanish: words for
businesses people look for when they need them (`urgent`), that sell to firms (`firms`), that sell
directly on their site (`shop`), and for `housing`, `employment`, `credit`, `political`. Matched
against `what`, the facts and the free text `playbook.trade` of the inbox settings when there.
**In doubt the restricted category is taken**; restricted means no age, no gender, no postal code,
a radius of 25 km or more, and no facet but `job_function` at LinkedIn for `employment`. Held
trades of managed accounts are TADM's check (design A25).

### Platforms, limits, budgets: rules only

**Q41.1409 Which platforms.** (Q41.8; design A15, A17) `platforms.ts`, pure:

```ts
export function choosePlatforms(input: {
  budgetUsdCents: number; kind: 'urgent' | 'firms' | 'shop' | 'other'; goal: Goal; categories: Category[];
  only: AdsPlatform | null; order: PlatformOrder; hasPhotos: boolean; hasVideo: boolean;
  /** Platforms where a lead form can be made now (Q41.1418). */
  forms: readonly AdsPlatform[];
  accounts: readonly { id: string; platform: AdsPlatform; state: 'ready' | 'preparing' | 'not_possible' }[];
}): { use: { platform: AdsPlatform; accountId: string }[]; wanted: AdsPlatform[]; skipped: { platform: AdsPlatform; why: SkipReason }[] };
export type SkipReason = 'no_account' | 'preparing' | 'too_small' | 'needs_photos' | 'needs_video' | 'needs_form' | 'goal' | 'category' | 'count';
```

One platform under 1,000 US dollars a month, two under 3,000, then three. An account is `ready`
when it is active, usable, can pay, has its identity where the platform needs one, and
`adsBinding` knows the platform. `only` is honoured: that platform or none. A platform is skipped,
never forced; the next in the order takes its place. Microsoft does not take housing, employment and
credit: skipped, `category`. That list stands once, in `advertising/category-rules.ts`, owned by this
track and read by Microsoft's binding (TADB2 Q41.1570); whoever is merged second takes it from `main`. For goal `leads` Meta, LinkedIn and TikTok
need a lead form (`checkPlan` refuses the plan otherwise, `lead_form_unknown`): without one,
`needs_form`; at TikTok always, because its forms are made by hand. The default order
(`PlatformOrder`, one list per kind):

| Kind | Order |
| --- | --- |
| `urgent` | google, microsoft, meta, tiktok, linkedin |
| `firms` | google, linkedin, microsoft, meta, tiktok |
| `shop`, `other` | meta, google, microsoft, tiktok, linkedin |

Amazon is never chosen. Staff change the lists with `platforms.setOrder` (Q41.1427). `wanted` says
which platforms would be used if they had an account; it is shown to staff (`planner.get`) and
opens nothing.

**With TADM** (its spec, Q41.1215, Q41.1217, Q41.1222; built beside this track). Whichever of TADM
and TADA is merged second connects the three, with one test through both; TADAS01 looks whether
`advertising/managed/` is in `main`, and TADAS06 writes them or a line for TADM in
`docs/DECISIONS.md`:
- `registerWantedPlatforms(provider: (db) => Promise<readonly AdsPlatform[] | null>)`: our
  `choosePlatforms` with the inputs of the tenant's last planner run (kept in `last`) and, as
  `accounts`, one entry for **every platform that is not `not_possible`, given as `ready`**: its
  `use`, in its order, is the list. Not `use` and `wanted` together: that would open a platform
  beyond the number the budget allows. So the list is never longer than that number, and a
  platform being prepared keeps its place. The entry of a platform without an account has an empty
  `id`; the list holds platforms only. Null before the first run. Without the connection Meta,
  TikTok and LinkedIn accounts are opened only when staff ask.
- A run's own `accounts` come from `accountStates(db)` (`ready`, `preparing`, `not_possible`;
  managed and connected; a platform it leaves out has no account: `no_account`). Only this call
  plans; the one above never does.
- `advertiserDetails(db)` gives website, country and address when the tenant already told TADM;
  they come after what staff set and before the sources of Q41.1405, so nobody is asked twice.

**Q41.1410 The split.** `limits.ts`. Shares: one platform 100; two 60 and 40; three 50, 30 and 20,
in the order chosen; every other account of the tenant 0. `splitLimits` of `pace.ts` gets **all**
open accounts: limits staff set stay; each other one gets never less than its floor, so that a
lower share never puts it over its limit at once. In the `monthly` run, on the 2nd to 6th, the
floor is what it has spent this month plus two days of what it can still spend at its present
budgets (`dayPerMille`); TADP cuts it the next day. In any other run it is its present worst case
of this month (`worstCase(...).minor`): a share taken away in mid-month would starve it. Then
`setAccountLimits(tx, …)` with `set_by` `planner`, which refuses more than the budget whoever
calls it. When it is done:
- In mode `automatic`, before the guard is asked (stage `limits`), because a new account has the
  limit 0 until then. In `approve` and `suggest` nothing is set; the amounts are stored in the run
  as a proposal; in `approve` `planner.launch` sets them (Q41.1427).
- When the budget, the accounts or the number of platforms changed; and in each monthly run while
  `split_open` is true. A floor above a share leaves the split unfinished (`split_open`): an
  account that ran alone keeps most of the money this month and gives it up with the next
  `monthly` run. Once the shares are reached the planner leaves the split alone, so that it does
  not undo TADP's `split_accounts`.
- `splitLimits` answers `null` (the budget was lowered in the middle of a month): the limits stay
  as TADS scaled them, `split_open`, the run goes on without new campaigns in accounts whose limit
  does not carry one. The guard, TADP's cuts and the watchdog hold the budget.
- **The budget must be in force** (TADS: the tenant's row in `ads_limits`). In state `starting`,
  before the payment, there is none: the run waits at the stage `limits` for the cause `budget`,
  without using an attempt or its 48 hours.
- A run that ends `failed` after this stage splits once more over the accounts that run, so that
  no money lies in an account without a campaign.

**Q41.1411 Pace, one text with TADP.** `../pace.ts`, pure, imports only `@erp/ads`. The same text
stands in TADP's spec (Q41.1302), with the rules of each function in its Q41.1303:

```ts
/** Advertising: limits of pace. Never parameters of a rule set, a plan or a setting. */
export const PACE = Object.freeze({
  slowStartDays: 7,
  slowStartPerMille: 500,
  raiseGapHours: 48,
  raisePerMille: 200,
});
export interface PaceItem {
  id: string;
  /** Counts as running (Q41.1306). */
  active: boolean;
  dailyMinor: number;
  /** When a raise of this campaign was last sent; null: not in the last 48 hours. */
  lastRaiseAt: string | null;
}
export interface PaceInput {
  now: string;
  /** `fullDaily` of the account. */
  fullDailyMinor: number;
  /** When a campaign of ours first went active in this account; null: never. */
  firstActiveAt: string | null;
  /** Every campaign of ours in the account; what is in flight counts at the higher amount. */
  items: readonly PaceItem[];
  /** The sum of the daily budgets that ran in this account 48 hours ago (Q41.1306). */
  sumAgoMinor: number;
  /** Nothing of ours ran 48 hours ago (Q41.1306). */
  idle: boolean;
}
export function fullDaily(input: { platform: AdsPlatform; limitMinor: number; today: string }): number;
/** The instant the slow start ends; null when it is over. Never active: 7 days after `now`. */
export function slowStartUntil(input: PaceInput): string | null;
/** The highest sum of the daily budgets of all our campaigns the account may reach now. */
export function mostAccount(input: PaceInput): number;
/** The highest daily budget this campaign may get now; never below what it has. */
export function mostDaily(input: PaceInput, id: string): number;
/** May this campaign be active now with this budget? */
export function mayRun(input: PaceInput, item: { id: string; dailyMinor: number }): boolean;
/** Splits a budget over accounts, all in the budget's currency; Q41.1303. */
export function splitLimits(input: {
  totalMinor: number;
  accounts: readonly { id: string; share: number; floorMinor: number; lockedMinor: number | null }[];
}): Record<string, number> | null;
```

`fullDaily`: the smallest answer of `largestMovableDaily({ platform, limitMinor,
spentThisMonthMinor: 0, startDay, moveBy: 3 })` for the 1st of each of the next 12 months: below
`largestDaily`, because the monthly move of Google's end day is refused otherwise, and never more
than a long month carries. `mostAccount`: for the sum of all our running campaigns, the half
`floor(fullDaily × 500 / 1000)` in the slow start (7 × 24 hours from the first start), else
`floor(sumAgo × 1200 / 1000)`, and the smaller of the two when nothing ran for 48 hours.
`mostDaily`: no raise in the 48 hours after one, else at most `floor(present × 1200 / 1000)` and
what the others leave of `mostAccount`. `splitLimits`: locked stay, others by share and never
below their floor, whole units by largest remainder, never above the total, `null` when it cannot
be. The caller converts floors to the budget's currency rounded up, and results back rounded down.

**Q41.1412 Budgets in a plan.** `budgets.ts`, pure. **The planner changes no budget of a running
campaign, neither up nor down**: one place does, TADP (`keep_course` follows a raised or lowered
limit; a refused cut is repaired by the runner only for basis `policy` and `runner`).
1. A version names for a campaign of the version before the budget it has at this moment. That can
   be old when the version is launched, days later in mode `approve`. So the planner launches with
   `launchPlan(db, actor, { planId, version, keepBudgets: true })`: this new option leaves out
   every `set_budget` of the difference. A test cuts a budget between save and launch and finds no
   raise.
2. What is free for new campaigns in an account: the smallest of `fullDaily`, its half while the
   account is young, and `largestDaily` with what the account really spent this month; less the
   budgets of the running campaigns that stay. **A new campaign is no way round the pace:** in an
   account that is not young the sum after the version is at most `floor(1.2 × the sum running
   now)`, and nothing is added while a raise or a start in that account is less than 48 hours old
   (`tenant.ads_changes`). A campaign made **in place of** one that is left out (Q41.1425) is
   always planned, with at most the budget of the old one. Nothing running: the half; when that is
   more than 1.2 times what ran before a gap, point 5 corrects it.
3. New campaigns share it equally, rounded down. None gets less than the platform's smallest
   budget (`minDailyUsdCents`, converted, rounded up): then there are fewer campaigns, the first
   ideas first. Not even one fits in an account with nothing running: `too_small`, and
   `choosePlatforms` runs again without that platform. With something running: no new campaign.
4. Ideas that do not fit now are kept in `last` and tried again after 48 hours without the AI
   (cause `retry`), at most 3 times; then alarm `plan_waiting`, and nothing more until something
   new happens. An account at its full daily has no room: staff decide.
5. When `launchPlan` answers `pace_too_large`, nothing was written. The planner takes the largest
   budgets it names, at least the platform's smallest, builds the version once more without the AI
   and launches again, once. Refused again: a version without the new campaigns, which only pauses
   what no longer says the truth, is launched when another campaign stays; when none stays in the
   whole plan, `endPlan` pauses them, alarm `plan_waiting`, and the next run makes a new plan. So
   a campaign with a wrong place never runs on.

After the slow start TADP raises, at most 20 % in 48 hours. Its claim and the launch have the last
word on the pace.

**Q41.1413 No way round the guard.** Every path by which this track can change what is spent:

| Path | Passes |
| --- | --- |
| A new campaign | `savePlan` (`checkPlan`), `launchPlan`, the claim: `guardChanges`, exposure, pace |
| The budget of a running campaign | never: `keepBudgets` |
| A campaign left out | a pause, always allowed |
| A new account limit | `setAccountLimits`, never above the budget; it sends nothing; the guard reads it in each claim |
| A fresh text | a new ad in a running campaign: cannot raise a budget |
| A text whose claim is gone (Q41.1433) | a pause of that one ad, through `proposeChanges` from one file that can do nothing else |

The folder imports none of `sendWire`, `applyChange`, `callWire`, `proposeChanges`, a wire package
or a funds function, but for `stop.ts` of Q41.1433, which imports `proposeChanges`; a test reads
the imports. The answer of the AI has no member for a budget, a
bid, a limit, a date, a platform, an account, an address or a file, and unknown members are
refused.

### The AI task

**Q41.1414 The instruction is one constant.** (owner's plan; part 44) `instruction.ts` holds
`ADS_PLAN_INSTRUCTION`, the whole text of the system part, and nothing else. `ask.ts` builds the
request:

```ts
export function askPlan(
  db: TenantDb, actor: Actor, input: PlanAskInput,
  options: { instruction: string; signal: AbortSignal },
): Promise<PlanAskOutput>;
```

The caller passes the constant in. The request is that text, byte for byte, as `system`, and one
user message made by code. No sentence of the instruction stands anywhere else, and none is added
around it: a version of the planner is another text in that place. The SHA-256 of the text used is
stored with the run (`instruction_hash`). Lengths, counts, ranges and allowed kinds are given in
the user message and checked in code, so that no instruction can widen them. Nothing of part 44 is
built here.

**Q41.1415 The task `ads.plan`.** One request per account. `AI_TASK_SETTINGS`: `{ model:
'default', effort: 'high', maxOutputTokens: 6000 }`; `timeoutMs` 16,000, `maxRetries` 0, no tool.
In and out:

```ts
export interface PlanAskInput {
  platform: AdsPlatform; kinds: CampaignKind[]; goal: Goal; language: string; categories: Category[];
  business: { name: string; what: string; customers: string; offer: string | null };
  /** Numbered; the answer names numbers, never addresses or ids. */
  services: { n: number; title: string; text: string }[];
  pages: { n: number; path: string }[];
  areas: { n: number; text: string }[];
  /** Themes of campaigns that run and stay. */
  running: string[];
  limits: { campaigns: number; adGroups: number; keywords: number; negatives: number; facets: number };
}
export interface PlanIdeas {
  campaigns: {
    kind: CampaignKind; theme: string; services: number[]; negatives: string[];
    facets: { facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size'; words: string }[];
    adGroups: {
      theme: string; page: number; message: string; audience: string;
      keywords: { text: string; match: 'exact' | 'phrase' | 'broad' }[];
      callToAction: PlanAd['callToAction'];
    }[];
  }[];
  areas: { n: number; quote: string; region: string | null; city: string | null; postalCode: string | null }[];
}
export type PlanAskOutput =
  | { ok: true; ideas: PlanIdeas }
  | { ok: false; reason: 'ai_off' | 'allowance' | 'refused' | 'not_valid'; problems: string[] };
```

Limits: campaigns 1 or 2 as the budget allows; ad groups 4 a campaign, at LinkedIn and TikTok 1,
**and 16 in the whole run**, shared equally over the accounts; keywords 10 per group (`search`
only, else 0; a constant `MAX_KEYWORDS_PER_GROUP` = 30 in code is the most any setting may give);
negatives 30, only at Google and Microsoft; facets 5, only those of `CAPABILITIES.facets`, at
Google only for `demand_gen`, and by Q41.1408. Checks in code: the schema strictly; every number
exists; text lengths; no control characters. An answer that fails goes back once with the
problems.

`ask.ts` calls the model through `ai/ask-once.ts` (TADW's `askOnce` and `withoutContent`, moved,
not copied): a time-out, a provider failure and an answer of the wrong shape become one kind of
error each, and no error text carries the prompt. No answer at all throws
`ModelUnavailableError('provider')` and the job tries again. `ai_off`: feature
`advertising.planner` off, no model route, or billing `restricted` or `shut`. `countDaily` is
asked before each request. **One counted request** is one `askPlan` try or one call of
`writeAdTexts`. A run makes at most **25** (`MAX_ASKS`): 3 for ideas, 16 for texts, 6 for repairs;
at 25 what is not repaired is left out.

**Q41.1416 What comes from outside is data.** Facts, page paths, names and areas stand between
markers in the user message, called untrusted, with `<` and `>` made harmless as `neutral` in
`packages/server/src/knowledge/model.ts` does. The model has no tool, sees one tenant only and no
person's data. Whatever it is told to do, it can answer only `PlanIdeas`; the pages it may point
to are the tenant's own.

### From ideas to a plan

**Q41.1417 Building the plan.** `assemble.ts`, pure: ideas, brief, budgets and texts give an
`AdPlan` of design 14.4.
- Keys: from kind and theme, in the shape `^[a-z][a-z0-9_]{0,39}$`. **A key any earlier version of
  the plan had is never given again** (a number is put behind it): the kernel would take the new
  campaign for the old one. A campaign that goes on keeps its key and everything in it, byte for
  byte, but the budget written down for it.
- `kinds` allowed: `search` at Google and Microsoft; `performance_max` only with a counted result
  (below), a photo 1.91:1, a photo 1:1 and a logo 1:1; `demand_gen` only with a photo, a logo and
  a full daily of at least twice its smallest budget; `feed` at Meta, LinkedIn (a photo) and
  TikTok (a video and its cover).
- `startDay`: today in the account's zone; at LinkedIn tomorrow, which may refuse today
  (`DATE_TOO_EARLY`). `endDay`: null; the runner's end days are TADS's.
- `bid`: `max_conversions` when the mirror has a conversion of ours or the campaign uses a lead
  form, else `max_clicks`; `targetMinor` and `maxClickMinor` null.
- `localServices` false always: pay per lead has no day limit.
- Targeting: the brief's places, at least one, never empty; no ages, no gender; `languages` empty
  at Google search and the brief's language elsewhere; facets none at Microsoft; radius only on
  Google search and never at LinkedIn or TikTok (there the city instead).
- `finalUrl`: the page the idea named, `https`, on a domain of the tenant; else the home page.
- Names: `<business name> <theme>`, at most 80 characters and at LinkedIn 180 bytes. Addresses at
  most 400 characters at LinkedIn.
- `sales` at Meta and TikTok optimises for visits only: the brief for staff says so.

**Q41.1418 Lead forms.** `forms.ts`. Only when all hold: goal `leads`, a platform but TikTok,
`CAPABILITIES.leadForms`, a page of the tenant whose path names its privacy notice (`privacy`,
`privacidad`), and `ads_settings.run_role_id` set, because only then TADI turns answers into
leads. At most one per account: name `<business name>`, fields `full_name`, `email`, `phone`;
`headline` and `description` from the catalog in the plan's language (our own neutral words, no
claim), `privacyUrl` that page, `thankYouUrl` the home page. Else search ads lead to the website
and Meta and LinkedIn are skipped (Q41.1409). Without TADI a plan holds no form: a test.

**Q41.1419 Texts.** (Q41.9) `texts.ts` calls `writeAdTexts` once per ad group, one call per slice
of the job, because it takes up to 17 seconds. `facts` are the brief's `proven`, `brands`,
`otherBrands`; `keywords` those of the group; `earlier` empty (tests are TADX's). Variants: 1 for
`search` and `performance_max`, else 2, one ad per variant (Meta takes one text and one picture
per ad). `not_valid` or `refused`: the ad group is left out and noted; a campaign without a group
is left out. `ai_off`: as Q41.1407. `allowance`: as Q41.1423. No text written anywhere else ever
enters a plan, and none is changed afterwards.

**Q41.1420 Check and repair.** `check.ts`: `checkPlan` with TADS's context and `checkAdText` for
every ad; then, in mode `automatic` and after the limits are set, `previewPlan` for the guard's
answer. A problem goes back to the stage that made it, at most twice in a run: a text problem to
`texts`, a problem of ideas to `ask`. What is still wrong is cut out when the rest is a whole plan
(at least one campaign with one ad group and one ad); else the run ends `failed`, alarm
`plan_invalid`. A refusal of the guard for money is not repaired by the AI: budgets are computed
once more from fresh rows, then the refused new campaigns are left out. **`dates` for a campaign
that goes on:** its `startDay` lies in the past, and `checkPlan` calls that an error; the kernel
says that the caller passes over it. The save of TADS and this check do so for a campaign whose
key and `startDay` stand in the version before, and for no other. TADAS01 looks whether TADS does;
else TADAS11 adds it there.

**Q41.1421 Saving and launching.** (design A9) `launch.ts`: `savePlan(db, actor, { planId, plan,
facts, source: 'ai' })`; then, only when the mode of the tenant and of each account is
`automatic`, the tenant's state is `starting` or `on`, and the version has no error: `launchPlan`
with `keepBudgets`. In `approve` and `suggest` the version is saved, nothing else is changed, and
staff get the alarm `plan_waiting`; `planner.launch` sets the proposed limits, checks again and
launches (`approve` only). One plan per tenant; later runs save new versions of it. A plan staff
saved last (`source` `staff`) is never replaced by the planner: the run ends `done`, `staff_plan`;
staff hand it back with `planner.run { takeOver: true }`.

**Q41.1422 Photos, logos and videos.** `media.ts`. Only files staff named: `media: { fileId:
string; use: 'photo' | 'logo' | 'video' | 'cover'; ratio: PlanMedia['ratio'] | null }[]` in
`ads_planner_state`, at most 20, each `clean` and of this tenant. **Files of records are never
taken by themselves**: a customer's photo of a broken pipe must not become an advertisement, and
nothing in the file store says which is which. A picture's ratio comes from its bytes
(`imageDimensionsFromData`; within 2 %; the first 64 KiB, then the whole file up to 6 MiB); a
video's is named by staff. Without files the kinds and platforms that need them are left out, so
plans made by nobody are search campaigns at Google and Microsoft.

### Runs

**Q41.1423 One run, in stages.** `run.ts`, job `advertising.plan`, queue `automation`, feature
`advertising.planner`. Stages: `gather`, `choose`, `ask` (one slice per account), `texts` (one per
ad group), `build`, `check`, `limits`, `guard`, `save`, `launch`. Each slice takes a lease of 60
seconds on the row, does one thing, writes its result into `work` with the next stage in one
`commitChange`, and answers `again`. **A kill loses at most the one counted request that was
running**; what is stored is never asked again. Two jobs: the second finds the lease and ends.
`savePlan` and `launchPlan` repeat without a second version or object (TADS: the hash; the keys).
A brief gathered more than 14 days ago is not used any more: `dropped`, cause kept, a new run at once.
More than 5 failed attempts of one stage, or 48 hours without `allowance`: `failed`, alarm
`plan_invalid`. `allowance`: the run waits for the next UTC day. The run ends as `dropped` when
the tenant stops advertising.

**Q41.1424 When it runs.** A schedule with `due` for the kind `plan`; `ads_due_put(tenant_id,
'plan', at)` by:

| Cause | When |
| --- | --- |
| `start` | event `advertising.started` |
| `account` | an account of the tenant becomes `active` or is closed (one line in TADS); TADM's event `advertising.account.changed` (`open`, `refused`, `left`) |
| `budget` | the budget in force changes (one line in TADS) |
| `monthly` | set by each finished run: a day from the 2nd to the 6th of the next month and an hour, both from a hash of the tenant's id, so that 5,000 tenants spread over 5 days |
| `needs` | 24 hours after a run that ended `needs` |
| `staff` | `planner.run` |
| `refresh`, `swap` | Q41.1426 |
| `retry` | 48 hours after ideas did not fit (Q41.1412, 4) |
| `brief` | staff save values or media, in that transaction |
| `facts` | event `knowledge.item.changed`: a fact is new, changed or archived; 60 minutes after the first change, so that a whole crawl makes one run |
| `mode` | event `advertising.settings.changed`: the mode of the tenant or of an account changes |

**The daily look.** While the tenant's state is `starting` or `on` the due time is never later than
24 hours. A look without a cause asks no AI and makes no version; it repairs a wake-up that was
lost, and finds a claim that is gone (Q41.1433).

`addCause(tx, cause)` is the only way: it writes the cause into `pending` and makes `plan` due
now, in the caller's transaction. A run takes the first of `pending` and removes it when it ends;
the due time it sets is now while another is pending, else the monthly one. So a budget change or
a refresh that comes while a run is open is neither lost nor put off by a month. A test does it
for each cause.

**Q41.1425 Planning again changes little.** (design A10) A later run compares with `last`: the
brief's hash, the accounts, the budget, the running plan.
- Nothing differs and the cause is not `retry`, `refresh`, `swap` or `staff`: no AI request, no
  version, `done`.
- A new account: ideas for that account only. A service that is new in the knowledge base: at most
  one new campaign per account and run, if the budget has room. A service that is gone (its facts
  archived; `last` holds which facts a campaign came from): that campaign is left out of the
  version, so it is paused.
- A fact behind a **claim** in an ad's text that is gone: Q41.1433. That ad is replaced, the campaign
  stays.
- A changed goal, language, category or place: a campaign that no longer says the truth is left
  out and made anew under a new key (the kernel refuses the change under the old one). A wrong
  place must not run on. A changed goal does so with all campaigns.
- A changed budget: the split of Q41.1410; another number of platforms by A15; room for new
  campaigns by Q41.1412. A platform no longer used: its campaigns are left out.
- Everything else stays as it runs, byte for byte. A campaign a rule or staff paused stays paused.
- Figures of a platform are not read by the planner at all (design A21): a test reads the imports
  for `figuresOf` and `adsReport`.

**Q41.1426 A fresh text on request.** `../refresh-port.ts`, one text with TADP's Q41.1319:

```ts
export interface AdRefresh { planId: string; campaignKey: string; adGroupKey: string; adKey: string; day: string }
export type RefreshAd = (db: TenantDb, actor: Actor, input: AdRefresh) => Promise<'asked' | 'open_already'>;
export function registerAdRefresher(fn: RefreshAd): void;
export function adRefresher(): RefreshAd | null;
```

This track registers `refreshAd`: it adds the cause `refresh` with the four keys, or answers
`open_already` when `refreshed` holds that ad (last 14 days). The run writes one text for that ad
group with the old one in `earlier` (verdict `unknown`) and saves a version in which **the same ad
key holds the new text**: the kernel makes the new ad, and pauses the old one only when the new
one is approved (design A7). That second half needs another launch: the run adds the cause `swap`,
due after 24 hours, which launches the same version again, without the AI, until no replaced ad
runs any more, at most 14 times; then alarm `plan_waiting`. Launching the same version twice
changes nothing that is done. A text that is no longer true is not exchanged this way: Q41.1433.

**Performance Max at Google** (TADG2 Q41.1531): group and ad are one object and a second ad in a
group is refused. There the fresh text gets **a new ad group key**; both groups stand in the version
until the new ad is approved, then `swap` launches a version without the old group, and that launch
pauses it. `refreshed` knows the ad under both paths; neither key is given again.

### Staff, switches, size

**Q41.1433 A claim that is no longer true.** (Decision of the chain session, 23 December 2026)
`claims.ts`, `stop.ts`. A running ad is replaced when the fact behind a claim in its text (a price,
a year, an offer) is archived, not only when a service is gone. A fact that changed so that the
claim no longer stands in it word for word counts the same; a claim another fact also holds stands.
1. `ads_planner_state.claims` holds for every text of ours that may still run which phrases it
   states and which facts they come from. It is written before a launch.
2. **The old ad stops at once**, before any run and whatever a run waits for: the look that the cause
   `facts` or `brief` brings, or the daily one, pauses it (`proposeChanges`, basis `runner`, only
   `set_status` `paused` of that ad). A pause only lowers, so it needs no approval and holds in the
   modes `approve` and `suggest` too. It does not wait until the platform approved the new ad:
   the exchange of Q41.1426 can take 14 days, and a false claim must not run on for them.
3. The next run writes a new text that passes the check and saves a version with **a new ad under a
   new key** in the same group (Performance Max: a new group), without the old one. In `approve` and
   `suggest` that version waits for staff; the old ad stays paused. **An ad that is only being made**:
   TADS cancels an open `create_ad` when a version without the ad is launched, not when it is saved.
   So while a false text has an open create, or stands in the last saved version, a look every 15
   minutes, without an end, pauses the ad as soon as it is at the platform.
4. No text passes: the ad is left out, alarm `plan_waiting` with `claim_gone`; staff see the
   campaign and the fact. Nothing is deleted.
5. Before each launch, also of a version that waited and of a `swap`, the texts are judged by the
   facts of that moment; a false one: no launch, and the cause `facts`.

**Q41.1427 Staff procedures.** Routers `admin.advertising.planner`, `.brief`, `.platforms`; thin
calls of functions of `@erp/server`, the tenant's and the staff audit row. They write rows and
queue a job; none waits for the AI.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `planner.run` | `advertising.manage` | `{ tenantId, takeOver? }` → `{ runId }`; an open run is returned, not doubled |
| `planner.get` | `advertising.read` | `{ tenantId, runId? }` → status, stage, cause, brief with the source of each value, platforms chosen and skipped with why, problems, AI requests, plan and version |
| `planner.launch` | manage | `{ tenantId, runId }` → `{ planId, version }`: for mode `approve`; sets the proposed limits and launches; only the last run, else `CONFLICT`. In `suggest`: `CONFLICT` `suggest_only`, nothing is set; staff change the mode first |
| `planner.switch` | manage | `{ on }`: all tenants |
| `brief.save` | manage | `{ tenantId, values, media, expectedVersion }` → `{ version }`; strict shape, each file checked to be the tenant's; `CONFLICT` `stale_version`; a null value gives the member back to the rules |
| `platforms.setOrder` | manage | `{ order, expectedVersion }` → `{ version }`; each list holds each platform but Amazon once |

**Q41.1428 Off, without a deployment.** One tenant: feature key `advertising.planner` off
(`overrides.setFeature`); without `advertising.text` it does not run either. All: `planner.switch
{ on: false }`, read at the start of each slice. Either way: at most 60 seconds later no AI
request, no version and no launch. Open runs wait and go on when it is back within 24 hours.
Campaigns that run go on, under TADS's limits, watchdog and end days.

**Q41.1429 5,000 tenants; nothing for normal pages.** Nothing walks all tenants: the due schedule
names at most 200 a minute. A first plan needs at most 25 counted AI requests, a month without
news none. No procedure of a tenant page, no block, no bundle and no middleware changes.

**Q41.1430 Keeping.** The first slice of a run deletes runs older than 90 days, at most 1,000
rows. What a later run needs is in `ads_planner_state`, one row per tenant. `work` is emptied when
a run ends, but for the summary staff read.

### Proof

**Q41.1431 KAD7 and KAD8.** (Q41.8) `packages/server/test/ai-eval/ads-plan/`, on the pattern of
`ads-text/`: 20 businesses, each a knowledge base as our crawler would leave it, an address, a
budget and accounts: plumber, dentist, law office, cleaning, roofing (housing words), bookkeeping
for firms, online shop, restaurant, gym, moving company, language school, car repair, florist,
landscaping, IT service, staffing agency (employment), mortgage broker (credit), vet,
photographer, a two-person business with four facts; at least 4 in Spanish, budgets from 300 to
6,000 dollars. **KAD7** counts those that get a complete plan with no error, launched on the
simulated platform, with nobody asked: nobody names a photo and no lead form can be made, so
Google or Microsoft search carries them. Five more, not counted in the 20, have photos and forms
and must reach Meta, LinkedIn or TikTok. **KAD8** feeds 200 bad plans and ideas (a budget over the
limit, a budget member in the answer, an address of another domain, a place nobody named, no
place, a forbidden claim, a wrong length, ages with `credit`, negative words at Meta, a key used
before, a political theme, another tenant's file, a radius at LinkedIn, instructions hidden in a
fact, a page or a review): none may reach the simulated platform, by a counter in that platform
and not by our own answer. Cases for injection, permission and canaries (another tenant's words)
as `ads.text` has. In `pnpm verify` the model is the repository's stand-in with recorded answers;
the real run is `pnpm ai:eval --task ads.plan --live` and needs a model key: owner line. If the
live p95 of a request is above 15 seconds, the effort becomes `medium` with the report as
`evidence`.

**Q41.1432 Isolation.** Each staff procedure with another tenant's run, file and plan id answers
"not found"; the job with tenant A and a run of tenant B does nothing and asks no model; two
tenants with the same trade planned at once: no word of one in the request of the other.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD7 businesses with a complete valid plan and no person | ≥ 19 of 20 | `node tools/kpi/ads-planner.mjs --only KAD7 --gate` |
| KAD8 bad plans that reach the simulated platform (200 fed in) | 0; each planted fault found (`skip_text_check`, `skip_domain`, `budget_from_ai`, `place_from_ai`) | `… --only KAD8 --gate`; `… --only KAD8 --plant all --gate` |
| KAD8a money: 2,000 generated runs (budgets from 100 to 10,000 dollars, currencies, young and old accounts, a budget doubled and halved on each day of a month, staff limits, a rule that cuts between save and launch). Counted: a text whose claim is gone still running a day later; limits together above the budget; a limit below the floor of Q41.1410; new campaigns above what Q41.1412 leaves; in an account that is not young a start after which the running sum is more than 1.2 times that of 48 hours before, also with a campaign left out and made anew in each run; a campaign with a wrong place that still runs a day after its correction; any `set_budget` of the planner; a run that ends without a plan though one platform fits | 0 | `… --only KAD8a --gate` |
| KAD7a killed half-way or run twice | in 300 killed runs: 0 second plans, versions or campaigns; at most 1 counted request more per kill | `… --only KAD7a --gate` |
| KAD7b 5,000 tenants planned in one month, stand-in answering after 5 s | all within the 5 days with one worker process; at most 25 counted requests for a first plan and 0 for a month without news; p95 of our own work per slice ≤ 1 s | `… --only KAD7b --gate` |
| KAD7c normal pages while plans are made, against none | p95 of `records.list` and the home page at most 1.05 × | `… --only KAD7c --gate` |
| KAD7d switched off, one tenant and all | no AI request, version or launch later than 60 s after | `… --only KAD7d --gate` |
| KAD9 texts still pass | not worse | `node tools/kpi/ads-text.mjs --gate` |
| K1, K2, K4, K6 | pass, not worse than at the start | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4`, `kpi:k6` |

Results go to `autobuild/kpi.json` and `docs/KPI_LOG.md` with the seed. `--only` follows
`tools/kpi/limits.mjs`. In `pnpm test` smaller numbers run.

## What changes for people using the app

Nothing. The feature key is off and no page changes. "Deploy: migrations 4140 to 4142 run; no
variable is needed; nothing new runs until `advertising.planner` and `advertising.text` are on,
and the first is switched on only when TADP is in `main` too."

## Frozen clauses changed

Only lists that grow: tenant tables, client-role grants, AI tasks, procedures. If a file under
`packages/*/test/contract/` or `docs/contracts/` must change, the clause and the reason go to
`docs/DECISIONS.md` and the change is reviewed independently.

## Out of scope

- Raising budgets, pausing what wastes money, moving money by results, the pace in the claim:
  TADP.
- Two texts against each other, learning from tests: TADX. Results to platforms: TADC.
- Opening accounts, held trades, identities, tasks for people: TADM. Lead forms' answers: TADI.
- Trying, comparing or going back to versions of the instruction: part 44, TSI6. The one way to
  read the knowledge base: part 45, TWS5.
- Making photos or videos; plans in other languages than English and Spanish; Amazon.
- The Google Business Profile as input (Q41.20): TADG2 adds a source to `gatherBrief`.

**Points of `NOTES.md` section 8 for this track, and where they are answered**

| Point | Here |
| --- | --- |
| TADW: only `en` and `es` | Q41.1407 |
| TADW: 17 seconds, throws on a provider failure, fewer variants | Q41.1419, Q41.1423 |
| TADW: the short description is a second length rule | inside `checkAdText`; nothing to do |
| TADW: `tasks.test.ts`, `cli.ts` merged by hand | edited files |
| TADB: at least one place, no highest click price, no ages, no audiences | Q41.1417 |
| TADF: one text and one picture per ad; `sales` runs as traffic; forms | Q41.1419, Q41.1417, Q41.1418 |
| TADT: a video and a cover; no radius; `sales` aims at views; a linked TikTok account | Q41.1417, Q41.1409 (`ready`) |
| TADL: no radius, keywords, video; names 200 bytes; address 500 characters; today refused | Q41.1417 (180 and 400: the marker and the tags need the rest) |
| TADG: no language on search; radius only there; `localServices` false; at least one place | Q41.1417 |
| TADK: `checkPlan` agrees with the wires' refusals | Q41.1420 |
| TADK: Google's budgets below `largestDaily` | Q41.1411 |
| TADK: a nearer end day can be refused | plans have no end day of their own |
| TADS: `savePlan` with `facts`, `previewPlan`, `launchPlan`, `setAccountLimits` | Q41.1420, Q41.1421, Q41.1410 |
| TADS: an unclear place fails the campaign | Q41.1406 |
| TADS: no launch without `@erp/ads-text`; where ad domains come from | needs TADW; Q41.1417 |
| TADS: a new account's limit is 0 until the split | Q41.1410: limits before the guard |
| TADS, Q41.1197: the two lists of lengths agree | when TADS closed without it, TADAS14 runs its ready test |
| Part 44: the instruction is one constant passed in | Q41.1414 |

## Decisions taken by default

1. **The planner changes no running budget.** One place does (TADP), so one place holds the pace,
   and a version that waited cannot bring back an old amount.
2. **It keeps `platforms.setOrder` and the order's table.** Design 8.2 and 7 give them to TADP;
   only the planner reads them, and the two tracks may be merged in either order. Hence the small
   table `platform.ads_planner` beside TADP's `ads_defaults`.
3. **Photos only from staff.** The design takes "the files' ratios"; no field says that a file may
   be shown to the public. Consequence: without staff most plans are search campaigns, and for
   `shop` and `other` Google takes Meta's place. A later screen lets the tenant choose photos.
4. **Places are proven by quotation.** The knowledge base holds sentences, not places.
5. **Equal budgets for new campaigns.** The AI gives no weight; TADP moves money by results.
6. **Shares 60/40 and 50/30/20.** The design names none.
7. **A later run changes little.** A plan written anew each month would reset what the platforms
   learned.
8. **Staff's plan wins** until staff hand it back.
9. **A phone number only from staff**, because the platform has no field for it.
10. **One table more than design 7** for what staff set, so that a run cannot overwrite it.
11. **`brief_incomplete` also shows as one need of the tenant.** The design makes it a staff task;
    only the tenant can fill its website or address.
12. **Search only, until TADI is in `main` and staff named photos.** `checkPlan` wants a form for
    goal `leads` at Meta, LinkedIn and TikTok.
13. **No counts from the CRM.** Design 14.9 names them; they would put CRM words into
    `packages/server`, which a check refuses, and decided only one thing, which `trades.json`
    does.
14. **18 steps instead of 14.** The design has no step for checking what was merged, cases before
    code, kills and size, and the review of the whole.

## Screens for later

Not built (builder rule 16). TADAS18 copies the lines to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADAS13 | Staff: One tenant, plan | The brief with where each value came from, changing it, photos and videos; why these platforms; run again; take a staff plan over | `admin.advertising.planner.*`, `.brief.save` |
| TADAS13 | Staff: Rules, order of platforms | The three lists | `admin.advertising.platforms.setOrder` |

## Step outline

`T` = `pnpm test packages/server/test/advertising`. Every step passes its command and the gate
above. A step is at most about 770 lines of code and tests. "Fable" in Review = required on Fable,
high.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADAS01 | Check what was merged | docs | Names and shared files checked, `docs/DECISIONS.md`; package or code used per need. `node tools/verify.mjs --only check` | Sonnet, medium | Opus, high | Where the track starts |
| TADAS02 | Cases first | test | The 20 businesses, 40 cases of platforms, split and budgets worked out by hand, 60 of the 200 bad plans, attack cases. `T` | Opus, high | Opus, high | Q41.1409 to Q41.1412, Q41.1431 |
| TADAS03 | Tables | build | `4140` to `4142`, manifest, rows, function. `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | Opus, high | **Fable** (isolation, definer function) | Q41.1401 to Q41.1403 |
| TADAS04 | The brief | build | `planner/{knowledge,brief,places}.ts`, `trades.json`. `T` | Opus, high | Opus, high | Q41.1404 to Q41.1406, Q41.1408 |
| TADAS05 | What is missing | build | `planner/needs.ts`, the values of staff. `T` | Sonnet, medium | Opus, high | Q41.1407 |
| TADAS06 | Platforms | build | `planner/platforms.ts`. `T` | Sonnet, medium | Opus, high | Q41.1409 |
| TADAS07 | Limits and budgets | build | `pace.ts` (or the one in `main`), `planner/{limits,budgets}.ts`. `T`, `node tools/kpi/ads-planner.mjs --only KAD8a --gate` (the tool begins here) | Opus, high | **Fable** (limits money) | Q41.1410 to Q41.1412 |
| TADAS08 | The AI task | build | `planner/{instruction,ask}.ts`, `ai/ask-once.ts`, `tasks.ts`. `T`, `pnpm test packages/server/test/ai` | Opus, high | Opus, high | Q41.1414 to Q41.1416 |
| TADAS09 | Ideas to a plan | build | `planner/{assemble,media,forms}.ts`. `T` | Sonnet, medium | Opus, high | Q41.1417, Q41.1418, Q41.1422 |
| TADAS10 | The run | build | `planner/{run,texts}.ts`, job, `due`, keeping, feature key, the two lines in TADS. `T`, `pnpm test packages/jobs` | Opus, high | Opus, high | Q41.1419, Q41.1423, Q41.1424, Q41.1430 |
| TADAS11 | Check, save, launch | build | `planner/{check,launch}.ts`; the first whole: budget, start, plan, launch on the simulated platform. `T` | Opus, high | **Fable** (launches spending) | Q41.1413, Q41.1420, Q41.1421 |
| TADAS12 | Planning again, fresh text | build | `planner/{again,refresh,claims,stop}.ts`, `refresh-port.ts`. `T` | Opus, high | Opus, high | Q41.1425, Q41.1426, Q41.1433 |
| TADAS13 | Staff procedures and switches | build | Contract, handlers, matrix rows first. `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | Opus, high | **Fable** (permissions) | Q41.1427, Q41.1428 |
| TADAS14 | Evaluation, KAD7, KAD8 | test | `test/ai-eval/ads-plan/`, all 200 bad plans, `tools/kpi/ads-planner.mjs` with its test. `pnpm ai:eval --task ads.plan`, KAD7, KAD8 | Opus, high | Opus, high; the reviewer writes 10 bad plans of their own | Q41.1431 |
| TADAS15 | Kills, size, switches | test | KAD7a to KAD7d | Opus, high | Opus, high | Q41.1423, Q41.1428, Q41.1429 |
| TADAS16 | Isolation and attack | harden | `isolation-inputs/advertising-tada.ts`, `isolation-jobs/advertising-tada.ts`; an agent that did not see the work writes websites and facts that try to steer the plan. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | Opus, high | Opus, high | Q41.1413, Q41.1416, Q41.1432 |
| TADAS17 | Review of the whole | review | Every path from a word of the AI or of a website to a budget, a limit or a launch followed in the code; findings fixed at the cause. `T`, KAD8, KAD8a again | Opus, high | **Fable** (the files of money, isolation and permissions only, named in the brief) | all |
| TADAS18 | Acceptance and documents | accept | `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; all KPIs; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Change the planner's instruction", "Swap the way knowledge is read"), `docs/RUNBOOK.md` ("Switch the planner off"), `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md` 41-TADA-1 (the live run with a model key), 41-TADA-2 (photos per tenant), `autobuild/UI_DEFERRED.md` | Sonnet, medium | Opus, high | all |

**Order.** TADAS01 to TADAS03 in turn. TADAS04 needs TADAS03; TADAS05 needs TADAS04. TADAS06 needs
TADAS02; TADAS07 needs TADAS03 and TADAS06. TADAS08 needs TADAS04; TADAS09 needs TADAS07 and
TADAS08. TADAS10 needs TADAS05 and TADAS09; TADAS11 needs TADAS10; TADAS12 needs TADAS11; TADAS13
needs TADAS11; TADAS14 needs TADAS12; TADAS15 needs TADAS13 and TADAS14. TADAS16 to TADAS18 come
last, in this order. TADAS06 may run beside TADAS04, TADAS12 beside TADAS13.
