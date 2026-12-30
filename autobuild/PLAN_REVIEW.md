# Plan review, track TADS

Written by the planning agent on 22 December 2026. Three critics read the first plan (60 steps): A architecture, B step design, C
model and cost. Their findings, the chain session's points and what five later specs expect of this track are taken in below. The plan
has 68 steps now: 17 free, 51 after TADK and TADH are in `main`. `node autobuild/ab.mjs validate`: no errors, no warnings. The
second and last round stands at the end; where it changes a line of the first, the second round is right.

## Decided before the critics

- `models` is haiku, sonnet, opus, without fable: the retry ladder raises an opus step to the next tier at the third attempt and would
  start fable against `autobuild/CHAIN.md`, "Fable reviews wait for the owner". TADL's plan does the same.
- Gates follow `autobuild/CHAIN_C.md` difference 8; a full `pnpm verify` is the builder's (`save`, `verified`), in TADSS32 too.
- The documents (TADSS33) stand before the acceptance (TADSS32), so that acceptance reads what is delivered and the plan ends with it.

## A. Architecture

- A1 applied. TADSS03b: `attempt` without an upper bound, new column `unapplied`; TADSS15a: the limit of 5 counts read-backs only, `failed → ready` and `refused → ready` for a safety change; tests with 50 attempts and 12 `again`; TADSS19c: 60 failures.
- A2 applied in another way, and corrected by D1. TADSS05a: `ads_due_put` wakes and sets `woken`, a claim clears it, `ads_due_done` writes a later time only while it is clear. The review compared the claimed time, but a scheduled job is not told it (`QueueJobData` has no place). Same effect; TADSS23 uses it.
- A3 applied in another way. TADSS05c: a claim id (`newId()`) instead of comparing account id and `claimed_at`, because a `timestamptz` loses its microseconds in JavaScript. TADSS11a: a route is released only with its own claim id and only when it was new; `tidyRoutes` compares platform and external id and repairs a wrong account id; tests in both commit orders.
- A4 applied. TADSS22a: `mustStartBy` and `judgedFrom`, all of `levelsNeeded` complete; TADSS22b: spans start from the previous `figures_read_at`; test with 5 dead days and a guard verdict.
- A5 applied. TADSS22a: conditional upsert, the two columns never move back, the interleaving is a test.
- A6 applied. TADSS15a refuses to end a `partial` row unsettled; TADSS15c: `effect.ts` with `applyEffect` and `settlePartial`; TADSS16 records through it; tests with 1 of 3 and 2 of 3 ad groups.
- A7 applied. TADSS15a: `sending → waiting`, `unknown → waiting` for `account` and `edit_rate`, a DECISIONS line; used in TADSS10b and 16.
- A8 applied. TADSS12a: `peakOf` and the rule for a new month; TADSS24a reads only that; the case 500, 300 spent, 100 is a test in both.
- A9 applied. `ads_plans.running_version` (TADSS03b), `ads_objects.plan_last_day` (TADSS04); set in TADSS18b and 16, read in TADSS20b.
- A10 applied. `ads_accounts.access_error_at` in 4110 (TADSS03a), used by TADSS11a.
- A11 applied. TADSS15a: the expected `attempt`, `stillMine`; TADSS10b asks before each step, TADSS16 when it records.
- A12 applied. TADSS06: `due(limit, databaseId)`; TADSS05a: `database_id` in `ads_due_tenants`; tested with two databases.
- A13 applied. TADSS13: changes before objects, the caller holds the row lock on `ads_settings`; TADSS14, 20b and 23 take it; both interleavings are tests.
- A14 applied. TADSS20b: the next due time is the earlier of the daily run and 23:00 local on a last day; tested in two distant zones.
- A15 applied. `p_now` from `adsNow()`, refused over 5 minutes off unless `platform.ads_test_clock` has its row. **How it knows safely:** a table only its owner `erp_migrator` can write; every right is revoked from `erp_client` and `erp_admin`, no code or migration inserts, the test helper does so only in scratch databases. A setting or a database's name would not be safe: any role can set the one, and hosting picks the other.

## B. Step design

- B1 applied. Every step names its test files by full path; `tests` fails for a file that does not exist and for a skipped test in a named file.
- B2 applied. Contract section 4, "A database of its own"; named in TADSS05a, 05b, 05c, 19b, 00, 08a (`startWorld`), 15c, 23.
- B3 applied. TADSS05b: scratch database, fifty real connections, the sentence about the outer lock is gone.
- B4 applied as decided. No two builders; the "Beside" lines and that part of contract section 5 are gone.
- B5 applied. TADSS05a, 05c, 10a, 11a depend (05c through 05a) on TADSS02a and read its files.
- B6 applied. `attacks --step <id>` in 50 gates, `--complete` in TADSS02a, `--all` in TADSS28 and 32. A case may move to a later step with a DECISIONS line.
- B7 applied. TADSS01 has a review on opus high, `verified` and `owed`.
- B8 applied, see A10.
- B9 applied. TADSS05a and 05b own (05c needs none: its functions name a tenant) `isolation/platform-api.test.ts` with cases of their own; both functions in `ACROSS_TENANTS`.
- B10 applied. Both briefs state the rights of `erp_client` and `erp_admin` and test both.
- B11 applied. `ads-due.test.ts` in a scratch database; TADSS23's 40 due tenants too.
- B12 applied. `free` reads every file the track changed and refuses feature keys.
- B13 applied. The row type is TADSS07b's, the readers TADSS13's.
- B14 applied. Contract section 4, "Killing a process in a test"; TADSS11a, 12b, 18b, 22a, 22c use a stop or fault seam, TADSS17 a child from `beforeAll`.

## C. Model, effort, cost

- C1 applied. 770 is the aim without tests; a step splits only above about 1,500 with tests and with a clean cut.
- C2 applied. TADSS26a and 26b.
- C3 applied. The three money events are in TADSS19d (opus, owed); TADSS27 moves no money.
- C4 applied, see B7.
- C5 applied. TADSS18c and 30 are owed.
- C6 applied. At most 100 histories per fault, stop at the first detection, 30 minutes.
- C7 applied. `tads-checks.mjs proof`: a record counts only on the same hash of all code; TADSS32 accepts only its own run.
- C8 applied. K1 is out of the nine steps; its limit is 900 s, K2's 600 s. TADSS05d also runs `client-functions.test.ts`.
- C9 applied. The permission and 4116 are in TADSS26a.
- C10 applied. TADSS07a holds the terms. Also merged: the zod shapes (old TADSS25a) into the report, TADSS25b. No other free steps: together they would pass the size limit or mix two risks.
- C11 applied. TADSS23.
- C12 applied. `dailyUpkeep` in TADSS20a; TADSS20b keeps end days, last day and cap.
- C13 applied. `stopIn` in TADSS15b, which stands before TADSS11b and 14; no stand-in is left.
- C14 applied. TADSS08b on sonnet high.

## The chain session's points

- `savePlan` passes over `dates` for a campaign that goes on: TADSS18a, tests for both sides.
- Values for later tracks in our lists: see 2 and 3 below.
- Later tracks edit our files: contract section 4, "Room for later tracks"; nothing is built for them.
- TADG's closing: its refusal codes are traits of the simulator (TADSS08a) and are read by class (TADSS10b); interest targets on Demand Gen fail visibly (TADSS09b); `WIRE_NOTES` are on the reading lists; `maxResults` 450 is TADC's and TADG2's.
- `platform` in every `ReportRow`: TADSS25b, with test and DECISIONS line.
- Routes when an account closes (settled): `releaseRoutes` in TADSS11a with a test per case, called by TADSS11b.
- **Who held a route and since when** (TADI Q41.1604): TADSS05c builds `held_since`, `released_at`, the release instead of a deletion, the 2 minutes, the clearing after 100 days and the time as an argument from the start, together with A3 and A15; two tenants race around the release in a test; the Fable line names it. `ads_routes_clear` takes the tenant id and is called by `tidyRoutes`, so no function deletes across tenants.

## What the later specs expect (points 1 to 20)

1. TADSS18a (`dates`).
2. TADSS05a: nine kinds of `ads_due`, constant `ADS_DUE_KINDS`, compared with the database.
3. TADSS05d: all thirteen codes in 4118, constant `ADS_ALARM_CODES`, compared with the database.
4. `ads_reads.kind` `terms` (TADSS04), `ads_routes.kind` `hook` (TADSS05c), `ads_accounts.first_active_at` (TADSS03a, set in TADSS16). The columns `leads_off_at`, `events_off_at`, `public_off_at`, `updated_by` stay with their tracks.
5. TADSS11a: optional `accountId` and `parentExternalId`; `setAccountStatus(tx, …)` with `requested → closed`; `setManagedFacts(tx, …)`.
6. TADSS10b: `ReadEnv`, four kinds of answer, optional `pageId`.
7. Not built: TADA adds `keepBudgets`; `launchPlan` takes an object (TADSS18b).
8. Not built: `registerHeldFunds` is TADM's; TADSS13's builder takes one object.
9. Not built: the `ads_due_put` calls are the later tracks' lines; one clear place each (contract section 4).
10. TADSS20b: at Google end days move on the 1st to 3rd, on another day only when the end lies before the 4th of the next month; the test asks when it moved. At the other platforms it stays "under 21 days left", on any day.
11. TADSS05a: "put wakes, begin takes, done moves later" (D1); `dueLimit` is built by TADSS06 since 23 December (below).
12. TADSS25b: `platform`, and the key of `by: 'ad'` rows: our ad id, or `other:<platform>`.
13. TADSS25b: `OutcomeFigure` and `outcomesOf`.
14. TADSS03b: `wait_reason` and the new `cancel_reason` with a format check only; TADSS15a: the typed lists. `pace` and `form` are later.
15. TADSS15b: cause `system_<code>` and `endSystemStop`; never over a stop by staff or the tenant, nor `changed_outside`.
16. TADSS05c and 11a, as settled. `held_since` does what `created_at` was asked for. Added: a connected account keeps the route when the tenant has or had the same account as a managed one, else the managed rule could be walked round.
17. Not built: the three ports are TADM's; identity, status and sweep are one function each.
18. Not built: `leadForm` and its read-back are TADI's; steps and read-back branch by action kind (TADSS09a, 17).
19. Not built: pace is TADP's, which adapts the histories.
20. TADSS05d: `adsAlarm` takes `ref` (scope, form), ids only, checked by format.

## The tool, tried on 22 December 2026

`tests` fails for a missing file and for a skipped test; `attacks --step`, `--all` and `--complete` fail for an uncovered case, too few cases, a
missing group and an unknown step; `free` and `scope` fail for a planted feature key and a foreign file, and pass for event topics and
`advertising.manage`; `proof` takes a record on the same code only, and only of the same step when one is named.

## Second round, 22 December 2026: 12 findings, all accepted

Architecture:

- D1 applied. TADSS05a: `ads_due_tenants` leaves `woken`, the new `ads_due_begin(tenant_id, kind)` clears it as the first act of a run; test with the lost send. Used in TADSS14, 20b, 22b, 23; contract section 4 has the rule for later kinds; TADSS06 agrees.
- D2 applied. TADSS11a: `routeClaims(db, accountId)` before the closing commit, `releaseRoutes(db, { accountId, claims, now })` after it; TADSS11b calls both. Tests: a reconnect and a second account taking the Page, each between commit and release.
- D3 applied. TADSS11a: after a throw the tenant's rows are read; a release only when that read worked and no row may keep the route. `tidyRoutes` works both ways and answers `lost`; TADSS20a raises `wrong_account` for it. "No row" is read as "no row that may keep the route": the closed row of a connected account does not count, else a failed reconnect would hold the route.
- D4 applied. The first day stands in TADSS22a (contract of `mustStartBy`) and 22b (`spans.ts`); the test with 900 spent, a limit of 1,000 and the refused raise is in TADSS22b, which stands on the guard input of TADSS13.
- D5 applied. TADSS05c: column `kept_closed`, set through `ads_route_remove(…, p_keep)` so that it stays five functions, cleared by a put; TADSS11a sets it at the closing; TADSS19b counts only live routes, in `stop`, `start` and `seal`.

Step design:

- E1 applied, with one addition. An ordinary run has no database `b`: `scratchQueue({ databaseId: 'b' })` throws `DbEnvError`. The brief says which variables the test sets first; tried on 22 December 2026, it works.
- E2 applied. TADSS03a and 12a depend on TADSS02a.
- E3 applied. `attacks --complete` and the brief of TADSS02a; tried: passes for TADSS05c and 28, fails for 02a, 02b, 29a, 33 and an unknown step.
- E4 applied. TADSS05c, 11a and contract section 4.
- E5 applied. `$(git merge-base origin/main HEAD)` in plan and brief of TADSS06.
- E6 applied. TADSS05a (`4115`: clock check, due) and TADSS05c (`4119`: routes); 11a and 19b on 05c, 10a reads `4119`; an owed line in each. TADSS05c stands after 05b.
- E7 applied. TADSS25b says it.

## Asks of other tracks, 23 December 2026

Accepted by the chain session; TADSS07a and TADSS02a were closed by then and are not touched. No step was added; TADSS12a now
depends on TADSS05a, TADSS11a on TADSS12a. Part 39 is `24c34d597:autobuild/specs/part-39/HANDOVER.md`, "TADS" 1 to 11.

- Part 39, the port, 2, 3, 4: TADSS12a (`share-port.ts`, `shareMonths`, `budgetTotal`, `budgetShareChanged`, `lockSettings`), column `split_minor` in TADSS03a (needed to keep the shares when the total moves); the watchdog after it TADSS23.
- Part 39, 1 and 6: TADSS13 (total and funds less the share, `adsNeeds`).
- Part 39, 5: TADSS12b (what is collected does not change; the split fills the rest).
- Part 39, 7: TADSS15c (`finder_shares` in the lock order), contract section 4.
- Part 39, 8: TADSS19c (`advertisingStopped`), 19d (our stop before the port's).
- Part 39, 9: TADSS22c (every day, also 0, and the day before the first).
- Part 39, 10: TADSS19d (newer terms while it runs, `acceptedTerms`, `TERMS_NAME_FINDER`), 25c (the procedure). The text changes there, not in TADSS07a.
- Part 39, 11: TADSS25c (a need without a platform), its shape in 25b; the exports for part 39 in 25c.
- TADI: a limit up to 1,000 in TADSS05a; `scope_lost` in 05d; `p_lost` and `lost` in 05c; what `tidyRoutes` never claims back in 11a.
- TADI and TADO: `dueLimit` in TADSS06, used by the watch schedule in 23 (replaces point 11 above).
- TADO: order of `due_at` in TADSS05a; one importable function, the wake in one statement and the largest exposure first in 19b (differs from Q41.1141's pages of 100); `look?` in 12a.
- TADA 1: TADSS18a (preview of a plan that is not stored, refused changes by campaign key). 2: 18b (one filterable place). 3: 26a (`advertising.settings.changed`), 11a and 11b (`advertising.account.changed`). 6: 24a (list of kinds). 7: 12a (no planner imported, one commit, last statement free).
- TADC, TADX: TADSS25b (providers added up, `gives`, `readAt`), 16 (basis to `paused_by`), 18b (a loser stays off), 15b (`<uuid>:<n>`), 15c and 22b (one place for a line).
- Reports of TADSS02a: A7-4 and A7-5 in TADSS01, 13 and 15c; a person's copy with our marker in 17 (connected account: nothing is removed, staff are told); approval by age in 21; a put beside a deletion in 05c; `done` without a link in 22b.
- Reports of TADSS07a: counting pages over failed runs in TADSS11b, 14, 22b; the lawyer's paragraph and the terms screen in 33.
- New attack cases: TADSS05c, 12a, 13, 17, 19d add one each; the rule is in contract section 4. Report labels: section 6.
- TADSS12a passes its size target: settled as one step, up to about 2,000 lines with tests, never BLOCKED for size.

Done otherwise, or open: TADC's spec (Q41.1721) lets a provider that throws lose its own rows only; the chain session's rule (the
report fails) is what TADSS25b has. A provider that gives no leads must say so (`gives: ['customers']`), else it would hide the
platforms' leads: TADC has to pass it.

## Bindings, TADO, TADC, TADK asks (23 December 2026, second batch)

TADSS07a, 02a and 06 were closed and are not touched. Nine steps are new, each the second half of one that would have grown past
the size rule: **TADSS09c** (order of requests, LinkedIn's exception), **10c** (`applyChange`), **11c** (identity), **13b** (`adsNeeds`,
`shareLeft`), **14b** (what others changed), **15d** (a change half done, before 15c), **16b** (before and after a start), **17b** (kill points,
made differently), **23b** (going on). Who needed the whole of a cut step depends on its last half. Part A stands word for word in
`autobuild/steps/TADS-part-a.md` (from `f985cb64d`), so that no builder needs another branch; contract section 7 says who builds what.

Part A of the bindings (Q41.1519 as corrected):

- Types, `refuse`: TADSS07b. The old block of Q41.1103 is named there as the older half only.
- 1, one source for each id, `namedAs`, composed ids, report ids: TADSS10a (function, cases), 10b (door), 10c (at most one composed id). Attack case A2-4 said the opposite; TADSS10a changes it.
- 2, two counters, 19 requests: TADSS15a, 17b. 3 and 7, `onError`: TADSS10b; its verdicts 16b; the hold 15c. 4, refusals, `readBack`: TADSS07b, 10c, 17. 5, waits: 10c, the alarm 16b. 6, `carry`: 10c. 8, entries of this run: 09a, 10c. 9, keys: 09a. 10, identities: 11a, 11c. 11, KAD2 and KAD3 whole: 29a, 29b.
- LinkedIn (Q41.1588 to 1590): exception 09c; `partial` 15d; stops 16b; read-back by the step 17; empty group 13; a refused pause 19c; the two codes 20a. Meta (Q41.1546): end day 13, 14b, 20b. TikTok (Q41.1577, 5): 17b.
- `fineWhen` with `transient` only on a repeatable step that neither raises nor creates: 09a, 10b. `permission` on `tieConversion`: case in 10b.
- The seven asks: 1 (`unknown_budget` waits; need `budget_unknown`): 15c, 14b, 25c. 2 (`pauseCampaign`): 15b. 3 (`budget_unreadable`): 05d. 4 (`conflict`): 16. 5 (`facts.conversions`): 09b. 6 (`callWire` as a table, `tieConversion`): 10b. 7 (`pauseAfterFailedCheck`): 07b, 16b.
- **Refused: `linkBilling` in `callWire`.** Its conditions read rows of TADM that do not exist yet; TADG2 adds its line.

TADO:

- Pauses before every read under a stop, structure once and then hourly, 1,000 runs a minute need the worker: TADSS23, runbook 33, measured in 30.
- A repeated stop changes nothing stored, `updated_at` included, and wakes again: 19b. `updated_at` strictly forward: 05b.
- Order of a stop by exposure or the hint `budget_usd_cents`: 05b (column, `ads_budget_note`), 12b (writes it), 19d (0 at `off`), 19b (order).
- `ads_accounts.closed_at`: 03a, set in 11a. Identities of our own Business Center: 11c.

TADC: route kind `target` with `/` in its id: 05c. `noteConversion`: 10a, left alone by structure reads: 14.

TADA: basis `runner` for a pause only: 15b, 15c; `claim_gone` gives `policy`: 16, 23b. A newer version cancels the older one's open changes: 18b; what was already sent ends paused (`plan_moved_on`): 16b. One list of reasons: 15a.

TADK (TADKS13C): connecting makes both reads due: 11b; the first read covers the whole span: 22b; the raise waits (`stale`): 15c.

Review of TADSS06: `ads_due_tenants` gives up after 5 s and throws; nobody is named this minute, the next asks again: 05a, 23.

Columns checked once more for all later steps: 03a (`needs_who`, `needs_from`, `closed_at`), 03b (`first_sent_at`, `need`, `need_who`, `need_since`,
`holds_account`), 04 (`report_id`, `unconfirmed_since`, `budget_alarm_on`, status `ready`), 05b (`updated_at`, `budget_usd_cents`), 05c (`target`).

Decided by the plan: the alarm code `change_stuck` (05d, 16b) for the waits that Q41.1519, 5 wants alarmed; `ads_breaker_open` takes the time.
With two objects under one marker, TADSS17 removes the younger in a managed account only (Q41.1154), never in a connected one; one that
shows up late (14b) is never removed.

## Third batch, 23 December 2026: TADF2 (Meta), and who may delete

- 1, spending of an account from level `account`, never sums of campaigns, null when a day is missing: TADSS22a (`accountSpent`), used by 09b, 13b, 16; 22b reads that level for managed accounts at Meta.
- 2, a cap only from an account reading of at most 60 minutes: TADSS20b.
- 3, the simulated cap of Meta: new step **TADSS08c** (Meta and its cap), cut from 08a, which keeps the frame and Google.
- 4, `ads_changes.open_step`: column 03b, written 15a and 10c, the step in doubt rebuilt from it 17.
- 5, a cap that is under way is never cancelled: TADSS15a (`isCapUnderWay`), 15c, 18b, 19c, 20b, 24a.
- 6, the landing address of an ad with a lead form is not compared: TADSS14b.
- TADSS03a revoked DELETE from both app roles on its four tables: right, no step deletes there. TADSS22a does delete elsewhere (Q41.1119), so `erp_client` keeps DELETE on `ads_plans`, `ads_plan_versions`, `ads_changes` (03b), `ads_figures` and `ads_reads` (04); `erp_admin` has it nowhere; `ads_objects`, `ads_budget_days`, `ads_assets` have it for nobody. The plan's older "versions: insert only, delete revoked" would have broken the cleaning; a forgotten asset is now marked, not deleted (09b).

## Fourth batch, 23 December 2026: a stop at every stage

- `shareLeft` from the daily job and the record: TADSS13b (20b, 16 call it). `pauseCampaign` cancels nothing, with a test: 15b; a start older than the pause is refused at the claim: 15c. One more line in the table of causes: 23b.
- `objects` on every request of a managed row, an empty list too, tested on each simulated platform: TADSS10b.
- Stopping never depends on stage or plan: contract section 8 (for TADY, TADA, TADO too). Jobs: 16, 19c, 20b, 23 with `core`, 24a not; the claim asks: 15c. Procedures: 25c. Lost feature, the table of stages and plans, funds untouched, told once: 24b, 27. A lowering becomes a pause: 10b, 20a. Documents: 33.
- After the reports of TADSS03a and 03b: 04 (names of constraints, `ADMIN_NO_DELETE`, external ids 200), 15a (what the database leaves to code), 18a, 18b (lock the plan, not a version), 22a (no column for a plan's end), 11a (`active` needs an external id), 12a (rates).

Where the code shows the list was not right:

- `runJob` never looks at the billing stage or `readonly_features`, only at plan and override. So a job is lost with the plan, not with an unpaid bill; `core` is still right.
- `advertising.core` on a `lockExempt` procedure would also have kept that key in every read-only workspace (`LOCK_EXEMPT_FEATURES`).
- The sweep has no `due`: with `core` it would be a job for every workspace every 30 minutes. It keeps `advertising.core`; the watch covers what it cannot.
- "Closing" is no stage. But a trial that ends unpaid is closed by `billing_advance` in the database, past `tenants.close`, and `trial_readonly_days` may be 0: the watch stops 48 hours before `close_at` (24b).
- The door lets no read out without the feature either. So a pause cannot be read back (19c) and the last days cannot be booked (24b). Asked of the chain session: that TADHS16e lets reads out too.

## Fifth batch, 23 December 2026

- Reads leave without the feature (TADHS16e): the read-back 17, 19c; the figures of the last days 22b (job with `core`, only unsettled or unbooked days of managed accounts); booking 22c; woken by 23; that it all ends by itself, and nothing is read after it, is tested in 24b; runbook 33; contract section 8. The alarm stays for a door that refuses. This settles the last point of the fourth batch.
- The 48 hours before `close_at`: contract section 8, "For TADY". A settling day can take longer (`settleHours` up to 48, late figures up to 24 hours), so a trial closed that way may end with days not booked: for the chain session.
- Text lengths come from `@erp/ads-text` alone: 18a, 01, 32; no brief had a number of its own. Q41.1197 compared today (TADW `85b9cf803`, TADK `6bb64a670`), 26 pairs of platform, kind and field: **two differ**. Meta `feed` `primaryTexts`: 1,024 in TADW, 2,200 in TADK. LinkedIn `feed` `businessName`: 100 in TADW, 25 in TADK. The other four of TADW's six (two second rules for Google, two advised lengths for Meta) have no place in `CAPABILITIES.texts`. TADK also counts an emoji that the width table calls narrow as 1 at Google, Microsoft and TikTok, TADW as 2.
- TADW will be in `main`: 01 names its exports, 07b the dependency line, 18a keeps `text_check_missing` as a guard, 32 adds the test of Q41.1197.
- Report of TADSS04: 09b (`platform_id` and `state` together), 10a (conversions, ids of 200), 14 (a swapped id whose row exists), 14b (`paused_by`), 22a (no defaults). For 05a, 05b, 05c: named constraints, a case per check; in 05c two checks on `kept_closed`, `lost` and `released_at`.


## Chain C, 23 December 2026: after TADSS05a

- Gate: `phases.mjs` runs the unchanged typecheck, lint and check side by side. Order of the free steps: what is prepared and what TADI waits for first. No check, need or review changed.
- Review of TADSS05a (no overlap of runs): 14, 20b, 22b, 23. Reports of 15a: 10c, 15c, 16, 17, 18b, 19c. Of 12a: 11a, 12b.
- Screens: contract section 9. Screen steps are added to the plan with the merge of `main` (TADSS01).

## Chain C, 23 December 2026: after TADSS05b

- Gate: the step's own test command runs beside typecheck, lint and check (the layout of `pnpm verify`), inside `phases.mjs`. Every command and its failure count as before; no check, need or review changed.
- Review of TADSS05b: notes in 05d, 19b, 20a. Report of 11a (prepared): 11b, 11c.

## Chain C, 23 December 2026: after TADSS05c

- Reviews of 11a and 10a (prepared): notes in 10b, 11b, 11c, 14. No check, need or review changed.

## Chain C, 24 December 2026: after TADSS10a

- Contract section 1: databases made anew before a full run (order 165), connections closed when a test ends (TADS-F5). Interfaces of 22a (prepared): notes in 09b, 13b, 16, 22b. No check, need or review changed.

## Chain C, 24 December 2026: after TADSS22a

- Contract section 10: what TADH reported (ready, not in `main` yet). Notes: 00 (three small repairs, cost of statements), 01 (the merge of `main`), 20a, 22b. No check, need or review changed.

## Chain C, 24 December 2026: after TADSS25b

- Notes in 25c, 26a, 26b (unknown is null, days not kept, currencies). No check, need or review changed.

## Chain C, 24 December 2026: after TADSS00

- `protect` of TADSS13 (order 213): `packages/server/test/advertising/fixtures/guard-input` does not exist before TADSS02b, and one such path
  makes the whole list protect nothing. It is out of the list for now. **When TADSS02b is closed, put it back into the list of TADSS13**
  (`node autobuild/ab.mjs pause`, plan.json, `replan`), before TADSS13 begins. No closed step had such a path.
- Points of TADSS00 under `Plan changes needed:`, as its review checked them: written into the briefs.

## Parked, 24 December 2026 (17 of 68 steps)

Every step left, from TADSS01 on, needs TADK and TADH in `origin/main`. A new session goes on like this: `autobuild/CHAIN.md`,
`autobuild/ORCHESTRATOR.md`, `docs/ARCHITECTURE.md` ("Advertising: the server core (track TADS)"), `TADS-contract.md` (sections 1, 9 and 10
above all), then TADSS01, whose notes say what the merge of `main` needs. Before it: the documents of commit 4af85186c
(`claude/part-58-design-main`) and the screen steps of contract section 9 come into the plan. `node autobuild/ab.mjs resume` ends the pause.
How the free half was built side by side: a git worktree for each lane with a PostgreSQL of its own; one full verify for each step in the main checkout,
alone, on databases made anew.

## Replan of 25 December 2026

Made on paper against `main` at `fccd63fb6` (TADK, TADH, the five wires, `@erp/ads-text`) and this branch at `b302a2a51`; the merged tree itself was
not read. Kernel questions were answered by running `@erp/ads` of `main` in a scratch folder. 17 of 77 steps were done, 60 open: the 51 of before
and nine new ones (02c, 04b, 07c, 10d, 22d, 25a; in round two 02d and 07d; in round four 13c); none dropped. No done step, its brief or its entry in plan.json was changed. No check, test, sample
size or review of the old plan was removed; what changed there: TADSS01 lost its comparison by hand (made here) and got three test runs and K1 instead;
01 and 05d no longer owe a second look on Fable (their subject is not in section 13 of COORDINATION.md).

### Names (what the briefs use, against `main` + branch)

| Name | Found | Differs |
| --- | --- | --- |
| `@erp/ads`: `guardChanges`, `watchSpend`, `worstCase`, `itemAfter`, `changeKey`, `objectMarker`, `planChanges`, `planVersionProblems`, `checkPlan`, `planHash`, `CAPABILITIES`, `fundedUntil`, `largestDaily`, `largestMovableDaily`, `largestBudget`; types | yes | no |
| the kernel's rule for "lowers" / "raises" | **not exported** (`isLowering` stands inside `judge`) | differs: **TADSS02d exports it** (`spendEffect`); the way through the basis `safety` is dropped: it answers `not_lowering` for a cap too |
| `fundsNeeded` | not exported | differs: the verdict's `fundsNeededMinor` |
| basis `test`, `testId` free text; basis `runner`, `day` free text | yes (tried with `2027-01-20:2`: another key, allowed) | used by `runnerBasis` (15b; contract section 12) |
| A7-4 on the kernel | `refused`, `no_end_day` and `next_month_cap` | as the case wants |
| A7-5 on the kernel | 05:00Z `refused`, `total_cap`, `worstCase` null; the pause `allowed`; 11:01Z `allowed`; both in one month: `total_cap` **with** a figure | as the case wants; null against a figure tells the two apart (15c) |
| `@erp/ads/simulate` `createSimPlatform`; `test/kad1/{history,pipeline,worker,checks,plant}.ts` | yes | no |
| transport/index.ts: `sendWire`, `sendWireAsPage`, `sendDiscovery`, `signedInAccounts`, `sendManager`, `managerOf`, `noteRate`, `registerPlatformStop`, `platformAvailable`, `setFakeWire`, `AccountRef`, `SendInput`, `SendAnswer`; `onlyReduces` in reduces.ts | yes | `noteRate` has an optional `host`; `objects.owned` gets plain ids, no kinds |
| `ADS_PLATFORMS` (five) | in transport/platforms.ts | not from index.ts |
| feature keys `advertising.{core,google,meta,microsoft,tiktok,linkedin,managed,text}` | yes | `text` is the eighth, TADW's |
| `AdsPlatformKey`, `AdsAlarmCode` in `packages/db/src/contract.ts` | yes | differs: `AdsPlatformKey` stands twice after the merge: ours stays (01) |
| `advertising.manage` | **exists**: migration 3901 (TLFC), role `owner`, labels, order read, manage, money | differs: 26a makes no migration, role or text; **4116 is free** (04b) |
| `@erp/ads-text`: `checkAdText({ platform, textKind, language, categories, text, facts })`, `lengthRules(platform, kind)`, `textLength(text, 'characters' \| 'double_width')`; `T('ads-text')`, dependency of the server | yes | 07b adds only `T('ads')` and `@erp/ads` |
| `currencyDigits` of `@erp/money` | yes | differs: answers **2 for an unknown code**, so `isCurrency` first (10d `core/context.ts`, 11b) |
| `advertising/funds/`, TADM, TADI, TADR, TINT, bindings | not in `main` | as planned |
| part 39 HANDOVER, specs of the bindings | in `main` below `autobuild/specs/` | the `git show` of other branches is gone from 08c, 13b and contract section 4 |
| Part A against `autobuild/specs/TADR/SPEC.md` of `main` | Q41.1519 is word for word the same | no |
| `connectors/uses.ts` | new in `main` | `ads_accounts` must be registered (01) |
| ab.mjs `protect` | guards paths that do not exist yet | `fixtures/guard-input` is back in the list of TADSS13 |

The fifteen differences of TADSS07a: 1, 2, 5, 6, 8, 9, 12, 13, 14, 15 hold as written. 3 and 4 are overtaken by 3901 (above). 7: a feature switched off no longer
blocks a **pause or removal** (`onlyReduces`, TADHS16e); the rest holds. 10 and 11: all of it is built and exported now.

### Left for TADSS01

Run the merged tree: imports, the shared lists (24 files had conflicts by `git merge-tree`), both migrations on new databases, the suites of db, contracts, connectors,
isolation and staff, K1, and what moved in `main` since. Not settled on paper: whether every line of both sides survived, and whether `linear.test.ts` and
`locks.test.ts` hold in the merged tree.

### The ten points of TADSS00

1 (`LISTED`, `ORDER`) in every brief it names and now also a rule of contract section 4, which 04b, 10d and 22d follow. 2 (`linear.test.ts`) the same. 3: 11b. 4: 13
(for `budget.quote`, which takes no lock: 12b). 5: 15c. 6: 18c. 7: 22c. 8: 25a (forms) and 25c (handler). 9: 25a and 26a. 10: 33.

### TADK's 25 points for callers (order 513)

| Point | Brief | State |
| --- | --- | --- |
| 1 exports, `LiveObject.platform` | 07b, 13 | covered |
| 2 `largestMovableDaily` at Google, alone in its account | 18a, 20b (planning: TADA) | covered; the limit of what it promises added to 18a |
| 3 refused move: `largestBudget` with the end day, cut, move the same day once confirmed | 20a, 20b | covered; "confirmed" added |
| 4 `since` only by `itemAfter`, never null too early | 13, 15d, 16 | covered; the second half added to 15d |
| 5 `planChanges` pauses a dropped account; `account_unknown` | 18b | added |
| 6 every saved version; `dates`; a last day that is over; a refused nearer day | 18a, 18b, 20b | covered |
| 7 end day of a new ad group; every ad group; long lists | 18b, 09a, 20b, 18a | added (18b, 18a); the loop was covered |
| 8 limits of single platforms; keywords in capitals | bindings (below); 18b shows the keyword case | passed on; added |
| 9 Amazon | TADZ | not ours |
| 10 Meta's last 28 days | 22b | covered |
| 11 words of design 14.5 | 33, for the chain session | added |
| 12 one malformed account stops the tenant | 13 (`malformed`), 05d (code), 15c, 23 | added |
| 13 costless items, `parentId` | 13, 02b | added |
| 14 a start before its create; the first end day | 15c, 16; 20b (pause) | added; **the point names Google alone, the kernel refuses it at Meta and LinkedIn too** (tried at all six: allowed at Microsoft, TikTok, Amazon) |
| 15 two months at once | 15c, 20a, 23b | covered; "do not ask `largestBudget`" added |
| 16 read soon after a first start | 16 | added |
| 17 connected account read first; rows until settled; a person's campaign since `from` | 11b, 22b, 13, 14 | covered; the days since `from` added to 14 |
| 18 a person's campaign without an end | 13, 18a | covered; which figure is shown added to 18a |
| 19 a refused cut becomes a pause | 20a | covered; after a lowered limit added |
| 20 `watchSpend` once more with the raise in flight | 15c | **added (money)**; for `raises` alone (round two) |
| 21 rates with 10 %; a resent change counted once; 60 s | 15d, 17 | covered in the kernel; the caller's half added |
| 22 deploy, outside failures | - | nothing to do |
| 23 `from` at the platform's week | 13, 22b, 02b | covered; written out |
| 24 within 60 minutes of the verdict; lowered while paused; LinkedIn; order of end days | 10c, 15c, 16, 20b | **added (money)** |
| 25 a cut with broken data passes; 2.9 s for 3,000 | 15c | covered: one change is judged at a time; the alarm added |

From the claims and comments of the stand-in of the server (`test/kad1/pipeline.ts`; not every line was read) no further rule was found that the briefs lack.

### The other tasks

| Task | Taken by | Test | Reviewer |
| --- | --- | --- | --- |
| 456, 510: `owned` by kind and id; `task` through `LeadTaskPort`, no until TADI fills it | 07b (`ObjectId`), **10d**, 10b | cases of order 456, kinds swapped at five platforms | 10d (Fable) |
| 484 to 545: table of rates | **07c** | dates, dearest, rounding | 07c (Fable) |
| reserve in the cap, dearest rate, once | 13b (`shareLeft`), 20b | 95.23; the walk down; no second reduction | 13b, 20b |
| spending by country, our cost, staff see it | 07b (shape), 04b (table), **22d**, 26a | the port's calls are the same with and without fees | 22d, 22c |
| order 517 "`spendMinor` INCLUDES it" | 22c, contract section 11: replaced by order 545, 3 b, and that by the owner's answer C41-1 (30 December) | same amounts as without a fee | 22c |
| exposure | 15c, 20a | at 5 % and 10.7 % | 15c |
| 545, 3 d: keys of a second cap; **a second start of one day has the same fault** (TADF2 saw it too) | 15b (`runnerBasis`), 20b, 23b, 19c | paid, second cap the same day; two starts | 15b, 20b, 23b |
| 577, 583: lengths; TADK-F4, F5 | **02c** | 1,024 and 1,025; 100 and 101; `HTTPS://`, a cut emoji; KAD1 | 02c |
| one `AdsPlatform` | 07b | type test over six declarations, a planted seventh | 07b |
| docs/DECISIONS.md, chain E, 25 December: (1) digits | 10b, 11b, 14 | every currency; unknown refused | 10b |
| (2) fees | contract section 11 and the rows above; the guard "United States only" is not touched | | |
| (3) reviews of the wires; every test that reads `FEATURE_KEYS` | 01, 07b, 24b | connectors tests in 01 and 07b | |
| (4) the portal's lock-out | not this track | | |
| the owner question | below; 33 repeats it for the chain session | | |

**Where the platform's fee counts** (contract section 11): only in `shareLeft` and so in the cap, in the exposure, and in its own table. Not in the guard, `notBookedMinor`, the ceiling,
`bookSpend` or anything a customer sees. Because less is allowed than is there, the old rule "a cap at most once a day and from 5 % of the whole cap" would have left the last 5 % of a
customer's money unspent and an account shut after a small payment: 20b now measures against what may still be spent.

**Lengths settled**, pages read on 25 December 2026: Meta main text **1,024** (Marketing API, asset feed spec, options); LinkedIn business name **100** (help a566295; 25 belongs to Spotlight ads,
a425222; the single image ad has no name field); Performance Max one headline ≤ **15** (17091269) and one description ≤ **60** (API, common errors); Demand Gen one headline ≤ **30**
(17091672). 26 pairs were compared by running both packages: two differed, both corrected in `@erp/ads`; the three second rules stay in `@erp/ads-text`.

### Asked by the bindings and the screens

**The one table of what other tracks asked** (C17); their sessions are pointed here. A step that fixes a name repeats it in the line `Provides:` of its report. "There" is in this branch or in `main` today; a step's id means planned.

| Who | Ask | State | File and name |
| --- | --- | --- | --- |
| TADT2 1 | managed or connected known to `nextStep` | 07b, filled 09b | `facts.account.origin`, for every kind of change |
| TADT2 2 | places of every ad group at a start (TADF2: at a raise and a later end day too) | 07b; recorded 15d; given 09b | `facts.places` (null: nobody can say) |
| TADT2 3, TADR b, TADL2 6 | the platform's own answer for a place, one rule for all platforms | 07b, 04b, 09b | `facts.foundPlaces[id].label`, `FactPlace.{label,country}`, `placeFound`, `ads_assets.{label,country}`. `noteAsset` cuts labels today: 04b |
| TADT2 4, TADL2 2, TADI | `owned` by kind and id; the task of a lead file | 10d | `core/owned.ts` `sourcesOf`; `core/lead-task-port.ts` `registerLeadTasks` |
| TADT2 5 | judged again after more than 60 minutes | 10c, 16 | a bound of 55 minutes before a raising step; the claim judges anew |
| TADT2 6 | a read that fails is not "no budget" | 10b, 14, 14b, 22b | nothing is written; class `invalid`, alarm |
| TADR a | one answer to "does this lower", also in `nextStep` | **02d**; 07b, 15c, 16 | `spendEffect(input, change)`; `facts.effect` (null is strict). It serves `asksForPlaces(change, lowers)`: contract section 13 |
| TADR c | a step in doubt is read back without its `build`; nothing is sent under a read-back | 17 (test at five platforms) | `bareOf`; contract section 15 |
| TADR d | a binding replaced in tests, unreachable in the running server | 07b | `setAdsBindingForTests`; throws unless `APP_ENV=test`; source test and a child process with `production` |
| TADR e | which journal row and step is being sent | 10b | `setSendObserverForTests` of `core/send.ts`. Not in `open_step`: the check of 4112 lets only `key` and `at` in |
| TADR f | registering with an entry; a bare binding refused in code | 07b | `registerAdsBinding` throws `bare_binding`; `markWrapped`. The entry type stays TADR's: 07b depends on none of its files |
| TADR | the claim's list of checks | **07d**; asked 15c | `changes/checks.ts` `ClaimCheck`, `CLAIM_CHECKS`: no pause, removal or lowering, nothing of `endPlan`, a stop or the watchdog |
| TADR | `defaultStep`, `isRaising`, `assertOrder`; `refuse` | 09a, 09c; 07b | `core/{steps,order-of-steps,refuse}.ts` |
| TADR | what the facts hold before the first step; places in the input of a create | 07b, 09b | `facts.campaign.targeting.places` (the plan's), `account.origin`; `targeting.places[]` with the found id and label |
| TADR | `ads_routes`, `ads_route_put` | **there** | migration 4115; `accounts/routes.ts`; kinds `account`, `page`, `form` |
| TADR | simulated platforms; the clock; names of jobs | 08a, 08c, 08b; there; 14 to 24a | `test/advertising/sim/{platform,world}.ts` `startSim`, `startWorld`; `core/clock.ts` `adsNow`; `advertising.{apply,pause,read-structure,read-figures,end-days,watch,sweep}` |
| TADR | what KAD2 and KAD3 export | 29a | the run file beside `tools/kpi/ads-server.mjs` |
| TADR | one United States rule, held by TADR | theirs | we give managed or not and the facts; no step here lifts or repeats it |
| TADL2 1 | the exception for `open_group` (Q41.1588) | **09c**, not 09a | `core/order-of-steps.ts`; every line of it broken alone in `fixtures/open-group.json`; from `done` and the mirror, never by the binding's word |
| TADL2 3 | a lost tie never fails a create | 09a, with **a bound added**: | `fineWhen: ['transient']` never on a step that sets a status, a budget, an end day or a cap (a pause is `repeat` too and would have counted as done), and only with `whenFine`, so staff hear of it |
| TADL2 4 | `DATE_TOO_EARLY` again for creates only | 16 | on any other action it is `invalid` and ends the change |
| TADL2 5 | a step's own `readBack` for pauses | 07b, 17, 19c | `readBack` holds for `after: 'repeat'` too; LinkedIn's `readState` |
| TADL2 7 | LinkedIn in the table of fees, 5 % as caution | 07c, 13b | a row `reserveOnly`; a binding reads `facts.account.shareLeftMinor`, already after it, and nothing else |
| TADF2 (order 545) | reserve at the dearest rate whatever the plan names | 07c, 13b | `dearestRatePpm`, `mostWithFee` |
| TADF2 | the fee is never in `bookSpend` (our cost until 30 December; since then C41-1, below) | 04b, 22d | `tenant.ads_platform_fee_days`, `platformFees` |
| TADF2 | rows of country with known or not, and a rest | 07b, 07c, 22d | `countrySpend`, `CountrySpendRow`, `splitByCountry` |
| TADF2, TADG2, TADB2 (**our ask of them**) | a cap is set from the counter of the reading, not from a live one | types 07b; held by 10c, 22b | `capCounter`; limit = `facts.cap.counterMinor + moreMinor`; `ApplyStep.limitMinor`, above which the core sends nothing; `keep` of the cap step gives limit and counter. Meta's Q41.1548, 2 and 4, Google's Q41.1535, 5 and Microsoft's amount "spent plus `moreMinor`" change so |
| TADG 1, D3 | kinds for every id the door counts | 07b, 10d (table and test) | new: `billing_setup`, `account_budget`, `extension`, `call_to_action` |
| TADG 2, 7 | wrong digits: no retry; refusals of Google | 10d, 10b, 08a | refused before the request leaves |
| TADG 3 | lower by one billed unit when read back | 07b, 17, 14b | `billedUnitMinor(currency)` |
| TADG 4, 5, 6 | the wire's own limit of a picture; `known: false`; a place without a country fails closed | 09b; 22d; 09b | - |
| TADG | `linkBilling` is no operation of the wire | TADG2's, before a first cap | - |
| TADM 1, 2 | remove a campaign of an account that is left, again after a failure | 15b | `removeLeaving`; contract section 12 |
| TADM 3 | a raised cap counts as raising, a lowered one as lowering | 13b, 15c, 07d | `capEffect`, `effectOfChange`; not in the kernel (contract section 13) |
| TADM, on demand | a balance is asked for when a start needs it | 07d, 13c, 15c | `registerBalance(platform, { read, refresh })`; `balanceRead` wakes what waits |
| TADR 09, and its finding on raw amounts | while the unit of a cap is not confirmed every cap waits, higher or lower | 07d, 10c, 13b, 13c, 15c | **the port is `registerCapUnits(platform, { confirmed })`** (07d), filled with `moneyFactsHold(platform)`; asked at each judgement; `capEffect` null; `protectionOf` `unknown` |
| TADF2, cap cases 1 to 7 | contract section 12 (round five) | 07b, 10c, 13b, 17, 20b, 22b | `capTraits`, `CapReading`; cases by name in `cap-day.test.ts` |
| TADM 4, 5 | a need of a request; links by registration; platforms without an account | 07d; forms 25a | `registerNeedLinks`; `registerPlatformStates` |
| TADM 6 | the sweep in every stage, with lines of others | 24a | `registerSweep` |
| Chain F (order 652) | which jobs must run in a locked workspace | contract section 8; 24b, 31 | eight names; `every-stage.test.ts` |
| TADF2 | two caps of one day have two keys | 15b, 13b, 20b | `runnerBasis`; contract section 12 |
| TADM | `registerManagedAccount`, `openLimit`, `budgetShareChanged` | **there** | `accounts/managed.ts`, `limits/{split,share}.ts` |
| TADM | a system's own stop; needs with a name and a link; our company's place | 15b; 07d; 07c | `endSystemStop`; `registerNeeds`; `registerOurPlace` |
| TADM | `advertising.details.lookAgain` for its screen | TADM's own procedure (feature `advertising.managed`) | it waits for our `accounts` of `status`: 25a, 25c |
| TADM2 | nothing of ours may open its gate for managed spending | **checked**: no step switches a key, a gate or a variable on; `advertising.managed` is off, and 25c's test of the exports lists every name | - |
| TADY | whether a charge may leave now | 12b | `chargeRefusal`, exported 25c |
| Screens 1, C14 2 | what an amount costs, tax in it, nothing charged | 25a, 07d, 12b, 25c; **the tax is TADY's** | `budget.quote`; `FundsViewPort.quote`. Not by `tax-provider-stripe.ts`: it answers only for a tenant's own connected account; Stripe's invoice preview can |
| C14 2 | never charge more than the screen said | 07d, 12b, 19d; **enforced by TADY** | `maxTotalMinor` with `start` and `budget.set`; `setBudgetUpTo` pays only a finished invoice that is not higher; no total shown: payment page, not the saved card |
| C14 1, TADU1 8 | the first customer is not blocked | 25a, 19d | **one call**: `start({ termsVersion, amount, maxTotalMinor })`; `budget.set` in `off` only stores. Crash points: contract section 14 |
| Screens 2 | the terms as language maps, the version accepted | text there; 25a, 19d, 25c | `termsParagraphs`, `acceptedTermsOf` |
| Screens 3 | the payment page after a reload | 25a, 07d, 25c; TADY fills it | `budget.get.openCharge`, admins alone |
| Screens 4 | the accounts with `accountId` | 25a, 25c | `status.accounts` |
| Screens 5 | the platform chosen at the start | column there; 19d, 25a, 25c | `only` |
| Screens 6, TADU2 1 | one change by its id | 25a, 26b | `changes.get` |
| TADU1 9, C7 | state and stop in every stage | 25a, 19d, 25c, 24b | `advertising.running` (feature `core`, `lockExempt`) |
| C14 3, TADU1 10 | an optional name and link in a need | 25a, 07d | `AdsNeed.{name,link}`, both ours; a link from our table by code |
| C14 4, TADU2 2 | staff names beside staff ids | 25a, 26a, 26b | `{ id, name: string \| null }`; **26a adds `staffDisplayNames(ids)`** to `packages/server-admin/src/auth/names.ts`, because `staffNames` answers the email address for a blank name. For their own lists: TADO, TADH, TADY |
| C14 4, TADU2 4 | the one path of fees and funds | 25a names it, 26a mounts it | `admin.advertising.funds.{get,list,adjust,refund,compare}`, `admin.advertising.funds.fees.{list,setPlan,setTenant}`, as TADO's spec has it; `advertisingFunds.*` stays as the old name |

**Ask of TADY** (for the chain session to pass on). Each with its case; what we can do alone is done.
1. "Fill `FundsViewPort` (`packages/server/src/advertising/funds-view-port.ts`, TADSS07d). `quote`: from the very function `decide` uses for its cost, without lock, void, agreement or charge; the tax from `invoices.createPreview` with `automatic_tax`, the customer and the invoice's two lines with their tax codes. `openCharge`: the newest unpaid charge."
2. "`setBudgetUpTo` is `setBudget` with `maxTotalMinor`, stored with the charge and obeyed by every later try. Between finalising and paying compare the invoice's total: higher: void, `total_changed`. Null: do not use the card, answer the hosted page. 0: no charge at all, only the lower budget."
3. "Ask our `chargeRefusal(db, { person: false, budgetMinor })` right before **every** attempt to take money without a person: each later try (`job.ts`, `tryDue`), each renewal; when it answers anything, do not try, and ask again at the next run." *Case:* a first charge is declined, staff stop the tenant, the next try succeeds: the customer has paid and nothing may start. **Not safe without it.**
4. "A `stop` after a `setBudget` must win whenever it comes: it ends the renewal and sets the refund day again." *Case:* `start` and `stop` cross; `decide` clears `stoppedAt` and `refundAfter`. We tell the port to stop again (`port_owed`), so this is safe when `stop` can be repeated, as `windDown` reads today.
5. "Never renew above `wantedMinor` as we last told it, and take a lower budget told late, in the name of the person who asked, with `userId` and no staff id." *Case:* 500 is lowered to 100 and the process dies before the port hears of it. The next watch tells it; a renewal in those minutes would still ask for 500 unless point 3 is there (`above_wanted`).
6. "A renewal whose total is higher than what was agreed is not charged: pause the collection and raise the need `confirm_total`; `setBudgetUpTo` with the same amount and the new total is the consent." (orders 648, 649)
7. (30 December 2026; 2, 3, 5, 6 and this one now go to chain E, which fills the port) "In `setBudgetUpTo` compare the fee, under your lock, with the one of the terms that were accepted: a call that finds another fee changes nothing and says so. A lower budget (`maxTotalMinor` 0) never writes down a new agreed fee." *Case:* the fee is raised between our last reading and your transaction: it would count as agreed although nobody saw it.
8. (30 December 2026, from the review of this replan) "Give `chargeRefusal` the fee of the very charge as `feeBp`, for a renewal and for each later try." *Case:* your agreed fee is the one of the last call of the port, not that of the last accepted terms; the two can differ, and then nobody accepted what would be charged.
`FundsPort` stays word for word.

**Rulings of the chain session after round three (25 December 2026):** managed charging stays closed in code (`no_money_port`: contract section 14; 12b, 19d), and TADY runs `funds-view-kit.ts` (12b) against its real ledger. A cap that stands high while its campaigns are paused: accepted, because no start leaves before the caps fit (contract section 12, 4; the case is in 15c).

### Procedures and screens (B.11)

Checked: `autobuild/RULES.md` rule 16 and `docs/REQUIREMENTS.md` section 23 say what the chain session says: no new row in `autobuild/UI_DEFERRED.md`; design section 12, section 16 of the requirements
("No screens yet") and the spec's "Screens for later" are older. Contract section 9 and briefs 25c, 26a, 26b and 33 are corrected. **TADSS25a fixes the types** (third open step), extending
TADSS25b's files; the contracts are exported and not mounted.

| Screen (design 12) | Procedures of this track | Of others | Missing |
| --- | --- | --- | --- |
| Tenant: Advertise | `budget.get`, `.quote` (new), `.set`, `start` (with its amount), `stop`, `running` (new) | the money's half of the quote and the open charge: TADY | until TADY fills `FundsViewPort`: what is charged at once, and the payment page after a reload; the tax before an invoice exists, for good unless the payment service is asked for a preview |
| Tenant: Results | `status`, `results` | leads, customers: TADI, TADC as providers | nothing |
| Tenant: We need something | `status` (needs, accounts), `budget.get` (`openCharge`), `accounts.*` | `connections.*` (in `main`); `pay` by TADY's provider; Pages of managed accounts by TADM's | the providers of TADY and TADM |
| Staff: Overview | `tenant.stop`, `.start` | `overview`, `platforms.*`, `exposure.set`: TADO | TADO |
| Staff: One tenant | `tenant.*`, `limits.*`, `plans.*` | `planner.run`, `brief.save`: TADA | TADA's two |
| Staff: Changes | `changes.list` (one tenant), `.get` (new), `.decide`, `.undo` | over all tenants: TADO | TADO's list |
| Staff: Rules | - | `policies.*`, `platforms.setOrder`: TADP | all of it |
| Staff: Tasks | - | `tasks.*`, staff `accounts.*`: TADM | all of it |
| Staff: Manager accounts | - | `managers.*`: TADH, in `main` as `advertisingManagers`; `platforms.list`: TADO | TADO's list |
| Staff: Money | - | `fees.*`, `funds.*`: TADY (its branch) | TADY in `main`; what the platforms' own fees cost us is in `tenant.get` (26a) and `platformFees` |
| Staff: Leads, results, tests | - | `leads.*` TADI, `results.*` TADC, `tests.*` TADX | all of it |

**Landing the types ahead** (round two: contract section 16; the change of the report moved to 07d): it holds `packages/api-contract/src/schemas/advertising.ts` with its export line, `src/contract/advertising/core.ts`,
`packages/api-contract-admin/src/advertising/{schemas,tenant,plans,changes}.ts` and their two test files. They import `zod`, `meta.ts`, `localizedTextSchema` and each other, nothing of this branch, and need only
the key `advertising.core` and the permission `advertising.manage`, both in `main`. It stands alone: no handler, no mounted procedure, no migration, no key on. Screens could be built and tested against a stand-in; nothing answers until 25c, 26a and 26b are in `main`.

### The owner question

C41-1 (may prepaid money pay a platform's country fee or tax; default no) **is taken by the chain session** (order 622; it stands in its pull request 224). No step here repeats it.

### Order, and what may run side by side

**The order after the join is newer in "Replan of 29 December 2026" at the end of this file.**

The next ten: **01, 25a, 02d, 02c, 07b, 07d, 10d, 04b, 05d, 15b**; then 02b, 13, 12b. **07c, 08a, 08c, 08b, 09a, 09c stand behind them and are built by a second session on a branch of its own after 07b: `autobuild/LANE_2.md`**. Without a second session the order holds as well. After the join: 13b, 13c, 09b, 10b, 10c …
The tool keeps one current step; "may run side by side" means prepared in a lane of its own (a worktree with its own database, as chain C did), each still with its own full run, alone, in turn. No two of a row share a file but the lists of contract section 5, `locks.test.ts`, `linear.test.ts`, the attack
cases, `isolation-jobs/advertising-tads.ts` and `jobs.ts` among them: the second of a pair runs those again after joining.

| Side by side | Files |
| --- | --- |
| 25a and 02d, both after 01 alone; 02c after 02d | contracts; `packages/ads` |
| 04b | tables, core/keep.ts and `noteAsset` in core/owned.ts: not beside 10d or 07b |
| 07c, 10d, 05d, 02b | platform-fees/; core/{owned,context}.ts; core/alarm.ts and 4118; fixtures |
| 07d beside 10d | ports, core/needs.ts, changes/checks.ts, report/ |
| 15b beside 13, once 02b is closed | changes/; limits/guard-input.ts and core/objects.ts |
| 12b beside 13b | limits/budget.ts; limits/{share-left,ads-needs,cap}.ts |
| 08a, 08c, 08b in one lane, 09a, 09c, 09b in the other | the simulated platforms; core/ |
| 22b, 22c, 22d beside 21, once 20b is closed | sync/; changes/{decide,undo}.ts |
| 26b beside 27 | staff contracts; notifications |

29a has no partner any more: `proof` hashes all code, so a record made beside 25c to 27 is void once they are joined, and both long runs would come again.

### Reviews on `fable`/`high`

43 open steps: 02d, 04b, 07c, 07d, 13c, 09a, 09b, 09c, 10b, 10c, 10d, 11b, 11c, 12b, 13, 13b, 14, 14b, 15b, 15c, 15d, 16, 16b, 17, 17b, 18b, 19c, 19d, 20a, 20b, 21, 22b, 22c, 22d, 23, 23b, 24a, 24b, 25c, 26a, 26b, 28 and 31: the steps that owed a
second look before, and the six new ones that hold money or isolation. 14 and 22d stay (every step that books, reserves, caps or **reads** money); 09a stays because it decides that a pause whose answer was lost never counts as done. On `opus`/`high`: 01, 02b, 02c, 05d, 07b, 08a, 08b, 08c, 18a, 18c, 25a, 27, 29a, 29b, 30; of these 18c, 29a, 29b and 30 name what they changed on the money path (contract section 2).
33 and 32 have none, as before. `plan.models` has `fable` now, because the tool refuses a review on a model it does not list; the retry ladder could then name it for a **builder** at a third or fourth attempt: start that one on `opus`/`high`.
The commit trailer of plan.json names the session that runs the track now.

### Round two (the one round after the critics, 25 December 2026)

Every finding was held against the code, or tried on `@erp/ads` of `main` in a scratch folder. One rule each stands in TADS-contract.md; the briefs point to it.

| Correction | Applied where, or not because |
| --- | --- |
| C1 | **TADSS02d**: `spendEffect(input: GuardInput, change: Change): 'lowers' \| 'raises' \| 'neither'`, used by `judge` itself. Computable for a caller: `openLedger` builds all from the input (built and run in a scratch copy for all action kinds at Google and Meta: `lowers` exactly where the basis `safety` allows). Contract 13. The trick is gone from 15b, 15c, 10c. `exports.test.ts` gets two names: its own head asks for it |
| C2 | contract 16; 25a, 02d, 02c right after 01, `tads-checks.mjs only <step>`. For it the change of the report left 25a (to 07d), and the test over both text packages left 02c (to 07b, which adds the dependency). DECISIONS lines wait in the report for 07b |
| C3 | `notKnown` in four answers (contract 14; 25a, 12b, 25c); NOT MET in 33 and 32 while TADY's quote has no tax |
| C4 | 33 |
| C5 | the table "Asked by …"; types earlier: 07b (facts), 07d (check of the claim), 02d |
| C6 | finding right (Q41.1130 asks for accepted terms alone). `chargeRefusal`, one function for `start` and for every charge; `off` and `stopping` store only; one test per answer: 12b, 19d |
| C7 | `status` and `budget.get` gone in `restricted` with a list: **right**, and planned: `advertising.running` (25a, 19d, 25c). Running ads when restricted, shut, closed, module gone: the written rule Q41.1143, contract 8. `suspended`: no such state exists. The customer's own stop without the key: **planned** before (15b, 19c, 24b), now with its test in 24b and 25c |
| C8 | basis **true in `main`**: `transport/reduces.ts` `onlyReduces`, `connected.ts` `closedFor`; `send-wire.test.ts` "a pause or a removal at every billing stage", `managed.test.ts`. 24b, contract 8, SPEC Q41.1143 and decision 10 corrected in place. Interval 180, 60 or 15 minutes. **Attack case A4-20 said the opposite** ("no request is sent"): 24b changes it, stricter |
| C9 | 33 does not repeat the question |
| C10 | contract 12: five kinds can happen twice (cap, start, runner's pause, end day, cut); one test each in 15b |
| C11 | table of the waiting tracks; nothing of ours opens TADM2's gate |
| C12, C13 | below |
| C14 to C16, and B.10, B.12 | verdicts in "Asked by the bindings and the screens". C14: (1) one call `start` with terms and amount; (2) the tax by TADY's port and Stripe's preview, not by the adapter in `main`; `maxTotalMinor` held by the server; (3) and (4) taken |
| C17 | that table |

| critic-money | |
| --- | --- |
| 1, 2, 4, 7, 8, 12 | contract 12, as **one** rule in place of six patches: `limits/cap.ts` (13b), claim 15c, runs 20b, keys 15b. Causes `received:`, `lower:`, `share:` are gone: the cause is the state (`<received>:<spent>:<more>`). 1: a cancelled cap never was. 2: and n above the highest. 4: from 5 % only up. 7: 4 of 8. 8: `room`, with the fee. 12: a shut account. Tried over 200,000 generated days, six planted faults found |
| 4, narrower | a lowering cap is written at once only when the caps in force do not fit the money or another account is shut by it; a mere difference waits for the daily run. Else every spending of one account would lower another's cap, and after four of them pause it |
| 3 | right (tried: cap, bid, negative keyword, create, start without cost: `neither`, allowed at 0.01). Contract 13; a cap is judged by section 12 alone |
| 5 | contract 12, 20a, 20b, 23b. The kernel's causes are closed, so `last_day`, `no_end_day`, `cap_full` stand in `reason.code` |
| 6, 9 | contract 14, 12b (`budgetFacts`, a state with a frozen rate other than today's) |
| 10 | 10d |
| 11 | 07c |

| critic-design | |
| --- | --- |
| 1 | 10c, end to end in 16 |
| 2 | 14, 14b, 15c |
| 3 | 22b, `depends_on` 20b. **Differently**: no note is needed; after the reading 22b asks `nextCaps` itself and makes `end_days` due when it would write something |
| 4 | 22d |
| 5 | ALLOWED names eight files; `only`; 02c and 02d protect the rest of the kernel and its proof; 29a, 29b, 30, 31 protect `packages/ads` |
| 6, 7, 8 | 13; 22b; 18a, 18b, 13b, 08a, 10b, 07b |
| 9, 10 | contract 5, the table "side by side"; 29a's pair is dropped |
| 11 | **not applied**: 14 and 22d by C13; 09a judges a rule of stopping (a pause must never count as done by `fineWhen`) |
| 12 | contract 2, with the sentence for the handover note, which the session writes |
| 13 | order above; the ports are 07d and not part of 25a, because 25a must stay alone (C2); `core/context.ts` is 10d's |
| 14 | 01, 02c, 04b and the eleven steps with K1: one command beside the phases. **Fewer runs only in 01**, where `packages/db`, `packages/api-contract-admin` and `staff-roles` ran twice on one code in one gate |
| 15 | 33, 32 |

**Found in this round, by nobody asked**: the kernel refuses the first end day of a running managed campaign at Meta and LinkedIn too, not at Google alone (20b); `fineWhen` with `transient` would have let a pause count as done (09a); a label of a place is cut to 500 characters today (04b); A4-20 (24b);
a `set_end_day` between the end days of two ad groups "lowers" for the kernel and shows one group longer: `facts.effect` is null then (16).

### Round three (a second critic of contract 11 to 14, and D1 to D8; 25 December 2026)

Section 12 is written anew, not patched. Three ideas replace the exceptions: the cap stands in the platform's own counter; the rule reads the state alone, so no run is "the daily run"; a pause ends by the same question that began it.

| Finding | Applied |
| --- | --- |
| 1 counter grown since the reading | right (arithmetic repeated in the planner's model: 200.00 received, 30.00 spent since: 30.00 too much). **Differently**: the counter is read before the figures and stored with them, and the limit is that counter plus `moreMinor`; growth is then taken off by itself and nobody has to tell it. 04b, 07b, 10c, 13b, 22b; ask of the bindings |
| 2 a cap under a stop | right. Nothing is proposed under a stop; one that meets it is `cancelled`, so the key rule needs no exception. 13b, 15c |
| 3 `cap_full` that never ends | right. It ends when the caps fit. 13b, 20b, 23b |
| 4 "under way" | right, `isCapUnderWay` is corrected in 13b, the higher of two counts. **Narrower in one point**: a lowering cap that is simply being sent does not pause at once, only one in doubt, refused, without a place, or not applied after 15 minutes: else every refund would pause and restart all campaigns |
| 5 room of a lowered account | right in its first half (the limit before counts until a reading that began after the lowering). **Not applied: 60 minutes for the readings of all accounts.** Sum of limits less readings against money less readings only falls when an account spends, so an old reading of another account is on the safe side. Shown: both models ask an age of the raised account alone; no violation in 6,000,000 days and in 7,609 runs without refunds |
| 6 "a lower budget", the crash | right. Contract 14, `port_owed` (04b, 12b, 19d, 23), `above_wanted` |
| 7 later tries | right, TADY's alone: ask 3; NOT MET until then (33) |
| 8 crossing | right. Contract 14, 19d, 23; ask 4 |
| 9 one platform's key back; newer terms in `starting` | right. Contract 14, 19d, 19c |
| 10 the daily step lost | right. **Differently**: no mark `daily`; the step is allowed once a day by what was sent today, in whichever run |
| 11 six hours | right. 23b |
| 12 the grant of `running` | right. 25a, 25c |
| the transient after a refund | named in contract 12 with its bound: until the next run, claim and one request; 15 minutes when a cap hangs, then the pause |
| D1 | 07c |
| D2 | need `confirm_total`; contract 14; ask 6 |
| D3, D8 (1) | one sweep: `named()` of the door over 874 requests of the recorded fixtures of the five wires, Google's of pull request 228 beside those of `main`. Missing were `billing_setup`, `account_budget`, `extension` (Microsoft's phone), `call_to_action` (in no fixture yet, only in the door's list). Table and test: 10d |
| D4 | table in contract 8; `every-stage.test.ts` in 24b; 31 |
| D5 | 26b (`changes.list`), our only list that pages by time |
| D6 | 25a (form), 26a (`staffDisplayNames`), 26b |
| D7 | the table above; (3) by one server function, not in `spendEffect` |
| D8 (2) to (7) | 10d, 10b, 08a, 14; 07b, 17, 14b; 09b; 22d; contract 15 |
| `deleteTenant` | lies in `lifecycle/delete.ts`: 01, 24b, contract 5, `tads-checks.mjs`; the handler `tenantsDelete` stays in `procedures/delete.ts` |

**The two models.** The planner's, in events, with truth, counter and figures apart: 6,000,000 days, 0 violations; planted and found: the limit before a lowering forgotten, the new value instead of the higher, the fee left out, no room, no lowering for another, lowering from 5 %, shut account waits for a payment, `cap_full` never ends, no pause in doubt, a cap under a stop, a cancelled row
keeps its key, the live counter. The critic's, in minutes (`nr3.mjs`): 5,881 runs with refunds and stops, 7,609 without, one minute each. Without refunds nothing above the money; with refunds at most 11 minutes; no account still shut at the end. Changed in the critic's: its judgement (rules 2, 3, 6), the stop at the claim (`cancelled`), the end of `cap_full`, a refused cap again after 60
minutes, the run after a reading asks for all accounts, and its list of events, which got refunds and stops back; its measures of "over", "shut" and "repeat" are untouched, and one was added: the same without leaving paused accounts out, up to 21 hours, which is a cap that stands high while its campaigns are paused. Two notes remain there and are meant: a cap the platform refused leaves the account shut for 60
minutes to the next try, and a step from 5 % that was written and not sent is cancelled when the wanted amount has changed.

### Round four (P1 to P11, 25 December 2026)

| Point | Verdict |
| --- | --- |
| P1, P3 | taken: 07d (`registerBalance` with `read` and `refresh`, `askedAt`), **13c, a step of its own because 15c was full** (`protectionOf`, `RAISE_READING_MINUTES`, `balanceRead`), 15c (held, `refresh` in the same transaction) |
| P2 (1) the counter falls after our limit | taken: contract 12, 5: a step whose limit is lower than the one that stands there now always leaves, a second one of the same change too, and for another counter. The sentence of 5cad60ddc ("nothing is sent before a complete reading") held a lowering too: it now holds raises alone. 10c, 13b |
| P2 (2) the newest reading | taken: every judgement stands on the newest complete reading, the claim's too; the reading is due when the counter begins anew by itself. 07b, 15c, 22b |
| P2 (3) no limit there | taken: `withoutLimit` is a fact of the binding; "leaves 0" was wrong where none means endless. No start before the cap is applied and works (`worksAfterMinutes`); a refused start waits. 07b, 13b, 16b |
| P2 (4) figures behind the counter | right, and it was a fault of round three: its proof took the figures as read after the counter, not as late. Taken: spent is the higher of the figures and base + counter. 07b (`figuresLagMinutes`), 13b, 22b |
| P2 (5) below the least limit | taken: `leastLimitMinor`; contract 12, 7: pause at once, nothing written, nothing tried again. 13b, 20b |
| P4 | taken: contract 8, 24b (`jobs-account.test.ts`), a line in each step that defines a job, 31, 33 |
| P5, P6, P9, P10 | contract 1 and 4; 32; 15c (the two nulls) |
| P7, P8 | taken in round four with raw texts of the platform; **taken out again in round five**: while the platform is not confirmed every cap waits |
| P11 | `autobuild/LANE_2.md`, `autobuild/steps/lane.mjs` |

The models were run in round five, which corrects this rule; what is written there holds.

### Round five (the models run on the rule, the ruling on units, cases 6 and 7, the cap that waits; 25 December 2026)

Contract section 12 is written anew as one rule once more. What the models and the rulings changed in it:

| What | Found by | Now | Steps |
| --- | --- | --- | --- |
| **The key**: somebody takes the limit away at the platform, the same cap had the same cause (`<received>:<limit>`) and was never written again | planner's model | cause = last applied cap, limit that stands there, limit to set | 15b, 13b, 20b `limit-taken-away` |
| **A counter that fell and has grown past the last reading** was not seen | planner's model | figures above base + counter mean "began anew" too | 13b, 20b `anew-unseen` |
| **Another account's raise** used the money of an account whose counter had just begun anew | planner's model | no raise and no start of any account of the tenant while one base is not settled | 13b, 15c |
| **The replaced limit while a lowering is in doubt**: a reading shows the new limit, the old one still works | critic's model | the replaced limit counts from the moment the cap leaves until `worksAfterMinutes` after it was found applied, and as the step read it there | 13b, 20b `replaced-in-doubt` |
| **A start after somebody took the limit away** left on a reading of 46 minutes | planner's model | a start needs a cap reading of at most 60 minutes, and the binding's check reads limit and counter anew | 15c, 16b |
| A pause although the new, lower limit already stood there | critic's model | the pause asks what the account *leaves*, not what it may leave | 13b |
| **A cap that waits** (ruling (a)) | chain session | the row's age, not its reason: at once or minute 12; the clock is taken over by a changed amount; every reason in a table | 13b `capPause`, 20b, 23 |
| **Who wakes at minute 15**: nobody did for a cap that was never sent; "every minute" stood only for one under way | ruling (a), 2 | `end_days` is due every minute while the caps do not fit; the watch is the second net; a run that dies costs 10 minutes more | 20b, 23 |
| **Units** (replaces P7, P8) | TADR | while `confirmed()` is not `true` every cap waits; no raw texts are kept or compared. Seen in the code of `main`: `readCap` (ads-wire-meta/src/accounts.ts) reads whole smallest units, `capText` with `toDecimalText` (change.ts, money.ts) writes whole units with decimals; Google (`src/cap.ts`) proposes one field and reads another; Microsoft, TikTok and LinkedIn have no cap in the wire | 04b, 07b, 07d, 10c, 13b, 13c, 15c, 17 |
| **A reading while not confirmed** would show a limit ten times too low, and the room went to another account | planner's model | such a reading gives the figures alone; the last confirmed limit and counter stay | 13b, 22b |
| **A counter that begins anew while not confirmed** was never seen: the caps stood above the money until the fact came back (measured: 41 hours) | critic's model | another id or a lower number is looked at all the same; the limit then counts as untouched, so the pause follows | 13b, 22b, 20b `not-confirmed-counter-anew` |
| **Case 6** of TADF2 | TADF2 | TRUE. A step that left keeps the facts it left with; the newest reading holds for claims and new steps | 10c, 17, 20b `doubt-then-grew` |
| **Case 7** of TADF2 | TADF2 | TRUE, and the base does it: at the first complete reading, when nothing of ours ever ran, figures less counter, also below 0; else 0 until the counter stood still for the lag | 13b, 20b `older-counter` |

**The verdicts of round four, read again.** P2 (1) a lower step always leaves: **narrower**, only while confirmed. P2 (2) the newest reading: **narrower**, not for a step that left. P2 (3) no limit there: stands, **with** the live look before a start. P2 (4) figures behind the counter: stands, the base may be below 0. P2 (5) below the least limit: stands. P8: **replaced** (above).

**Planned tests that go, and what stands in their place.** These were tests of a mechanism nobody has built; no existing check is touched. Gone: the table of `capEffect` over raw values (`1000` against `999.99`, `1e3`, another field) in 13b, `cannot-say-it-lowers` in 20b, the raw texts read back in 10c and 17. Instead: "a cap never leaves while the platform is not confirmed, whatever the two numbers say", with Meta's numbers higher, lower and equal and the fact going away between writing, claim, sending and reading back (13b, 10c, 15c, 20b `not-confirmed`).

**The models, and what is still missing.** Files of the planner, not of the repository: `mine4.mjs` (events; truth, counter and figures are three numbers) and `critic4.mjs` (the critic's, in minutes, 3 days a run; 18 marked changes; its measures "over", "shut", "repeat", "daily cap cancelled" and LITERAL are kept, "over" is now measured on the truth and only while campaigns run). All runs at low priority, one at a time.

| Model | Run | Result |
| --- | --- | --- |
| planner's, the rule without the reading while not confirmed | 600,000 days, seeds from 1 | 0 violations |
| planner's, the whole rule but for "judged at the claim by what it is now" | 200,000 days, seeds from 1; 830,208 days, seeds from 2,000,001 | 0; **4 days with a violation: "a raise let out more than there is" once (9.65), "a raise after a new counter" three times (at most 36.75)** |
| critic's, the same rule | 2,625 runs, 35,466 events, seeds from 3,001 | after a refund at most 29 minutes with campaigns running, after a new counter 84, with a pause that cannot be sent 240; nothing above without either; no repeated writing, nobody shut |

Minutes above the money after a refund, by what alone held the lowering cap (critic's, the same run): nothing 4; applied and not at work yet 21; not confirmed, the least time between two changes, breaker, plan or stage 2; in doubt 8; lock lost 13; another change under way 14; job did not run 14; sign-in expired: until it works again (111).

**The 4 days and the later 6** are read in round six; they ended this form of the rule.

**Planted faults found** (planner's: 100,000 or 700,000 days; critic's: 900 runs): the platform's fact ignored; asked at the claim alone; a reading believed while not confirmed; a counter that began anew while not confirmed; the newest reading for a step in doubt; the base left out; the base taken while figures lag; figures alone as spent; a new counter as money back; raise right after it, of this account, of another one; figures ahead of the counter not looked at; the live counter; the replaced limit forgotten, also in doubt, or taken from our books and not from the platform; the higher of two; room; fee; other account; 5 %; shut; cancelled; stop; the old and the counter's cause of the key; `cap_full` that waits for a cap; no pause, none in doubt, none while not confirmed, **none for a cap that waits (above the money for 190 minutes and more, instead of 14)**; nobody wakes the run (39 instead of 13); a known wait treated as an unknown one (14 instead of 2); start without a cap, start without the live look; "no limit" as nothing; a lowering blocked by a new counter.
### Round six (the counter that begins anew: a simpler rule; 25 December 2026)

**Why again.** On the last text of round five the planner's model still had 6 violated days in 1,549,667. All six are one of two kinds:

| Seen in the trace | Why the rule was wrong | Now |
| --- | --- | --- |
| two accounts are lowered, a reading comes one minute later, both still spend under the old limits for 14 minutes, the third is raised with that room (8.61 and 9.65) | the old limit was forgotten when its 15 minutes were over, although the reading had been taken while it still worked | a limit counts until a reading that **began** after it could not work any more |
| a counter begins anew, while its new base is awaited it does so again and grows to the very value it had (3.00 to 36.75) | the base was worked out while ads ran; "the counter stood still" was believed though it had moved twice | a base is made only when **nothing has run** for the lag; a sign pauses the account until then |

**What went out of contract section 12:** the wait of a raise after a new counter, the base worked out from the counter as first seen, "the counter has stood still for the lag", the higher of figures and base + counter, the counter reckoned from figures while not confirmed, "untouched" limits, three separate sentences about which limits count, `stillSince`, `newAt`, `newMinor`. **What came in:** one sentence about limits, one about the base, one sign with one consequence, and the argument in five steps.

**What it costs a customer.** Usual case (the counter only grows): nothing; no step waits longer than before. Rare case (a person resets the count, a new order or account budget while ads run): that account stands still for about 70 minutes, about 90 when its cap must be lowered first; before, it went on and could spend twice what it had. The first cap of an account, where Meta may count anew, costs nothing: nothing has run yet.

**Not in the models:** a person who raises or removes a limit at the platform while ads run (they do it only while nothing runs). By the argument the limit counts from the next reading; until then the money of that act is out, as with a refund.

**When a managed account has spending before our figures begin:** we open these accounts, and nothing of ours runs before the first complete reading and the first cap. So only an account staff made or used at the platform before it was taken on (TADM), or one whose counter reaches further back than the figures; what was spent there before is not the customer's, and the base takes it out. Accounts a customer brings are connected and have no cap.

**What no rule can do.** A counter that falls and grows past its last value between two readings shows no sign: same id, not lower, and the figures come up to 60 minutes late. A raise in that hour adds nothing to the fault, but what the counter lost can leave once more, until the figures show it. The models count these apart (planner's: 9 raises in 30,000 days that are full of such falls, at most 35.11).

**"Daily cap cancelled by an ordinary run" (145 and 141)**, read: no money and no customer is harmed, a cap that was not sent is replaced in the same run by a new judgement. Two causes. (1) Two raises written in one run counted the same room; the second was refused at its claim and came again after the next reading, so a step of 5 % came up to an hour late. Ended: a cap written and not sent counts for the others. (2) Money, a split, a reading, a limit or the unit changed before it was sent: right as it is. The critic's model now counts (1) and (2) apart: "though nothing changed" must be 0.

**Results so far**, on the new rule before its last two corrections (a written cap counts only while it is not above its share; the measures below):

| Model | Run | Result |
| --- | --- | --- |
| planner's `mine5.mjs` | 30,000 days from seed 1; 586,845 days from seed 2,000,001 (the seeds in which the old rule failed) | "a raise: more than there is", both kinds, "started above the money", shut, repeated, not confirmed, in doubt: **0**. 25 days were reported by two measures of time: a small correction of the counter had just been found and the lowering cap was not at work yet, which (2) allows; both measures now give it those 15 minutes |
| critic's `critic5.mjs` | 2,147 runs of 3 days, 28,961 events, from seed 1 | "a raise: more than there is" and "a sign and no pause": **0**; after a refund at most 29 minutes, after a counter anew 61, where the pause cannot be sent 171; stood still for a sign 323 times, on average 94 minutes with every other hindrance of the model in the way; repeated writing 96, **a fault of the new sentence about written caps, corrected since and not run again** |

**Missing**, about 20 minutes under the machine's lock, held by the full verify of TADSS02d: `bash autobuild/reports/cap-models/missing.sh <folder for the outputs>`: three runs of the planner's and four of the critic's on the last text, then every planted fault in both (new: a base made while something runs; each of the three signs not looked at; a sign without a pause; a sign that never ends; an old limit that still worked when the reading began; a written cap left out). **Until "more than there is" is 0 in every kind, TADSS13b, 15c and 20b are not built.**

### Warnings of `validate`, answered

15a and 11a: ten "Done when" items, both done. 13, 02c, 02d, 29a, 29b, 30 and 31: protected paths that are not in this checkout: `fixtures/guard-input*` is made by 02b before 13; the paths of `packages/ads*` come with the merge of `main`.

### Not settled

- TADY's three functions (the ask above), the tax before a charge among them; until then the quote says "not known yet", the card is not charged, and the closing report says NOT MET for "what it costs with fee and tax" (33, 32). What a renewal does when its tax rises: TADY.
- How long a pause takes after the feature key is gone: up to 180 minutes, because nothing tells us of it before the next watch.
- That the policy of the read-only stage never takes `advertising.running` away holds by the code of today (`LOCK_EXEMPT_FEATURES` keeps `core`); TADU1 asks the owner of that policy too.
- The rate of Washington at TikTok and Microsoft (10.70 % is the highest in the state's list of quarter 4 of 2026: Edmonds, Lynnwood), Alaska's, and which address our company has.
- Meta's fee page gives a plain fetch no text: its rates rest on the reading of TADF2 and the chain session, the change in Turkey on 1 January 2027 (2.5 %) on theirs alone. Whether Meta's `spend` holds the fee: only a bill shows it (TADF2-9).
- Whether the country a platform reports is the one its fee goes by (`known: false` at Meta and TikTok); LinkedIn has no usable split, so all its spending is unassigned.
- LinkedIn's 5 % is caution, no page names a fee.

## For the waiting tracks

Paths without a folder are below `packages/server/src/advertising/`. `index.ts` exports them with TADSS25c; a track that builds earlier imports the file.

| Track | Builds on | Fixed by |
| --- | --- | --- |
| all | `core/clock.ts` `adsNow`; `core/alarm.ts` `adsAlarm`, `setAdsAlarm`; `ADS_ALARM_CODES` (`@erp/db`) | 07a (done); 05d |
| **TADM** | `accounts/managed.ts` `registerManagedAccount`; `accounts/life.ts` `setAccountStatus`, `setManagedFacts`; `limits/split.ts` `openLimit`; `limits/share.ts` `budgetShareChanged` | done |
| | `changes/stop.ts` `stopIn`, `endSystemStop`, `pauseCampaign`; `limits/guard-input.ts` `buildGuardInput` (one object; its own port `registerHeldFunds` goes in there); `limits/share-left.ts` `shareLeft` (**after** the platform's fee); `limits/cap.ts` `nextCaps`, `capMayLeave`; keys: contract section 12, which TADM tests from its side | 15b; 13; 13b |
| | `platform-fees/fees.ts` `mostWithFee`, `dearestRatePpm`, `registerOurPlace` (TADM gives our company's address); `platform-fees/summary.ts` `platformFees` (beside the invoice, for its alarm) | 07c; 22d |
| | `core/needs.ts` `registerNeeds`, `AdsNeed`; `watch/lifecycle.ts` `advertisingSettled`. TADM corrects its own screen types; its `lookAgain` waits for `status.accounts` | **07d**; 24b; 25a, 25c |
| **TADI** | **`core/lead-task-port.ts` `LeadTaskPort`, `registerLeadTasks`**: `holds(db, { accountId, formId, taskId })`, filled from its own table; until then the answer is no. A request for the file names the form as `lead_form` and the task as `task` | 10d |
| | `core/send.ts` `readWire`, `callWire`, `ReadEnv`; `core/owned.ts` `noteAsset` (kinds `dataset`, `lead`); `accounts/routes.ts`; `report/outcomes.ts` `registerOutcomeFigures` | 10b; 04b; done |
| | `core/context.ts` `wireContext`; `core/needs.ts` `registerNeeds` | 10d; 07d |
| **TADR** | the rows "TADR" of the table "Asked by the bindings and the screens": `binding.ts` whole with `markWrapped`, `bareOf`, `facts.{effect,foundPlaces,places,account}`; `spendEffect`; `changes/checks.ts`; `core/{steps,order-of-steps}.ts`; `core/apply.ts`; `test/advertising/sim/`; contract section 15 | 07b; 02d; 07d; 09a, 09c; 10c; 08a, 08c, 08b |
| **the bindings that set a cap** | the rows "our ask of them" above: `capCounter`, `limitMinor` | 07b; 10c; 22b |
| **the five bindings** (TADG2, TADF2, TADB2, TADT2, TADL2) | `binding.ts`: `AdsBinding`, `ApplyStep` with `ObjectId`, `ApplyFacts` (`account` always, `places`), `placeFound`, `countrySpend`; `core/refuse.ts` `refuse`. **A binding never registers itself**: TADR's `platforms/index.ts` does | **07b** |
| | `facts.account.shareLeftMinor`: the reserve is off already, 100.00 at 5 % is 95.23; `platform-fees/rates.ts` is the only table | 13b; 07c |
| | a cap: `moreMinor` is `shareLeft`, a second one of a day has a key of its own; the cause "share used up" is a line of `watch/resume.ts` | 20b, 15b; 23b |
| | from TADK's point 8: Microsoft: more than 100 places wanted and left out together do not fit one request; TikTok: amounts in HUF, IDR, TWD; Meta: amounts that round to 0, an ad with a form **and** a phone; Google: negative keywords on Demand Gen: each refuses with a code of its own (`refuse`) | theirs |
| | **the guard "United States only" stays until the chain session lifts it** | - |
| **TADO** | `changes/stop.ts`; `tools/ads/platform-switch.mjs` and its functions; staff forms `api-contract-admin/src/advertising/{schemas,tenant,changes}.ts`; `limits/exposure.ts` `exposureCents`; `platformFees`; the alarm codes | 19c; 19b (done); 25a, 26a, 26b; 15c; 22d; 05d |
| **TADP** | `changes/propose.ts` `proposeChanges` (basis `policy`); the list `CLAIM_CHECKS` in `changes/checks.ts` (its pace goes after the watchdog's look); `runnerBasis` for a policy that acts twice on a day; `plans/launch.ts`; `report/figures.ts` `figuresOf`; `changes/refused.ts` | 15b; 07d, 15c; 18b; done; 20a |
| **TADQ** | the module `advertising` of both contracts and the staff router; `core/clock.ts`; the domains `savePlan` accepts (`plans/context.ts`) | 25c, 26a; done; 18a |
| **TADX** | `proposeChanges` with the basis `test` (`<uuid>:<n>`); `figuresOf`, `outcomesOf`; its line in `changes/checks.ts`; its line after a complete daily reading in `sync/figures.ts`; `paused_by` `policy` is not started again | 15b; done; 07d; 22b; 16, 18b |
| TADY | `funds-port.ts` (unchanged); **`funds-view-port.ts` `FundsViewPort` (`quote`, `setBudgetUpTo`, `openCharge`), `registerFundsView`**; `registerNeeds` for `pay`; `chargeRefusal` before its own monthly charge; its router mounted as `funds` | done; **07d**; 07d; 12b; 26a |
| **TADV** | `report/report.ts` `adsReport`, `ReportRow` with `platform` in every row (both built). **TADV reads `adsReport` only as TADSS07d leaves it**: whole rows (`feeMinor` null when nobody knows it, `known`), `customersKnown`, `total`, `figuresReadAt`; until then it still answers an unknown fee as 0 and must not be published (ruling of the chain session, 25 December 2026) | **07d** |
| | the four events of Q41.1181, names and payloads in `events.ts`: `advertising.started { only }`, `.stopped { level, cause }`, `.change.applied { changeId, accountId, kind }`, `.limit.near { accountId }` | 27 (`started` is sent by 19d, `limit.near` by 23) |
| | `advertising.results`: the form in `api-contract/src/schemas/advertising.ts` is built; the handler, mounted | done; 25c |
| | `packages/server-admin/src/advertising/switch.ts` `platformSwitch(tx, input)`, `platformSwitchOverview`, and `tools/ads/platform-switch.mjs`: TADV adds its four commands to the closed list. Its migration is **4193** (4192 is TADR's), which replaces the 4192 of its Q41.2030 | done (19b) |
| TADU1, TADU2 | the forms and unmounted contracts; the handlers | **25a**; 25c, 26a, 26b |

**Asked of TADV and the screens by the review of 25a (25 December 2026):** TADV's public report (Q41.2010) writes `feeMinor: number`: it must be `number | null`, and its rows carry `known`. TADU1 shows a null fee as not known, in the row and in the total.

**Lead subscription (25 December 2026, for TADI and TADF2):** `AdsBinding.leads.subscription` has `read` (what to send to see the Page's notices) and `next` (nothing, subscribe, need); in `subscribe` the input's `seen` is opaque and handed on unread. Step 07b.

## Replan of 29 December 2026 (after the merge of main)

`main` 4117a9995 was merged (`reports/TADS-merge-main-2.md`; its review wins over it). Each correction was read against the code before it was written. No "Done when" item was dropped, no model, effort, check or dependency changed but for the two steps added below. TADSS10d was issued: its corrections went to the orchestrator as text.

| File | What changed |
| --- | --- |
| contract | section 3: `advertising/platforms/**` is TADL2's; 4: undo block, count baseline; 5: 13 databases, the export's two files, six exported columns without a writer, assistant rows; 8: the four values of `account`, two jobs that settle, schedules and sleeping databases, reads without the features; 12: only where the new reading of the cap rule comes from; LinkedIn's stricter door |
| `tads-checks.mjs` | `ALLOWED`: the two export files added, `advertising/platforms/**` taken out |
| 04b | what the customer gets of the new table and three columns (rate, fee and two marks left out); counts and lists of tests after the merge |
| 05d | where the test of the lock order is, and that its last group fails beside another run; `claim_check` is raised from the claim's catch |
| 12b | the three open points of the money's view: the month's tax, a renewal above `maxTotalMinor`, the reason of a null tax. A total not known or higher than agreed: nothing charged, nothing started, and the answer says so |
| 14, 16, 19d, 20b, 24a | the job's `account` is written now: `records` (20b: this line alone) |
| 07e, 07f | new: the two reads the door lets out without the features (below) |
| 10b, 17, 19c, 22b | a read-back names its change, a read of figures its purpose |
| 22d | without the keys no spending by country: the day is `unassigned` |
| 19c, 22b | `advertising.pause` and `advertising.read-figures` have `settles`; a case each for a closed workspace |
| 23 | `wakes` on a schedule: the every-minute schedules keep only the database of live advertising awake |
| 24a | `wakes` on the sweep; the rule for a deletion that waits for advertising |
| 24b | two closings, each with its place: our refusal in `tenants.close` before its transaction, our settling at the deletion's last question (`closeTenantUnless`) and no more in `deleteTenant`; the daily net for pauses; two "Done when" items more |
| 25c | a rule row of the assistant for each mounted procedure |
| 26b | `utcText` and `afterSql` are in this checkout |
| 27 | `advertising.month` waits; its name in the exact list |
| 28, 31, 33 | the closed workspace in K1; `account` strict; what the documents say about closing and sleep |
| 02b, 07c, 08a, 08b, 08c, 09a, 09b, 09c, 10c, 11b, 11c, 13, 13b, 13c, 14b, 15b, 15c, 15d, 16b, 17b, 18a to 18c, 20a, 21, 22c, 23b, 26a, 29a to 30, 32 | brief unchanged; the contract holds |

**Order.** 10d, **07e, 07f**, 04b, 05d, 15b, 02b, 13, 12b, 07c, 08a, 08c, 08b, 09a, 09c, then **09b, 10b, 10c, 11b, 11c, 14, 14b, 15d, 18a**, and only now 13b, the first that waits for the cap rule. The nine after 09c depend on none of 13b, 13c, 15c (dependencies and briefs read), so 24 steps can be built before the rule is needed. Everything after 13b hangs on it
through 15c; its order is as before, 18a left out. First stand the steps other tracks wait for: 10d (TADI), 04b, 05d, 15b, 13 (TADM, TADP, TADX), 12b (TADY). `autobuild/LANE_2.md` holds as it is for 07c to 09c.

**Two steps more, the same day (79 steps): TADSS07e and TADSS07f**, right after 10d. TADH is closed and left the decision of 23 December ("reads for a workspace that lost the feature") unbuilt, so the chain session gave this track the change of the door. Two reads leave without the feature keys, each for a purpose the caller names and the door checks; a read without one stays refused.

- **07e, the read-back of a pause under way** (`readBackOf`). The door knows the lowering from the workspace's own journal (`ads_changes`: `sending` or `unknown`, `open_step` set, this account, this campaign), not from the caller. Weighed against a note in the process's memory (gone after a restart, unknown to the next worker) and against the pacing windows (30 seconds, Meta alone).
- **07f, the spending figures of an own account** (`readsFigures`). The door has its own list of whole requests per platform for the levels account and campaign, and asks `platform.ads_routes` whether the account is still this workspace's: a row can outlive its account, a route given back cannot. Microsoft's poll and download name no account, so they leave only with a report of this account under way
  in `ads_reads`.
- **Reviews:** 07e has an ordinary one; the required one on the strongest model is 07f's and reads both.
- **Depend on them:** 19c on 07e; 10b, 22b and 24b on both or on 07f. 22c, 22d, 23, 24a, 25c and all after them through 22b. 22d does without: spending by country stays in, the day counts as `unassigned` (our cost).
- Changed with it: contract sections 3 and 8, briefs 10b, 17, 19c, 22b, 22d, 24b, `ALLOWED` and `ONLY`, a row in `SPEC.md`, two lines in docs/DECISIONS.md. `ALLOWED` also has the assistant's rule rows for 25c now. Both steps merge with TADR's edit: that one is in `fake.ts` and `page.ts`.

**30 December 2026 (order 1031): GitHub's run counts as a full run, and two joins (77 steps).** What stands above of 07f and 08b is now part 2 of 07e and the second half of 08c.

- **The full run is the session's**, no longer the builder's: here with `save`, or by GitHub with `tads-checks.mjs github <step> <sha>`. The order of the commands and what a commit before the gate changes stand in contract section 1. Every open brief but the issued 10d says it in its last "Done when" item.
- `github` asks for every job of `ci.yml` (15 names: static, eight parts of tests, verify, three of the browser, second-factor, e2e), ended and green, the newest run of each; `skipped` for `migrate` and `deploy` alone; and for the same code: the hash of our changed files in that commit, and no other code file that differs. `verified` takes both kinds of record and is as strict as before about a change after the run.
- `only` also reads every commit since the step was issued (`current.base` of state.json), whatever its first line says: a commit before the gate without the step id would have been invisible. `scope`, `free`, `attacks`, the hashes and `ab.mjs` see such a commit as they are.
- Self-test with invented answers of GitHub, in a clone in the folder for temporary files: `node autobuild/steps/tads-checks-github.selftest.mjs` (25 cases, 40 s; no test of the product, no database).
- **07e and 07f are one step, 07e**: the same four files of the door, one place in `sendForRow`, one required review that had to read both anyway. About 400 lines without tests; opus/high, review fable/high (07e alone had opus). Nobody outside this track waits for either.
- **08c and 08b are one step, 08c**: files of tests alone in one folder over the frame of 08a, five files that do not touch each other, the same kind of review. About 800 lines without their tests, estimated. Builder opus/high (08b was sonnet). TADR waits for all of them, so the join delays nobody. 08a stays: it makes the frame the others stand on.
- **Looked at and left apart:** 09a and 09c (two pure files and one kind of review, but both decide about money, they were cut for size on 23 December, and finished steps of this kind were 1,700 to 2,500 lines each with their tests); 10b and 10c, 11b and 11c, 14 and 14b, 14b and 15d (the same, with a database besides, and other tracks or 18a wait for the first of them); 04b and 05d (a review of money and an ordinary one;
  other tracks wait for each); 02b and 13 (13 is judged by what 02b wrote by hand before it: the gate between them is the point).
- Whole runs still to make: 55 before, 53 after, 10d in both; before the cap rule is needed: 24 before, 22 after. 33 has none.
- **Order now:** 10d, 07e, 04b, 05d, 15b, 02b, 13, 12b, 07c, 08a, 08c, 09a, 09c, 09b, 10b, 10c, 11b, 11c, 14, 14b, 15d, 18a, then 13b.

**30 December 2026: the plan against the real code of TADY** (`fbbadb9285`, closed, not in `main` yet). Contract section 17 is new and has the names, the differences and what the merge must do; the briefs point there.

| Point | What the plan held | What was added |
| --- | --- | --- |
| booking to the last day | every open managed account daily, with 0, and 0 for the day before the first | up to TADY's `lastDayOfStop`, counted from the moment the **money** heard of the stop; closed accounts too; one rule in two functions (22b, 22c), used by 23 and 24b; `isSpendOpen` on the real ledger is the proof |
| `share-port.ts` | the same port, and one optional member more (`look?`) | TADY's file stays; the merge adds that member to it (part 39, TLFM and TADO count on it) and to the text in TADY's test |
| the fee before `setBudget` | another fee is another version of the terms (`terms_changed`); the sum is held by `maxTotalMinor`; `setBudget` itself is not called | a last fresh reading right before the port, in one function of 12b for all callers; differs: nothing is changed, the new fee is shown; a lower budget holds with us at once and is told later; ask 7 |
| TADY-F7 | the repair in 04b, 07c, 13b, 20b, 22c, 22d; contract section 11 | replaced the same day by the owner's answer C41-1: see the next block |

Found on the way:
- **05d would have been undone**: TADY's 4173 writes the check of the alarm codes anew after our 4118. The number is 4177 now (free by board order 446), with both lists in it; `ALLOWED` of `tads-checks.mjs` knows this one file.
- **Collection can end without us** (a dispute, the key away for 7 days, a deletion). Nothing paused the managed accounts then, and what they spend after that is our loss: 19d, 23, 23b.
- `tenants.delete` asks after the operation is made, as TADY does (24b): a refusal before it would keep TADY's settling from ever beginning.
- TADY's two jobs `advertising.*` stand in the table of contract section 8, else the strict test of 24b would be red for them.
- The cap rule (section 12, 13b, 15c, 20b) is untouched.

**30 December 2026: the customer pays the country fees (C41-1), 79 steps.** Contract section 11 is written anew, as rules CF1 to CF12, each a test. It replaces order 545, 3 b.

| Step | What changes |
| --- | --- |
| 04b | three columns more: `ads_settings.country_fees_at`, `customer_minor`, `customer_rate_ppm` |
| 07c | `customerFees` (rounded down, only what is named) and `countryRates` |
| 12b | `termsFit`, `TERMS_GOES_ON_FROM`: which terms are enough for a start, a change, a renewal |
| 13, 13b | one sentence each: a booked country fee has lowered the money already; the reserve is the same for everybody. The cap rule is untouched |
| 19d | the acceptance is stored here, once; the switch, off; the owner's line in HUMAN_TODO |
| 22c, 22d | 22c: `spendMinor` stays the ads alone. 22d records the whole fee and charges nobody |
| **22e, new** | the kind `country_fee` in TADY's ledger (tenant migration 4118), who is charged, corrections, the seven attacks. After 24b; needs TADY in `main`; read on Fable |
| **25d, new** | the lines in `budget.quote`, `budget.get`, `results`, `tenant.get`. After 26a; 28 waits for it |
| 25c, 26a, 31, 33 | they point to it |

- **No step is cut.** 04b, 07c, 12b and 19d grow by a few dozen lines each, and none of them needs TADY; only 22e does, as 22c and 24b did before. 22e names its own cut should it grow past the bound.
- **TADY's port lacks a way for it**: its eight kinds have no place for a fee with an account and a country. The interface `FundsPort` stays as it is, because design 14.8 and two tests compare its text; the function stands beside it in `funds/index.ts`. Found while reading: in TADY's ledger every sum that comes back fills any loss of ours first, so a country fee charged too high could have gone into a loss of the ads instead of back to the customer. Each fee line gets a loss of its own (CF8); without country fees nothing changes for TADY.
- **Weighed:** charging it on top as a payment of its own (a second charge every month, for cents, that can fail) against taking it from the prepaid money (rule 1): the second. The day of the last acceptance (`terms_at`) against a mark of its own: `terms_at` moves with every new fee, and a corrected day would change sides. A row on each fee day saying who pays, against the ledger alone: both, compared by a test.
- **A correction of an older line, for the reader of this replan**: section 14 refused a renewal as soon as the terms or our fee had a new version. Then every customer who had not said yes to the new sentence would have stopped at its next renewal, against rule 4 of the session; and with a raised fee it contradicted A22. Now the table "Which terms are enough" decides.
- **What it can cost us** although the customer agreed: the fee is booked some days after the ad; when the money ends in those days, that part is ours. Closing the gap would need the fee not yet booked in `shareLeft`: a change of what 13b holds back, so not made here.
- **The proposed paragraph of the terms** stands in the brief of 19d, with both sentences on our percentage, and goes from there into HUMAN_TODO. (The first suggestion that stood here is replaced by it.) Our percentage on the part that goes to country fees: not taken, until the owner answers order 1108; see "Our percentage is on the ads only" below. The paragraph `limit` ("You never pay more than your budget and the fee") stays true.
- **Before the switch is set**: 22e, 22f and 25d in `main`, the line on TADU1's screen, and for each platform the live check of both halves of CF4.

**30 December 2026: review of this replan** (independent; `9264a44514` and `6ae7196fec`, read against `fbbadb9285`). **Verdict: it holds after the changes below; no step has to be planned anew.**

| Found | How serious | Changed |
| --- | --- | --- |
| "A renewal need not compare our fee, because TADY takes the lower one" is true of TADY's code (`chargeableFee`), but its "agreed" is the fee of the last call of the port, not that of the last accepted terms. The two can part, and a renewal would then use a fee nobody accepted last | must | contract section 14, 12b: the fee of the charge itself is compared with the accepted version; ask 8; an eighth case of the kit |
| 12b is built before TADY is in `main`, yet its brief imported four things from `advertising/funds/` | must | the fee is read through the port's `summary`, errors are known by name and code; what must be imported waits for 22c at the latest |
| Money that comes back after the refund lies in the ledger, and nobody was told | should | alarm `refund_left` (05d, 22c, 22e); also for lowered spending, where the gap was the same |
| A rate corrected late in our table would have raised days already charged, against "never backwards" | should | CF7, 07c, 22d, 22e: such a day can fall, never rise |
| A booked country fee lowers the money received without a refund, which section 12 does not know as an event; a cap raised meanwhile can be too high for a moment, and the campaign could be paused for cents | should, for the readers of section 12 | not changed there. Said in contract section 11 and 13b; 22e makes `end_days` due after each such booking |
| `known: true` says two things now, but the comment that authors of bindings read says one | should | 22d changes that comment |
| `ALLOWED` opened the files of TADY's ledger to every step | should | `scope` lets them pass only once 22e has begun |
| 22e left out a test of TADY's that names every column and kind | small | `ads-funds-tables.test.ts` is among its files |

- **Checked and right:** the names, signatures, thrown errors, events, tables and the kinds of TADY as section 17 has them; the days of `lastDayOfStop`, 7, 14 and 35; the renewal, which only fills up to the wanted budget; 4173, which writes both checks anew; the ten files in conflict; the counts of tables. 4177 (platform) and 4118 (tenant) are free in `main` and in every branch of the remote that was fetched here.
- **4177 is last only in a database that is built anew or has TADY's first.** A local one that got 4177 before 4173 loses our codes: it is rebuilt after the merge (section 17, 6).
- **Nothing was lowered:** no "Done when" item, attack case, check, dependency or model of a review; `tenants.delete` asking after the operation follows TADY's own order. Section 12, 15c and 20b are word for word as before; 13b has one bullet and one case more.
- **The three doubts.** A fee booked late that finds no money: our cost, safe for the customer, written in CF8; no question. Our percentage also on the part that ends as country fees: allowed by the present text ("of the advertising amount"), but the owner has to say it with the sentence (19d puts the question into HUMAN_TODO). (Ruled since by the chain session: not taken, order 1108; 22f.) Whether Meta's figure holds the fee: unknown until the first bill; until then `known` stays false and nothing is charged.
- **Left as it is, a choice between two reasonable ways:** `known` for both halves instead of a list of platforms whose figure was checked; the refund after a late return made by staff instead of by a job.
- **Order and size:** every step up to 13b can be built without TADY. 22e is the largest; its cut is named.

**30 December 2026: our percentage is on the ads only, one setting (order 1108), 80 steps.** Contract section 11, CF13 to CF15.

| Step | What changes |
| --- | --- |
| 04b | one column more: `ads_settings.percent_on_all_at` |
| 19d | `OUR_PERCENT_ON`, `ads` or `all`; what is accepted is stored with the acceptance; the finished paragraph for the owner and the lawyer |
| 22e | 4118 also makes the kind `fee_back` and the column `percent_on` ready |
| **22f, new** | which charge paid a country fee, and our percentage on it back into the prepaid money. After 22e, needs TADY in `main`, read on Fable. Not in 22e, which is the largest already |
| 25d | `ourPercentOn`, `ourFeeBack`, the staff's month; waits for 22f. The bound of what a budget can lose becomes 47.92 of 1,000.00 at 5 % and our 15 % (47.62 before), because what comes back is used again |
| 25c, 31, 33 | they point to it |

- **Weighed.** (1) A credit note at Stripe for each country fee: right for the books, but cents by card, a call to Stripe in every booking, and tax to be split. (2) A discount on the next charge: nothing comes back when there is none, and the next percentage can be another. (3) Taking less country fee instead: the line would no longer be the platform's rate. (4) **A shift from the fee to the media of the same charge**: chosen. Total and tax of the invoice stay, the customer has it at once, and TADY's refund pays it out without knowing of it.
- **Why `b × p ÷ (1 + p)`.** What comes back is advertising money whose percentage is paid. Spent on ads it needs none; refunded, TADY gives its percentage back with it. With `b × p` we would give our percentage back on it twice. Tried out in a small calculation beside the plan, 30,000 random histories with refunds and corrections: never more back than charged, and the customer never pays more than the percentage on the ads but for TADY's own rounding.
- **Why a constant and no switch in the staff app** (CLAUDE.md wants settings in the registry): the value is a sentence the customer accepts. Where staff could change it by itself, the terms would say something else than is charged. The owner's answer changes one value and picks one of two prepared sentences.
- **Not perfect:** see the brief of 22f, "What is not perfect". For the accountant (TADY-4): the invoice shows the fee as charged, the shift stands in the ledger alone.

**30 December 2026: review of "our percentage on the ads"** (independent; `1b991ceff1`, against `fbbadb9285`). **Verdict: it holds after the changes below.**

- **The formula is right and not circular.** One charge A at p: A + x = ads + country fee + what is left, and we keep A × p - x, which is p × ads exactly when x = b × p ÷ (1 + p). It does not matter whether x is then spent on ads, spent on a country fee or paid back with its percentage. By hand at 15 %: 115.00 paid, 0.64 and 0.10 back, so 114.26 = 95.23 + 4.76 + 14.27.
- **Wrong, repaired in 22f:** a country fee stayed tied to the charge that paid it, also after that charge had been paid back. Then our percentage was taken back from the customer although it still paid the country fee from another charge. In a model written anew for this review (40,000 histories, own refunds one charge at a time) 198 broke the brief's own sentence (3), and 1,942 with refunds and disputes made outside, by up to 1.08. With `bornBy`: none, and one by rounding. "Never too little" was therefore not true, and a builder could not have made the case green.
- **Wrong, repaired in 22e:** 4118 allowed `percent_on` in rows `country_fee` alone, but TADY's `planBooking` copies the whole entry into the `absorbed` row: the booking would have been refused whenever the money did not cover the country fee. The check names both kinds now, and 22f has the case on the real database.
- **The shift breaks no rule of TADY that was found:** refunds, disputes and the invoice add up `received`, `refunded` and `disputed` alone; the version a sync looks at is that of the charge's row, which nobody writes here; total and tax stay, both lines have one tax code. The money received rises only by a fee that was really paid and is still held. No loop: what decides leaves out the rows `fee_back`.
- **`syncOnce` as second caller is safe:** same change, lock of the funding first, no lock after it, worked out from the ledger alone, so a crash, a repeat or an overtaken answer changes nothing; it needs no feature key, as the sync itself.
- **A constant instead of the settings registry:** good enough, and written in CF13 and docs/DECISIONS.md: the value is a clause a customer accepted. Stored at the acceptance it never works backwards against a customer; after `all`, `ads`, `all` a day booked late can only be cheaper. "One number never has two values" could not be tested by a constant alone: a list in the test, which only grows.
- **The proposed paragraph:** four corrections in 19d. It is for accounts we manage alone; "add nothing to it" was not true with `all`; a correction upwards within 35 days was not said; money already paid back goes to the customer. The owner decides alone, he is a lawyer.
- **22f:** size, dependency, model of the review, `scope` and one migration shared with 22e are right (its check: above); nothing was lowered. `bornBy` makes it larger by one pure function.
- **Left as it is:** after a partial refund or dispute made outside the percentage can stay with the customer, in its favour; the invoice keeps the fee as charged (TADY-4).

**For the orchestrator, before it issues a step:**

- Section 12 (board order 1011): give its readers the event "a country fee is booked" (contract section 11).

- 22e and 22f: only once TADY is in `main`.
- 05d: the chain session names the number 4177 on the board first. Better after TADY is in `main`; before it works too, with both lists in the file.
- 22c and 24b: only once TADY is in `main`. 12b and 13 can stand before it, with a fake that behaves as contract section 17, 4 says.
- 13b, 15c, 20b: not before the report of TADF2 (branch `claude/final-build-tadf2-a`) is taken into contract section 12 by a reviewed replan.
