# TADAS10d · The run

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1423 Q41.1424 Q41.1428 Q41.1430 Q41.1414`

## Outcome

A due tenant's run is taken stage by stage up to a plan that is built and has its limits, and a kill at any point goes on where
it was.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/runs.ts, state.ts, causes.ts, and the exports of the other files of
  packages/server/src/advertising/planner/; packages/server/src/advertising/jobs.ts
- docs/HOWTO.md: "Add a job", "Add a schedule" (the lines on `due`)

## Owns

- packages/server/src/advertising/planner/run.ts, packages/server/src/advertising/planner/stages.ts;
  packages/server/test/advertising/planner/run.test.ts
- added lines: packages/server/src/advertising/jobs.ts; packages/server/test/isolation-jobs/advertising-tada.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Job `advertising.plan`, queue `automation`, feature `advertising.planner`; its schedule names the due tenants of kind `plan`.
  **Put wakes, begin takes, done moves later**: `ads_due_begin` is the first act of a job, `ads_due_done` with
  `nextDue(state, openRun, now)` the last, also of a job that found another worker's lease.
- `stages.ts`: the ten stages of Q41.1423 as a table `name → { run, next }`; `check`, `guard`, `save` and `launch` are seams
  that TADAS11a and TADAS11b fill; until then a run ends `done` after `limits` with the plan in its summary, and saves nothing.
- **Each slice**, in this order: the switch for all, billing, the tenant's state **and modes**; (here TADAS12c puts its stop of
  texts that are no longer true, before any run is taken, so that no wait of a run holds it up); `wakeRun` with the mark of the
  entry that counts; `takeRun`; one thing; `storeStage`, `waitRun` or `endRun`; answer `again`. At most one counted request in a
  slice: the repair of an answer is the next slice, with `said` and `problems` from `work`.
- `gather` looks first whether staff saved the last version: `staff_plan`, `done`, before any AI request and any limit.
  **Takeover**: the wish stands in `work` from the opening of the run (`openRun`'s `work`, from the entry), whatever happens to
  the entry later; `gather` then stores the staff version it saw as `mayReplace`, and the split and the save accept exactly that
  one: a newer one by staff still ends the run `staff_plan`. It stores the numbered lists, the brief and `brief_hash`; `ask`
  stores `instruction_hash` with its first answer.
- **`choose`** reads `moneyForAds` in `storeStage`'s `decide` and keeps the free amount in `work`; `wanted` is good enough here,
  because the run waits at `limits` until the budget is in force and the split reads it anew. `unknown`: `waitRun` for `rates`,
  6 hours. `use` empty for want of money: `done`, `no_money`, before any AI request; nothing that runs is left out for it, no
  alarm, and the cause `budget` brings the next run. Empty for another reason (`category`, `no_account`, `needs_form`): `done`,
  `no_platform`, before any AI request, alarm `plan_waiting` with each platform and its reason. A share that changes later in
  the run: the platforms stay, the amounts are the new ones, and the entry `budget` it left makes another run.
- **End and state in one commit**: `endRun` with `also`: `settleCause` for this run's mark, `last` (with the free amount and the
  proven `areas`), `month_done`, `split_open`.
- **Waits and ends.** `allowance` waits for the next UTC day, no budget in force for the cause `budget` without an end: neither
  costs an attempt or the 48 hours. Attempt above 5 or the deadline passed: `failed`, `plan_invalid`, and `splitOverRunning`
  when the split was made. `idleSeconds` above 24 hours (a switch, or the key off: then no job ran at all): `dropped` **with its
  cause kept**, no alarm, and a new run at once. A brief gathered more than 14 days ago, or a `work` somebody emptied (TADQ
  deletes texts after 28 days): `dropped` with its cause kept and a new run at once, never on with old facts. The tenant stopped
  advertising: `dropped`, and the entries read with that state go (TADAS10c).
- **Off for all** (`planner.switch`): the job takes nothing and looks again after 60 minutes while a run is open or an entry
  waits, else the next day. A key that is off needs no line: TADS's due table offers the tenant every 10 minutes and the
  schedule leaves it out until the key is on.
- `MAX_ASKS` 25: 3 ideas, 16 texts, 6 repairs, by `countAsk`; it is the `counted` of TADAS08 and TADAS09b. At 25 what is not
  repaired is left out. The first slice deletes old runs.

## Done when

- `run.test.ts`: from the cause `start` to the built plan for three businesses with the stand-in; each wait and each end; a wait
  for the budget woken by it, and a second job on a leased run that comes back after the lease; the key off for 23, 25 and 50
  hours, each followed by a plan and no alarm; a share that grows and one that falls between `choose` and `limits`: no `failed`,
  and a second run; a free amount of 0 with and without running campaigns; a plan of staff: no request, no limit; a takeover up
  to the limits, also with a second `planner.run` before `gather`, and with a newer version by staff in between
- never more than 25 requests and never two in a slice; a model that answers after 15 s twice loses nothing; a stop (a throw) in
  each stage, then the run goes on with at most one request more
- `brief_hash` and `instruction_hash` stand in the row; run and state agree after a stop at every commit
- the isolation case of the job: tenant A with a run of tenant B does nothing and asks no model
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS10d` passes, last of all your `save TADAS10d` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Check, save, launch (TADAS11a, TADAS11b). Planning again (TADAS12a), refresh and swap (TADAS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Take every stage: what is paid for twice after a kill? Take every
wait: what wakes it?

## From the review of TADAS10a (added 24 December 2026)

- `brief` has no size limit in the table or in the store: this step keeps it bounded before it stores it (the 128 KiB of TADAS04d), with a test.
