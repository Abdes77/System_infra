No changes needed.

Nothing under `packages/` was changed by this review, so there is no `Verify:` line of its own. No frozen contract file changed in the step.

## What was checked

- **Migration `4640`** against the brief, column by column: types, defaults, the eleven checks and their names, the five indexes with
  their two partial conditions, `tenant_id` first in both keys, `tenant_fn.protect` on both tables, no `revoke`, additive only.
- **Drizzle** `sharedScreens` and `sharedScreenOpens` against the migration (by reading): same columns, checks and indexes.
- **Later steps** (TAS5S04 to TAS5S08, read by searching for the columns): each state, column and index they use exists.
- **Restore kind** `keep` for both with the reason. The new counts in `tenant-tables.test.ts` (40 and 38) follow from the two tables; two
  assertions were added and none was loosened.
- **Feature key** `assistant.share`: after `ai.builder`, excluded by its exact name in `testing.ts` and `billing/support.ts`, in no plan or
  template of the diff. The other users of `FEATURE_KEYS` (isolation and billing-stage tests, the admin template editor) take every key on purpose.
- **Tests**: refusals are compared by constraint name; the byte limits are hit exactly (65,536 and 8,192) and passed by one, also with
  two-byte characters; the other tenant's row is proven to exist before it is proven unreachable. Nothing is mocked.
- **Scope, licences, secrets**: no procedure, job, screen, dependency or copied file; no secret.

## Commands run by this review

| Command | Result |
|---|---|
| `pnpm db:migrate`, twice | 0 files applied both times (the build had applied `4640` already) |
| `pnpm test` with the step's test, `tenant-tables`, `packages/db/test/contract`, `packages/api-contract/test`, `packages/server/test/billing` | 32 files, 1,873 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 2,518 cases, tables 98 of 98 |

Not run by this review: `pnpm kpi:k4 --gate` and the full `pnpm verify`. For K4 I read the log of the gate
(`autobuild/logs/TAS5S01.build.1.log`): 0 failed of 5,117 requests, `4640` applied under load.

## Notes, all low, nothing to do in this step

- The builder's full verify (exit 0) ran with an edit of `packages/builder/test/page-editor/page-editor.test.tsx` that the orchestrator
  took out afterwards. The committed tree itself has therefore no full verify on record that I saw, and that test can still fail on a
  busy machine (finding F-TAS5-1).
- The head comment of `4640` says `note` and `recipients` are emptied "after sending"; for `recipients` it is 30 days after, as the comment
  at its index says. Left, because an applied migration is never edited.
- The two K4 rows in `docs/KPI_LOG.md` carry the step name `S083`, written by the tool; the builder's report says so.
