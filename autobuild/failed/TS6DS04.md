# TS6DS04: handover to a fresh container (23 December 2026)

The work of the step is `autobuild/failed/TS6DS04.patch` (made on ef3679da5): `packages/db/src/copy/bulk.ts`,
`packages/db/test/copy/bulk.test.ts`, `packages/db/test/copy/kit.ts`. It is not in the tree and not reviewed.
The builder's report is `autobuild/reports/TS6DS04.md`.

## Done

The bulk copy and its 40 cases. Typecheck, lint and check pass.

## Not done

A full `pnpm verify` with exit 0, the build gate, the review.

Four full runs were red in the old container. The fourth ran on the final code after the test databases were rebuilt
(`erp_test` was 945 MB) with fsync, synchronous_commit and full_page_writes off in the local cluster: exit 1, 2,342 s,
8 failed of 57,714. `bulk.test.ts` passed in it, its cleanup hook too. The 8:

- 5 cases over the 5 s limit: `sql-isolation.test.ts` (2), `scope-index-review/implies.test.ts`,
  `ai-eval/builder.test.ts` ("plays every step"), `request-path.test.ts` ("a locked tenant answers 402").
- 3 more cases of `ai-eval/builder.test.ts` with a CONFLICT (409): they follow the timed-out case, and pass when run
  without it.

The four files alone, with this work in the tree: also red at 5 s; all 46 tests pass with `--testTimeout=60000` given on
the command line. So the failures of run 4 are time only. No test or limit was changed.

## Open question

The cleanup hook (`afterAll`) of `packages/db/test/dated/scratch.ts` ran over 10 s in the builder's run 3, and the one of
`storage-default.test.ts` in runs 2 and 3. Neither did in run 4, after the rebuild and with fsync off. Which of the two
helped, or whether it was chance, is not known.

## To go on

1. `node autobuild/ab.mjs takeover`, `pnpm install`, `pnpm db:setup`.
2. The step stands in phase `rescue`. Do not use `retry` (it builds on Fable). Put into its brief that the builder applies
   the patch (`git apply autobuild/failed/TS6DS04.patch`), runs the checks and one full `pnpm verify`; then `replan` (the
   same id is allowed) and `resume`. This is the step's one rescue: a second failure blocks it.
3. The rules for this build are in the `notes` of `autobuild/plan.json`.

## For the replan after the merge of TS6A and T11F

These are not in the briefs yet:

- TS6DS11b: the restore guard `moved_since` (see the `notes` of `autobuild/plan.json`). Failing test first: a moved
  tenant, restored to a moment before its move. Then the refusal in `checkRestoreGuards`
  (`packages/server-admin/src/restore/replay.ts`), before anything is staged and again before the swap: any
  `platform.tenant_moves.switched_at` later than the restore point (covers A to B to A), or a `tenants.database_id` in the
  snapshot that differs from the present one. TS6DS14's review names it. If it does not reproduce, tell
  session_016VpDmofqeEMTHahKnhzyj4 and session_016VpDmkayNDkECv3ua17Guo.
- TS6DS07a: `databaseRefusals` throws on a database that was never migrated; the preflight must make that a refusal.
- TS6DS05: an `append` entry with an empty `since` (`record_counter_scopes`) and an integer parent key
  (`config_object_revs`); see `autobuild/reports/TS6DS02.md`. `writeRows` and `copyTable` take a `CatalogTable` from
  `copiedTables(...)`, not a name (also for TS6DS06).
- `autobuild/UI_DEFERRED.md` names old step ids: its TS6DS11 row is now 10b, its TS6DS13 row is now 11a.
- At TS6DS10a: when its reviewer has ended, `pause` before that review's gate, so that `next` is not issued before the merge.
