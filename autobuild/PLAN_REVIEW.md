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

## Open

- Sizes are estimates. TADMS03 grew by the columns of A2, TADMS16b has the longest rules of the track: both may ask for a cut.
