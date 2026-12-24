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
