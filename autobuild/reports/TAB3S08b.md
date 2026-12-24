STATUS: DONE

A version of a tenant's own thing is put into use and taken back in one `commitChange` (`packages/server/src/experiments/tenant-apply.ts`), a stop of a watched test takes the winner back first, and closing does the same for a tenant that lost the feature. In both homes an apply no longer overwrites what somebody else put into use.

Verify: exit 0 in 1371 s

## Done when

- **`needs`, the stories.** `node autobuild/steps/tab3-checks.mjs needs TAB3S08b` → "has what it needs (TAB7, TAB1S08c)". `... told tenant apply .../tenant-guard.test.ts` → "9 stories passed for tenant"; `told tenant start,arm,touch,apply` → "32 stories passed for tenant"; `told platform apply .../platform-guard.test.ts` → "9 stories passed for platform".
- **The migration.** 4328 ran for dev, test and split; a second run applies 0 files. `pnpm check:migrations` → "migrations ok: 161 migration files". `pnpm test packages/db` → 113 files, 3285 tests passed.
- **`tenant-apply.test.ts`.** 72 tests. `... passed 20 tenant-apply.test.ts close-watching.test.ts` → "81 tests passed". Where each item stands:
  - the cases of `apply.test.ts`: the groups of the same names; the 200 rounds without a deadlock are the last case of "two sessions at once, in both orders"; each outcome of a stop is in "the ways out of `watching`"
  - one audit row and one outbox entry per change: "what a change writes" (seven moves by each of the four origins); none after a refusal: every `refused(...)` compares all rows before and after; none after a kill: "a process that dies" (after each write, and after the audit row)
  - an apply id and a test id of another tenant, in the same and in another database: "a test or an apply of another tenant"
  - the platform out of reach (fails, never answers, only the switch): "while the platform cannot be read"
  - planted marks: "nothing of what is tested, and neither does a report"
- **An apply never overwrites.** "what somebody else put into use while the test ran" in `tenant-apply.test.ts` and in `apply.test.ts`: the AI, the watch, a kind and staff are refused with nothing written; two sessions in both orders; other content behind the same ref; nothing in use any more.
- **`kinds.test.ts`.** The new refusal is in `NOT_HELD`, and "may be of the family automation, with and without the prefix in its key" is taken.
- **`close-watching.test.ts`.** 9 tests: `running`, `waits` and `watching`; twice and two at once; a kill after each write, after the audit row and after the commit; staff changed the thing; a kind this process does not know, by `closing` and by `upkeep`; one test that fails beside others.
- **Rules package.** `pnpm test packages/experiment-rules` passes; KTB 6 → target met, 0 of 100,000 broken; `--plant all --gate` → 24 of 24 found. The package was not changed.
- **Suites.** `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/isolation/tables.test.ts` → 35 files, 1486 tests passed. `pnpm test:split packages/server/test/experiments` → 14 files, 421 tests passed. The phases typecheck, lint and check each exit 0. The full verify is the line at the top.

On the way, one run of the suites beside each other failed two of my new cases: one passed the 5 seconds of a test, and the next saw its rows. Both new files now allow 60 seconds per test. The runs above and the full verify are from after that.

Rule 14: nothing generic. Locks, records and moves of this platform only; no package was searched for or added.

Deviations:
- **Files of the platform's home beside `apply.ts`.** `applies.ts`, `store.ts` (`endPlatformTest`) and `verdict.ts` of server-admin now ask the shared functions, because the brief wants what both homes do in one place. Their behaviour is as before; the only new refusal is the one the brief asks for.
- **A file the brief does not name**: `packages/server/src/experiments/tenant-applies.ts`, the SQL of a tenant's records and the registry, as `applies.ts` is on the platform. `tenant-store.ts` and `tenant-apply.ts` need both and must not import each other in a circle.
- **`gates.ts` exports `isInUse`** (used, not written again), so the list in `gates.test.ts` has one more name. `limitsKept` in `policy.ts` also answers `readAt`, so that an apply can see how old the values are. `modeKeyOf` and the new refusal ask one function, `isAutomationKey`.
- **"The guard gives `a`" for a watched test of a kind this process cannot undo** holds for a page only. An act through `tenantArmFor` gets the version in use, which is still the winner, and nobody is counted: story GS25 and TAB3S06b fixed that. I changed nothing there; `close-watching.test.ts` states both.
- **Test tools**: `faulty-db.ts` has one more switch (`change`), `apply-kinds.ts` takes the database of the things, `waitsFor` moved to `planted-tests.ts`, and `tenant-things.ts` is new, shared by the two new test files.

Settled details:
- **Names.** Actions and topics `experiments.applied`, `returned`, `ended`, `waits`, `declined`. A stop with the outcome `applied` is `experiments.ended` too, every other stop stays `experiments.stop`. Audit row and entry of an apply, an undo and a stop from `watching` have `applyId`; an undo and such a stop also `undone`.
- **A refused undo** (`changed_since`) writes on the record, so it is a change with an audit row and an entry of its own: `experiments.returned` with `undone: false`, code `changed_since`. A listener has to read `undone`.
- **Object of the audit row**: the test, or without one the record (`experiment_apply`).
- **The platform is waited for 3 seconds at most**, then it counts as away. Staff without a list of the last 10 seconds get `limits_missing`. When only a switch cannot be read, staff go on by the list.
- **Order of the new check**: after who may apply and whether the version is a challenger that is not dropped, before its limits. A repeated apply is answered before it.
- **Two sessions**: the comparison is made under `lockSubject`. Who changes a thing by hand has to take that lock too. If he does not, and commits between the comparison and the kind's own write, the apply still goes over his change. The comment at `ApplyFns` says so; no kind exists yet that could break it.
- **Closing** reports a kind it cannot undo through the tick's own report (ids and code, at most one in 10 minutes for the code, every one on the console) and goes on, with the old units too. It is no failure of the tenant.
- **Locks**: no transaction outside the table of TAB3-common.md. `stopTenantTest` and `declineTenantTest` take the subject first, `waitTenantTest` the row alone.

For later steps:
- **TAB3S09a, S09b, S10a, S10b**: the exports `versionToApply`, `putBack`, `undoMark`, `undoMarkOf`, `mustAllowUndo`, `repeatedApply`, `blockedStop`, `applyMove`, `returnMove`, `finishMove` and `versionWithoutTest` of `@erp/server/experiments` are gone; homes ask `allowApply`, `putIntoUse`, `allowUndo`, `takeBackNoted` and `endOfTest`.
- **TAB3S09a, S09b, S10a**: `applyVersion` and `applyTenantVersion` can be refused with `changed_since` although no `rev` was given: staff changed the thing during the test. Asking again gives the same answer until version `a` is in use again; such a test is stopped or declined.
- **TAB3S09b**: these functions open a change of their own and take no `ctx.commit` of a job. `commitMove` in `tenant-store.ts` has the parameter `commit` when the watch needs it. Verdicts in tests: `setTenantVerdictsForTests` in `tenant-verdict.ts`.
- **TAB3S09b, GS43**: `TenantGuardHome` has `applyMoves()`; its moves use the role `admin`, because only that role may write the things in use of the tests.
- **TAB2, or this track's closing**: one line in `tenant-verdict.ts` connects the report of a tenant's test, as in `verdict.ts` on the platform.
- **TAB3S14**: the point "Two sessions" above, and the guard's answer in the fourth deviation.
- **Whoever writes a kind** calls `lockSubject` where staff change the thing outside a test.

Tenant ids: every place of this step where one enters SQL, always as a parameter.
- `tenant-applies.ts`: `tx.tenantId`, the tenant of the open transaction, is `$1` in all five statements (standing apply, one record, insert, undone, refused).
- `tenant-store.ts`: `db.tenantId` is `$1` in `find`, `locked`, `insert`, `update`, `addEvent`, `testOfKey`, `openTestIdOf` (new) and the count of the AI's tests; and in `lockSubject` and `lockStartsOfAi`, which take it into the key of the lock.
- `tenant-apply.ts`: none of its own; it hands `db.tenantId` to `lockSubject`, and `tx.tenantId` to `locked` and `openTestIdOf`.
- `index-row.ts` (unchanged): `db.tenantId` goes to `experiment_index_put` of the platform after the commit.
- `close.ts`: `forgetTenant` (unchanged); `closeTest` only opens `getTenantDb(tenantId, 'admin')`.
- Row security of `tenant.experiment_applies` stands behind all of them.

Skipped: none.
