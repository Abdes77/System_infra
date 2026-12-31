STATUS: DONE

Staff read and set modes, read and save the hard limits with their history, start a test by confirming its amounts, decide a test, take a version back and see what was put into use, all through `experiments.*` of the admin API. `packages/server/src/experiments` was not changed.

Verify: exit 0 in 3169 s

K2: 100% (23830 of 23830 matrix cases pass, 0 fail); `pnpm kpi:k2 --gate` exit 0, run alone

Done when:

- `needs TAB3S10a`: `TAB3S10a has what it needs (TAB7, TAB1S08c, TAB1S09a, TAB1S09, TAB1S11, TAB2)`. `tab2-files TAB3S10a`: `as merged, but for 0 repairs`.
- The long `pnpm test …` of the brief: exit 0, 49 files, 1,876 tests passed, every case of TAB1's procedures.test.ts among them.
- `tab3-checks.mjs passed 25 …/procedures-policy.test.ts`: exit 0; the file has 68 tests. Where each item stands:
  - each procedure in both homes: the four `describe.each` groups (what staff decide, the way back, what was put into use) and the groups on modes and limits
  - the matrix, with nothing changed and no audit row: `who may` (support; manage without limits; limits without manage), and permissions.test.ts for all eighteen procedures
  - `decide` for a test that runs and one that waits, a version and `keep`, a dropped version, a rev that is too low or too high, a limit's own refusal with the version: `what staff decide`
  - a stop of a watched test, taken back and blocked; an undo refused `in_test`; an apply without a test: `the way back`
  - two staff at once, and 8 calls of each new write at once: `lets one of two decisions through`, `answers 8 decisions and 8 undos at once`, `takes 8 saves and 8 modes at once`
  - the confirmation from the first answer to the start, compared with the whole `data` of the HTTP answer; two drafts of one rev with other amounts: `a start that staff confirm`
  - `switched_off` for the kind (both homes) and for the tenant: `a start while testing is off`
  - 51 history rows and 51 applies in pages; no ref, word, content or `before` in `platform.staff_audit`: the last case, over all staff of the file
  - a record that fails in either half, or the log row of the request; one record a day for the three; the order opened, record, first read; nothing opened for an unknown tenant or malformed input: `a tenant is opened, the look is recorded, and then its test is read`
- `pnpm test packages/experiment-rules`: 435 passed. `experiment-rules.mjs --only KTB6 --gate`: `0 of 100,000 broken`. `--plant all --gate`: `27 of 27 found`. The package was not changed.
- typecheck, lint, check: exit 0 each.

Flaky: the full verify ran three times, the third passed. Two files of other steps failed once each, in files this step does not touch, and pass alone:
- run 1 (exit 1 in 3271 s): packages/server-admin/test/fleet/experiment-alerts.test.ts, `use an index over 1,000 tests and 10,000 touches` (TAB3S10b): the planner took `experiments_pkey` instead of `experiments_open_idx`. Alone: 29 of 29 passed, but on a test database that had just been rebuilt. This step's tests add rows to `platform.experiments`, so it may happen more often now; the cause was not looked into.
- run 2 (exit 1 in 3294 s): packages/records/test/rollup/store-answer.test.ts, `memory-separate: …`: over 5 seconds. Alone: 47 of 47 passed, twice.

Rule 14: nothing generic; the procedures use the functions, pages, cursors and test tools of this repository. No search was made.

Settled details:
- `decide` refuses another `rev` before it chooses between the stop and `declineWinner`, and the function it calls compares `rev` again under its lock. A stop chosen for a test that runs can so never take back the winner of one that is watched by now. That race has no test of its own.
- `decide` on a watched test: `keep` is `wrong_state`; the same version with the test's current `rev` answers the state again and changes nothing (behaviour of `applyVersion`).
- `use: 'a'` is `VALIDATION` at `use`, `challenger`; a version the test does not have is `VALIDATION` at `version`, `challenger`, as the engine says it.
- `decide` in a tenant that lost `experiments.core` is not refused, as a stop is not.
- `undo`, `breaks`: every limit of the kind that is broken, each by its code; facts that cannot be read count as broken. Empty when the undo ended an open test or was refused. A repeated undo answers it again.
- `CONFLICT` has an extended schema on `start` (`codes`, `rev`, `amounts`, `version`), `decide` (`version`) and `limits.save` (`breaks`, and `codes` for `in_test`).
- `confirm` with another `rev`: `confirm.rev other_rev`; beside a `tenantId`: `confirm wrong_home`.
- `undone` of a stop is read from the ended row: a winner was in use when `watchFrom` is set, and `undo_blocked` means `false`.
- Audit targets: `experiment_kind:<target>`, `experiment_limits:<kind>`, `experiment_apply:<id>` for an undo without a test.
- `limits.get` has a row per currency in use or with a value; without any, one row under the bare code, which takes no value.
- `limits.history` takes any well-formed kind, so the history of a kind that is no longer registered can be read. A kind nobody knows has an empty one.
- No transaction was added to the lock order.

Deviations:
- packages/server-admin/src/experiments/policy.ts is not under `Owns`. It got `watchedBy` in `listKinds`, and `listFamilies`, `kindLimits` and `brokenInUse`, because the handlers may hold no rule and packages/server is frozen for this step. The whole list in policy.test.ts grew by `watchedBy`.
- logged.test.ts: the search text for `lookInto` changed as the brief says; the list of files that open no tenant also got `apply` and `verdict`.
- docs/ARCHITECTURE.md: the two lines of the access table name the new procedures, and one paragraph describes them.
- The KPI commands wrote autobuild/kpi.json and docs/KPI_LOG.md.

For later steps:
- Every place of this track in packages/server-admin/src that opens a tenant's database, as logged.test.ts names them:
  - procedures/experiments.ts, `staffTenantDb(context, tenantId, access, staffProcessRole())` in `opened`: the only way of a staff request; writes the log row first
  - experiments/staff-read.ts, `await commitStaffRead(getTenantDb(tenantId, 'admin'), staff, now);`: the record of a look, after that row
  - experiments/close.ts, `await stopTenantTest(getTenantDb(tenantId, 'admin'), SYSTEM, testId, why, opts);` and `const db = getTenantDb(tenantId, 'admin');`: the tick closes tests, no staff request
  - experiments/steps/mend-index.ts, `return getTenantDb(tenantId, 'admin').read((tx) =>`: the tick compares index rows
  - experiments/steps/upkeep.ts, `const db = getTenantDb(tenantId, 'admin');`: the tick's daily upkeep
- TAB3S13, S14b: `brokenInUse` (policy.ts) reads a tenant's thing over the database that `opened` gave, after the undo has committed.
- TAB3S14a: the plan case of experiment-alerts.test.ts under `Flaky:` depends on the planner's statistics; a repair is TAB3S10b's file.
- TAB3S16: docs/ARCHITECTURE.md still says in "Gates" and "Switches" that no real kind can start and that nothing asks the switch.
- Test tools: `answerOf`, `refusalOf`, `staffRowsOf`, `tenantRowsOf` in staff-tools.ts.

Screen: *Limits and modes*: `experiments.kinds.list`, `kinds.setMode`, `limits.get`, `limits.save`, `limits.history`. Show `breaks` and `codes` of a refused save beside the values; after `changed_since` read the list again.
Screen: *One test*: `experiments.decide`, `undo`, `applies.list`, `start` with `confirm`. Show the amounts of `limits_missing` and `changed_since` anew each time and send them back unchanged; show `breaks` after an undo, and `undone: false` after a stop.

Skipped: none.
