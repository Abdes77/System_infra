# TWS1 merge 1, review: main 0255113b2 and TWS18 18d94bb5c merged into TWS1

No fault found in the merges or in the repair. No guard of main, TWS18 or TWS1 was dropped or weakened. One line changed, by the chain session's ruling: the lint error in the door's browser part, with a new test. Nothing is committed.

Verify: exit 0 in 3705 s

One full `pnpm verify` after the last change of code (`.tmp/verify-TWS1-merge-review.out`, last line `VERIFY EXIT 0`): 2,295 files and 92,004 tests passed, 34 files and 63 tests skipped. That is the merger's count plus my file of 14 tests. Lint, typecheck and check were green in the same run, with no exception. Nothing was red by chance.

Tenants in `erp_test` before the prune: 0. After it: 0. The database had been dropped and rebuilt, pruned with `--all` and vacuumed just before.

## Findings

High: none. Medium: none.

1. **Low, repaired by the ruling: `packages/server/src/sites/door/browser/ticket.ts:116` broke `noFloatingPromises`.** It is now `if (!kept()) void fresh();` with a one-line comment.
   - `fresh()` awaits only `ask()`, whose whole body is in a `try` with a `catch` that answers undefined; its `then` makes two assignments. It uses no storage and no crypto.
   - Run, not only read: `packages/server/test/sites/door-touch.test.ts`, 14 cases. Fetch rejects, rejects with nothing, throws at once, answers nothing or is cut off; the answer is no JSON, empty, null, without a ticket, or its body breaks off; the clock throws; `AbortSignal` or `crypto` is missing; the storage is forbidden. No unhandled rejection in any, and the next touch asks again.
   - With the `catch` taken out of `ask`, 13 of the 14 fail. The other one, an answer without a ticket, is no failure of a call.
   - **Files of this change, for a commit of its own:** `packages/server/src/sites/door/browser/ticket.ts` and `packages/server/test/sites/door-touch.test.ts`.
2. **Low, left as it is: an old line of `docs/DECISIONS.md` was rewritten** (the contract record 973dffc8, a merge line that became a change record). The file otherwise only gets new lines at its end. The line itself says why: a hash can be a merge parent once. The contract check passes and the review it names is the same.
3. **Low, left as it is: an odd `limitMs` in `platform-api.ts`.** In a process without `setDbLimits`, `Infinity` or a number above 2^31 is cut to 1 ms by Node, so the call times out almost at once. With `statementMs` set, the shorter limit applies. It is TWS18's behaviour, not the merge's, it never lets a call run without a limit, and the one caller (`door/table.ts`) never passes such a value.

## The questions

**1. Isolation, sign-in, permissions.** Each hand-resolved file of code was compared with its parents.
- `platform-api.ts`: a call with a limit of its own, and `pingDb`, take the shorter limit; other calls keep `onOneConnection`; without `setDbLimits` the pool and the plain path are as before.
- `runtime.ts`: main's `fresh` is whole, with `ttlMs` as the only addition. `app.ts`, `cron.ts`, `jobs/index.ts`: every registration of all sides is there.
- `lifecycle/delete.ts` and `export.ts`: main's, plus the one line each for `site_domains`, filtered by `tenant_id`. TWS1 had changed nothing else in the two old files.

**2. Lost lines.** Compared by script for every file of both merges, against all merge bases. Every line that is gone was moved, recounted, given a comma or joined. `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` under `autobuild/` are TWS1's own on purpose, so TWS18's copies are only on its branch. The old CI fixtures were deleted by main.

**3. Fingerprint.** `readFingerprint` in `world.ts` is main's plus the entry `platform.site_domains`; the rest of that file's difference is the seeded website name. `platform.door_marks` has only `key`, `count` and `expires_at`. A counter's key is stored as an HMAC. The tenant's and the site's id go into some counters, but hashed before that HMAC. A used ticket is stored under its own `newId()`. So no column and no key names a tenant.

**4. Tests.** The split export case keeps every expectation, for the split and for the legacy tenant. No limit, fixture, check or test was loosened; the lines gone from main's tests are the replaced counts and titles. The counts 70, 68, 56 and six transient equal the real lists, as do the feature keys and the grants of the client role.

**5. Migrations.** No number twice: platform 4500, 4501, 4578; tenant 4502 to 4508. No existing file was changed. I built four databases: fresh, and one each from the migration folder of main, TWS1 and TWS18, upgraded with the merged folder. A further run applied 0 files. The four schema dumps hold the same lines apart from pg_dump's random token; the one that started from TWS18 has two lines in another order.

## Attacks on `platform-api.ts`

A throwaway script on `erp_test`, in four kinds of process: without `setDbLimits`; one connection and 700 ms; two connections and 700 ms; one connection without a time limit.
- A row locked by another session: the call ends at the shorter limit, is not counted, and the connection serves the next statement at once.
- The server ends the connection in mid-call: error 57P01, and the next call opens a new one.
- Limits of 0, -5, NaN, Infinity and 2^40; a failing statement; an error and a door call inside a transaction: each ends, and no setting stays on the connection.
- 400 mixed calls at once and 300 races of limit against answer, per process: no cancel hit a later statement, no unhandled rejection. At the end 4, 1, 2 and 1 connections were open, as allowed, none busy; the most open at any moment is what `db-limits.test.ts` counts, and it is green.

Mutations, all taken out again: the shorter limit dropped in `rows` and in `pingDb`, the process's pool size ignored, the connection given back before the cancel was served, `site_domains` dropped from the deletion and from the export. Each made at least one test fail.

## Run

| What | Result |
| --- | --- |
| `pnpm verify`, full | exit 0, 3,705 s |
| in it: db / isolation | 4,028 / 3,730 passed |
| in it: sites / door / images | 112 / 175 / 96 passed |
| in it: export-delete / api-contract / `@erp/site` | 28 / 107 / 1,310 passed |
| `pnpm lint`, `typecheck`, `check` before it | exit 0 each |

The three tests known to be red by chance were green in the full run, so I did not run them alone.

My first attack run went to `erp_dev` by mistake, because the script did not name the test target. It wrote 33 counter rows to `platform.door_marks` there; I deleted exactly those and ran everything again on `erp_test`.

## Read

CHAIN.md (the merge rules), the remerge diff of both merges (code, tests, checks and `tenancy.md`; of the other documents only the script's list), 5bdfd6362, `platform-api.ts`, `db-limits.ts`, `connection-failure.ts`, migration 4578, the door's `table.ts`, `browser/ticket.ts` and parts of `counters.ts`, and the difference between main and the branch in the isolation, export and table tests. The merger's report last: it agrees with what I found, except that its lint error is now gone.

## Not checked

- `pnpm test:e2e`, `test:a11y` and every KPI. The pass for KWS9 (e) in `kpi.json` is not to be relied on, as the merger's report says.
- The 34 skipped test files.
- A network that goes dead after the statement was sent (no answer and no error).
- The websites' and the door's own code beyond what the merges touched; TWS18's second review of the door is still open.
- Main's commit 1a4435b2d, which is not merged, and the changed briefs in `autobuild/steps`, which are another agent's.
