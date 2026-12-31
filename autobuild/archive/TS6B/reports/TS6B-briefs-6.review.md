# Reading of briefs-6.patch (against e04fb3284)

**Verdict: SOUND WITH REPAIRS.** The new form of the check `suites` lets no failing or missing test of `migrate-all` or `hosts` through this step's gate, and the rules for suites in the list are unchanged. No correction in TS6BS14c or TS6BS14d softens a requirement on the dispatch credential, on what an app role may learn, or on a frozen contract. Three repairs: R1 (the check cannot see that a suite would fit once the room is made), R2 (one limit offered for lowering is already too low), R3 (after landing nothing runs the slow files of a suite that stands outside, and no text says so).

Read and run: the patch equals the diff of plan-wt. `suites-cases.mjs` in a scratch clone: 24 of 24 as expected. Nine planted reports of my own (`/tmp/claude-0/s/824115402959/scratchpad/rev6/mine-run.mjs`). No test of the product, no database.

## The four questions on the check

**1. Is anything unproven that the old check proved?** For this step's gate, nothing that matters (certain, by reading):
- Old proof: an entry in the list with the right command, and a `pass` recorded after the last commit. New proof for an outside suite: the plan check runs the files on the tree of the gate. That is stronger than a record.
- What goes: the suite's time limit is not tried, and its future runs are gone (R3).
- The reading in the line (`<n> s, <m> passed`) is the builder's word. The check only asks that both are over 0; "1 passed" is taken (planted). The gate's own run carries the proof, not the line.

**2. Can the line be misused?**
- Another id, a second line, a wrong or longer command, a missing path, a suite that is in the list (also as `extras`), old sums: all refused (planted). An indented line is not read, and then the suite counts as missing.
- **Where the suite would fit: refused only against the sum of the list as it stands. See R1.**

**3. Does the plan check run every file and refuse skipped tests?** Yes (certain, by reading).
- The five files of `migrate-all` are named one by one. `hosts/*.test.ts` and `neon-mock/test/*.test.ts` match all 15 and the 1 test file that exist; there are no subfolders. The other four are named. The plan's commands run through a shell (autobuild/ab.mjs :965), so the patterns are expanded; one that matches nothing is refused as "does not exist".
- `tests` sets `ERP_SLOW_TESTS=1`, and refuses a file that did not run, a file with no passed test, and every case whose status is not `passed` (skipped, todo and pending too). None of these files holds `.skip`, `.todo`, `.skipIf`, `.runIf` or `.only` today.
- Its inner limit is 1,500 s, under the 1,800 s of the plan.
- Only worth knowing: a test file put into a new subfolder of `hosts` or `neon-mock` would be in the suite's command and not in this check. None exists.

**4. Are the rules for suites in the list unchanged?** Yes. Both loops differ from e04fb3284 only by the `continue` for an outside suite; the sums moved up without a change; the caps, `missedOnTime`, `registry`/`regions-guard` and K3 to K7 are the same. No plan check was removed; the gates of 14c and 14d and the second split list only got longer.

## Repairs

**R1 (certain, planted). A suite that would fit after the planned lowering can stand outside, and the check says ok.** The brief says: make the room first (about 110 s), "as far as it brings one of them in". The check compares only with today's sum. With 12,596 s and nothing lowered, any reading of 2.7 s or more "does not fit": lines for both suites at 70 s each (needs 105 s, which the brief's own table would free) end with exit 0. An inflated reading (9999 s) does too. The tests still run, so no fault is hidden; but the old check forced the entry and this one does not.
- Repair, small: put the brief's table into the check (id and slowest run on record). Take from the core sum what each of these limits still holds above 1.5 times that run (or above the entry in docs/acceptance/suites.json, when slower). Refuse the line when the sum that is left plus the suite's need is not over 12,600. It works for one suite in and one out as well, because the room already used is gone from the sum.
- If it is left as it is: ORCHESTRATOR_NOTES, "TS6BS15", must say that the orchestrator checks by hand whether 1.5 times the reading is over the room that could be freed. Today it only says to compare the time with the gate's run. That comparison is weak, because the gate runs both suites in one go and prints no time per suite; the number of passed tests is the better one (both lines together against the gate's count).

**R2 (certain). `views-resolve` has nothing to give.** TS6BS15 item 2 says "15, 8.4 s, 2". docs/DECISIONS.md :13166 (T20C-F11, 25 December 2026) records 9.4 to 11.6 s for it. 1.5 times 11.6 s is 17.4 s, over its limit of 15 s. Lowering it breaks the brief's own rule ("no limit goes under 1.5 times the slowest run on record"). Take it out of the table and put it beside `workflow-engine` ("its limit is too low already"); the total becomes about 106 s. I found no source for the 8.4 s. I compared the other rows with the keeper's table and DECISIONS by search and saw no slower run; that is no full proof.

**R3 (certain). A suite outside the list is run by nothing after this step, and the texts do not say it.** 16 of the files are `*.slow.test.ts` (5 of `migrate-all`, 11 of `hosts`). `pnpm verify` leaves slow files out, no workflow sets `ERP_SLOW_TESTS`, and no other suite in tools/accept/suites.json names them. For TS6C's three suites docs/HUMAN_TODO.md TS6C-3 could say "`pnpm verify` runs all their cases"; here that is not true. Orders 676 and 730 allow the place outside, so this is not a fault of the check, but it must be said openly:
- TS6BS16: the row in docs/BUILD_REPORT.md says beside "not in the acceptance run yet" that `pnpm verify` does not run the slow files, and docs/HUMAN_TODO.md gets a line like TS6C-3 for each suite that stands outside (none is asked for now).
- ORCHESTRATOR_NOTES, "Closing": after the last merge of main the same `tests` command runs once more on the final tree. The gate of TS6BS15 ran before that merge.

## The briefs, for security

**TS6BS14c: nothing dropped or softened.**
- Still there, unchanged: each function callable by its one role and refused to every other `erp_` role and PUBLIC; no row of `jobs.due`, `jobs.workers`, `jobs.failures` or `pgboss.job` readable by an app role; no error text, tenant name or job data in an answer; no schema argument; `erp_dispatch` out of reach for both app roles.
- The frozen contract: the change of tenancy.md 1.4, 1.7 and 5.5 (b), `contract:record`, the DECISIONS line and the review stand as before. The sentence that went out of the head only told what had been compared.
- That nothing names a staff project which still has the variable is said openly, and is no step back.
- Small, a matter of wording: ready-route.test.ts :372 is now in the list of cases that "get the opposite and stronger claim". By section 4 of the same brief `job queue` **stays** missing when there is neither the variable nor a heartbeat within 24 hours. Say that this half stays and only a case with a heartbeat is added; else a builder may turn it round.
- Small: the line asked for in RUNBOOK step 3 says "nor a live worker of its region"; section 4 says a heartbeat of the last 24 hours. Use the same words.

**TS6BS14d: nothing dropped or softened; two points are stricter.**
- region-env.mjs now must refuse the new ring for a client project outside `eu` (before: "look whether"). For `eu` only the note `dispatch-login-left` names it, as before, and that is said.
- After `set-credential --role dispatch` the gate must run again, without `--accepts-new`. That agrees with M1.
- Unchanged: no client, portal or staff project holds the ring; the two red tests; the stop (`STATUS: BLOCKED`) when a frozen contract would have to name the ring; the credential of `backup` under the old ring, to be reported. The added test files get the second ring in their setup only, "no assertion is loosened".

**TS6BS15, TS6BS16, ORCHESTRATOR_NOTES:** the rule for lowering a limit became stricter (slowest run on record, not one's own run). TS6BS16 forbids to show an outside suite as `pass`. The three cases of ready-route.test.ts that are red in split mode are named openly, at most those three, and the file runs in normal mode in the gates of 14c and 14d.

## What was done with it (25 December 2026, in the same patch)

- **R1**: done in the strong form. `ts6b-checks.mjs` holds the table of slowest runs (`SLOWEST`, 11 suites) and counts what each limit still holds above 1.5 times that run, or above a slower one in docs/acceptance/suites.json; the line is refused while the suite would fit after that lowering, and the limits with something to give are named. TS6BS15 item 2 says the same: the room is made first, and of the two suites the one that fits goes in. 31 planted cases as expected: the 24 old ones (three of them, which had passed with nothing lowered, are now refused) and 7 new ones.
- **R2**: done. `views-resolve` is out of the table and stands beside `workflow-engine`; the total is 106 s, 110 s with the 4 s that are free (TS6BS15 item 2, ORCHESTRATOR_NOTES).
- **R3**: done. TS6BS16 says in docs/BUILD_REPORT.md and in a line of docs/HUMAN_TODO.md for each suite outside that nothing runs its slow files afterwards; ORCHESTRATOR_NOTES, "Closing" item 7, runs the `tests` command once more after the last merge of main and compares the line's reading with that run.
- **Question 1, the reading is the builder's word**: ORCHESTRATOR_NOTES, "TS6BS15", has the orchestrator compare the line with the gate's run, by the number of passed tests first and the time second.
- **Question 3, a new subfolder of `hosts` or `neon-mock`**: nothing changed; none exists.
- **TS6BS14c, ready-route.test.ts :372**: done. `job queue` stays missing with neither the variable nor a heartbeat within 24 hours; only a case with a heartbeat is added.
- **TS6BS14c, the line for RUNBOOK step 3**: done. It uses the words of section 4, "a heartbeat of kind `worker` in the last 24 hours".
- **TS6BS14d**: no point to repair.
