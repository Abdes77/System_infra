# Plan review, track TADM

Written by the planning agent. First round: three critics read the plan of commit `b6c322195` (58 steps): A completeness and
architecture, B step design, C model and cost. "Contract" is `autobuild/steps/TADM-contract.md`. The plan has 58 steps again: 17 free,
41 waiting. `node autobuild/ab.mjs validate`: no errors, no warnings.

## A. Completeness

- A1 applied. New step TADMS07b (after TADMS07; needs TADH and TADT) puts the three rows into `MANAGER_CALLS`, with samples in TADH's
  form taken from what TADT's wire builds. TADMS09b is gone. TADMS08b depends on it, so everything from TADMS08b on stands on
  TADT too. TADMS10 reads the rows, TADMS10r may mend them, TADMS22, 22r, 31 and 31r no longer name them. **Not joined to TADMS08a**: that is a
  simulator on sonnet, this a change to the manager's door on opus, and it can be built before TADS.
- A2 applied. All six named columns, and what a walk through every input of contract section 7 found besides: the instants of the last
  look and the last complete read on requests and deposits, `identity_asked_at`, `identity_wanted`, `close_tried_since`, `close_sent_at`,
  `min_in_minor`, `small_since`, `back_since`, `back_asked_at`, `back_asked_minor`, `unreadable_since`, `closed_by_hand_at`,
  `closed_at`. The table with who needs each is contract section 6, point 10; what comes from other tracks stands below it. "Since
  when the provider answers null" lies in `ads_advertisers`, the track's only table with one row per tenant.
- A3 applied. `transfer: boolean` in `TransferEntry` (contract 6.14, section 7), in TADMS07, 06b, 08b, 20a, 20c; the exclusions hold for
  rules 2 and 3, rule 1 looks at every row; one case for each in TADMS20a and 20c.
- A4 applied. Contract 6.18; the check in 4120 (TADMS03); `setIdentity`, `clearIdentity`, `noteAccess` with a check per column (TADMS16a); the
  proof written only for the id that was asked for (TADMS16b), with a test.
- A5 applied. Contract 6.17 lists what `beginAgain` keeps and clears; TADMS13a tests it on a row with every column filled, and fails
  for a column added later without an entry. Settled there: `hold` is cleared, and the old Page goes into `identity_wanted`, because its
  route went back with the old round. A claim also sets the counted reads back, not only `paused_seconds`.
- A6 applied. Contract 6.15; TADMS04 allows and tests the slot, TADMS05b never calls it gone, TADMS23b writes it.
- A7 (= B2) applied. `matchTransfers(accountId, rows, entries)`.
- A8 applied. `ads_slots_waiting` in 4121 (TADMS04), number and end in TADMS24, TADMS13c only puts the task. It needed one more
  rule: `ads_task_put` replaces `params` of an open task, although Q41.1260 says "raises `count` only" (contract 6.16).
- A9 applied, with a correction: the member stands in TADH's **brief** TADHS15 on its branch; the code of `sendManager` is not written
  yet there. Contract 6.13, TADMS01's list, a test per call in TADMS09.
- A10 applied. Kept in `platform.ads_managed_settings` under `tiktokTradeList`, written by `ads_trades_put` alone (4123, TADMS05b), read weekly by
  TADMS24, shown by `managedSettings.get` (TADMS26). Contract 6.19.

## B. Step design

- B1 applied. Contract section 3 holds the procedure. Eight pairs, neighbours in the plan, checked by the generator of the briefs: no
  dependency, no common file, no shared list in the second. A brief has `Beside: <id>` or nothing. `scope`, `verified` and `save` fail in the
  build phase without an uncommitted file (tried in a clone). Added to the procedure: `save --report` writes the line `Verify:` into the
  finished report; the diff is applied after `ab.mjs next`, which deletes an old report; the second builder leaves `docs/DECISIONS.md`
  alone, because both would write its last lines.
- B3 applied. `ChoiceInput`, `Choice`, `platformStates` in contract section 7; TADMS02b and TADMS13b point there.
- B4 applied. Contract section 7, TADMS20a, with its case.
- B5 applied. TADMS20b: a harness with a list of accounts; timeline 6 ends with `leftMinor` 40.
- B6 applied. TADMS20b: batches with their own seeds, each a test under 5 seconds; each planted fault found in both runs.
- B7 applied. `pnpm install --frozen-lockfile` stands before the tests in TADMS18a's gate.
- B8 applied. TADMS05 is now 05a (tasks, `4122`) and 05b (invoice lines, daily look, needs, trades, `4123`); `ads_need_put` and `ads_need_sum` left
  TADMS04. Contract section 5 has the decision, 05b writes the DECISIONS line, TADMS32's `Deploy:` names 4120 to 4123. `4124` is kept for kinds of
  `ads_due`, `4125` for a clock check.
- B9 applied. TADMS18b runs every `back` of `money.json`; TADMS18a leaves them out by name.
- B10 applied. TADMS04: `ads_slot_extra`, `ads_slots_waiting`, `ads_managed_setting`. TADMS05a: none, all take a tenant id. TADMS05b: five.
- B11 applied. Contract section 4; TADMS01a tries each page and quotes an error.

## C. Model, effort, cost

- C1 applied. `models` ends with opus; the four review steps are opus, high; contract section 1 tells the orchestrator to start these four on
  Fable at high under 70 % of the week, else on Opus with a line in `autobuild/FABLE_OWED.md`.
- C2 applied. Contract section 1, "The pause". First TADMS07 (TADT), then 07b (TADH, TADT), then TADMS01. No step needs only TADK.
- C4 applied. The review agents do not run `save`. TADMS31 lost KAD17 and KAD22 and keeps the planted fault. Beyond the finding: TADMS22
  lost KAD2 for the same reason; TADMS22r runs it.
- C5, C9 applied. TADMS20a and TADMS01a on sonnet, medium.
- C6 applied, with a consequence: a step nobody reviews may not connect TADI or TADA, which is a change to tenant isolation (`CLAUDE.md`). So
  TADMS31r connects them and is reviewed for it; TADMS32 only checks (`connects`) and stops when something came into `main` later.
- C7 applied. TADMS33 stands before TADMS32.
- C10 not applied. TADMS18a is about 520 lines with tests, TADMS18b about 350: 870 together.
- C11 applied. TADMS15a went into TADMS20a, about 750 lines with tests; if it grows, contract section 4 ("Size") says how it is cut.
- C13 not applied. TADMS08a is about 700 lines by itself and TADMS06b about 240, and 06b must stand before the door and beside TADMS11b.
- C14 applied. `tadm-checks.mjs steps` prints ids and titles; `part` prints the sections and points a brief names; NOTES entries are given by a
  `grep` that prints just the entry.

## Second look, 22 December 2026: six findings, all right in the files, all applied

1. Money, unclear entries. Contract 6.14 and 6.10 (`is_transfer`), `transfer` in `DepositFact`; TADMS03, 18a, 18b, 20c. A negative unclear
   entry has not come back until staff settle it, a positive one counts as put in. The history (100 paid, 160 out) is a state of
   `money.json` and a named history of TADMS20b. No brief said how staff settle such a row: `deposits.settle` does (TADMS20c the function,
   TADMS27 the procedure), and reading the entry again never undoes it.
2. Money, two transfers back of one amount. TADMS20a: for money back a `done` row without an id comes before any row in doubt; a
   DECISIONS line, because Q41.1242 says "nearest" for all. The mirror was checked: for money in each of the two rows counts in `putIn`
   whatever its state, so a wrong match cannot lower it. Cases in TADMS20a and 20b.
3. Isolation, the Page's state and proof. Contract 6.17 and 6.18, the check in 4120 (TADMS03), `setIdentity` and `clearIdentity` (TADMS16a).
   `identity_changed_at` is the one instant that may stand without a Page.
4. Counting who waits. `ads_slots_waiting` counts `held` rows after 24 hours (TADMS04); null params keep what stands (contract 6.16,
   TADMS05a), used by TADMS13c and TADMS21. Known limit: a slot does not know the reason, so a request long in doubt is counted too.
5. The size of a setting. `ads_managed_settings.value` at most 256 KiB, a check of 4121 (TADMS04).
6. A second claim of a deposit. Contract 6.17 names the deposit's columns (`reads`, not `missing_reads`); TADMS19b sets them back, `noteReading`
   writes `balance_since_minor` only in `sending` and `unknown` (TADMS18c).

## Asks of the binding specs, 23 December 2026

The specs of TADG2, TADF2, TADB2, TADT2, TADL2 (`origin/claude/specs-bindings`, bcb6f0144) and TADC (`origin/claude/specs-tadc-tadx`,
84ab3cdd1) were read for what they ask of TADM. No new feature key, permission, alarm code, table or column; the plan keeps its 58 steps.

1. `readBilling`, `linkBilling` (TADG2 Q41.1536): **refused here**, TADG2S13 adds them. They leave through the tenant's door, are no names of
   `askManager`, and do nothing while Google's `billingId` is null. TADMS03 only says that the counters TADG2 may use are not tied to a state.
2. `google_terms` (TADG2 Q41.1538): **refused here**. It is for managed accounts, TADG2 adds the code itself; a connected account gets the
   tenant need `lead_terms`. `smart_plus` for connected accounts (TADT2 Q41.1580): **taken**. Its subject is our `account_id`, against Q41.1202
   (contract 6.16; TADMS05a, 12a, 15b, 26). TADT2 puts the task. For TADT2: `ads_tasks_of` never shows a staff task, so waking a change when the
   task ends needs its own line in `tasks.done`; its try after 24 hours works without it.
3. `ourLegalName` (TADF2 Q41.1547, 7): **taken**, TADMS06a; `ads_managed_settings.key` has no closed list (TADMS04).
4. A payment portfolio (TADT2 Q41.1576, 5; TikTok, not Meta): **taken**, although TADT2 plans it, because the money hole is in files of ours
   and review 3 then sees it. Contract 6.21; TADMS15b, 19b, 22. TADT2S12 only proves it with the real wire.
5. "TADM's four extras" (TADT2S04): they were `listTransfers`, `transferRoom`, `closeAccount`, `listTrades`, as in Q41.1206. With point 8 there
   are five; TADT2 should say "TADM's extras".
6. A task `choose` (TADC Q41.1715): **refused**. It is a state of TADC's own table; its alarm `results_target` becomes a task by TADMS12b, staff
   answer with `results.chooseTarget`, and TADC ends the task.
7. Migrations: 4120 to 4123. 4124 only if TADMS01 misses the kinds of `ads_due` (TADS's plan has all nine), then with every kind in `main`
   (TADMS13c); 4125 only if TADMS10 asks for it. For TADC, TADI and TADX: 4122 rewrites no closed list, their specs say it does.
8. The chain session's rule: identities at TikTok for a managed account are listed through `sendManager` only and filtered before anything is
   shown or stored: **taken**. Until now no name, row or operation could read the list that Q41.1233 needs. Contract 6.22; TADMS06b, 07, 07b,
   08b, 09, 10, 10r, 16a, 16b, 17; attack cases M3-25, M3-26, M4-17, M4-18.

**A conflict, solved.** TADT2's Q41.1579, 1 would have moved `identity_authorized_bc_id` to the role `manager`, so that "`listIdentities` of our
BC" passes at the tenant's door. A second look at TADT2 against TADH's `783d0a829` confirmed that this shows every tenant's TikTok accounts,
and that point is struck. What the door answers at that commit was tried here on a copy: for a managed row the list passes when `owned`
says yes, a list of the kind `TT_USER` passes without `objects`, and our Business Center passes in the query of the ad create when `owned`
vouches for it. TADMS07b closes all three (M4-18). TADH may take the row or the entry of `DISCOVERY_SHARED` itself; 07b then writes neither twice.

## A closed tenant's account cannot spend again, 23 December 2026

Rule of the chain session, from TADO's work. Three new steps, 61 in all: TADMS05c (which accounts, 4126), TADMS07c (the door without a tenant) and TADMS24b
(the look). Contract 6.23 to 6.26, 6.28; TADMS04, 05b, 06a, 08a, 09, 10, 10r, 14, 15c, 23a, 23b, 24, 26, 28, 29b, 30a, 31, 33; cases M1-18, M4-19, M5-17, M5-18, M8-12.

1. **What each platform can do**, read from the wires: TikTok and LinkedIn can close, Meta can cap, Google (without invoicing) and Microsoft can do
   neither. There the daily look is the only net after the removal, up to a day late plus the platform's own delay of figures. No text says more.
2. **Removal instead of a pause: taken**, at every platform and not only where nothing else exists. All five wires have it. Google and TikTok call it
   final, Meta's is the archive ("nothing archived is set back"), Microsoft says "does not come back", LinkedIn starts a deletion. Past figures stay by
   the notes of Google, Meta and TikTok; the other two say nothing, so it comes after the last days are booked. A tenant that returns gets a new
   account anyway (Q41.1252). Against it stands Google's handing over: it moves before leaving. A removal does not keep anybody from making a
   new campaign, so the look stays.
3. **LinkedIn is closed after all**, 35 days later, against A24 and default 11 of the spec ("stays paused"): the rule of the money is newer and the wire
   can. The handing over was open there anyway. Final at the platform.
4. **Who sends.** Removal: TADS's change path, while the tenant's jobs still run. Cap, and everything after `force`, billing's closing and deletion:
   the platform's job from the slot. A cap before `closed` would need TADS's path, which takes no cap for a stopped account; it follows within
   the first look instead, and by then nothing is left that could run.
5. **Found on the way:** billing sets a tenant to `closed` without `tenants.close`, and its jobs stop. Leaving would never have run for it, and nobody
   would have looked. The look takes such tenants by `tenant_billing.state`, and `tenants.close` does not wait for jobs that cannot run.
6. **Found on the way:** the daily look borrowed the pace and the keys of a tenant with an open account; with the last one gone it stood still. It sends
   without a tenant now. Refused: `sendWire` with a borrowed tenant and a made-up row. It would have worked without a change in TADH's files, and it
   would have made "this account is this tenant's" untrue at the one place that keeps tenants apart.
7. **Price:** `tenants.close` of a tenant with managed accounts waits until the last figures are booked, some days as a rule. `force` does not.
8. **For TADO:** contract 6.25 is what it may rely on; it stands in 4126 (TADMS05c), the readings in it come with TADMS24b.
9. **For TADH:** nothing but `onlyReduces` (TADHS16e). The change of `sendManager` and `sendForSlot` are ours, in its files, after its merge.
10. **Known limit:** an account whose creation was in doubt when `force` ended it has no id in its slot. It is found by the daily list as `account_unknown`,
    and looked at only from then on, by staff.

**Review of this design: nine findings, all applied.**

1. Watched is the account, not the tenant (contract 6.24; TADMS05c, 10, 28; M1-18): an open tenant's closed account is looked at too.
2. A tenant that billing closed does not come back by itself (`0644_billing_notices.sql`). The pause is a time of grace of 30 days; then the slot gets
   `closed_at`, set to the day the tenant was closed, not to the day of the look, so that `since` and the days that are read do not move.
3. `since` is never null, and the days before the first look count (contract 6.25, TADMS05c).
4. `ads_slot_extra` inserts only (TADMS04, 15b). **One change to the finding:** it answers true again for the row it made itself, told by its missing
   `asked_at`. The job that found a second account runs more than once, and "false for any row" would raise `wrong_account` at each run. The
   attack was there already: M2-15 and M5-4.
5. `ads_watch_note` fills parent, currency and zone (TADMS05c, 24b). 6. An ended account that is seen again is looked at again (TADMS05b).
7. The tenant's row commits before the slot (contract 6.28; TADMS23a, 23b, 24). The sweep could not have written the slot: it runs as the client, and
   `ads_slot_free` would give the place back. So TADMS05c has one small function more, `ads_slot_closed`, for the tenant's own slot.
8. `keys_missing` (TADMS23b). 9. TADMS05c with 4126.

Found while applying: the check `free` knew no function `ads_watch_*` or `ads_closed_accounts` and would have refused the step; its list has them now.
Read again: of the steps before TADS this design changes 04, 05b, 05c, 06a (one cell, `later`) and 00 (its lists and one line of its test), no other.

**Open, for the chain session:** a tenant that has paid before and stops paying is never `closed` by billing, it stays `shut`. Its campaigns are paused, its
keys may be gone, so neither leaving after 90 days nor any look runs, and its account is open and not watched until staff act. The rule speaks of
closed tenants; whether `shut` is to count is not decided here.

Besides, from TADR's spec: `routeText` (contract 6.27; TADMS16a, 16b, 23a, 23b; M3-29) and `beforeMoneyIn` (TADMS19b), where TADR writes its own line. From
TADMS02b: Google and Microsoft both passed over is settled in TADMS13b, with "both" as the default.

## Open

- Sizes are estimates. TADMS03 grew by the columns of A2, TADMS16b has the longest rules of the track: both may ask for a cut.

## Replan after the takeover by chain E, 25 December 2026

(First round. What the second round below says otherwise wins: step counts, waves, who corrects the migrations, TADMS25, the write-off.)

19 of 64 steps were done and everything else waited for TADS. TADH, TADK, TADT and the wires are in `main` now, TADS and TADY are not. The
plan has 75 steps: 14 new, three moved out. Contract section 2, 4, 5, 6 (points 29 to 35) and 7 have what follows from it.

**1. What each step that is left waits for.** "Free" is meant strictly: a name of TADS or TADY makes a step wait.

| Step | Now | What makes the rest wait |
| --- | --- | --- |
| 07b | in work | - |
| 07c | free after 07b | - (`onlyReduces`, `registerPlatformStop` are in `main`) |
| 06b | free, whole | `WireIdentity` was the only name of TADS's file; a type of ours stands for it |
| 11b | free, whole, after 26a | `adsNow` in one line of a handler (TADMS12b) |
| 01 | TADS | it checks TADS |
| 12b | TADS | `setAdsAlarm`, `registerNeeds`, `advertising.status` |
| 08a, 08b | TADS | `test/advertising/sim` (`startWorld`, `startSim`), `adsBinding` |
| 09 | TADS; part: the tables of answers (14a) | `adsBinding`, `wire.ts`, `core/outcome.ts`, `accounts/rows.ts`, the simulator |
| 10, 10r, 17, 17r, 22, 22r | TADS | they review what waits |
| 13c | TADS | `ads_due`, `core/state`, the terms, `view(tx)`, `adsNow` |
| 14 | TADS; part: `afterCreate` (14a) | the claim's locks, `registerManagedAccount`, `withRoute` |
| 15b, 15c | TADS | `readPages`, `readWire`, `setAccountStatus`, `openLimit` |
| 16a | TADS; part: the Page's columns and access (16d) | `withRoute`, `tidyRoutes`, `stopIn`, `registerIdentityTaker` |
| 16b | TADS; part: the rules of the proof (16c) | `endSystemStop`, `setManagedFacts`, the connections' accounts |
| 18c | TADS; parts: the store (18d), need and cost (18e) | `buildGuardInput`, `ads_figures`, `view(tx)`, `ads_limits` |
| 19a | TADS | a port in `limits/guard-input.ts`; KAD2 |
| 19b | TADS; part: `afterTransfer` (14a) | the claim's locks, `ads_due`, the door |
| 20c | TADS; part: list, settling (20d) | `readPages`, the door, the job |
| 21 | TADS; part: write-off and its reversal (20d) | the facts, the claim |
| 23a | TADS; part: the order (23c) | the change path, `routeClaims`, `releaseRoutes`, the figures |
| 23b | TADS; part: the codes (23c) | `ads_accounts`, `ads_objects`, spending |
| 24 | TADS | the sweep, the door, `sync/pages` |
| 24b | TADS; part: the rules (24a) | `readFigures` read whole, the door, the simulator |
| 26 | TADS; parts: shapes (26a), tasks and settings (26b) | accounts, stops, the jobs |
| 27, 28, 29a, 29b, 30a, 30b, 33 | TADS | what they use or prove waits |
| 25 | both; part: the rule and the alarm (25a) | `ledgerSpendOf`, `compareSpend`, `setFundsAlarm` (TADY); figures (TADS) |
| 31, 31r, 32 | both | they review, repair and accept the whole |

**2. New steps, free now.** Side by side, with no file in common: 07c, 26a, 25a, 18d, 18e, 20e, 16c, 16d, 06b, 14a, 23c, 24a. Then 20d
(after 18d), 11b and 26b (after 26a), again without a common file. 06c joins them, because in the first half only such a step found that
two did not fit; then the run pauses. 16d (4120) and 25a (4123) correct migration files in place: join both, then rebuild the local
databases once.

**Not split off,** because it would be written twice or proves nothing alone: the simulators (their frame is TADS's), the conditions for
`open` (a dozen lines), the daily look's bounds, `held.ts`, the proofs, the documents. Not freed although it nearly could be: `tasks.done`
(its effects need the job).

**3. Screens.** The contract said since 24 December (chain C's line in `docs/DECISIONS.md`) that this track builds three. They are now
TADU1 and TADU2, tracks of their own for part 41's screens: a screen must not hold the pull request that nine tracks wait for, TADMS36
needed TADY, and TADS, TADH, TADO and TADY have screens on the same pages. The briefs stay with a line on top; the three entries of the
plan stand whole in `autobuild/steps/moved-to-TADU.json`, because `ab.mjs` issues every entry of `steps` that is not finished and knows no
mark for "moved". What was no screen in them stays here: 11b, 16e, 25, 26a, 26b, 26, 27. "I have done it" had no procedure anywhere:
Q41.1265 even says there is none. It is `advertising.details.lookAgain`, TADMS16e.

**4. The board.** 444: 07b makes the row and closes the path, TADT2S06 tests (6.34). 517 (3): 25a, 25. 545 (d): the key is TADK's
(`change.ts`, line 135), the basis TADS's; tests in 15b, 16b, 19b, 23a (6.32). 502, tax: 20e, 20d, 21, 29b (6.31). 494, digits: 19b
(6.35).

**5. The built money rules against tax**, by a script over 20,000 plain histories (tax 0 to 11 %, out of the balance or on top, figures a
day late): what was asked for was never above what was received plus what was written off. Two weak points, neither lets money out that
was not paid: `leftMinor` counts tax as if it could still lie there (spent 90.00, tax 9.00, balance 1.00 of 100.00: 10.00), so it is only
ever "at most"; and tax holds the customer's own funds until staff write it off, which is stricter than the default "tax is our cost".
`lossRoom` does not know how old a gap is: a write-off on figures that are late would let money be sent twice, so `writeOff` asks for
figures seven days complete (20d).

**6. `tadm-checks.mjs`** has one command more, `apart`: like `free`, but with `@erp/ads` and `transport/` allowed. Nothing else changed in
it.

**Open:** who bears a platform's fee and tax (the owner; default: we do). Whether TADMS25, and with it 31 and 32, may leave this pull
request too: they are all that still ties it to TADY.

## Second round of the replan, 25 December 2026: critics, TADM2, the merge

Two critics (29 findings) and the review of the merge 7b2c16c14 (7). **None is refused**; five are met another way than the critic
proposed. The plan has 79 steps: 19 done, 21 free (07b in work among them), 39 that wait for TADS, none for TADY.

**Money (critic 1).**

| Finding | Where it went |
| --- | --- |
| 1, 2 write-off cannot be computed, goes round the doubt rules | one rule, contract section 7 `deposit-gap` with its table; dated readings in `ads_balances.readings` (05d); 20e, 18d, 20d |
| 3 tax on top charged to the customer | **another way**: `net_minor` on the deposit instead of a row `loss`. The entry proves the tax, `putIn` counts the net amount, nothing can be booked twice or reversed by mistake, and `leftMinor` does not add it back. Out of the balance: the job, a week later, to 12 % of the spending |
| 4 `twin_open` for ever | from `now`, 20d |
| 5 the ledger | `counted_minor` and `ledger_minor` apart, why `ledger`: 05d, 25a |
| 6 old proof taken for a new one | `provedNow`, `staffAllowed`, step `prove`: 16d, 16a |
| 7 allow for another Page | `about` and `CONFLICT`: 26a, 26 |
| 8 the base of the month | `lowerBase` with signature and callers: 18d, 20d |
| 9 the bound hides a fault | two bounds, contract 6.36; 20e, 29b |
| 10 forty pressers | **another way**: a bucket of its own in `ads_pace`, which exists and counts over all processes: 16e |
| 11 a press starts a creation | `next_at` untouched, `done` without a write: 16e |
| 12 an entry made `failed` | 20d |
| 13 tax compared with nothing | `tax_unusual`, `knownTaxBp`, `accepted_at`: 05d, 25a, 25b |
| 14 Pages only staff can prove | 16c |

**Steps (critic 2).** 1 and 2: one step, 05d, before the wave: both migration files, the import, the lock file; so there is one rebuild
and not two. 3: 25a. 4, 9: contract section 7. 5: as critic 1. 6: 18e derives the first open day, checked against `guardChanges`. 7, 8:
16c, 16d. 10: 01 depends on 06c. Its price: a blocked free step stops the track there until a replan. 11: labels in 26a. 12: `views.ts` in
`packages/server-admin`. 13: 26a cut, 26c. 14: 16c and 24a on Sonnet; 18e and 14a on Opus, because they are money. 15: 07c, 11b,
`join.sh`.

**Scripts of the track.** `rebuild.sh` drops every name of `databases` in `tools/db/lib.mjs`; `lane.sh reset` makes the lane's cluster
anew from the seed. It refuses uncommitted work, a lane without a worktree, a name that is no number, a link anywhere in the path, a
server that lives, and a missing seed; tried on a made-up folder for each of these but the missing seed and the uncommitted work, which is
the old check. `join.sh` runs `apart` too. `tadm-checks.mjs`: `connects` without a name leaves TADY out; `attacks --complete` knows the
two cases of TADMS25 until 25b takes them.

**The rule of the write-off** was run before it was written down: the table of section 7, and 20,000 seeded accounts of 60 days with tax
inside, on top or out of the balance and figures up to 4 days late: 23,718 gaps, none larger than the tax that had really gone, and never
more asked for than the customer's bound. The script is not kept; 20e builds it as a test. It covers one account, daily readings and
deposits without doubt; doubt is in the table and in the model of 20e.

**TADM2.** autobuild/specs/TADM2/SPEC.md, six steps; `autobuild/steps/moved-to-TADM2.json` has TADMS25. The gate: the port in 25b (free),
asked by 19b (deposits) and 19c (one line in TADS's list of checks that may only refuse), attacked by 31; two planted removals, each with
a red test.

**The merge.** 1, 3, 4, 5: 05e. 2: 05e holds a deletion while money may lie at TikTok, so that the automatic one is safe from now on; 23b
then remembers the amount in the phase `check`, before `purge`, with named tests; it needs TADS's spending and could not be free. 6: 07c.
7: 05d.

**Warnings of `validate`:** `protect` names files that earlier steps create; 16e, 19b and 23b have ten items under "Done when": each is
one step, its parts share a lock or a transaction.

**Open:** who bears a platform's fee and tax (the owner; default: we do, up to 12 % by the job alone). TADM2 has the number `KAD53` (chain session, 25 December 2026).

## TADM, third round: jobs by billing stage, and TADS's planned names (25 December 2026)

**Jobs.** Contract section 6, point 39 has the table. `advertising.accounts` and `advertising.deposits` do both sides, so both run in every
stage and each action that opens or spends asks the stage at that moment. The named tests stand in 13c, 14, 15b, 15c, 16a, 16b, 16e, 19b,
20c, 21, 23a, 24, 24b and 30b, through the runner. All of these wait for TADS anyway; no free step is touched, and none waits for chain F's
list. 13c, 19b or 31r put the two names on it, whichever finds it in `main` first; if it comes later, chain F does.

**TADS's plan** (branch `claude/final-build-tads-e`, commit 15614b35d, plans only). Taken over in waiting briefs: 12b registers our place;
19c lets a lowering cap through and names the planned file of the checks. Our own list of causes of a pause has three more words
(`unpaid`, `module_off`, `plan_over`; 26a, 26).

What does not fit, for TADS:

| Step of TADS | Text |
| --- | --- |
| 15b | `proposeChanges` takes the basis `runner` only for a pause of our ad. TADMS23a needs `set_status` `removed` of every campaign of a leaving managed account with it, also while the tenant is stopped, restricted or shut |
| contract 12 | `set_status` `removed` is missing in the table of `runnerBasis`; cause: the id of the removal that failed. Else a failed one is not sent again that day |
| 07d, `ClaimCheck` | a cap is `neither`, so `raises` misses a raised cap and `all_but_lowering` holds a lowered one. A cap that lowers belongs under "never given to it" |
| 07d, 25a, needs | `accountId` of our need is a request that may have no row in `ads_accounts`: it must not be dropped nor wait for `status.accounts`. `needLink` needs our codes or a way to register them |
| 25a, `status` | no row for a platform without an account (`preparing`, `waiting_for_you`, `not_used`): a port for our provider (TADMS12b) |
| 24a | `advertising.sweep` must stand on chain F's list; no row for the port `registerSweep` (TADMS24) |

No row of TADS answers what one account spent through a given day (`accountSpent` gives the whole only). We build it ourselves from its
settled days (`spentThrough`, TADMS18c) and ask nothing.

For TADM2: `platformFees` answers by month and platform, not by account, so a surcharge can be explained for a platform's month only.

## 25 December 2026, two asks of TADS's corrected plan (written by the track session)

- TADMS19a fills `registerBalance` for TikTok: the prepaid balance is the hard limit; "not known" starts nothing.
- TADMS26 shows `protectionOf` in `accounts.list` and `accounts.get`.

## TADM, 25 December 2026: what the finished steps ask of the later briefs (planning agent)

Sources: the list of pending edits; the reports and reviews of 05d, 05e, 07c, 14a, 16c, 16d, 20e, 26a. "s" is a section of the contract.

| Point | Where it went |
| --- | --- |
| Reading on demand, the form of the balance port, how long a top-up takes; 07c on Fable; one full run per step; the clash of finding numbers (05e's report uses none now); A, B, A asks A twice (accepted, built in 16d) | already there, checked only |
| Plan and briefs are never committed while a step is issued; a review comes before the join | s1, s3 |
| No `URL.canParse`; public repository; known reds; acceptance core full; the text of a note in no audit row | s4; 11b, 22, 25b, 26, 27, 29a to 30b, 32, TADM2 |
| Next merge of `main`: `f4948a84c`, the save counter of `ads_advertisers` | s5 |
| `defineJob({ account: 'records' })` | s6 point 39; 13c, 19b, 31r, 33 |
| TADM-F34 | 05d (brief, plan); out of 07c |
| TADM-F36, `noTenant`, Google's closing without a target | 09 |
| A build that refuses for our own mistake; billing ids | 09 (`field`), 14 |
| A refused deposit in is not silent; what counts in "4 a day"; a loss written off blind and another account's claim | 19b |
| Tasks about money name the account | s6 point 16; 19b, 20c |
| Entries the table would refuse; since when suspended; an overlapping reading is no dated one | 18d (`entryColumns`, `blindSince`, `moneyOf`) |
| `net_minor`, the long read, `unreadSince`, the word of staff, three deposits for two, a proof that comes later, the losses after a proof | 20d, s7; the long read is made due in 20c and 21; shown in 26c and 27 |
| Fee above the invoice, other currency, replaced line, the accepted note; the month of `invoice_mismatch` | 25b; 25a, 26b |
| When a setting was set, `nameToType` and `about`, names of the kinds of task | 26b |
| Texts, `mayFrom`, nested rows of another customer | 26c |
| `takeAccess`, one worker around the asking, the same Page after its route had gone | s7; 16a, 16e |
| Overlapping lists of a Page (points 1 to 5 of the review of 16c) | s7; 16b |
| `millis` refuses a day or an hour that does not exist | 06b (brief, plan) |
| The two holds of a deletion | 23b |

**The word of staff (20d).** The review of 20e asks for ten days after the youngest deposit *of that amount*. That is not enough when tax lies on
top: 14.00 silent, 16.00 four days later, the first one's entry (14.00 arrived, 16.00 taken) goes to the second; after eleven days 14.00
would count where 30.00 lie. A small model on the matching of 20e (40,000 seeded histories, staff who say `failed` as soon as they may; not kept,
20d builds it as a test) had 7 with too little counted by "that amount" and 0 by "tied from one to the next". The same model: an entry that
proves no tax may be believed once every tied deposit is known to be listed: 0 wrong, and histories in which money stays held fell from
4,168 to 666. That is the exit for the review's (e) 2, which giving an `outside` row to a deposit does not reach when both hold an entry.
`done` for money in waits 5 days, because the dated reading takes the end of a deposit for its arrival.

**Open:** what TikTok keeps of money back stays put in, against point 30 (chain session; s6 point 36, 22). A transfer by hand that is taxed
otherwise than ours cannot be told apart (residual, in the review of 20e).

## 29 December 2026, chain C takes the track over on a copy of the branch

- Plan: `branch` is the copy; TADMS18d, then TADMS20d, stand before TADMS06b.
- 18d and contract section 7 get `noteTransfersRead` and `balanceWithRows`; 20d uses both; 01 looks at TADS's binding.
- A money step has one review, on Fable at high, in its lane before the join, while the account's week is under 70 %; no second reading.

## 30 December 2026, what the steps built since then ask of the later briefs (planning agent)

Sources: `autobuild/handoff/TADM/pending-brief-edits.md`; the reports and reviews of 06b with 23c and 24a, 11b, 26b, 18d; the report of 20d,
whose review is not there yet. "s" is a section of the contract. The code as built wins.

| Point | Where it went |
| --- | --- |
| Small steps of one package are one step (order 1031, point 2): 06b takes in 23c and 24a | plan (77 steps), s1, s6 point 29, s7; 06b, 23c, 24a, 06c |
| Order of the free steps: 20d, 06b, 26b, 11b, 18e, 25a, 25b, 26c, 06c | plan; 25b now depends on 26b, whose constant it replaces |
| Typecheck, lint and check in one lane at a time; the one full run in the lane; a scratch folder for each lane | s3 |
| Eleven names, `mayUse` first, no target no request, a manager must be there | 09, s7 |
| Nobody registered a `targetOf` for LinkedIn, so its closing on day 35 could not be sent | 09 registers it by `connectAdsTasks()` and depends on 12b for that; 24b tests it; s6 point 24 |
| Google's closing "without a target" (09): the built port refuses it, and people close there anyway | 09 |
| Google's `hardLimit: 'cap'` in the kernel holds only with invoicing | s6 point 23; 09, 18c |
| `SPENDING_REFUSED` becomes `managedSpendingRefusal()` | 25b (brief, plan) |
| M7-12: the name to type is in `accounts.get` and `tasks.list` | 26c corrects `leaks.json` (its check runs `cases.test.ts`); 26 |
| `accountName`; `advertiser.legalName` | 14 |
| New procedures join `managedAdvertising` | 26 and 27, not 26c, which builds no procedure |
| `followDetails` on `advertising.details.changed` and after every change of the data; `changed` in the staff's list | 13c, 26 |
| Data changed while a request was `sending` or `unknown` | 14, 15b |
| The Page's name stays in `identity_wanted` | 16a, s6 point 10 |
| `opened_at` of a task; an admin without a name, the label of `currency`; `slots` is replaced whole | 10r; 34 (TADU1); 35 (TADU2) |
| The four notes of the review of 23c; leaving goes on at TikTok after ten days of refused closings (accepted) | 23a, s6 point 24; `closed: true` for `idleCode`: 23b |
| `deposit_stuck` gets the subject `account_id` | 21, which puts it first; s6 point 16 |
| Requests a day of a quiet account; `seenAfter`; when an account is due again; `alarm_wrong_account` | 24b, 24a, s7 |
| `timeZone` of `settleDeposit`, `planTransfers`, when `done` may be said, money back with 0 | 27, s7, s6 point 14 |
| `net_minor` of money back is the nearer amount | s7 (`entryColumns`), s6 point 36 |
| The balance is read again when money back is found | 20c, 21; 27 queues it |
| `closed_by_hand_at` counts only with `closed_at` | 23b |
| K1 leaves slots behind and gets slower on one database | 06c |

**Open:**

- The review of 20d can still change s7 (`deposit-settle`), 27, 20c and 21: read these four again when it is there.
- Whether money of a deposit that TikTok calls `done` can still move days later: TADT2's live check; a note in 19b and 21.
- TADL2: the `start` of its LinkedIn binding must not call `registerManagedExtras` a second time, which throws (its spec does not name it).
- `packages/server-admin/test/cron/parts.test.ts`: `main` has the same mistake until 06b lands there: to be told to the chain session.
- No requirement of `autobuild/SPEC.md` is changed. Two of its sentences are narrower than what is built: Q41.1202 on the subject of a task
  (s6 point 16) and Q41.1210 on the number of names (s6 point 22).

Later the same day: TADMS18e and TADMS25a, both built and reviewed on their own, are one step, TADMS25a (order 1031, point 2): plan (76 steps), both briefs.
The review of 25a made the tolerance 1 % of the smaller of two amounts and holds media against the ledger: its brief says so.
TADMS25b takes in TADMS26c in the same way (75 steps). After the review of 25b: the source has `accountOf` and a line can be answered `refused`: contract s7, TADM2 Q41.1290 and Q41.1292.
