STATUS: DONE

The merge of `origin/main` 25691b4a5 into `claude/final-build-tws18-e` is whole in the working tree: no conflict marker is
left, nothing is committed, and git still lists the 21 files as unmerged until they are added. The full `pnpm verify` was
left out: a message of the coordinator changed the brief (main moved to 0f415bde37; the verify runs once, after that merge).

Verify: exit 0 in 3228 s

(Added by the orchestrating session: run on 1e87863c1, which also holds main 0f415bde3; 2,658 files and 114,826 tests passed, 63 skipped, 0 failed. `lifecycle-sweep.test.ts`, red below, passed in it; `erp_test` had been rebuilt with `vacuumdb --full --analyze` before.)

**One red test for the full verify:** `packages/server/test/background/lifecycle-sweep.test.ts`, "2,500 sweepable rows take
three batches and again twice", failed twice, the second time alone (`TransactionTimeoutError: the tenant transaction ran
past its limit of 10000 ms`). It is not in the brief's list of known reds and not among its named files. The track changes
no file of that path (its differences from main under `packages/db` and `packages/server` are the door, the pictures and
their wiring). Not traced, not run on main alone, nothing changed.

## The conflicting files

"Both" means: every line of main is there (checked by `git diff origin/main --numstat`: 0 lines of main removed) and all of the track's.

| File | Kept |
| --- | --- |
| `.env.example` | both; main's `STANDBY_*`, then `SITES_SIGNING_KEY` |
| `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md` | both, main's first |
| `docs/BUILD_REPORT.md` | both, main's first; the track's sentence that the runbook is silent now names its section; security line by `findings.mjs --report --write` |
| `docs/KPI_LOG.md` | main's rows, the track's 28 rows put in by date |
| `docs/contracts/tenancy.md` | both, main's rows first; §1.7 corrected (point 5) |
| `packages/db/src/contract.ts` | both; the two `Door*` types stand after the interface |
| `packages/db/src/platform-api.ts` | both; two versions of one function made one, see below |
| `packages/db/src/schema/platform.ts` | both |
| `packages/db/test/client-role.extras.json` | both |
| `packages/server/package.json` | both (one line of main got a comma) |
| `packages/server/src/cron.ts` | both; `fxFetchJob` stays last |
| `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts` | both |
| `pnpm-lock.yaml` | main's, then `pnpm install`: 113 lines added, none removed |
| `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, `vitest.config.ts` | both |
| `tools/contract-frozen.json` | main's, then `pnpm contract:record` |

## Repaired beyond the conflicts

- `packages/db/src/platform-api.ts`: main had turned the body of `pingDb` into `answerWithin` (for `database_touch`), the track
  into `withinLimit` (for the door). `withinLimit` stays. `database_touch` calls it through `rows` with main's 5 s; its error is
  now a `PlatformTimeout` with the same message. **For the reviewer:** this is the one place where main's code was rewritten.
- `packages/site/src/client/ticket.ts`: `void fresh();`.
- `packages/db/test/door-marks.test.ts`: point 9.

## The ten points

1. **K1.** `platform.door_marks` has only `key`, `count` and `expires_at`, so main's check (columns `tenant_id`, `organization_id`,
   `reference_id`) does not ask for it. No entry and no exemption added; a line in docs/DECISIONS.md says why.
2. **`json-types`** passes. The track adds no `postgres(` call: the pool in `platform-api.ts` has main's `JSON_TYPES`, and the
   tests and `tools/kpi/sites/kws9*` use `withConn`, `psql` and the scratch helper. Tests are exempt in the check itself.
3. **`URL.canParse`** is only in two comments that say why it is not used. `void fresh()` is in.
4. **fast-check:** the track has no `fc.assert`; nothing to await.
5. **tenancy.md §1.7:** "`EXECUTE` on every `platform_api` function" is now "... except those that are `erp_client`'s alone, the four
   `door_*` of §3 among them". Four, not three: `door_count_all` came with 4579. By the catalog the exceptions are nine: also
   main's five `ads_manager_*`, which have no row in §3 (track TADH's to add; noted in docs/DECISIONS.md). No right changes.
6. **docs/RUNBOOK.md:** new section "The public door's table grows, or a process stays closed" with F11 and F13. It says too that
   nothing sends the 1 GB alarm yet: an operator has to look.
7. **`countDoor` and `WindowRule`:** `packages/server/src/sites/door` is unchanged by this merge.
8. **`door-clean`:** nothing changed. Main's cron asks no entry for a value and skips no billing stage; `sweep_tenants` walks every
   tenant whose status is `active`. Limit, as before: with no active tenant at all the job does not run.
9. **The 5,010 ms: cause found and repaired.** The server had no free connection slot. PostgreSQL's log has six refusals "remaining
   connection slots are reserved" for this test's own database from 06:03:37.9 to 06:03:40.4 on 25 December, while the case
   opened its connections. Repeated by filling the 100 slots: the old test fails at 5,036 ms, the new one passes. A hook
   before the case now opens the holder's connection and the four of the pool and waits for them. The case, its 2 s and its
   5 s are unchanged. Slots also ran out in five other minutes of the last two days' log, so other tests can meet this.
10. **Restore manifest and new checks:** `door_marks` is a platform table, the manifest takes tenant tables; `pnpm check` asks nothing more.

## Frozen files changed

- `docs/contracts/tenancy.md`: the merge of 28efed44... (track) and 164b3f1a... (main), as a merge line; then §1.7 as a change of
  its own (2d777a7b...). Its record line names the review `autobuild/reports/TWS18mergeMain.review.md`, which does not exist
  yet. The review must have that name (`autobuild/archive/TWS18/reports/` is found too) and contain the path `docs/contracts/tenancy.md`.

`node tools/checks/frozen.mjs --reviewed` exits 1 and prints two kinds of lines:
- the missing review above;
- "no merge commit holds ..." for 38 merge lines, because main's merges are not yet reachable from HEAD. Read with
  `MERGE_HEAD` and this merge counted in, all 76 merge lines are held (0 missing), so these go with the commit.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` | 0 | 65 files applied to `erp_dev`; the test run migrated the test databases |
| `node tools/verify.mjs --only typecheck` | 0 | 66.7 s, 53 of 53 |
| `node tools/verify.mjs --only lint` | 0 | 14.6 s |
| `node tools/verify.mjs --only check` | 0 | 81.6 s |
| `node tools/checks/frozen.mjs` | 0 | 54 frozen files match the manifest |
| `pnpm test` of the brief's files, one run | 0 | 62 files, 2,501 tests, 127 s |
| `pnpm test` of `packages/db/test`, `tools/build`, `tools/checks/test` and the server's cron, feed, billing advance, transport, routes and jobs tests | 0 | 228 files, 6,230 tests, 199 s |
| `pnpm test` of `isolation/client-role`, `isolation/jobs`, `background`, `health`, `packages/db/test/ping*` | 1 | 26 of 27 files, 289 of 290 tests; the red one is named above |
| the red file alone | 1 | 3 of 4 tests |

`packages/db/test/client-role*` holds only `client-role.extras.json`; its two readers, `packages/db/test/contract/client-role.test.ts`
and `packages/server/test/isolation/client-role.test.ts`, ran and passed.

Deviations: the full verify (by order).
Skipped: browser suites and KPIs, as the brief says.
Existing code: nothing generic was built, so nothing was searched.
