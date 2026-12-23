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
