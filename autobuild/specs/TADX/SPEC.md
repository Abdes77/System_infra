# Spec of track TADX: text tests and learning

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). The track
session reads `CLAUDE.md`, this file, and of `docs/design/part-41.md` sections 6 (A6, A7, A21), 8.2
to 8.4 and 14.6; everything else it needs is quoted here. Step ids: `TADXS01` to `TADXS13`.
Migrations: `4170` (tenant), `4171` (platform); `4172` to `4179` stay free. Branch:
`claude/final-build-tadx`. Needs in `main`: **TAB2 and TAB3** (part 43; they need TAB1 and TAB7),
**TADA** (which needs TADW and TADS), TADP, TADC. TAB3 and TADA are not in the design's row; why is
in "Decisions taken by default", 1 and 2. The chain rules of this track are `autobuild/CHAIN.md`
with the differences of `autobuild/CHAIN_E.md`.

Two advertisements that differ only in their words run beside each other in one ad group. The
figures of that platform decide which is better, by arithmetic set beforehand; the worse one is
paused, and the next text is written with what was learned. Nobody has to do anything. **The test
engine is part 43's:** this track chooses what to test, hands in the figures, carries out the
outcome, and remembers. No platform is called: every step runs against the simulated platform. No
screen is built.

**Words**

- **Pair**: the two ads of a test. `a` is the one in use, `b` the challenger.
- **Try**: our row for one pair, from the wish to the lesson (`tenant.ads_text_tries`).
- **Test**: the engine's row (`tenant.experiments`), kind `ads.text`.
- **Views**: impressions. **Tries** and **hits** of `compareRates`: views, and clicks or leads.
- **Settled day**: a day whose figures no longer change (`CAPABILITIES.settleHours`).
- **Challenger run**: a run of TADA's planner that writes one more text for an ad group.
- **Lesson**: what a finished try says: these words did better than those, at this platform.

## Where the track starts

### What must be in `main`, and how step 1 checks it

None of it was merged on 22 December 2026. Read in **specs and plans**, and for part 43 in its
**design** and specs on `claude/final-build-part-43` (head `19adb9e5c`). Step TADXS01 prints which
names are missing. The merged code is the truth: use its name and note the difference in
`docs/DECISIONS.md`. A missing behaviour stops the step with a report to the chain session.

| From | Names |
| --- | --- |
| `@erp/server/experiments` (TAB1 to TAB3) | `defineTestKind`, `createTenantTest`, `startTenantTest`, `stopTenantTest`, `putTenantTotals`, `tickTenantTest`, `registerTenantApply`, `policyOf` |
| `advertising/` (TADS) | `proposeChanges`, `mirrorOf`, `figuresOf(db, { accountIds?, level, from, to })`, `outcomesOf`, `core/clock.ts` (`adsNow`), `core/alarm.ts` (`adsAlarm`), `platform.ads_due` with its functions |
| `advertising/planner/` (TADA) | `causes.ts` (`addCause`, `settleCause`), `stages.ts`, `texts.ts` (`textInputFor`, `writeGroupTexts`; plan TADAS09b), `launch.ts`, `refresh.ts` (`refreshAd`; plan TADAS12b), `launchPlan` with `keepBudgets` and `onlyInModes` (plan TADAS11b) |
| `advertising/results/` (TADC) | `customersOf(db, { from, to })` |
| `@erp/ads` (TADK) | `ChangeBasis` with `{ kind: 'test'; testId }`, `changeKey`, `CAPABILITIES` |
| `@erp/ads-signals` | `compareRates`, `DEFAULTS` (**code in `main`**, `packages/ads-signals/src/compare.ts`) |
| `@erp/ads-text` (TADW) | `checkAdText` |

### The contract with part 43, quoted

`docs/design/part-43.md`, section 10.3, word for word:

> - Kind `ads.text`, staff codes of its own if TADX wants any (one confirmation of the list is
>   needed in any case, 5.5): `family: 'automation'`, `follows: 'automation:advertising.text'`,
>   `scope: 'tenant'`, `delivery: 'outside'`, `watchedBy: 'engine'`, `confirmsMissing: false`, one
>   goal with `measure: 'rate'`. Subject: the ad group's id in `tenant.ads_objects`. Two versions;
>   `ref` is the id of each ad there.
> - After each day's figures: `putTenantTotals({ source: <account id>, seq: <day as YYYYMMDD>, rows
>   })` with `n` = tries, `sum` = `hits` = hits, `squares` = 0, `stage` 1; then `tickTenantTest`. The
>   verdict comes from `compareRates`.
> - `registerTenantApply('ads.text', …)`: `apply` hands the pause of the losing ad to
>   `proposeChanges`; `undo` resumes it. `guardChanges` still decides every change: a test never goes
>   round the spending guard.
> - **A21 holds**: the figures stay in the tenant; `platform.experiment_index` has codes only.
> - `tenant.ads_tests` (migration 4170 of design 41) is not needed. TADX keeps the choice of what to
>   test next, "what worked" and `earlier` of `ads.text`.
> - TADX needs **TAB3** as well as TAB2 (mode, limits, apply).

The functions (design 43, 7.1 and 7.3):

```ts
export interface TestInput {
  kind: string; subject: string; name: string;
  /** The caller's own key: creating twice with one key gives the first test. */
  key?: string;
  versions: readonly { ref: string; content: Json }[];      // 2 to 4; the first is the one in use
  shares: Readonly<Partial<Record<VersionKey, number>>>;    // parts of 10,000
  goals: readonly Goal[];
  minDays: number; maxDays: number;
}
export function createTenantTest(db, actor, input: TestInput): Promise<{ testId: string }>;
export function startTenantTest(db, actor, testId: string): Promise<void>;
export function stopTenantTest(db, actor, testId, why: { outcome: Outcome; code: string }): Promise<void>;
export function putTenantTotals(db, actor, input: PutTotals): Promise<void>;
export function tickTenantTest(db, actor, testId, now: Date): Promise<TestReport>;
export function registerTenantApply(kind: string, fns: ApplyFns<TenantWriteTx>): void;
export interface ApplyFns<Tx> {
  /** Puts the version into use and says what was there before. Same transaction as the record. */
  apply(tx: Tx, input: { subject: string; version: TestVersion; testId: string | null }): Promise<{ before: Json; after: Json }>;
  /** Puts `before` back, or answers `changed_since` when `after` is no longer in use. */
  undo(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<'done' | 'changed_since'>;
  finish?(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<void>;
}
```

**What the engine does, and this track does not build:** the states `draft`, `running`, `waits`,
`watching` (14 days after a winner came into use), `ended`; the outcomes `applied`, `returned`,
`no_better`, `no_difference`, `undecided`, `broken`, `declined`, `stopped`; one open test per
subject; the verdict (`verdictOfRates` over `compareRates`: `b_better` → `winner`, `a_better` →
`no_better`, `insufficient_data` and `inconclusive` on the last day → `undecided`); the mode; the
limits `tests_at_once_most` (3 for a tenant while it has no value) and the check of a version's
facts before it starts and right before it is applied; the switch for a kind, a tenant and all; an
hourly tick for each tenant with `experiments.core`.

**The mode.** `ads.text` follows `automation:advertising.text`, whose family has the default "the AI
applies it". But "while the limits are not complete the answer is `staff_first`": until staff have
confirmed the list of `ads.text` **once**, a winner waits for staff, and after 30 days ends as
`declined`. One owner line (Q41.1829).

### `compareRates` (code in `main`)

`compareRates(a: { tries, hits }, b, days, p?)` → `{ verdict, z, difference }`. In this order:
either side under 200 tries, or both together under 20 hits, or under 7 days: `insufficient_data`,
**also after the last day**; |z| of 2.81 or more: the better one; before the last day
`insufficient_data`; on it `no_difference` under 10 % difference, else `inconclusive`. `tries` are
whole numbers, `hits` may be fractions and are cut to `tries`.

Checked for this spec with 6,000 simulated tests for each of five click rates between 0.5 and 10 %,
looked at daily from day 7 to 28: two equal texts got a winner in 2.2 to 2.7 %; part 43's design
measured 2.2 to 2.9 %. It is a sketch; KAD39 is the proof.

### What the tracks beside it do with ads

- **TADA** makes the plans. `search` and `performance_max` groups get one ad, the others two, "one
  ad per variant" (Q41.1419). Ad keys are never used again. It never touches a plan that staff saved
  last. `refreshAd` puts a new text under the **same** ad key; the kernel makes a new ad and pauses
  the old one once the new one is `approved`. When a fact behind a claim is archived the campaign or
  the text is replaced.
- **The kernel's `planChanges`** (TADK, code on its branch, `packages/ads/src/diff.ts`): an active
  ad of the plan whose key the version does not list is paused; it switches on again only what
  `pausedBy` `plan` paused; 1 to 6 ads in a group, exactly 1 in Performance Max.
- **TADP**: no rule pauses an ad; `stop_waste` can pause the whole ad group; `refresh_tired_ad` asks
  `refreshAd`. Creating and pausing an ad is outside the pace (Q41.1304).
- **`proposeChanges(db, actor, changes)`** (TADS): the one way for a change, in a transaction of its
  own; a key is made from the basis and the action, so the same wish twice is one change. **A row
  that ended `failed`, `refused` or `cancelled` goes back to `ready` only by a new plan version,
  staff or the runner** (Q41.1150), never by the basis `test`. A proposal lives 14 days, and in mode
  `suggest` none can be approved.
- **Figures** (Q41.1170, 1171; plans TADSS22a to 22c): `figures_through` says that the **campaign**
  level was read, not the ads. Each row has `read_at`; rows are written only after a complete read,
  and the daily read asks for the last 3 days again at every level.
- **`writeAdTexts`** (TADW, code on its branch): English and Spanish; `earlier: { text, verdict:
  'better' | 'worse' | 'unknown' }[]`, cut to 10; the instruction says 'keep its idea in new words'
  for `better`, 'take another approach' for `worse`; a text that repeats their lines is refused.

### Beside this track, and files

**Own folders:** `packages/server/src/advertising/tests/`,
`packages/server/test/advertising/tests/`, `packages/api-contract-admin/src/advertising/tests.ts`,
`packages/server-admin/src/procedures/advertising/tests.ts`, `tools/kpi/ads-tests.mjs`,
`tools/kpi/ads-tests-run.ts`.

| Existing file edited | Why | Other work there |
| --- | --- | --- |
| `advertising/planner/{causes,stages}.ts`; new file `planner/challenge.ts` | the cause `challenge` (Q41.1808), agreed with the chain session under difference 3 | TSI6 later |
| `advertising/planner/texts.ts` (its callers) | `earlier` from lessons (Q41.1816): one call | TSI6 later |
| `advertising/planner/refresh.ts` | an ad in an open try, or a decided loser, is not refreshed (Q41.1817): one line | none known |
| `advertising/changes/claim.ts` | one call for the basis `test`, beside TADP's `paceVerdict`: it can only refuse (Q41.1815); the place is agreed by TADS (TADSS15c) | TADP, TADI |
| `advertising/changes/journal.ts` | its typed lists: the waiting reason `last_ad`, the cancel reasons `overtaken` (TADP may have brought it) and `tests_off`; they extend the closed lists of TADS Q41.1150. **Asked of TADS** | TADP, TADI |
| the closed list of files that may import the engine (check `experiments-imports`, TAB1 Q43.114) | our files | part 43, TSI tracks |
| `packages/server/package.json`, `.dependency-cruiser.cjs`, `pnpm-lock.yaml` | the line of `@erp/ads-signals`, when TADP has not brought it yet | TADP: the same line |
| `advertising/sync/figures.ts` | `ads_due_put(tenant_id, 'tests', now)` beside TADP's line for `decide` | TADP |
| `advertising/{jobs,index}.ts`, the place where part 43's kinds are registered | one line each | all |
| `packages/workflow/src/events.ts` and its lists in tests and `docs/WORKFLOWS.md` | the topic `advertising.test.decided` (Q41.1820), when TADV is in `main` | TADV |
| `packages/config/src/features.ts`; `packages/db/src/{tenant-tables,ads-lists}.ts`, `src/schema/tenant.ts`, `test/{tenant-rows.ts,client-role.extras.json}`; the two staff indexes | one line or entry each | all |

The line in `sync/figures.ts` is agreed too (TADSS22b).

Never edited: `packages/ads*`, `packages/experiment*`, `packages/server/src/experiments/`,
`advertising/{transport,plans,policies,results,leads}/`, the rest of `advertising/changes/`,
`packages/server/src/ai/`.

## Rules for the session

- Work and push only on the track's branch. No pull request, nothing merged into `main`. Ask nobody:
  take the default and write one line in `docs/DECISIONS.md`.
- Never: a deploy, a hosted migration, a call to an advertising platform, spending, a weaker test or
  check, a new screen, a missing variable that stops the app from starting. The AI in tests is the
  repository's model stand-in.
- Tenant rows only through `getTenantDb`, writes only through `commitChange`, ids from `newId()`,
  the clock from `adsNow()`. A job run has 20 seconds and works at most 4 before `again`.
- Models: see "Step outline".

## Requirements

Paths without a folder are below `packages/server/src/advertising/tests/`. "Alarm" is `adsAlarm`.

### Tables

**Q41.1801 `tenant/4170_ads_text_tries.sql`.** The rules of TADS Q41.1111. One table,
`tenant.ads_text_tries` (`tenant_id, id`): `account_id`, `platform`, `campaign_id`, `ad_group_id`,
`plan_id`, `group_path` (`<campaign key>/<ad group key>`), `a_ad_id`, `b_ad_id` (our ids of
`ads_objects`, `b` null until it exists), `b_key`, `source` (`pair`, `challenge`, `staff`),
`language`, `metric` (`leads`, `clicks`), `asked_at`, `test_id`, `first_day`, `state` (`asked`,
`testing`, `done`), `outcome`, `better` (`a`, `b`, null), `difference numeric(12,6)`, `text_a
jsonb`, `text_b jsonb` (each at most 32 KiB), `wanted jsonb` (`{ no: <number>, why: 'outcome' |
'staff_version' | 'rejected', resume: <ad id> | null, pause: <ad id> | null }`), `wanted_at`,
`carried_out_at`, `ended_at`. Unique `(tenant_id, ad_group_id)` where `state` is not `done`; index
`(tenant_id, platform, ended_at)`.

It holds no verdict of a running test, no totals and no statistics: those are the engine's.
`tenant.ads_tests` of design 7 is not made.

**Q41.1802 `platform/4171_ads_tests.sql`.** `ads_due.kind` also `tests`; the alarm codes of
Q41.1824. **Each closed list this file rewrites is taken from the newest migration in `main` and
extended** (TADM's `4122`, TADP's `4132`, TADA's `4142`, TADI's `4152` and TADC's `4161` rewrite
some of them too); the constants `ADS_DUE_KINDS` and `ADS_ALARM_CODES` get the same entries and
their test names every value of every track.

### The kind

**Q41.1803 `kind.ts`.** `defineTestKind` with the values quoted above and:
- one goal: key `result_per_view`, `measure: 'rate'`, `better: 'more'`, `role: 'winner'`; `minDays`
  7, `maxDays` 32: the figures begin on the day after the start, 28 days of them, and three days for
  the last to settle. The same 32 is the last day everywhere: `verdictOfRates` hands the test's own
  `maxDays` to `compareRates` in place of its default of 28 (TADXS01 checks it), and Q41.1812 uses
  it;
- `shares` `{ a: 8000, b: 2000 }`: a word only, because the platform decides who sees what
  (`delivery: 'outside'`) and `verdictOfRates` does not read them. Not half and half: the engine's
  limit `test_share_most` lets a test of the AI give challengers at most 20 %, and
  `createTenantTest` does not say whose test ours is;
- a version's `content`: `{ metric, accountId, platform, text }`: the metric is fixed when the test
  is created and never changed;
- `facts` for the act `use`, read now: `leadsWorse` (Q41.1812), `onlyTextDiffers`, `textAllowed`
  (`checkAdText` with the facts of the running plan version gives no error), `approved`, `testsOff`
  (Q41.1822). For `a`, the ad in use, `leadsWorse` is always false;
- limits of the code, kind `never`, act `use`: `leadsWorse` or `testsOff` is true;
  `onlyTextDiffers`, `textAllowed` or `approved` is false. No staff codes of its own.
- `current` gives the ad `a` of the open try, else the oldest active ad of the group.

So a text that may not run any more can neither start nor win, by the engine's own check.

### What is tested

**Q41.1804 Where a test is possible.** `where.ts`, pure: an ad group that is ours, active, in an
active campaign of the running plan version; account in mode `automatic` or `approve`; for a
`challenge` the last saved version is not by staff; plan language `en` or `es`; no open try; no try
ended in it in the last 30 days; kind not `performance_max` (one ad only) and not `product`; ad and
group at least 7 days old. At TikTok only when the figures name **our** ads: its answers may count a
creative instead (NOTES; TADI Q41.1605, 5); no row for our ad in 7 settled days with views in the
group: `not_by_ad`, not tested. Each no has a code, shown to staff.

**Q41.1805 Two ads that differ only in words.** `sameButText(a, b)`, pure, over `PlanAd`: equal
`finalUrl`, `businessName`, `callToAction`, `images`, `logos`, `videos`, `leadFormKey`, `phone`,
`productIds`; at least one of `headlines`, `longHeadlines`, `descriptions`, `primaryTexts`, `paths`
different. Any other difference: no test, because nobody could say what won.

**Q41.1806 Enough people, or no test.** `enough.ts`, pure. A test begins only when a text that is
half as good again would be found in time (part 43, 5.4: "The AI starts a test only when a
difference of 50 % can be found within `maxDays`"; its own `forecast` is for drawn units). With `p`
the group's rate in the last 28 settled days and `q` = 1.5 `p`:

`n = max(200, (2.81 + 0.84)² × (p(1 − p) + q(1 − q)) / (q − p)²)` views for each ad, `q` being at
most (1 + `p`) / 2; `p` = 0 is `too_few`;

and the group must have had at least `n / (2 s (1 − s))` views in those 28 days, where `s` is the
share of the ad that got less of them; for an ad that does not exist yet `s` = 1/3. A pair with `s`
under 0.1 is `one_sided`: the platform has chosen already. Examples: at 5 % clicks 2,491 views for
each ad, about 5,600 for the group in 28 days; at 2 % 6,488 and 14,600. In the sketch named above a
text better by half was found in 85 % of the tests at that size and in about half at half of it. **A
small tenant will mostly have no test,** and `too_few` says so; guessing would be worse than
nothing.

**Q41.1807 Leads if possible, else clicks.** The metric is `leads` (the platform's own
`platform_leads` for each view) when the group had at least 40 of them in the 28 days and Q41.1806
holds for that rate; else `clicks` when it holds for them; else `too_few`. Leads for each view and
not for each click, so that a text that draws many people who then leave does not win. The figures
are this platform's only (A21). **TADC sends `qualified` and `won` results back, and a platform may
count them among its leads**: Google does for `qualified` (`metrics.conversions` holds what it bids
on), Meta may for a result without a lead id (event `Lead`). They come days later and count one
person twice. So in an account that **ever had** a result target of TADC the metric is `clicks` at
Google and Meta, and an open test on `leads` ends `stopped`, `leads_mixed`, on the day the first
target is made there; TADXS01 checks the other wires and says which join them.

**Q41.1808 The next try.** `choose.ts`, pure, in the daily job, at most one new try for each account
and day, and as many open ones as `policyOf('ads.text').limits` allow (3 while it has no value):
1. A group with exactly two active, `approved` ads that differ only in words and were never tested
   against each other: source `pair`. No AI is asked.
2. Else a group with exactly one active ad: source `challenge`: a challenger run. At most 4 in 30
   days for a tenant, and none while the last answer was `allowance` or `ai_off`.
3. More than two active ads: `many_ads`, left alone.

First the group with the most views in relation to what Q41.1806 asks; ties by id. `a` is the older
ad.

**Q41.1809 A challenger run.** TADA is the only writer of plan versions by the AI, so the text comes
through it. `addCause(tx, { cause: 'challenge', … })` with the group's path, in the transaction that
makes the try. The run (`planner/challenge.ts`):
- one `writeGroupTexts` with 1 variant and `earlier`: the running text (`unknown`) and the lessons;
- a version equal to the running one, but: one more ad in that group, a copy of the running ad with
  a new key and the new words;
- **every** run of the planner that saves a version, not only this one, leaves out the decided
  losers (`losersOf(db, planId)`): ads of a `done` try that are paused, with `carried_out_at` set.
  They would fill the group up to 6, and an archived fact in a loser's text would else stop the
  whole version or bring it back to life under its old key. One not carried out yet stays in, or the
  launch itself would pause it;
- `savePlan`, then `launchPlan` with `keepBudgets` and `onlyInModes: ['automatic']`, as every run.
  In mode `approve` the version waits for staff.
- Staff's plan, a newer version, a group that is gone, `not_valid`, `refused`: no version, the try
  ends `done`, `no_text`. No second try within 30 days.

No amount, bid, place, address, picture or keyword changes: a test compares the two versions and
allows only the one ad and the losers left out. TADA's own table of ways to change spending
(Q41.1413) gets this path.

### A test's life

**Q41.1810 Starting.** The daily job, for a try `asked`: `b` is found in the mirror by its key. Both
ads active, both `approved` (not `limited`), and Q41.1805 holds on what the **mirror and the running
version** say: `createTenantTest` with the key `<try id>`, then `startTenantTest`; `first_day` is
the next full day in the account's zone. Both calls twice make one test. The engine refuses (too
many open, switched off, a fact): tried again the next day. Not started 14 days after `asked_at`:
`done`, `never_started`, and `b` is paused when `a` runs.

**Q41.1811 Handing in the figures.** `totals.ts`, pure sum over `figuresOf` at level `ad`.
- **A day counts** when it is `first_day` or later, **both** ads have a row with at least one view,
  and both rows' `read_at` is later than the end of that day in the account's zone plus
  `settleHours`. So a day read too early, not read at this level, or on which one ad did not run
  counts for neither. When `figuresOf` does not give it, TADXS01 names the query (TADS agreed to
  give it, `readAt`, TADSS25b).
- The sums are made afresh each time over all days that count, so corrected days are right. `leads`
  are cut to whole numbers. `putTenantTotals` with `source` the account's id and `seq` the last day
  that counts, then `tickTenantTest`. Not after an outcome, and not in `watching`.
- **Nothing is handed in before 7 days count.** The engine counts calendar days from the start and
  looks every hour; without totals it cannot decide on four.
- After 28 days that count no further day is added.
- **The daily job ends a test that has no verdict after `maxDays` days itself**: `stopTenantTest`,
  outcome `undecided`, code `last_day`. The engine looks again "only when totals changed" (TAB2
  Q43.204), so on its last day it may say nothing, and with under 200 views on one side
  `compareRates` would wait for ever.

**Q41.1812 A winner by clicks must not lose leads.** `leads-worse.ts`, pure, only for the metric
`clicks` and only for `b`, once the totals handed in make `b` the winner by `compareRates`; before
that the fact is false. It is true when `b` has at least 5 leads fewer than it would have had at
`a`'s leads for each view (`a`'s leads × `b`'s views ÷ `a`'s views; never the bare counts, because
the platform does not show both equally often) **and** `compareRates` over leads for each view says
that `a` is better with `{ minTries: 200, minHits: 10, minDays: 7, maxDays: 32, z: 1.64, sameWithin:
0.1 }`. The low `z` is meant: this only stops a winner and never names one. The engine then refuses
`b`. If it leaves the test open after that, the next daily job ends it, `stopped`, `refused`.

**Q41.1813 When a test ends early.** Asked before the figures are handed in, `stopTenantTest` with
outcome `stopped` and the code. **While `running` or `waits`:** `ad_changed` (one of the ads was
replaced, removed, rejected, or lost the approval; a text whose fact was archived is replaced by
TADA), `paused_long` (no day counted for 7 days in a row after the first), `plan_changed` (the group
or one of the ads is not in the running version), `mode_suggest`, `leads_mixed` (Q41.1807),
`advertising_off`, `feature_off`. **In `watching`** only `ad_changed` and `plan_changed`, and only
for the winner: the loser is paused by us, and that is no reason. The try keeps `better` then. A
test is never stopped for how its figures look.

**Q41.1814 What an outcome does.** Exactly one ad of the pair goes on, unless the test was stopped.

| Outcome | `b` | `a` | `better` |
| --- | --- | --- | --- |
| winner applied (`watching`, later `applied`) | runs | paused | `b` |
| `no_better` | paused | runs | `a` when the figures showed `b` worse, else null |
| `no_difference`, `undecided`, `declined`, `broken` | paused | runs | null; for `declined` `b` |
| `returned` (staff pressed undo) | paused | runs again | null |
| `stopped`, `refused` (Q41.1812) | paused | runs | null |
| `stopped` otherwise | paused when `a` runs and `b` was a `challenge`; else both stay | stays | null |

**Q41.1815 Carrying it out, without an ad group that shows nothing.** `apply` and `undo` run inside
the engine's transaction, and `proposeChanges` has its own. So `apply`, `undo` and the daily job
only write `wanted`, with the next `no`, into the try and queue `advertising.test-moves` in that
transaction. The job (`moves.ts`, queue `automation`):
1. It waits while a change of this try is `sending` or `unknown`.
2. `resume` first: `set_status active` for that ad. Then it waits until the mirror says active.
3. `pause` only when another ad of the group is active and `approved` now; else it waits; after 3
   days alarm `test_move_waits`.
4. `carried_out_at` when the mirror shows both.

The basis is `{ kind: 'test', testId: '<try id>:<no>' }` (agreed by TADS, TADSS15b), also where no
test was ever made. A repeat of the same wish has the same key and adds nothing. When its change
ended `failed`, `refused` or `cancelled` and the wish still stands, the job writes the wish again
with the next `no`, at most once a day and 14 times, then alarm. TADXS01 checks that the merged code
takes such an id.

**The claim asks once more, and can only refuse.** What was right when it was proposed may be wrong
when it is sent: a proposal waits for staff up to 14 days, and an undo can overtake a pause.
`changes/claim.ts` calls `testVerdict(tx, change)` (`claim-check.ts`) for the basis `test`, under
its locks, after `guardChanges` allowed; its answer has no member that allows anything:
- the try's `wanted` has not this `no`, this ad and this status any more: `cancelled`, `overtaken`;
- the feature or the kind is off: `cancelled`, `tests_off`;
- a `resume` that `mend.ts` wished (`wanted.why` says so): **all its conditions below are asked
  again**, from the mirror by a structure read of the last 60 minutes; one no longer holds:
  `cancelled`, `overtaken`;
- a pause: the group has no **other** ad that is active, `approved` and without an open pause, by a
  structure read of the last 60 minutes (older: `waiting`, `stale`, and a read is queued):
  `waiting`, `last_ad`, looked at again after 6 hours.

**So no change of this track leaves a group without a running ad.** Others can: `mend.ts`, in the
daily job, looks at groups whose running ads are all gone and in which a `done` try paused one ad.
**It never switches on what a person switched off** (TADS Q41.1161). It acts in two cases only, and
in both only when the loser's own `paused_by` is `policy` and the pause is this track's:
- **Staff launched a version that holds the loser and not the winner.** All of these hold: the
  winner's `paused_by` is `plan`; that pause came after `carried_out_at`; the running version lists
  the loser and does not list the winner. The loser is wished active again: at most 26 hours.
- **The platform rejected the winner** (`review` `rejected`) and nobody paused it. The loser is
  wished active again when it is in the running version and `checkAdText` passes it with today's
  facts; else the group stays empty.

In every other case, a winner paused by a person at the platform, by staff or by `safety` among
them, nothing is switched on. When a group is found empty and no person paused its ads, the alarm
`test_group_empty` gives staff a task, once for each time it became empty.

- `before` and `after` are `{ active: [<ad ids>] }`. `undo` answers `changed_since` when `b` is not
  active any more, when `a` was removed or paused by somebody else, **when the running plan version
  does not hold `a`** (the next launch would pause it again), and when tests are off (Q41.1822).
- `resume` is a raising change: it passes the claim, the guard, the exposure and the mode like any
  other, and **nothing here can shorten that way**. No other change of this track can raise
  anything: a test lists the action kinds this folder makes, `set_status` for ads only.
- In mode `approve` both are proposals for staff.
- A later launch of the plan must not switch the loser on: the basis `test` leaves `paused_by`
  `policy` in the mirror, and the kernel starts again only what `plan` paused. TADS agreed to it
  (TADSS16, TADSS18b); TADXS01 checks the merged code, and a mapping to `plan` stops the step.

### Learning

**Q41.1816 What was learned goes into the next text, of the same platform only.** (A21)
`lessons.ts`: `earlierFor(db, { platform, language, adGroupId, campaignId, facts, category })` → at
most 10 `{ text, verdict }`, from tries that are `done` with `better` `a` or `b`: the winner
`better`, the other `worse`; the same group first, then the same campaign, then the rest of that
platform; newest first. Left out are tries of another platform or language, and **a text that
`checkAdText` refuses with today's facts**: an archived claim must not come back through a lesson.
TADA's calls of `writeGroupTexts` (first plan, later plans, refresh, challenge) take it in place of
the empty list; without the feature it is empty. Never between tenants: the function has only `db`.

**Q41.1817 A tired ad in a test.** `underTest(db, adId)` is true for an ad of an open try and for a
decided loser; TADA's `refreshAd` answers `open_already` for it: a new text in the middle would end
the test, and one under a loser's key would run again. The rule asks again the next day.

**Q41.1818 What worked, across platforms.** `workedAcross(db, { from, to })`: for each platform,
campaign and ad: first headline, leads and customers **from the tenant's own CRM** (`outcomesOf` of
TADS, `customersOf` of TADC), and the money allotted to the account; never views, clicks, spending
or lead counts of a platform (A21): a test reads the function's imports for `figuresOf`, `adsReport`
and `ads_figures`. It is shown to staff and steers nothing. That a theme which brought customers at
one platform is tried at another may follow when A21 is confirmed (`docs/HUMAN_TODO.md` 41-6).

### Jobs, switches, staff

**Q41.1819 Jobs.** `advertising.decide-tests` (queue `automation`, feature `advertising.core`, a
schedule with `due` for the kind `tests`; the job sets its next time 26 hours ahead, so that a lost
hint heals itself), at most 4 seconds before `again`: tries in the order moves that wait, tests that
run, tries `asked`, new tries. `advertising.test-moves` (feature `advertising.core`). Both have the
feature `advertising.core` and ask for `advertising.tests` themselves, so that switching the feature
off can still end what is open (Q41.1822). Neither calls a platform or the AI.

**Q41.1820 The event.** `advertising.test.decided { testId, accountId, platform, outcome }`, once
for each test, in the transaction that sets the try `done`. One line in `WORKFLOW_EVENTS`
(`packages/workflow/src/events.ts`, TADV) with the feature `advertising.workflows` and these four as
inputs, and its case in the lists of TADV's tests. When TADV is not in `main` the event is sent all
the same and TADV adds the line. No notification to the tenant.

**Q41.1821 Killed or twice.** The try is written before anything is asked for; the test's key is the
try's id; totals are set, not added; a change's key is made from the test and the action. After a
kill at any point the next run goes on, with one try for a group, one test for a try and one change
for a wish.

**Q41.1822 Off, without a deployment.** One tenant: the feature key `advertising.tests` (starts off;
it also needs `experiments.core`). All tenants: part 43's own switch for the kind `ads.text`
(`experiments.switch`). `testsOff(db)` reads both keys and `experiment_off('ads.text', <tenant>)`,
which also knows a switch for one tenant, at most 60 seconds old. **No switch of our own is built.**
- Nothing is handed in, started or wished, and the claim cancels a move that waits. At the next run,
  at most 26 hours later, open tests end `stopped`, `feature_off` when a key is off; behind the
  switch they wait and go on.
- The engine asks `facts` right before it applies: `testsOff` refuses there. **`apply` never
  throws**: that would stop the engine's tick for the tenant.
- When a tenant loses `experiments.core`, the engine undoes an apply that is still in `watching`
  (TAB3 Q43.309). `undo` answers `changed_since` then: **off never pauses or starts an ad**, the
  winner goes on under TADS's limits.

The stop switch of advertising (TADS) works as always.

**Q41.1823 Staff.** Router `admin.advertising.tests`; rows and jobs only, the tenant's and the staff
audit row. Setting the mode, confirming the list, deciding a winner that waits and undoing one are
part 43's procedures and are not built again.

| Procedure | Permission | Does |
| --- | --- | --- |
| `tests.list` | `advertising.read` | `{ tenantId, state?, cursor }` → tries with both texts, metric, days, views and hits, outcome, what is wanted and done; and for each running ad group why it is not tested (`too_few` with the number needed) |
| `tests.start` | `advertising.manage` | `{ tenantId, aAdId, bAdId }`: a pair staff made, source `staff`; Q41.1804 and Q41.1805 hold; `too_few` may be passed over with `anyway: true` |
| `tests.stop` | `advertising.manage` | `{ tenantId, tryId, keep: 'a' \| 'b' }`: ends the test `stopped`, `by_staff`; the other ad is paused by Q41.1815 |
| `tests.worked` | `advertising.read` | Q41.1818 |

**Q41.1824 Alarms and keeping.** New codes: `test_move_waits`, `test_group_empty`, `tests_waiting`
(a winner waits for staff longer than 7 days: the list of `ads.text` is not confirmed). Ids and
codes only, each at most once a day for a tenant. Tries `done` are deleted after 25 months, with
TADS's daily slice.

**Q41.1825 Exports.** `advertising/index.ts` gains `earlierFor`, `underTest`, `workedAcross` and the
engine functions of the staff procedures. The folder imports none of `sendWire`, `callWire`,
`applyChange`, `savePlan`, `launchPlan`, `setAccountLimits`, a wire package or `askModel`; a test
reads the imports.

### Proof

**Q41.1826 KAD39: no decision without enough data.** `node tools/kpi/ads-tests.mjs --only KAD39
[--tests <n>] [--seed <n>] [--plant <name>|all] [--gate]`. (a) 10,000 generated tests through the
pure functions, day by day, with rates of 0.2 to 10 %, uneven delivery (the platform prefers one ad
by up to 9 to 1, also changing it by day), late and corrected figures: a winner with under 7 settled
days, under 200 views on either side or under 20 hits: 0. A winner between two equal texts: at most
5 %. A text better by half found in at least 75 % of the tests that Q41.1806 let start with an even
delivery. (b) 200 of them through the real pipeline with database, engine and simulated platform,
looked at on the same days: the same verdicts as in (a). (c) The same series of looks with the rows
in another order: the same outcome. A look that was missed may change the day and the outcome of a
test, never the bounds of (a): a tenth of the looks is left out in a second series. Planted:
`unsettled_days`, `start_without_enough`, `count_from_before`, `clicks_as_tries`, `sum_twice`.

**Q41.1827 KAD40: one change, and never an empty group.** `--only KAD40`: 1,000 runs with `SIGKILL`
at a random point (after the try, between creating and starting, before and after the totals, in
`apply`, between two moves), two workers in a quarter, refusals by the guard, ads rejected or
replaced meanwhile, launches of the planner and of staff in between, an undo while the pause is
proposed, waiting or on its way, a tenant stop and proposals that run out: two open tests in a group
0, a change made twice 0, an outcome neither carried out nor named by an alarm 0, a moment in which
**a change of this track** took the last running ad of a group 0 (gaps made by staff's version or by
the platform's rejection are counted apart: mended within 26 hours where Q41.1815 allows it, else
with an alarm), an ad switched on whose rival or itself a person had paused 0, a loser switched on
by a later launch 0, `set_budget` or any other raising change but `resume` 0. Planted:
`pause_before_resume`, `apply_calls_twice`, `loser_in_plan`, `key_per_run`, `no_claim_check`,
`old_wish_wins`, `mend_after_person`, `mend_not_asked_again`.

**Q41.1828 KAD41 and KAD42: size, pages, off.** `--only KAD41`: 5,000 tenants with 5 accounts and 20
ad groups each, 3 open tests in 1,000 of them: all daily runs end within 3 hours of their figures
with one worker; at most 15 statements for a tenant without an open test; each statement by an index
that starts with `tenant_id`. **The normal pages: nothing.** No procedure of a tenant page, no
block, no bundle and no middleware changes; statement counts of `records.list` and the home page
equal with the track on and off, p95 at most 1.05 ×. `--only KAD42`: the key of one tenant off and
the switch for all, with tests in each state: `apply` or a move after 60 seconds: 0; ads paused or
started because of it: 0.

**Q41.1829 Attack cases, isolation, documents.** `test/advertising/tests/attacks/*.json` before the
code: an ad, group, try or test of tenant B in each procedure, job and payload; ads of two groups or
accounts in `tests.start`; a lesson of Meta asked for Google; a lesson with an archived price; a
platform's figure for a foreign ad; a headline that is an instruction to the AI (it is data in
`earlier`); a plan staff saved between question and answer; a person who pauses the winner at the
platform, before and after a launch, and while a mend waits for approval; a rejected winner approved
again meanwhile; a winner rejected with a loser whose price was archived; 10^15 views; staff with
`read` only. `isolation-inputs/advertising-tadx.ts`, `isolation-jobs/advertising-tadx.ts`, the staff
matrix. Documents: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Why is this ad group not tested"),
`docs/RUNBOOK.md` (a winner waits; a move waits), `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`,
`docs/HUMAN_TODO.md` `41-TADX-1`: **confirm the list of limits of `ads.text` once** (5 minutes, in
part 43's staff procedure `limits.save`); until then every winner waits for staff.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD39 decided too early; a winner between equal texts; a better text found | 0; ≤ 5 %; ≥ 75 %; each planted fault found | `node tools/kpi/ads-tests.mjs --only KAD39 --gate`; `… --plant all --gate` |
| KAD40 killed or run twice: changes twice, outcomes lost, groups without an ad | 0 each in 1,000 runs; each planted fault found | `… --only KAD40 --gate`; `… --plant all --gate` |
| KAD41 5,000 tenants; pages not slowed | within 3 hours with one worker; equal statements; p95 ≤ 1.05 × | `… --only KAD41 --gate` |
| KAD42 switched off, one tenant and all | 0 changes after 60 seconds | `… --only KAD42 --gate` |
| KAD8 plans that break a rule reach the platform (TADA's, run again) | 0 | `node tools/kpi/ads-planner.mjs --only KAD8 --gate` |
| K1, K2 | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |

Each result goes to `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed.

## What changes for people using the app

Nothing: the feature key is off. Then an ad group with enough views shows two texts for some weeks
and keeps the better one; no page changes. `Deploy:` line of the plan: "migrations 4170 and 4171
run; no variable is needed; nothing runs until `advertising.tests` and `experiments.core` are on".

## Frozen clauses changed

Only lists that grow: tenant tables, client-role grants, staff procedures, feature keys, workflow
topics. A file under `test/contract/` or `docs/contracts/` that must change for them gets its line
in `docs/DECISIONS.md`, `pnpm contract:record` and an independent review.

## Out of scope

- **Handing what worked to part 39.** Design 41, 10.5 and the outline's step 7 are overtaken: part
  39's design (section 11, on `claude/final-build-tlfr`) says "Its step 7 (`recordOutcome` for part
  39) falls away", and its `HANDOVER.md` the same. `recordOutcome` is not built, and part 39 has no
  place that takes a text. So there is no hand-over, and nothing of part 39 is built here. If it
  wants one later, `earlierFor` is the function to read.
- **Versions of how texts are written: part 44.** A text test is **not** a version of an automation.
  In part 44 a version is data that fills the open parts of an automation, such as the instruction
  and style of `advertising.text`, tried on past cases and then on growing shares of real work,
  watched and put back by its own rules (`docs/design/part-44.md` sections 3 to 5). Its track TSI6
  says: "TADX tests two texts of one tenant against each other with part 43. That is about one
  advertisement; this track is about how texts are written. Both can run." So the test stays TADX's
  own, and the only tie is the mode it follows (`automation:advertising.text`). A version of the
  instruction may change while a test runs: the two finished texts do not change.
- Testing pictures, landing pages, offers, bids, audiences, budgets; more than two texts at once;
  the platforms' own experiment products; Performance Max and Amazon.
- The engine, its statistics, modes, limits, switches and staff procedures: part 43.
- When a text is tired: TADP. Writing it, replacing a text with an archived fact: TADA.

**Points of `NOTES.md` section 8 for this track, and where they are answered**

| Point | Here |
| --- | --- |
| TADN: `insufficient_data` stays after `maxDays` | the engine ends it `undecided`; Q41.1811 |
| TADF: one text and one picture for each ad | Q41.1805, Q41.1809 |
| Part 44, owner's plan: part 43's engine, not one of its own | Q41.1801, Q41.1803 |
| TADT: figures that do not name our ads | Q41.1804 |
| TADS: only `proposeChanges`; a track adds its own line to the due kinds and alarm codes | Q41.1815, Q41.1802 |
| TADP: pace; creating and pausing an ad is outside it | no budget is changed here |
| TADA: a running ad is replaced when a fact is archived | Q41.1813, Q41.1816 |
| TADV: `advertising.test.decided` | Q41.1820 |
| Part 39 shares the tenant's budget; `paidDays`, `shared` (TADY) | not touched: a test splits views, not money |

## Decisions taken by default

1. **TAB3 is a need.** Part 43's design says so (10.3): the mode, the limits and applying are
   TAB3's. The board's row names TAB2 only.
2. **TADA is a need.** A second text has to stand in the plan (the kernel pauses what the plan does
   not list), and the AI's plan has one writer. Building it here would build TADA's run twice.
3. **A row of our own for a try**, although part 43 says `ads_tests` is not needed: before a test
   exists somebody has to remember what was asked for, and after it what was learned. It repeats no
   figure and no verdict of the engine.
4. **`apply` writes a wish, and a job hands it to `proposeChanges`.** Part 43 says `apply` hands it
   over; its function runs in the engine's transaction, and `proposeChanges` opens its own. And the
   claim asks once more, because days can lie between the two.
5. **Leads for each view before clicks for each view**, and a winner by clicks that loses leads is
   refused. The design names no measure. TADN's spec gives clicks for each view as its example.
6. **No test that cannot decide.** Most small tenants will see none. Showing two texts without ever
   knowing costs them views for nothing.
7. **The loser is paused also without a winner.** Else the group fills with texts nobody chose, and
   there is no room for the next.
8. **After a winner nothing is compared any more.** The engine watches 14 days, but the loser is
   paused, so there are no figures for a return by figures; staff can undo. Letting the loser run on
   for 10 % is not possible: the platform decides who sees what.
9. **30 days of rest** after a test in a group, and 4 AI texts a month: a platform learns anew after
   every new ad.
10. **The platform's delivery is not a fair draw.** It may show one ad to other people or at other
    hours. The verdict says "did better here", and no more. A true draw needs the platforms' own
    experiments.
11. **13 steps instead of 9:** the check of the merged tracks, attack cases before the code, the
    challenger run inside TADA, size and switches, and documents have no step in the design; its
    steps 1 to 4 shrink because the engine is part 43's, and its step 7 falls away.

## Screens for later

`TADXS13` copies these to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADXS10 | Staff: Text tests | Both texts side by side, how far it is, what won, why a group is not tested; start, stop | `admin.advertising.tests.*`, part 43's `decide`, `undo` |
| TADXS10 | Staff: What worked | Leads and customers of each ad, platforms apart | `admin.advertising.tests.worked` |

## Step outline

**Models** (`autobuild/COORDINATION.md` section 13, the owner's plan of 22 December 2026). A build
step in one package with its tests named: `sonnet`, medium. Across packages, on the database, on
concurrency, or one that failed once: `opus`, high. Review of a step by an agent that did not see
the work: "Opus" = `opus`, high. **"Fable"** = `fable`, high, before the merge, in two steps only:
the one that can switch an ad on again and is the automatic return of a version, and the one with
new staff rights. While the account's Fable usage of the week is 70 % or more, Opus does it, a line
goes to `autobuild/FABLE_OWED.md`, and Fable does it after the reset. A Fable reviewer gets the
question of the table, the files named and the attack cases, never "the whole diff".

Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and reports `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8). `T` stands for
`pnpm test packages/server/test/advertising/tests`. No step is longer than about 770 lines.
**Start** says what a step waits for: "free" can be built before anything is merged; "needs" means
all of TAB2, TAB3, TADA, TADP and TADC.

| Step | Title | Kind | Produces | Start | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TADXS01 | Check what was merged | docs | Names and behaviours of "Where the track starts"; whether `platform_leads` holds TADC's customers, per wire; how basis `test` maps to `paused_by`; which day and reading `figuresOf` gives; what `testId` may look like; the engine's import list. Proven by `node tools/verify.mjs --only check` | needs | `sonnet` medium | none | Q41.1807, 1815 (checks) |
| TADXS02 | Attack cases and expected decisions first | test | `attacks/*.json` with reader and list; 40 ad groups with the expected choice and reason, 30 histories of figures with the expected totals and outcome, worked out from this spec. Proven by `T` | free | `opus` high | Opus | Q41.1829 (cases), 1826 (cases) |
| TADXS03 | Table | build | `4170`, lists, factory, grants, the feature key `advertising.tests`. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | free | `opus` high | Opus | Q41.1801 |
| TADXS04 | Choosing, pure | build | `where.ts`, `same-but-text.ts`, `enough.ts`, `choose.ts` against the cases; the metric. The type `PlanAd` as an input shape until TADK is in `main`. Proven by `T` | free | `sonnet` medium | Opus | Q41.1804 to 1808 |
| TADXS05 | Totals, leads worse, lessons, pure | build | `totals.ts` (the sum), `leads-worse.ts`, the choice of lessons with `checkAdText` handed in as an argument; the dependency line of `@erp/ads-signals`. Proven by `T`, `node tools/checks/imports.mjs` | free | `sonnet` medium | Opus | Q41.1811, 1812, 1816 (pure parts) |
| TADXS06 | The kind and the platform's lists | build | `kind.ts`, `4171`, registration. Proven by `T`, `pnpm test packages/db` | needs | `opus` high | Opus | Q41.1802, 1803 |
| TADXS07 | A challenger run | build | `planner/challenge.ts`, its cause and stage; the comparison of the two versions; `earlier` and `underTest` in TADA's calls. Proven by `pnpm test packages/server/test/advertising/planner`, KAD8 | needs | `opus` high | Opus (can a run change anything but one ad and the ads left out?) | Q41.1809, 1816, 1817 |
| TADXS08 | The daily job | build | `job.ts`: starting, figures, ending early; kills as fixed cases. Proven by `T` | needs | `opus` high | Opus | Q41.1810, 1811, 1813, 1819, 1821 |
| TADXS09 | Carrying out and going back | build | `apply.ts`, `moves.ts`, `mend.ts`, `claim-check.ts` and its call in the claim. Proven by `T`, `node tools/kpi/ads-server.mjs --only KAD2 --gate` | needs | `opus` high | **Fable**: can an outcome, an undo or a repeat switch an ad on without the claim and the guard, after a stop, after a person paused it or its rival, or in mode `approve` or `suggest`; can a version act that the engine dropped, refused or returned? Files: `apply.ts`, `moves.ts`, `mend.ts`, `claim-check.ts`, the call in `changes/claim.ts`, `kind.ts` | Q41.1814, 1815 |
| TADXS10 | Switches, staff, what worked, event | build | Q41.1818, Q41.1820, the four staff procedures, alarms, keeping, exports. Proven by `T`, `pnpm test packages/server-admin packages/workflow`, `pnpm kpi:k2 --gate` | needs | `opus` high | **Fable**: can staff with `read` only, or with an ad or try of another tenant, start or stop a test? Files: the contract and handlers of `tests.*`, `4170` | Q41.1818, 1820, 1822 to 1825 |
| TADXS11 | Isolation and hardening | harden | Isolation files, more attack cases, by an agent that did not see the work. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `T` | needs | `opus` high | Opus | Q41.1829 |
| TADXS12 | KAD39 to KAD42, acceptance | accept | `tools/kpi/ads-tests.mjs` with planted faults, in two parts when longer than the limit; `THIRD_PARTY.md` if anything was copied, `pnpm check:licences`, `pnpm accept:run --only verify,check:selftest --strict`, K1, K2, K4, K6 against the start. Proven by the commands | needs | `opus` high | Opus (plants a fault of its own) | Q41.1826 to 1828 |
| TADXS13 | Documents | docs | Documents of Q41.1829, screens, `docs/KPI_LOG.md`. Proven by `node tools/verify.mjs --only check` | needs | `sonnet` medium | none | Q41.1829 |

**Order.** Free: TADXS02, then TADXS03, TADXS04 and TADXS05, two at a time. Then TADXS01, TADXS06,
TADXS07 (may run beside TADXS08), TADXS08, TADXS09, and the rest in turn. At most two agents at a
time (`autobuild/CHAIN_E.md`, difference 8). A finding of a review is repaired before the next step
that builds on it. The free steps pass `pnpm verify` alone: a table without a user, pure functions
and tests.
