# Spec of track TADP: advertising rules over the measured figures

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; released as
designed by the owner's plan of 22 December 2026). Design sections to read:
`docs/design/part-41.md` 4.9, 6 (A7, A10, A21), 14.5 (types `Change`, `ChangeBasis`,
`GuardVerdict`), 14.6. Step ids: `TADPS01` to `TADPS16`. Migrations: `4130` to `4132` (block
`4130` to `4139`). Requirements: `Q41.1301` to `Q41.1331`. Branch: `claude/final-build-tadp`.
Needs: TADN (in `main`) and TADS. The chain rules of this track are `autobuild/CHAIN.md` with the
differences of `autobuild/CHAIN_E.md`; what a step needs from them is quoted under "Rules for the
session".

Once a day, for each advertising account, this track turns the measured figures into a few
proposed changes: pause what wastes money, block useless search words, keep the month's budget on
course, move budget to the better campaign, ask for a fresh text, tell staff about something odd.
It decides by arithmetic, never by a model. It sends nothing: every change goes to the journal of
TADS and through the kernel's guard. It also holds the three rules of pace no rule can change.

**Words**

- **Rule**: one `PolicyRule`: a signal, a level, numbers, a condition, and what to do.
- **Rule set**: all rules together, under one number. A new set is a new number; an old one is
  never changed.
- **Pace**: slow start, "one raise in 48 hours", "at most 20 %". Constants in code.
- **Account day**: one account and one local day; decided once.
- **Finding**: one rule's result on one subject (a campaign, a keyword, ...) whose condition
  holds.
- **Raise**: a `set_budget` whose new amount is above the campaign's present one.
- **Full daily**: the daily budget a whole month of the account's limit allows (Q41.1303).
- **Settled day**: a day whose figures no longer change (`settleHours` of `CAPABILITIES`).

## Where the track starts

State read on 22 December 2026. **[spec]** means: not in `main` yet, taken from that track's spec
or branch.

| What | Where | State |
| --- | --- | --- |
| Signals | `packages/ads-signals/src/index.ts`: `anomaly`, `DEFAULTS`, `fatigue`, `pacing`, `splitBudget`, `waste`, types | in `main`; `packages/server` may not import it yet |
| Kernel | `@erp/ads`: `CAPABILITIES`, `changeKey`, `guardChanges`, `largestDaily`, `largestMovableDaily`, `worstCase`, types | [spec], branch `claude/final-build-tadk`; `largestDaily` and `largestMovableDaily` not built there yet |
| Simulated platform | `createSimPlatform` of `@erp/ads/simulate`; `packages/server/test/advertising/sim/` | [spec] TADK, TADS |
| Server core | `packages/server/src/advertising/`: `proposeChanges`, `setAccountLimits`, `figuresOf`, `mirrorOf`, `readWire`, `adsAlarm`, `adsNow`, the claim | [spec] TADS |
| Condition JSON | `evaluate`, `parseExpr`, type `Expr` of `@erp/records/expr` (`packages/records/src/expr/`) | in `main` |
| Jobs | `defineJob`, `defineSchedule` (`packages/jobs/src/registry.ts`); a run has 20 s; at least once | in `main`; the member `due` [spec] TADS |
| Feature keys | `packages/config/src/features.ts` (`{ key, description }`, starts off); the job runner skips a tenant without the key | in `main` |
| Staff side | `adminProcedure`, `STAFF_PERMISSIONS`, `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`); platform table with a definer function: `platform/3791_module_setting_presets.sql` and its procedures | in `main`; permission `advertising.manage` [spec] TADS |

TADPS01 checks every name with a small script (deleted after use). **A name differs:** the merged
code wins; the step uses the name that does the same thing and writes the difference to
`docs/DECISIONS.md`. **Nothing does it:** the step stops and reports to the chain session. It also
reads `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks": what stands there
wins over this file.

**Its own folders:** `packages/server/src/advertising/policies/`,
`packages/server/test/advertising/policies/`,
`packages/server-admin/src/procedures/advertising/policies.ts`,
`packages/api-contract-admin/src/advertising/policies.ts`, and the file
`packages/server/src/advertising/pace.ts`.

**Beside this track** TADA (the planner), TADM, TADI and TADV may run. Two files are in this spec
and in TADA's: `pace.ts` (Q41.1302, Q41.1303) and `refresh-port.ts` (Q41.1319). Whichever track is
merged second takes the file from `main`, deletes its own copy and runs its own tests against it.

**Existing files the track edits**, each by a line or one call:

| File | Edit | Others there |
| --- | --- | --- |
| `.dependency-cruiser.cjs`, `packages/server/package.json`, `pnpm-lock.yaml` | `T('ads-signals')` for `packages/server` | TADA: none |
| `advertising/changes/claim.ts` | one call of `paceVerdict` after the guard (Q41.1304) | nobody |
| `advertising/changes/journal.ts` | the waiting reason `pace` | nobody |
| `advertising/changes/record.ts`, `advertising/sync/structure.ts` | `first_active_at`, one call of `noteSum` each (Q41.1306) | nobody |
| `advertising/sync/figures.ts` | one line: `decide` is due after a complete daily read | nobody |
| `advertising/plans/` (preview, launch) | the answer also lists what pace holds back or refuses | TADA: `keepBudgets` in the launch; merge by hand |
| `packages/server/test/advertising/` (histories of KAD2, the test of Q41.1198) | Q41.1304 | nobody |
| `advertising/jobs.ts`, `advertising/index.ts` | registration; exports of Q41.1331 | TADA, TADM: added lines |
| `packages/config/src/features.ts` | `advertising.policies` | all: added lines |
| `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/db/test/{tenant-rows.ts,client-role.extras.json}`, `packages/server/test/isolation-inputs/platform-api.ts` | the new tables and functions | many: added lines |
| `packages/api-contract-admin/src/advertising/`, `packages/server-admin/src/procedures/advertising/`, `packages/server-admin/src/audit.ts` | router entry, read-only list | TADA, TADM: added lines |

**Never edited:** `packages/ads*`, `advertising/transport/`, `advertising/funds/`,
`advertising/planner/`, `advertising/limits/`.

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
  ids from `newId()`.

## Requirements

Paths without a folder are below `packages/server/src/advertising/`. Money is whole minor units of
the account's currency. No decision reads the machine's clock: time comes from `adsNow()` of TADS.

### Pace: what no rule can change

**Q41.1301 Constants, not parameters.** (design 4.9, A10; owner's plan) The pace is not in
`PolicyRule.params`, a rule set, a tenant's rule, a setting, a variable or a procedure. The rule
check (Q41.1310) refuses any parameter it does not know. A test reads the names of every
parameter, column, procedure input and variable of this track and finds none for it; a second test
runs the most aggressive legal rule set and none, and the bounds of Q41.1302 are the same.

**Q41.1302 The file.** `pace.ts`, pure, imports only `@erp/ads`. The same text stands in TADA's
spec.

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

**Q41.1303 What the functions answer.** Each line is a case in `test/advertising/pace.test.ts`:
1. `fullDaily`: the smallest answer of `largestMovableDaily({ platform, limitMinor,
   spentThisMonthMinor: 0, startDay, moveBy: 3 })` for the 1st of each of the next 12 months. The
   smallest, because Meta and Microsoft allow more in a short month than the guard lets pass in a
   long one; `moveBy: 3`, because Google starts the month's allowance anew when an end day is
   moved and TADS moves it on the first days of a month.
2. `mostAccount`, for the **sum** of all active campaigns of ours in the account. In the slow
   start: `floor(fullDaily × 500 / 1000)`. Else `floor(sumAgo × 1200 / 1000)`, and when `idle` the
   smaller of the two, or the half when no sum is known. The slow start ends exactly 7 × 24 hours
   after `firstActiveAt`.
3. `mostDaily`: a raise sent less than 48 hours ago: the present budget. Else the smaller of
   `floor(present × 1200 / 1000)` and what the other active ones leave of `mostAccount`; never
   below the present budget. At 47 h 59 min 59 s no, at 48 h yes. A present budget of 0: 0.
4. `mayRun`: the sum of the other active ones and this one is at most `mostAccount`. A campaign
   that already counts as running (paused by `safety`) may always run again with the budget it
   has.
5. `splitLimits`: locked amounts stay; every other account gets its part of the rest by `share`,
   but never less than `floorMinor`; whole units by largest remainder, ties by `id`; the sum is
   never above `totalMinor`. Locked and floors together above the total: `null`, and the caller
   changes nothing. All amounts are in the budget's currency: the caller converts floors rounded
   up and the results back rounded down (rates of `ads_months`).
6. Two campaigns of 850 with a half of 857: with the start, or the pause, of the first in flight,
   the second may not run.
7. The swap: 1,000 ran 48 hours ago; it is paused and a new campaign of 1,714 wants to start: no;
   of 1,200: yes; two days later one of 1,440: yes, of 1,441: no. Ten campaigns of 200 beside a
   running 1,000: only one. 1,000 paused at 0 h, 1,200 started at 47 h 59 min: 1,440 not at 48 h 1
   s, only 48 hours after the 1,200. All paused for 48 hours or 60 days: no more than 1,200 and no
   more than the half.

**Q41.1304 Enforced in the claim, for everybody.** `changes/claim.ts` of TADS calls
`paceVerdict(tx, change)` (`policies/pace-check.ts`) in the claim's transaction, under its locks,
**after** `guardChanges` said `allowed` and before the exposure is written. It can turn `allowed`
into something stricter and never the other way: its return type has no member that allows what
the guard refused, and the call is skipped when the guard did not allow. The input is built from
rows of that transaction; the present budget is the mirror's, not the change's `fromMinor`.

| Change | Judged | Not allowed → |
| --- | --- | --- |
| Basis `safety`; anything that lowers, pauses, creates or ends, but for the line on `set_end_day` | no | |
| Basis `undo` (staff only) | `mostAccount`; not gap and step: it puts back an amount the campaign had | as below |
| `set_budget` up, basis `policy`, `plan`, `test`, `staff`, `runner` | gap, step, `mostAccount` | gap: `waiting`, reason `pace`, `next_at` = the instant it ends. Step above 20 %: `refused`, `guard.pace = 'raise_too_large'`. `mostAccount`: `waiting`, never `refused`: `next_at` as in the next line |
| `set_status active` of a campaign, any basis but `safety` | `mostAccount` | what blocks is a change in flight: `waiting`, `pace`, judged again after 1 minute. Else, the sum after the start would fit 48 hours after the last entry of `pace_sums`, or at the end of the slow start: `waiting` until then. Else `refused`, `guard.pace = 'start_too_large'`, the largest budget that fits in the figures: waiting would never end, because a sum that does not run does not grow |
| `set_end_day` after which a campaign counts as running again (its end day was past) | as a start, any basis but `safety` | as a start |
| Any other `set_end_day`, `set_bid` | no | |
| A raise or a start with basis `policy` | also: the rules are on for the tenant and for all; the number of its rule set **and** the version of the tenant's rule (both in `reason.figures`) are the ones in force; its account day is at most 2 days old, also when staff approve it later | `cancelled`, `rules_off`, `rules_changed`, `stale_decision` |
| A raise that waited for pace, whose campaign was cut or paused by a change made after it | overtaken | `cancelled`, `overtaken` |

**The 20 % and the 48 hours hold twice: for each campaign, and for the sum of the account.** The
design says "per item". Measured on the item alone, a plan could pause a campaign of 1,000 and
start a new one of 1,714 in the same minute, and again and again under new names; the tenant's
monthly limit would then be the only brake. So whatever starts or raises, by whatever basis, new
or old, after each start or raise of ours outside the slow start the sum of the daily budgets of
the account's running campaigns is at most 1.2 times what it was 48 hours before (decision 13). A
swap of equal size, a cut on one campaign for a raise on another, and the return after a safety
pause pass. A lowering change of a rule set no longer in use stays valid.

**A launch passes the pace whole or is not begun.** Otherwise the old campaign would be paused and
the new one never start. When the difference starts or raises anything, `launchPlan` asks the pace
for the whole of it first, as if its pauses were done; a launch that only pauses, lowers or swaps
a text is not asked. When a raise, or the sum of all that will run, does not fit now, it writes
nothing and answers `pace_too_large` with the campaigns, the largest budgets that pass now, and
when more will pass. The claim still judges each change.

When half of the full daily is below the platform's smallest budget, no campaign can start there:
the budget is too small for that platform (design A15). TADA skips it; staff see the figures.

**What this changes in TADS's proofs.** The histories of KAD2 and the test of Q41.1198 start
campaigns near `largestDaily` and raise by more than 20 %. TADPS05 changes the histories' budgets
and gives half of them an account with a `first_active_at` 8 days back and a recorded sum. It
never changes a gate or an invariant; when a gate cannot be met so, the step stops and reports.

**Q41.1305 Two raises at once.** `lastRaiseAt` counts raises in the states `sending`, `unknown`
and `applied` by `sent_at`. The claim holds the tenant's `ads_settings` row, so of 20 workers with
20 raises of one campaign exactly one is sent. A test does it.

**Q41.1306 The first day.** `tenant.ads_accounts.first_active_at` is set once, by the record of
the first applied `set_status active` of a campaign of ours, from its `sent_at`, and never
changed. An account that already ran for its owner starts slowly too: the automation is new there.
`4130` fills it for accounts that ran before this track from the first applied start in
`tenant.ads_changes`.

**What counts as running:** a campaign of ours that is active, or has a start or a pause in
flight, or is paused by `safety` and named by the current plan version; and in each case has an
end day that is not past. So a stop and the return after it are no raise, and a campaign nobody
will start again does not count for ever.

**What ran 48 hours ago** is kept in `tenant.ads_accounts.pace_sums`: `[{ at, minor }]`, the sum
over what counts as running. `noteSum(tx, accountId, at)` writes it whenever it changes: in the
record of a **confirmed** change (a start or a raise at its `sent_at`, a lowering at its
confirmation, never before the last entry) and where the structure read accepts somebody else's
change or sees an end day pass. `sumAgoMinor` is **the last entry above 0 at or before `now` less
48 hours**; none so old: the lowest entry above 0. No entry above 0 at all: `mostAccount` is the
half. `idle` is true when the entry in force at `now` less 48 hours is 0, or there is none so old:
it stays true for 48 hours after the first start that follows a gap, so that a small start does
not open the old level. So no gap, short or long, forgets where the account stood. Entries older
than that one are dropped; above 200, of two neighbours the higher is dropped, the safe side. An
account connected anew: the claim takes both values from the last closed row of the same
`external_id` of the tenant. `ads_budget_days` cannot serve: it holds the highest budget of each
campaign per day, so a day with a swap would count both.

### Tables

**Q41.1307 `tenant/4130_ads_policies.sql`.**
- `tenant.ads_accounts`: new column `first_active_at timestamptz` null, filled as in Q41.1306, and
  `pace_sums jsonb` (default `[]`, ≤ 16 KiB), filled with one entry at that same instant holding
  the sum of what runs now. The check of `tenant.ads_reads.kind` also allows `terms`.
- `tenant.ads_policies` (`tenant_id, key`): `rule jsonb` null, `enabled boolean`, `version int`,
  `set_by uuid`; `rule` null means "the default's rule, only switched on or off". At most 8 KiB.
- `tenant.ads_decisions` (`tenant_id, id`), unique `(tenant_id, account_id, day, policy_key,
  subject_id)`: `policy_version int`, `subject_id text` (≤ 80), `inputs jsonb` (≤ 16 KiB),
  `outcome text`, `change_key text` null. No update: the app roles get `select, insert, delete`
  only. Index `(tenant_id, day)`.
- Both tables: `tenant_fn.protect`, `TENANT_TABLES` with `keep`, a row factory. Design 7 names
  `change_id`; here it is the change's key, known before the change exists, so the row is never
  updated.

**Q41.1308 `platform/4131_ads_rule_sets.sql`.**
- `platform.ads_rule_sets` (`version int`): `rules jsonb` (≤ 64 KiB), `hash text`, `note text`,
  `set_by uuid`. Rows are only added; a trigger refuses update and delete.
- `platform.ads_defaults` (`key text`): `value jsonb`, `version int`, `set_by uuid`. Two keys:
  `policies` = `{ "ruleSet": <number>, "on": true }`, and later `meta_data_rule` (Q41.1311).
- The migration writes rule set 1 (Q41.1311) and the row `policies`. A test compares the row's
  hash with the constant in code.
- `platform_api.ads_rules_in_use()` → `on`, `version`, `rules`, `cleared`;
  `platform_api.ads_rule_set(version)` → `rules`. Definer functions by `docs/HOWTO.md`; they take
  no tenant. Staff write the tables directly, as the setting presets do.

**Q41.1309 `platform/4132_ads_rules_lists.sql`.** Two closed lists of TADS and TADH grow:
`platform.ads_due.kind` by `decide` and `plan`, beside `accounts` and `deposits` (TADM) and
`leads` (TADI), which this file must not drop; the alarm codes by `rule_note`, `rule_last_ad`,
`brief_incomplete`, `plan_invalid`, `plan_waiting`. TADA's `4142` writes the same two full lists,
so the order of the two merges does not matter. The step takes the list as it is in `main` and
adds these; when all are there already, the file is left out. A fresh database runs the files by
number, so a file of a lower number merged later could lose its entry here: a test compares both
lists of a fresh database with the constants in code (`ADS_DUE_KINDS`, `ADS_ALARM_CODES`), and
`docs/HOWTO.md` says that a track adding an entry writes the full list under a number above every
file that has it.

### Rules and rule sets

**Q41.1310 The rule and its check.** `policies/format.ts`. Design 14.6 word for word; `Filter` is
`Expr` of `@erp/records/expr`:

```ts
export interface PolicyRule {
  version: 1;
  signal: 'waste' | 'anomaly' | 'fatigue' | 'pacing' | 'split';
  level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'search_term';
  params: Record<string, number>;
  when: Filter;
  then: { do: 'pause' | 'negative_keyword' | 'set_budget' | 'split_accounts' | 'refresh_text' | 'notify_staff' };
}
export interface RuleSet { version: 1; rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule }> }
export function checkRuleSet(value: unknown, input: { cleared: boolean }): { set: RuleSet | null; problems: RuleProblem[] };
export function checkRule(key: PolicyKey, value: unknown, input: { cleared: boolean }): { rule: PolicyRule | null; problems: RuleProblem[] };
export interface RuleProblem { code: 'shape' | 'key' | 'param_unknown' | 'param_range' | 'when' | 'pair' | 'always_on' | 'not_cleared'; path: string }
```

`when` reads the finding through `{ "var": "vars.<name>" }`, at most 20 nodes; a name the signal
does not give is `when`, and so is a condition that throws when it is evaluated once with a sample
value of the right type for each name (`evaluate` allows only `eq` and `ne` on true and false).
`PolicyKey` is the closed list of Q41.1311. Only the pairs of signal, level and action of that
table are allowed (`pair`). `stop_waste` cannot be switched off in a rule set (`always_on`; for
one tenant it can). A rule that raises money knows no amount: amounts come from the signals and
Q41.1316 only. The check never throws. Parameters missing in `params` are filled from `DEFAULTS`
of `@erp/ads-signals` and the table's own ones before a signal is called, because the signals
throw on an incomplete or unknown set; own parameters are taken out first.

| Signal | Parameters: smallest to largest value a rule set may hold |
| --- | --- |
| `waste` | `alpha` 0.001 to 0.2; `tolerance` 1 to 5; `minSpendMinor` 1,000 to 100,000; own: `windowDays` 14 to 90, `minAgeDays` 7 to 90, `targetUsdCents` 500 to 100,000, `maxPerDay` 1 to 5 |
| `pacing` | `under` 0.5 to 1; `over` 1 to 1.5; own: `minDay` 3 to 10 |
| `split` | `maxShift` 0 to 0.2; `customerWeight` 0 to 20; `weight` 1 to 1,000; `floor` 0.01 to 0.5; own: `minAgeDays` 7 to 90 |
| `fatigue` | `recent` 3 to 14; `before` 14 to 60; `drop` 0.1 to 0.9; `minImpressions` 500 to 1,000,000; `z` 1.64 to 10; own: `maxPerDay` 1 to 3 |
| `anomaly` | `window` 14 to 90; `minPoints` 7 to `window`; `threshold` 2 to 20 |

`minSpendMinor` and `targetUsdCents` are US cents and converted to the account's currency (rates
of `ads_months`, rounded up): 2,000 yen would be a different rule from 20 dollars.

**Q41.1311 Rule set 1.** (Q41.11) `policies/defaults.ts`, frozen:

| Key | Signal, level | Own values (else `DEFAULTS`) | `when`, in words | Does | On |
| --- | --- | --- | --- | --- | --- |
| `stop_waste` | waste, ad_group | window 28, age 7, target 10,000, 3 a day | `wasteful` is true | `pause` | yes |
| `stop_wasteful_keywords` | waste, keyword | the same, 5 a day | `wasteful` is true | `pause` | yes |
| `block_wasteful_terms` | waste, search_term | the same, 5 a day | `wasteful` and `leads` = 0 | `negative_keyword` | yes |
| `keep_course` | pacing, account | from day 3 | `state` is not `on_course` | `set_budget` | yes |
| `move_budget` | split, campaign | age 7 | `campaigns` ≥ 2 | `set_budget` | yes |
| `move_between_platforms` | split, account | age 7 | `accounts` ≥ 2 | `split_accounts` | **no** |
| `refresh_tired_ad` | fatigue, ad | 1 a day | `tired` is true | `refresh_text` | yes |
| `notify_anomaly` | anomaly, account | – | `state` is `high` or `low` | `notify_staff` | yes |

`move_between_platforms` can be switched on in no set and for no tenant (`not_cleared`) until the
row `meta_data_rule` of `ads_defaults` holds the date and the note of the written confirmation
(`docs/HUMAN_TODO.md` 41-6; design A21). Staff with `advertising.manage` write it with
`policies.clearPlatformRule`.

**Q41.1312 Numbered versions.** (owner's plan; part 44, `docs/design/part-44.md` 8.2)
`policies/rules.ts`:

```ts
export interface RulesInForce {
  on: boolean;
  version: number;
  rules: Record<PolicyKey, { enabled: boolean; rule: PolicyRule; tenantVersion: number | null }>;
}
/** The one function that gives the rules of a tenant for a platform. */
export function rulesFor(db: TenantDb, input: { platform: AdsPlatform; version?: number }): Promise<RulesInForce>;
/** The one function that stores a set. Returns its number; the same content returns the number it has. */
export function storeRuleSet(tx: PlatformWriteTx, input: { set: RuleSet; note: string; by: string }): Promise<number>;
/** Puts a stored number in use; also an older one. */
export function useRuleSet(tx: PlatformWriteTx, input: { version: number; by: string }): Promise<void>;
```

(`PlatformWriteTx` stands for the type the staff side's own writes use.) Two sets stored at once
get two numbers. A tenant's rule wins over the set. A stored set that no longer passes
`checkRuleSet` (the code became stricter) is not used: nothing is decided, alarm log line
`rule_set_invalid`. Nothing of part 44 is built here.

**Q41.1313 One version a day.** The rule set of a tenant's day is the one its first account day of
that date was decided with; a set put in use at noon works for that tenant from the next local
day.

### From figures to decisions

**Q41.1314 Series.** `policies/series.ts` builds `Series` and `Totals` from `figuresOf` and
`mirrorOf` of TADS. Rules:
1. Only days up to the last settled day of the platform; only this account (design A21: a
   platform's figures steer that platform only). Leads are the platform's own (`platform_leads`,
   fractions allowed); customers and value are 0 inside one platform.
2. A day without a row between two read days is a day of zeros; a day not read is left out.
3. Nothing is decided (outcome `figures_missing`) when `figures_through` is more than 2 days
   behind yesterday in the account's zone, or the last read was not complete.
4. Subjects: only `ours`, active, not touched by an open change, whose campaign and own object are
   at least `minAgeDays` old (A10: never under 7 days).
5. TikTok's wire cannot see some spending below account level (NOTES section 8, TADT): `pacing`
   takes the month's spending from the account level; the rest from the item's own rows.

**Q41.1315 Signals and conditions.** `policies/decide.ts`, pure: `decideDay(input: DayInput):
DayDecision[]`. Per rule in the fixed order of the table of Q41.1311 it calls the signal, puts the
result and the fields below into `Scope.vars`, and asks `evaluate(when, null, scope)`. A
`TypeError` of a signal is outcome `bad_input` for that subject and a log line; the others go on.
Fields: `waste`: `wasteful`, `probability`, `expected`, `spendMinor`, `leads`, `clicks`,
`ageDays`; `pacing`: `state`, `ratio`, `dayOfMonth`; `split`: `campaigns` or `accounts`;
`fatigue`: `tired`, `recentRate`, `beforeRate`, `ageDays`; `anomaly`: `state`, `score`, `median`,
`metric`, `value`. An `ExprError` is treated as a `TypeError`: one bad condition never stops a
job.

- **Pacing is asked for the last settled day**: `dayOfMonth` is that day and `spentMinor` the
  month up to and with it. That day still in the month before, or below `minDay`: no finding.


- **Waste needs a target.** `targetCostMinor` is the first of: the plan's `bid.targetMinor` of
  that campaign with `target_cost`; the account's cost per lead over the last 90 settled days when
  it has at least 10 leads; `targetUsdCents` converted.
- **Waste needs a count.** With no lead in the account in the window and neither a lead form nor a
  conversion of ours in the mirror, nothing is measured, so nothing is judged: outcome
  `results_not_measured`, alarm `rule_note` once a week. The same for campaigns of a plan with
  goal `visits`.
- **Anomaly** runs for `spend`, `clicks`, `leads` and `costPerClick` on the last settled day. With
  a median absolute deviation of 0 one lead after 14 days of none reads `high` (NOTES, TADN): for
  `leads` a finding needs a difference of at least 3 from the median.
- A month limit of 0 gives `on_course` or `over`, never `under`: no raise.

**Q41.1316 Budgets: one step per account and day.** `policies/budget.ts`, pure. `keep_course` and
`move_budget` change the same campaigns, so they are computed together and give at most one
`set_budget` per campaign and day.
1. `T`, the day's total for all active campaigns: the present sum when the state is `on_course` or
   `keep_course` is off. `under`: the higher of the present sum and `dailyToFinishMinor`; `over`:
   the lower of the two. Never above `fullDaily`, on every account day, also without a finding of
   `keep_course`: a lower limit is followed the next day. Our campaigns' part of it is never above
   the higher of `mostAccount` and what they have now: the pace holds raises back and cuts
   nothing. A start that waits for `pace`, or of a campaign this step paused, takes its room
   before any raise **only when it fits now or will fit 48 hours after the last entry**; else the
   raises go first, and the start follows once the sum has grown enough. So an account never
   stands still for a start that cannot come.
2. Budgets of a person's campaigns, of campaigns younger than `minAgeDays` and of those with an
   open change are locked. Their sum is taken off `T` **before** any call, because `splitBudget`
   throws when locked items alone pass the total. Nothing left: all of ours go to the platform's
   smallest budget (as of step 5), and alarm `rule_note`. A raise that waits for pace locks
   nothing.
3. The others are scaled to the rest in proportion, each between the platform's smallest budget
   (`minDailyUsdCents`, converted, rounded up; never above `mostDaily`: a new rate can lift the
   smallest above a present budget, and `splitBudget` throws on an empty range) and `mostDaily`;
   whole units by largest remainder, ties by id. Cuts are not bounded by pace.
4. On Mondays of the account's zone, when `move_budget` has a finding and the state is not `over`:
   `splitBudget` over the result of 3 with `maxMinor` = `mostDaily`. On the other days step 3
   stands.
5. `T` too small for all smallest budgets: the weakest (fewest leads per spending, then id) are
   paused until the rest fits, but never the last campaign of the account: that one gets the
   smallest budget and alarm `rule_note`. The guard and the watchdog hold the limit all the same.
   **What this step paused it starts again**, the strongest first, with the budget it had but at
   most `mostDaily`, on the first day `T` has room for it: `set_status active`, basis
   `keep_course`; nobody else would. It starts only campaigns whose last change is its own pause
   (the journal says so).
6. A change of less than 5 % is not made, except a cut in state `over`. Then the raises are
   lowered, the largest first, until the sum of what will run is at most `T` again. At most 20
   changes (Q41.1322): on days with cuts and raises, raises are taken only as far as the cuts
   taken pay for them; the rest follows the next day.
7. The basis is `keep_course`, on a day of step 4 `move_budget`. `reason.figures` holds the state,
   the ratio, the total, before and after.

**Q41.1317 Pauses.** `policies/pause.ts`, pure. Most certain first (`probability`, then id), at
most `maxPerDay`. **The last running ad stays:** after the pause the campaign must still have an
active ad group with an active ad that is not rejected and, in search, an active keyword in that
group; it is checked again after each pause of the same day. Else outcome `last_ad`, no change,
alarm `rule_last_ad`. Action `set_status paused` on our object id.

**Q41.1318 Useless search words.** `policies/terms.ts`. Only where the wire has `readSearchTerms`
and `addNegativeKeywords` (Google today). On Mondays, before the decision, the job reads the words
of the last 28 settled days with `readWire`: all pages, at most 10,000 rows, one page per slice,
the cursor kept in `tenant.ads_reads` with kind `terms`. A list that did not reach its end blocks
nothing (outcome `list_incomplete`): the lead of a word may stand in the part not read. A term is
blocked only when all rows of it in that campaign together are wasteful without a lead, it is no
keyword of that campaign, and it holds none of the tenant's own names and brands (`facts.brands`
of the plan version). At most 80 characters and 10 words. Terms can hold what people typed about
themselves: only the blocked ones are stored; the subject is the first 32 characters of the
SHA-256 of campaign and term. Action `add_negative_keywords`. More than 200 blocked in a campaign:
outcome `full`.

**Q41.1319 A fresh text.** `refresh-port.ts`; the same text stands in TADA's spec:

```ts
export interface AdRefresh { planId: string; campaignKey: string; adGroupKey: string; adKey: string; day: string }
export type RefreshAd = (db: TenantDb, actor: Actor, input: AdRefresh) => Promise<'asked' | 'open_already'>;
export function registerAdRefresher(fn: RefreshAd): void;
export function adRefresher(): RefreshAd | null;
```

The rule calls it after its decision is stored. No function registered (TADA not in `main`):
outcome `no_writer`, no alarm. Repeats are harmless: the receiver knows the pair of ad and day.
The rule never pauses the tired ad: TADA's next launch does, once the new one is approved (design
A7).

**Q41.1320 Between platforms.** `policies/split-accounts.ts`. Off (Q41.1311). When on: once a
month for the whole tenant, with the first account day after the 1st of the tenant's first open
account by id. The subject is the month (`2027-01`), so the unique key holds it once; the decision
row and `setAccountLimits` are **one transaction**, so a kill leaves both or none. It uses **only
our own data** (A21): what we allotted to each account in the last 28 days, and leads and
customers of the CRM by recorded origin, from `registerOutcomeFigures` of TADS. `splitBudget` gets
`spendMinor` = the allotted money and `clicks` = the same in whole units of the currency. No
provider, or fewer than 10 leads together: outcome `too_little_data`. The result becomes shares
for `splitLimits` with `floorMinor` = what the account has spent this month plus two days of what
it can still spend at its present budgets (`dayPerMille`), so that a lower limit does not put it
over at once and the bound `fullDaily` of Q41.1316 cuts it the next account day (a floor at the
full worst case would leave almost nothing to move); limits set by staff are locked. Then
`setAccountLimits(tx, …)` with `set_by` `planner`, which refuses more than the budget whoever
calls it. In the modes `approve` and `suggest` nothing is set: outcome `proposed_limits` with the
numbers, alarm `rule_note`.

**Q41.1321 Telling staff.** `notify_staff`: the decision row with the figures, and
`adsAlarm('rule_note', …)`; TADM's task list and TADO read the alarms. At most one alarm per
account and day: only the run that wrote the `_day` row gives it, and a kill just then loses it
(the row stays and staff can read it). Nothing goes to the tenant.

**Q41.1322 A bound per day.** At most 20 changes per account and day (a constant). Order: pauses
and cuts, then raises and starts (Q41.1316, 6), then negative keywords. What does not fit is
decided again the next day.

**Q41.1323 Modes.** (Q41.11) The modes `automatic`, `approve` and `suggest` are TADS's; this track
does not read them for changes: the journal makes a proposal where they ask for one.

### The daily job

**Q41.1324 `advertising.decide`.** Queue `automation`, feature `advertising.policies`, started by
a schedule with `due` for the kind `decide`. TADS's daily figures read calls
`ads_due_put(tenant_id, 'decide', now)` when it is complete for the tenant and the tenant has the
key; the schedule's `due` function sets a tenant without the key 26 hours ahead instead of naming
it; the job sets the next `due_at` 26 hours ahead, so that a lost hint heals itself. One job per
tenant, one account after another, at most 4 seconds before `again`.

Per account day, in this order:
1. The row `(account, day, '_day', account)` exists: go to 4.
2. Read and call `decideDay`. Nothing is written. `figures_missing`: no `_day` row; the job is due
   again in one hour, for that day only.
3. One `commitChange`: first the `_day` row, then one row per finding that led to something, with
   the finished `Change` in `inputs`. The `_day` row already there: another run won; take its
   rows.
4. Read the stored rows of the day with outcome `change` whose key is not in the journal and hand
   them to `proposeChanges`. Then the refresher.

`key` is `changeKey(accountId, { kind: 'policy', policyKey, policyVersion, day }, action)`.
Outcomes: `day`, `change`, `last_ad`, `figures_missing`, `results_not_measured`,
`too_little_data`, `bad_input`, `full`, `list_incomplete`, `no_writer`, `asked`, `noted`,
`limits_set`, `proposed_limits`. A finding that leads to nothing is only counted in the `_day`
row.

**Q41.1325 Killed or twice.** After a kill at any point and any number of repeats, each account
day has one `_day` row and each change is in the journal once: the decision is stored before
anything is handed over and is never computed a second time for the same day. Tested with
`SIGKILL` before 2, between 3 and 4, in the middle of 4, and with two workers.

**Q41.1326 The same decision.** (KAD6) The order of rows, the machine and the time of the run
change nothing: `decideDay` sorts its input and has no clock and no randomness. Equal inputs give
equal bytes of `canonicalJson`.

**Q41.1327 Keeping.** The same job, one slice of 1,000 rows: `_day` rows and rows without a change
after 90 days, the others after 25 months.

### Staff, switches

**Q41.1328 Staff procedures.** Router `admin.advertising.policies`, thin calls of functions of
`@erp/server`; the staff audit row always, the tenant's audit row for a tenant's rule. Reads are
in `READ_ONLY_PROCEDURES`.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `get` | `advertising.read` | `{ tenantId? }` → set in use, `on`, all numbers with note, person and time, the tenant's rules |
| `setDefault` | `advertising.manage` | `{ rules, note, expectedVersion }` → `{ version }`: checks, stores, puts in use; `CONFLICT` `stale_version` |
| `use` | manage | `{ version, expectedVersion }` → `{ version }`: an older number again |
| `setTenant` | manage | `{ tenantId, key, enabled, rule \| null, expectedVersion }` → `{ version }`; `remove: true` takes it away |
| `switch` | manage | `{ on }`: all tenants |
| `clearPlatformRule` | manage | `{ confirmedOn, note }` |
| `preview` | read | `{ tenantId, days ≤ 28, rules? }` → per day what the rules would have done; writes nothing, reads at most 5 seconds, else `too_large` |
| `decisions` | read | `{ tenantId, accountId?, cursor }` → rows, newest first, 50 a page |

`platforms.setOrder`, which design 8.2 lists here, is TADA's: only the planner reads the order.

**Q41.1329 Off, without a deployment.** For one tenant: the feature key `advertising.policies` off
(`overrides.setFeature`); the runner skips its jobs. For all: `policies.switch { on: false }`, one
row, read at the start of each job and in each claim. Either way: at most one minute later nothing
is decided, raises of rules that wait are cancelled at their claim (`rules_off`), and pauses and
cuts already proposed are carried out. The pace of Q41.1304 is no part of the switch and stays.

**Q41.1330 5,000 tenants; nothing for normal pages.** The due schedule names at most 200 tenants a
minute; nothing walks all tenants. Per account day at most 12 queries, each by an index that
starts with `tenant_id`, at most 60,000 figure rows read (level keyword, 28 days), the rest in
pages. No procedure of a tenant page, no block, no bundle and no middleware changes; no lock is
taken that a page takes.

**Q41.1331 Exports.** `advertising/index.ts` gains `rulesFor`, `storeRuleSet`, `useRuleSet`,
`checkRuleSet`, `previewRules`, `PACE`, `registerAdRefresher`. Not exported: `paceVerdict`,
`decideDay`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD6 same figures and rules, different decisions | 0 of 10,000 generated account days, each decided 3 times with its rows in another order, and 200 of them through the database | `node tools/kpi/ads-policies.mjs --only KAD6 --gate` |
| KAD6a rules against the money: 10,000 generated histories of 60 days with random and hostile legal rule sets, plans of staff that raise by any amount and swap campaigns for new keys again and again, let end days pass and move them later, undos, the kernel's guard and the simulated platform. Counted: a raise above 20 %; two raises of a campaign in 48 hours; a start or raise of ours after which the account's running sum is more than 1.2 times `sumAgoMinor`, or in the slow start more than the half; a start or raise that waits longer than 9 days; more than half in the first 7 days; a campaign without its last ad; an object that is not ours or younger than 7 days; more than 20 changes a day; a month above the account limit, the budget or the funds | 0; raises allowed in at least 50 % and held back by pace, in the claim or the launch, in at least 30 % of the histories; each planted fault found (`skip_pace`, `start_in_flight_forgotten`, `swap_not_counted`, `end_day_not_judged`, `gap_by_day`, `step_from_change`, `half_of_plan`, `last_ad_once`) | `… --only KAD6a --gate`; `… --only KAD6a --plant all --gate` |
| KAD6b killed half-way or run twice | 0 decisions or changes doubled, lost or different in 500 killed runs | `… --only KAD6b --gate` |
| KAD6c 5,000 tenants with 3 accounts of 3 campaigns; 500 of them also with 30 keywords, one account with 40 campaigns and 2,000 keywords | all decided within 60 minutes of being due with one worker process; p95 per account day ≤ 1.5 s, the large account ≤ 4 s; the largest number of tenants the cron drain alone decides in a day is recorded | `… --only KAD6c --gate` |
| KAD6d normal pages while they are decided, against none | p95 of `records.list` and the home page at most 1.05 × | `… --only KAD6d --gate` |
| KAD6e switched off, one tenant and all | nothing decided and no raise of a rule sent later than 60 s after | `… --only KAD6e --gate` |
| KAD1, KAD2 still hold with the changed claim | 0 | `node tools/kpi/ads-kernel.mjs --gate`; `node tools/kpi/ads-server.mjs --only KAD2 --gate` |
| K1, K2, K4, K6 | pass, not worse than at the start | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4`, `kpi:k6` |

Results go to `autobuild/kpi.json` and `docs/KPI_LOG.md` with the seed. `--only` follows
`tools/kpi/limits.mjs`. In `pnpm test` smaller numbers of the same histories run (200).

## What changes for people using the app

Nothing. The feature key is off and no page changes. "Deploy: migrations 4130 to 4132 run; no
variable is needed; nothing new runs until `advertising.policies` is on. From this merge on, plans
of staff keep the slow start and the 20 % too."

## Frozen clauses changed

Only lists that grow: tenant tables, client-role grants (`client-role.extras.json`), procedures.
If a file under `packages/*/test/contract/` or `docs/contracts/` must change, the clause and the
reason go to `docs/DECISIONS.md` and the change is reviewed independently.

## Out of scope

- Choosing platforms, making plans, writing texts, the order of platforms: TADA. Text tests: TADX.
- Trying rule sets on tenants, comparing them, applying one by itself, returning: part 44, TSI6.
- Managed accounts and the list of held trades: TADM, in a table of its own; `ads_defaults` is not
  waited for.
- The guard, the watchdog, end days, breaker, exposure: TADK, TADS; used, not changed.
- Leads and customers from the CRM: TADI, TADC through TADS's port. Alarms of all tenants on one
  page: TADO.
- Bids: no rule changes a bid in this version.

**Points of `NOTES.md` section 8 for this track, and where they are answered**

| Point | Here |
| --- | --- |
| TADN: rounding to 6 decimals on both sides | done in the package; `when` compares the rounded values |
| TADN: locked items above the total throw | Q41.1316, 2 |
| TADN: a month limit of 0 | Q41.1315 |
| TADN: one lead after none reads `high` | Q41.1315 |
| TADN: complete `p`, unknown members throw | Q41.1310 |
| TADN: dependency line, `tools/kpi/ads-policies.mjs` | edited files; KPIs |
| TADS: only `proposeChanges`, at most 200; only `setAccountLimits` | Q41.1324, Q41.1320 |
| TADS: slow start and 48 hours are TADP's | Q41.1301 to Q41.1306 |
| TADS: refused cuts are handled by the runner | Q41.1316: the rule proposes, the runner takes `largestBudget` or pauses |
| TADK: `since` only through `itemAfter` | not touched: this track writes no mirror row |
| TADK: plan Google below `largestDaily`, end days moved rarely | Q41.1303, 1 |
| TADK: `total_cap` while accounts stand in two months | the raise waits in TADS; after 2 days it is cancelled as stale (Q41.1304) and decided anew |
| TADK: a month without an end day counts 31 days | in the guard; nothing to do |
| TADT: Promote and Branded Mission, GMV Max not seen below or at all | Q41.1314, 5; what no level shows is the hard balance limit's and TADO's matter |
| TADH: 613/1487632 is a limit of one object | the edit rule of TADS; one `set_budget` a day per campaign stays below it |
| Part 44: constants, numbered versions | Q41.1301, Q41.1312 |

## Decisions taken by default

1. **Pace is enforced in the claim, not only where rules propose.** NOTES gives it to TADP; a plan
   version of staff or of TADA would otherwise pass it. It stands after the guard and can only
   refuse.
2. **"Half of the plan's budgets" is half of what the account's limit allows for a full month.** A
   plan could name any number; the limit cannot be talked up.
3. **`undo` is free of the gap and the step, not of the account's sum.** Within 48 hours the undo
   of a cut or a pause fits, because the old sum is what counts, unless something else was raised
   in its place meanwhile. Later a large one can wait or be refused, with the largest budget that
   fits; it is a raise like any other by then.
4. **A staff raise is not free of it.** The design knows no exception.
5. **An eighth rule, `stop_wasteful_keywords`.** One rule has one level; ad groups and keywords
   both waste money.
6. **`ads_rule_sets` beside `ads_defaults`.** Design 7 has one row with a number; numbered
   versions that can be used again need the old content.
7. **The condition reads `vars`, not a record.** `evaluate` works without a record type.
8. **Decisions hold the change's key instead of its id**, so that the table needs no update.
9. **Settled days only.** An answer one to three days late is right; the money of today is the
   watchdog's.
10. **No waste without a counted result.** Else a tenant without conversion tracking loses all its
    campaigns.
11. **`ads_policies.key` has no platform.** The design's table has none; `rulesFor` takes the
    platform so that part 44 can give another answer per platform later.
12. **No `_day` row for missing figures**, so that a late read still gets its decision.
13. **The 20 % in 48 hours also holds for the account's sum**, the stricter reading of "per item".
    Without it only the guard and the monthly limit would stop a plan that swaps campaigns. The
    price: a larger campaign that replaces a small one is reached in steps of two days, and a late
    undo can be refused. The bound is per account: a tenant that opens a second platform starts
    there at half, as the design wants; that happens once per account, also for accounts it
    connects itself; the budget holds them together.
14. **16 steps instead of 11.** The design has no step for checking what was merged, cases before
    code, the pace in the claim, the size at 5,000 tenants and the review of the whole.

## Screens for later

Not built (builder rule 16). TADPS16 copies the line to `autobuild/UI_DEFERRED.md`.

| Step | Screen | Must do | Procedures |
| --- | --- | --- | --- |
| TADPS12 | Staff: Rules | The set in use and all numbers; each rule in words with its values and ranges; what it would have done; one tenant's own rules; on and off; the decisions of an account with figures | `admin.advertising.policies.*` |

## Step outline

`T` = `pnpm test packages/server/test/advertising`. Every step passes its command and the gate
above. A step is at most about 770 lines of code and tests. "Fable" in Review = required on Fable,
high.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADPS01 | Check what was merged | docs | Names and shared files checked, `docs/DECISIONS.md`; package or code used per need. `node tools/verify.mjs --only check` | Sonnet, medium | Opus, high | Where the track starts |
| TADPS02 | Cases first | test | `test/advertising/policies/cases/*.json`: 60 account days worked out by hand (each rule fires, does not, at its limit), 25 cases of pace, 30 bad rule sets, attack cases (another tenant's account, a rule that names an amount, a term with control characters). `T` | Opus, high | Opus, high | Q41.1302, Q41.1303, Q41.1310, Q41.1315 to Q41.1318 |
| TADPS03 | Tables | build | `4130` to `4132`, manifest, rows, functions. `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | Opus, high | **Fable** (isolation, definer functions) | Q41.1307 to Q41.1309 |
| TADPS04 | Pace | build | `pace.ts`, `pace.test.ts`. `T` | Sonnet, medium | Opus, high; in TADPS05's Fable review too | Q41.1301 to Q41.1303 |
| TADPS05 | Pace in the claim | build | `policies/pace-check.ts`, the edits in `changes/` and `plans/`, KAD2's histories and the test of Q41.1198 adapted; 20 workers at once. `T`, `node tools/kpi/ads-server.mjs --only KAD2 --gate` | Opus, high | **Fable** (limits money) | Q41.1304 to Q41.1306 |
| TADPS06 | Format, rule set 1, versions | build | `policies/{format,defaults,rules}.ts`. `T` | Opus, high | Opus, high | Q41.1310 to Q41.1313 |
| TADPS07 | Series and signals | build | `policies/{series,decide}.ts`, the dependency line. `T` | Sonnet, medium | Opus, high | Q41.1314, Q41.1315, Q41.1326 |
| TADPS08 | Pauses, notes, the day's bound | build | `policies/pause.ts`, parts of `decide.ts`. `T` | Sonnet, medium | Opus, high | Q41.1317, Q41.1321, Q41.1322 |
| TADPS09 | Budgets | build | `policies/budget.ts`. `T` | Opus, high | **Fable** (moves money) | Q41.1316 |
| TADPS10 | The daily job | build | `policies/job.ts`, `due`, keeping, feature key; the kill points. `T`, `pnpm test packages/jobs` | Opus, high | Opus, high | Q41.1313, Q41.1323 to Q41.1325, Q41.1327 |
| TADPS11 | Search words, fresh text, between platforms | build | `policies/{terms,split-accounts}.ts`, `refresh-port.ts`. `T` | Opus, high | **Fable** for `split-accounts.ts` (moves limits); Opus, high for the rest | Q41.1318 to Q41.1320 |
| TADPS12 | Staff procedures and switches | build | Contract, handlers, matrix rows first, `preview`. `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | Opus, high | **Fable** (permissions) | Q41.1328, Q41.1329, Q41.1331 |
| TADPS13 | The measures | test | `tools/kpi/ads-policies.mjs` with its test, histories, planted faults, size. The commands of the KPI table | Opus, high | Opus, high; the reviewer plants a fault of their own | Q41.1326, Q41.1330, all KAD6 |
| TADPS14 | Isolation and attack | harden | `isolation-inputs/advertising-tadp.ts`, `isolation-jobs/advertising-tadp.ts`; an agent that did not see the work looks for a rule set, a figure or an order that passes the pace or the guard. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | Opus, high | Opus, high | Q41.1301, Q41.1304, Q41.1330 |
| TADPS15 | Review of the whole | review | Every path from a rule to a changed budget or limit followed in the code; findings fixed at the cause. `T`, KAD6a, KAD2 again | Opus, high | **Fable** (money, isolation, permissions, the whole diff) | all |
| TADPS16 | Acceptance and documents | accept | `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; all KPIs; `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a rule", "Go back to an older rule set"), `docs/RUNBOOK.md` ("Switch the rules off"), `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md` 41-TADP-1 (what to do when 41-6 is answered), `autobuild/UI_DEFERRED.md` | Sonnet, medium | Opus, high | all |

**Order.** TADPS01, TADPS02, TADPS03 in turn. TADPS04 needs TADPS02; TADPS05 needs TADPS03 and
TADPS04. TADPS06 needs TADPS03. TADPS07 needs TADPS06; TADPS08 needs TADPS07; TADPS09 needs
TADPS04 and TADPS07. TADPS10 needs TADPS05, TADPS08, TADPS09. TADPS11 and TADPS12 need TADPS10;
TADPS13 needs both. TADPS14 to TADPS16 come last, in this order. TADPS04 may run beside TADPS03,
TADPS05 beside TADPS06, TADPS08 beside TADPS09.
