STATUS: DONE

# TS7CS09c: The reporting copy after a switch-over

## Done when

1. `node autobuild/steps/ts7c-checks.mjs tests <the 13 files of the brief>`: `ts7c tests: ok, 305 test(s) of 13 file(s) passed, none skipped`.
2. The full verify, run once to its end with nothing beside it (72,396 tests passed; the 50 skipped are not from this step, which adds no skip):

Verify: exit 0 in 1952 s

   The slow case fails with today's code, tried once: `reporting.ts` and `tenant-db.ts` of HEAD were put in place and then restored; the only additions to the old `reporting.ts` were a test clock that ages the kept states, and its export. All 4 cases of `reporting-switched.slow.test.ts` failed. The first two got `source: 'reporting'`, `recovery: true`, rows `['old']` instead of B's row; the CONNECT and password cases threw `permission denied for database "erp"` and `password authentication failed`. With the new code all 4 pass (file: 15 s).
3. `docs/DECISIONS.md` has seven lines `- TS7CS09c: ...`: the proof bound to the address and 60 seconds, the weak proof at a second address, FATAL 42501 during the proof, a copy that denies the role, a missing value clears, why clearing never stops a switch, how Vercel's variable is removed.
4. The part `For TS7CS14:` is below.

Also run: `node autobuild/steps/ts7c-checks.mjs static` (ok) and `pnpm test:replica` (6 passed on a real hot standby, since the check changed).

## What was built

- `packages/db/src/reporting.ts`: a check reads the log position first; its answer tells the address of the database itself. The proof is kept per copy for that address and 60 s. Every later statement on the database itself must come from that address, else the check ends as `error` and is not kept.
- `packages/db/src/tenant-db.ts`: `reportingStatement` tells the address it ran at, through an optional argument of `tenantStatement`. `rerunCause` knows a copy that denies the role while connecting: the read runs on the database itself, and the kept state is `error` at once.
- `tools/standby`: `copyVariables` for `client` and `worker`; `prepareHosting(..., { databaseIds })`; `cleared` on each prepared target; the drivers, `afterEnv`, the plan, the state file (`cleared` beside `leftOut` in the stage `hosting`) and the report.

For the reviewer:
- After a switch a state that was kept as usable may serve the old copy for up to 10 s more, with an `asOf` that is not later than its data.
- A server exchanged behind the same address shows after at most 60 s plus the 10 s of a kept state. If the host also hides the cluster identifier on both sides, nothing tells the two apart at the same address, as the brief accepts.

Reused: `refusedConnect`, `databaseKeyOf`/`poolKeys`, `unsafeReason`, `loadReportingUrls`, the target checks and role refusal of `hosting.mjs`, `startPair`/`waitFor`/`findBinDir` of `pg-local.mjs`, `asPostgres` of `tools/db/lib.mjs`, the sealing of `seal.ts`. No search (rule 14, brief).

Deviations:
- The weak proof holds for the first address at which the database itself answered a check of that copy, also when that check failed; the brief says the address it was first made with. Otherwise a copy unreachable before the switch and back after it would pass at the new address.
- The log position is read before the proof (it was after). The number of statements is the same.
- Every error of severity `FATAL` before the transaction began on the copy counts as a refusal, not only `42501` and `28P01`.
- `prepareHosting` without `databaseIds` takes every database of the environment. A `SWITCH_` value for the copy of a database that is not switched is not used, and no line says so.
- Existing tests changed because the behaviour did, nothing loosened: the worker's left-out line, `cleared` in the prepared client, the empty strings the driver `local` gets, the listing among Vercel's calls. The module mock of `reporting-identity.test.ts` passes the new argument on.

Skipped: none as a test. The calls that list and remove variables were tried against the stand-in only, never against Vercel; no `docs/HUMAN_TODO.md` line was added, since the brief names none. The staging rehearsal there (`9.TS7A-1`, `9.TS7A-2`) would exercise them if the staging project has such a variable.

For TS7CS14:
- "Reporting copy", `reason=error`: "A refusal for the role, user, database name or cluster is kept until the process restarts: after correcting the server under the same URL, restart or redeploy." No longer true: it is checked again after 60 seconds. New causes of `error`: the database itself moved during the check, and the copy refused the role a connection.
- "Reporting copy", "First hosted run": "When neither side can run it, the copy is still accepted, on a weaker proof". Only for the first address of the database itself the process met; after a move the copy is refused until a restart.
- "Reporting copy", "Log line": the line is also written when the copy refuses the connection (fence, rotated password); the read is answered from the database itself.
- "Switch to the standby (lost region)", step 1: `SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL` and `..._<ID>` (and `SWITCH_WORKER_...`) may be given when the new primary has a copy; without them the variables are cleared.
- The same, step 4 ("sets the hosting variables, redeploys"): it also clears the reporting variables of the switched databases.
- The same, step 5 ("set them, redeploy, then `--resume`"): the driver `manual` also names variables to unset.
- The same, step 6: the report has new lines, `... is cleared: ...`, and `... could not be cleared (...): ...; unset <names> of client by hand, then redeploy`. The second one needs an action.
- The same, step 7, "The reporting copy: unset ... of the client project and the workers, and redeploy or restart them (a running process keeps what it proved of a copy)": no longer true for the client project and for a worker that is switched, nor is the part in brackets. Still by hand: a worker the switch left out (its line names the variables), a line `could not be cleared`, and a variable a whole team shares at Vercel (whether a project's list shows it is not known).
- "Switch back to the first region", step 5: the same optional `SWITCH_` values; what the client has then names a copy of the second region's database and is cleared.
