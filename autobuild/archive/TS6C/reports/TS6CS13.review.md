# Review of TS6CS13

One problem found and repaired. Nothing wrong found in the two isolation cases or in the functions.

Independent review: Claude Fable 5.2 (`claude-fable-5-2`), which did not see the work. `database_tenants` (3022): sound. `database_touch` (3020): sound. `dispatch_endpoint` (3023): sound. Grants of the three: sound. The path of the sealed `dispatch` credential in `packages/db/src/registry.ts` and `queue.ts`: sound. The filter that keeps restored copies from every queue: sound for every worker, staff worker, drain pass, staff procedure and alert rule; one reader outside it stays open (`/ready`, below).

## Found and repaired

1. **Medium to low, correctness: a drain pass that ran out of budget called healthy databases failed.** The step gave each database "5 s to open, and at most half of the time left". At the end of a pass that half becomes too short for any opening, and it halves again for each next database. So a pass whose budget ended before its list began one database after the other, cut each off, and wrote `drain.error` with `TIMEOUT` for it. Seen in a trial against the step's code: budget 150 ms, eight databases that open in 40 ms; two were served and six were reported as failed. In production this is the case of many databases without a worker, once a minute. `docs/RUNBOOK.md` reads `drain.error` as a fault of a database. A second way to the same line: the question about a dedicated database's sleep could use up what was left, and the opening then got no time at all.
   Changed, `packages/jobs/src/drain.ts`:
   - A database is not begun when its time to open is shorter than the quickest opening of this pass took (or than 1 s, when that one took longer), or is zero. The pass ends there without a connection.
   - An opening that the budget cut off sooner than another opening of the same pass took writes no `drain.error`. The pass goes on.
   - One that never opens is reported as before whenever it had more time than any opening before it, so always when it is the first of a pass.
   Test: `packages/jobs/test/registry-databases.test.ts`, "a pass whose budget ends before its list begins no database it has no time to open, and calls none a failure" (four passes on a clock of its own). It fails against the step's `drain.ts`, and its last pass fails without the 1 s rule. The step's own case for a database that hangs passes unchanged.
   Not covered by a case of its own: the guard for time used up by the sleep question (the `<= 0` of the same condition).
   Recorded: one line `TS6CS13 (review)` at the end of `docs/DECISIONS.md`.

## The two rules, broken by hand and put back

- `s6c-5:` `kind !== 'restore'` taken out of `queueMayRunOn`: red (`client: expected 5 to be +0`).
- `s6c-6:` the watch no longer takes a new touch (one line in `worker.ts`): red, B's work never ran.
- `s6c-6:` the schedule's tenants. Two filters hold this rule, `database_tenants` and the second look at `databaseId` in `tenantsOf`. With either one taken out alone the case stays green, because the other still holds. With both out it is red (a job of the schedule too many). So no single line breaks this half of the rule.
- The file `registry-worker.test.ts` alone, six runs one after the other after the repair: 9 passed each time.

## Checked, nothing to change

- The three functions: definer, `search_path = pg_catalog, platform, pg_temp`, every table named with its schema. In the local platform database execute is held by `erp_migrator` (owner), `erp_admin` and `erp_client` only, not by PUBLIC or `erp_dispatch`. `database_tenants` gives ids that `sweep_tenants` already gives; `database_touch` changes one time of a dedicated row; `dispatch_endpoint` gives a ciphertext, the role is a constant, a restored copy answers null. No migration needed.
- The credential: read with the process's own role, opened with the additional data of database and role, cached by platform address, id, role and key ring; dropped and read once more on a refused password. No address or password in a new log line or error.
- Restored copies: `queueDatabases` leaves one out in both of its loops, also when a variable names it, and serves no id of the environment the list does not hold except `main`. The worker's watch and the alert rules use the same rule. The cursor check of the failures page names every id but opens no queue for it. `apps/worker` and `apps/admin` pass no `databaseIds`.
- `firstDatabase`: the step and the length never share a divisor, so every database is first once in as many minutes.
- A pass given up after its time: its promise is handled, its queue is closed, and what it claimed returns as after a crash.
- The lane opened anew after a refused password: no loop. A new lane starts unrefused, and one that cannot open is tried by the lane's own pause.
- `closeUnservedQueues`: closes only what the list just read does not name, never `main`.
- The tests of the step assert what they say; none was weakened. No stub.

## Left open, not changed

- **`/ready` reads the queue of every database a variable names, a restored copy too** (`packages/server/src/health/facts.ts:164`, the builder's finding 12). It reads figures and runs nothing, so it is no isolation fault, but old pointers of a copy would show as lag. The file belongs to another track. It stands only in the builder's report and in row CF-TS6C-6; no operator document says "name no restored or dedicated database in a variable". Somebody has to take it.
- A queue of the staff process whose opening never answers stays in the map as it is. The alert rule now reports that database every time, but the process does not try a new opening until the pending one fails. Not seen, read from the code.
- Two runs of `registry-worker.test.ts` at the same time on one machine break each other, as the builder wrote: the fixture drops every database with the file's prefix when it starts. I did not try it.

Frozen contract files changed by the step: none. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands after the repair

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS13`: ok, the step's test file 4.8 s (limit 20 s).
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`.
- `pnpm exec vitest run packages/jobs packages/server/test/background/cron-drain.test.ts packages/server-admin/test/cron`: 243 passed, 0 failed, 3 skipped.
- `packages/jobs/test/registry-databases.test.ts` alone, five runs: 19 passed each time. `node autobuild/steps/ts6c-checks.mjs cases TS6CS08`: ok, that file 13.1 s of its 15 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` and the K1 folder as a run of its own were not run, as section 4 of `autobuild/steps/TS6C-common.md` says for reviewers; `cases` ran the isolation folder.
