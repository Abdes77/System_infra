# TIMPVW: parked on 1 January 2027, 03:00 UTC (chain E, board order 1343)

Branch `claude/final-build-timpvw-e` (taken over from chain D's `claude/final-build-timpvw`, which nobody changed). The last commit with product code is
`83a70c3b9a` (S04a's review); after it only this note and the run's state. Main `2efc83bb8f` is merged in. No pull request is open. The run is paused.

**Closed, 7 of 16, each with an independent review:** S01, S02, S03, S05, S05c, S04, S04a. **Half done: nothing.**

**Due: the whole run of group C** (S05c, S04, S04a, the merge of main). The only one so far, on `08b0633ad7` (without S04a), was red: 175,970 passed, 1 failed, `packages/server/test/billing/webhooks.test.ts`.
The test is at fault, not the product and not this track: finding TIMPVW-F1 in `autobuild/FINDINGS.md`. Chain E repairs it for main (its "repairs 18").

## First, in this order

1. Be on the branch. `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`. `node autobuild/ab.mjs takeover --lean`, a check-in of your own, `ab.mjs watchdog <id>`.
   When another branch name is used, change `branch` in `autobuild/plan.json` first: `ab.mjs` refuses otherwise.
2. Merge `main` if it has the repair of TIMPVW-F1; `pnpm install`, `node autobuild/steps/timpvw-gate.mjs static`, `node tools/checks/frozen.mjs --reviewed`. Without the repair the run is red whenever a second begins at the wrong moment.
3. `node autobuild/steps/timpvw-gate.mjs whole C` as a background command of the session's own tool (about 75 minutes), nothing else that tests beside it. It must end with `exit 0`: the gate of S05a asks for its log in `/tmp`,
   so this run and S05a have to be on one machine.
4. `node autobuild/ab.mjs resume`, `next`: S05a (sonnet, high), then S05b, S05d, the whole run of group D, S07, its whole run F. Then the run pauses for TIMPS and TIMPSC in `main` (S06, S06a to S06c), and S08.

## To know

- `autobuild/PLAN_REVIEW.md` holds the duties; its last section what chain E changed: whole runs after every third step (order 1263), and what was left out for the owner's pause (order 984 point 1):
  `autobuild/steps/PAUSED-names-for-ids.md` and `PAUSED-further-addresses-pipedrive-jobber.md`. S08 names both in `docs/HUMAN_TODO.md`.
- **The review of S07** (tenant isolation, permissions) belongs on Fable, high, by an agent that did not see the work, while the account's Fable usage is under 70 percent (`autobuild/COORDINATION.md`, section 13). Duties 6 and 9 still say Opus and a row in `FABLE_OWED.md`; the
  plan is to be brought in line with that before S07. This is not done yet.
- The review of S04a was ended early for the parking. What it did not check stands in `autobuild/reports/TIMPVWS04a.review.md`, "Not checked" (six checks not taken out; the slow file of stops and the rest of `test/intake/` not run after its repair; the repair shown with the made-up source, not the fake of Jobber).
  The whole run covers the rest of `test/intake/`, S05b's gate the slow file; give the other points to S07.
- To change the plan for a step that `next` has issued already: change it, commit, `ab.mjs takeover --lean`, `watchdog <id>`, `next`. Otherwise the gate puts the old plan back.
- For TIMPD, from the same report: the time of the next read moves on when a run is done, not when its rows were loaded.
