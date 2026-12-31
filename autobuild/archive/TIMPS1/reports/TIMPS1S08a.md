STATUS: DONE

# TIMPS1S08a · The rules propose a plan, in a job

Verify: exit 0 in 2729.9 s
Added to verify: 13.9 s

`Test Files 2169 passed | 33 skipped (2202)`, `Tests 85473 passed | 62 skipped (85535)`: the reviewer's whole run, after the changes of the review (`TIMPS1S08a.review.md`). The builder's second whole run took 2948.5 s (85,471 passed). The builder's first one was red, and the cause was mine: see "The first whole run".

`intake.plan.propose` starts a run of the new kind `propose` and answers its id. The job `intake.propose` types a wide input table by table in slices, then calls `proposePlan` once for all tables. Plan, open questions, `plan_to_ask` and the end of the run are one commit; any other end leaves the earlier plan.

## Done when

1. `pnpm test packages/server/test/intake/propose-job.test.ts packages/db/test/intake-tables.test.ts`: `Test Files 2 passed`, `Tests 76 passed`. The cases of the brief:
   - Same run for a second call and for two at once; slices by `sliceMs: 0` and by a clock of the test, no waiting; `proposePlan` counted: never in a request.
   - The sliced plan equals that of one call. The test asserts that this plan has 2 references, a new field shared by two tables of one type, and one table left open.
   - A repeated table name stays out of `types`. This is tested on the functions of `intake/propose.ts`, because `object_key` is unique in a project and the database cannot hold two.
   - The earlier plan stays after a cancel (waiting, between slices, just before the last commit), a cut slice, a commit that dies, `no_access`, `too_wide`, `invalid_plan`, `nothing_staged` and `internal`.
   - Hidden and read-only fields are not in the plan; the sweep and the cancel know the kind; `savePlan` excepts only the job's own run.
   - Money: `currency: { fixed: 'EUR' }` in a SEK project is unchanged after `plan.save` and `plan.get`; `Cost kEUR` stays `column_unmatched` and is in no field.
   - Seven conditions taken out one by one: each made at least one test fail, and each was put back.
2. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/propose.slow.test.ts`: `Tests 4 passed`. Figures under `Slices:`.
3. `pnpm test packages/server-admin/test/restore/intake.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/procedures.test.ts packages/api-contract`: `Test Files 13 passed`, `Tests 717 passed`. `node autobuild/steps/timps1-gate.mjs cases 1 3 16`: ok, exit 0; `fences`: ok.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. The labels are below.

TIMPP: the one place where a matching profile goes before the rules is marked in `packages/server/src/intake/propose.ts`, `proposeAll`.

Slices: measured again after the review, which made the bound stricter; 4 CPUs, limit 20 s, seconds of each slice, the last call last.
- 200 tables of 500 headers, 50 types of 200 fields with 5 labels, unknown headers: 23 slices of 1.9 to 4.6, then refused as `too_wide` (1.4).
- The same with misspelt labels: 23 slices of 2.6 to 5.5, then refused as `too_wide` (1.4).
- Just below the bound, 8 open tables of 500 headers and 50 typed ones, 32 MB of rows read: 5.3 5.1 5.3 4.9 5.1 3.4, last call 4.9, plan of 50 tables saved.
- Labels of 97 characters that are nearly the same (survey questions, 3,000 of them), misspelt at the beginning: 59 headers in one call 6.1, done; 8 tables of 100 headers refused, 0.3 a slice.
- Typed tables of such questions, 100 headers each that their type (200 questions) does not name: 8 tables, typing at most 4.3, last call 5.7, done; 50 tables refused after slices of at most 5.6.
- The longest slice of this run was 6.1 s; at the bound the dearest call may take about 10 s.

For the chain session:
- `intake.plan.propose { projectId, expectedVersion }` answers `{ runId: string }`, nothing else. S08 adds `useAi` and `goOn`, and may make the answer a union.
- Refusals in this order: `FORBIDDEN` (preview), `NOT_FOUND`, then `CONFLICT` with `project_closed`, `project_removing`, `run_active` (a run of another kind), `version`, `nothing_staged`. While a proposal is active every call answers its id, whatever `expectedVersion` says.
- Follow it with `intake.runs.get`: `kind: 'propose'`, `done`/`total` count tables typed (both stay 0 for a small input), `state`. When `done`, read `intake.plan.get`: `planVersion` is one higher and `stillToAsk` is `{ table, from: 0, type: true }` for every table, or `[]` when nothing is open.
- `errorCode` of a failed run: `too_wide`, `nothing_staged`, `invalid_plan`, `no_access`, `internal`. Only with `too_wide`, `counts.tooWide` is `{ tables, headers, targetFields }`.
- `plan_checks` exists and is emptied by a new proposal and a new collect; nothing writes or answers it yet.

## The first whole run

- `pnpm verify` ended with 2 of 85,533 tests failed after 2734.3 s, both in `packages/db/test/migrate/migrate.test.ts`: "runs a no-transaction file, which can build an index concurrently" and "builds an index again that a lock timeout left invalid (T09FS05)". Both timed out at 5 s. Alone they take 0.06 s and 0.43 s.
- It was not load. Building an index concurrently waits for older transactions, and the restore tests `pg_dump` the whole test database in one. My slow test did not remove the rows it staged, and I had run it six times before.
- Measured: one such run takes the dump from 0.38 s to 1.86 s. With the rows of six more copies it took 8.1 s, and the T09FS05 test failed again with `pg_dump` blocking it in `COPY tenant.intake_objects`. Without the rows both tests passed with dumps running all the time.
- What is inferred: the log of the failing run names no blocker, so that its dump was the one at fault follows from the times in the log and from this reproduction.
- Repaired in `propose.slow.test.ts`: it purges its tenant and vacuums at the end, and leaves the database as large as before. No other test was changed for it. In the second whole run the two took 0.07 s and 0.44 s.

## Corrected on the way

- My first bound counted only the number of labels. Labels that are nearly the same cost up to 200 times as much, and a call at that bound could have run over a minute and blocked the worker. `headerWork` now counts the pairs the rules really compare, for a sample of the labels; all 14 shapes measured then took 6 to 18 ns a unit, at most 9 s at the bound.
- `ai-map.test.ts` ("never from a job or a workflow") failed because a comment in the new job named a file `ai-map-request.ts`. The job imports nothing from there; the comment was reworded, the test not touched.

Deviations:
- `packages/server/src/jobs/intake-run.ts` (new) and `intake-collect.ts` are outside "Owns": what the collect job did around its collector is now shared by both jobs instead of copied. The tests of `intake.collect` are unchanged and pass.
- `packages/api-contract/src/index.ts` exports `INTAKE_PLAN_OBJECTS_MAX`, and `packages/server-admin/test/restore/intake.test.ts` has one of its runs of kind `propose`: both are wiring outside "Owns".
- Typing ends early when 50 tables have a type, since a plan holds no more. A table too wide for a call by itself is left without a type.
- The choices the brief leaves open (rows read, languages, time zone, the bound, a late cancel) are lines `TIMPS1S08a` in `docs/DECISIONS.md`. The limit with its figures is TIMPS1-08a-1 in `autobuild/FINDINGS.md`.

Skipped: none. No live check belongs to this step.

Rule 14: nothing generic was built, so nothing was searched for; the rules and the dictionary are `@erp/intake`'s. Rule 16: no screen, as the brief puts screens out of scope and `apps/**` is closed.
