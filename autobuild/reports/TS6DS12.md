STATUS: DONE

# TS6DS12: isolation cases of a move, with canaries in both databases

The full verify was not run here; the coordinator runs it and adds its line. The contract row needs its independent review
(`docs/contracts/tenancy.md`, record line in `docs/DECISIONS.md`, review `autobuild/reports/TS6DS12.review.md`).

## Built

- `packages/server/test/isolation/hosting-move.test.ts` (18 cases). Its own `main` (platform too) and `b`; A is moved, B lives in
  `main`, C in `b`, each with a row in every table of schema `tenant`, B with a generated table too. Three runs of the real runner: held
  in its window and given up; switched and cleaned up; moved back.
- The notices by region: migration `platform/3031_tenant_moves_due_region.sql` (`tenant_moves_due_notices_region(region, lim)`), the
  method in `packages/db/src/{contract,platform-api}.ts`, the sweep `packages/server/src/hosting/notice-sweep.ts`, the lists that name
  the platform functions, the row in section 3 of `docs/contracts/tenancy.md` with its record line, `docs/ARCHITECTURE.md` and row
  CF-TS6D-1 of `docs/THREAT_MODEL.md`. The old function stays.
- `packages/server/test/isolation/world.ts`: a row of B in `platform.tenant_moves`.
- `packages/db/src/copy/preflight.ts`: a repair (below). Five lines in `docs/DECISIONS.md`, one of them the record line.

Rule 14: nothing searched, the step is platform-specific.

## The ten cases

| Case | Here (`hosting-move.test.ts`, through the API or the app's roles) | By SQL, in `packages/db/test/copy` |
| --- | --- | --- |
| 1 | `hosting: move 1. B and C have the same rows, counts and sums …` | `engine.test.ts` "left the neighbours as they were" |
| 2 | `hosting: move 2. a batch of A with one row of B is refused with 42501 in every table …` | `session.test.ts` "a forged row of tenant B in a write for A …" |
| 3 | `hosting: move 3. …`: six slices of the generated list; real changes, and B saves; the table of TS6DS10c | `window.test.ts` "waits for an open write, refuses a later one …" |
| 4 | `hosting: move 4. before the switch an app that a forged route sends to the target …` | none; the refusal of `incoming` itself is in `hosting.test.ts` case 3 |
| 5 | `hosting: move 5. client and admin are refused for A in the source …` | `switch.test.ts` "takes along who knew the old database …" |
| 6 | `hosting: move 6. …`, three: after an abort; the cleaning; moved back | `clean.test.ts`, `purge.test.ts` |
| 7 | `hosting.notice: answers the move of the caller's tenant …` | `moves-table.test.ts` "answers the window … for its tenant only" |
| 8 | `hosting: move 8. tenant job on.hosting.move_scheduled …`; the generated case is in `jobs.test.ts` | none |
| 9 | `tenant job hostingNoticeSweep: …`; with a mock in `regions/loops.test.ts` | `moves-table.test.ts` "for one region …" |
| 10 | not here: `packages/server-admin/test/moves.test.ts` "support is refused all four, and nothing is written"; `packages/api-contract-admin/test/contract.test.ts` "reads with databases.read and writes with databases.move …"; `gate/gate.test.ts` lists the four; `pnpm kpi:k2` | none |

## Defects found, each repaired

1. **Notices of one region held back by another's** (named by the brief). The case "fifty nearer moves of another region …" of
   `packages/server/test/hosting/notice-sweep.test.ts` was red with the old query (no event written) and is green with the new one.
2. **A neighbour's generated table was read whole by the checks before a move.** The check asks each generated table of others
   whether it holds a row of the moved tenant; for a small table the planner read all of it (the server counted 6 rows of B's read).
   None was answered or copied: a cost, not a leak. It now goes by the primary key, as the purge does. Its test is case 1, which
   was red before (`expected 6 to be +0`).

## Each case fails without its protection

Taken out in the working tree, one at a time, and put back. The case named failed each time; cases that build on it failed or were
skipped as well.

| Case | Taken out |
| --- | --- |
| 1 | forced row-level security on `user_roles` in both databases, and the tenant condition of the copy's read |
| 2 | forced row-level security on `user_roles` in `b` |
| 3 | the write flag that `tenant-db.ts` gives `hosting.enter` |
| 4 | the `incoming` row of the target (`active` instead) |
| 5 | (a) the `moved` row of the source (`active` instead); (b) the second attempt on the new route |
| 6 | (a) the purge of an abort; (b) the source as the database a cleaning empties, with both conditions of the purge; (c) both conditions of the purge, for the case after the way back; (d) the purge's look by the primary key |
| 7 | the request's tenant (a header was believed instead) |
| 8 | the window of the event (the mail named B's) |
| 9 | the move's own tenant (each notice went to the first one's) |

Two things came out of this. Case 1 first compared only "as before" and did not see rows of B that an earlier move had left in `b`; it
now also asks that neither canary has anything in the other database. The check that no row of the generated table is read has a
control: a read of its three rows is counted as 3.

## Done when

- `pnpm test packages/server/test/isolation/hosting-move.test.ts …/hosting.test.ts …/jobs.test.ts`: exit 0, 3 files, 152 tests. The new
  file took 26.3 s beside the two others and 22.0 s alone; its slowest case 0.8 s. The runs of the moves are in hooks, because
  they wait for the horizon of the whole server.
- `pnpm test packages/server/test/hosting packages/server/test/regions …/platform-api.test.ts …/client-functions.test.ts
  packages/db/test/copy/moves-table.test.ts`: exit 0, 20 files, 1,209 tests.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 4,774 cases; tables 157 of 157, procedures 356 of 356, jobs 80 of 80.
- `pnpm kpi:k2 --gate`: exit 0, 24,545 of 24,545.
- A changed row of B in `platform.tenant_moves` is seen: shown with a test file that was removed again. After
  `tenant_move_notice_sent` as the client, and after a change of its reason, `changed` answered `['platform.tenant_moves']`.
- The generated list (333 procedures of a tenant's host) holds `signin` 18, `webhooks` 10, `apiKeys` 5, `voice` 4, `payments` 4,
  `intake` 15, `screens` 5 (shared screens). SCIM is a route and has no procedure; stored totals have none of their own. The 80 jobs hold
  `sso.domains.recheck`, `on.sso.*`, `api_keys.audit`, `webhooks.*`, `totals.*`, `voice.recordings.sweep`, `payments.*`, `intake.*`,
  `screens.share.*`.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each, after the last change of code.
- The lists of the plan's rules, in one run: exit 0, 71 files, 2,955 passed, 1 skipped.
- Beside them, for the repair and the new row: `packages/db/test/copy packages/db/test/registry packages/server-admin/test/databases
  packages/server-admin/test/moves.test.ts packages/api-contract-admin/test/contract.test.ts tools/db/test
  tools/db/prune-test-tenants.test.ts`: exit 0, 42 files, 1,130 tests.

After the runs of the second and the last two points and of K2 only `hosting-move.test.ts` and `docs/DECISIONS.md` changed.

K1 was red once on the way (3 cases of the new file): the seeded list of allowed networks took hold when a cache of 30 s ended in the
slower run. The requests now come from an allowed address and the list holds from the start. The file also passed with pauses of 65 s
between its parts, which end every such cache.

`ps -ef | grep -c "[v]itest"` prints 0, and no database `erp_ts6d_*` is left.

Deviations:

- **The row of B is `aborted`, not `scheduled`.** A tenant has one open move at most, and the case `CF-TS6D-1 admitted` of
  `client-functions.test.ts`, which this step may not change, gives the same B an open one: with a `scheduled` row it cannot insert its
  own. The window is a year ahead and the notice is not sent, so a mark by B's move id shows. A `scheduled` row would also have been due
  for the sweep an hour after it was made, whatever its window.
- **Three runs in the file, not one**: an abort, a switch and the way back cannot be one move.
- **"Not read" of B's generated table** means 0 rows read by the server's count. A cleaning does name the table: it asks every table of
  the schema for rows of A (`tenant_fn.purge_order`), and finds none by the key.
- Case 3 calls the generated list with the inputs of `hosting.test.ts` (`{}`), as an admin: a change is refused with `TENANT_MOVING`, or
  before that for its input, its grant or a missing row. Changes with valid inputs are in the second case 3. A has a payment account,
  because `payments.account.disconnect` without one has nothing to change and rightly answers 200.
- Case 8 delivers the event with `processOutbox` and the registered handler, not through the queue; the generated case runs the job.
- `platform-api.test.ts` got an own case for the new function besides the list, because its rules ask for one per function without a
  tenant id; `regions/loops.test.ts` mocks the new function instead of the old one.
- The sweep has no fallback on a platform database without `3031`: one log line a minute, nothing marked, nothing lost.

Findings, not changed: one case of `jobs.test.ts` took 5.7 s in the last run beside the others; that file has its own limits of 120 s.

Skipped: none.

## The full verify, run by the coordinator

Verify: exit 0

Verify time: 8424 s

In parts, once on the reviewed code (the review of this step ran first, `docs/DECISIONS.md`, line "TS6D, 30 December 2026"), commit
a652ee095a, 30 December 14:21 to 16:41 UTC:

- typecheck exit 0 0 s
- lint exit 0 43 s
- check exit 0 134 s
- shard1 exit 0 1009 s Test Files 435 passed | 6 skipped (441) Tests 18569 passed | 9 skipped (18578)
- shard2 exit 0 1508 s Test Files 436 passed | 5 skipped (441) Tests 24172 passed | 9 skipped (24181)
- shard3 exit 0 990 s Test Files 437 passed | 4 skipped (441) Tests 19319 passed | 8 skipped (19327)
- shard4 exit 0 958 s Test Files 437 passed | 5 skipped (442) Tests 18364 passed | 8 skipped (18372)
- shard5 exit 0 1113 s Test Files 437 passed | 5 skipped (442) Tests 15881 passed | 9 skipped (15890)
- shard6 exit 0 922 s Test Files 438 passed | 5 skipped (443) Tests 16344 passed | 20 skipped (16364)
- shard7 exit 0 872 s Test Files 437 passed | 5 skipped (442) Tests 18506 passed | 18 skipped (18524)
- shard8 exit 0 1052 s Test Files 436 passed | 6 skipped (442) Tests 22194 passed | 8 skipped (22202)
