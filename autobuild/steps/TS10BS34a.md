# TS10BS34a · room in the acceptance time budget, before the acceptance run

**When:** right after TS10BS34, the last step that may change product code. Migrations never change here.

## Outcome

The suites that must pass in TS10BS35 and stand at their time limit (`test:legacy`, `kpi:k1`, `kpi:k2`, `kpi:k4`) are measured on the
finished code. Where the rule "Room in the acceptance time budget" of `autobuild/CHAIN.md` gives enough room, their limits
fit; where it does not, the report says so plainly with the time of a whole green run. No cap is raised, no suite and no
floor is touched.

## Gate note

The gate runs `autobuild/steps/ts10b-room.mjs`, which checks every number below against the records, and typecheck, lint and
check. No full `pnpm verify`: TS10BS35 makes it.

## Read

- `autobuild/CHAIN.md`, "Room in the acceptance time budget"; `autobuild/steps/ts10b-room.mjs`, the head comment
- `tools/accept/run.mjs` lines 1 to 45 (usage, caps); `tools/accept/suites.json`; `docs/acceptance/suites.json` (the records)

## Owns

- `tools/accept/suites.json`: `timeout` of a suite, nothing else
- `docs/acceptance/suites.json`, `docs/KPI_LOG.md`, `autobuild/kpi.json` (as the commands write them); `docs/DECISIONS.md`: one line `-
  TS10BS34a: ...` at the end of the section of track TS10B

## Do not change

- Everything else: product code, tests, `tools/accept/run.mjs` and its test, `minPassed`, the list of suites

## Interfaces

One command after the other, nothing beside them, the long ones in the background; `pg_ctlcluster 16 main start` first, and `su
postgres -c "vacuumdb --full --analyze -q -d erp_test"`.

1. `K4_STEP=TS10BS34a pnpm accept:run --only test:legacy,kpi:k1,kpi:k2,kpi:k4`. If all pass, no limit changes: go to 5.
2. Each suite that was stopped at its limit: run its own command (`pnpm test:legacy`, `pnpm kpi:k1 --gate`, ...) once to its
   end. A failing test is not a matter of time: report `STATUS: BLOCKED` with it. Else its need is 1.5 times that time, or 1.5
   times the slowest run ever recorded as passed when that is more, less its limit of today.
3. The room is what the core cap (12,600 s) leaves (6 s on 29 December) and what suites far under their limit give: each may
   go down to 1.5 times its slowest passed run in any version of `docs/acceptance/suites.json` (board order 764), and only after a
   run of today that passed. On 29 December that was 455 s in all, most in `test:replica` (95), `workflow-engine` (50), `records:index-plan`
   (23), `blocks:chat` (23), `logs:slow` (21). Run only as many as the need asks for.
4. Give the room to whole needs only, isolation first: `kpi:k1`, `kpi:k2`, `kpi:k4`, then `test:legacy`. A need that does not fit whole gets
   nothing, its limit stays, and nothing is lowered for it. Then run the suites with a new limit again through `accept:run`: each
   needs a passing record.
5. The report has a line `Room: <n> s found, <n> s given to <suites>` (or `Room: none needed`), the table of the measurements (suite,
   old limit, slowest run, run of today, new limit), and for each suite still without a passing record, exactly:

       Not met on time: <suite> <n> s of <limit> s, whole run exit 0

   The DECISIONS line gives the same numbers in short. `Plan changes needed:` says whether such a line exists: the
   orchestrator then does what `autobuild/PLAN_REVIEW.md`, "The stop after TS10BS34a", says.

It is expected that `test:legacy` (501 s against 225 s on 25 December) needs more than there is. That is no failure of this step.

## Done when

- `node autobuild/steps/ts10b-room.mjs --since="$(git log -1 --format=%cI --grep='^TS10BS34:')"
  --report=autobuild/reports/TS10BS34a.md` exits 0
- `pnpm test tools/accept` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `git status --porcelain` lists nothing outside
  "Owns" and the report

## Out of scope

- Making a suite faster; the acceptance run itself (TS10BS35).
