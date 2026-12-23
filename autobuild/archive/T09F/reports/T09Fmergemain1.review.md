# T09F first merge of main: independent review

Merge `51220d571` (branch `89c6063d0`, main `aa4710f44`), read against both parents and against the automatic merge of git (`git merge-tree`), and the change of `packages/db/src/migrate.ts` of commit `12976845a`.

Verdict: OK

Verify: exit 0 in 1690 s

One full `pnpm verify` after the last change to code and tests: 1,455 test files passed, 26 skipped; 52,261 tests passed, 48 skipped.

## Found and fixed

1. **Medium: two migrators that meet at a concurrent index end in a deadlock** (`packages/db/src/migrate.ts`; not new with the merge, 0502, 0952, 1100 and 1101 are such files). The second runner waited inside one statement, `select pg_advisory_lock(...)`. That statement keeps a snapshot, `create index concurrently` of the first runner waits for every older snapshot, and the first runner holds the lock the second wants. Reproduced with the default settings: one runner ended with `40P01 deadlock detected`. No data and no index was lost: since `12976845a` an invalid index left behind is built again, by the other runner or at the next run.
   - Changed: `withAdvisoryLock` asks with `pg_try_advisory_lock` every 200 ms, so a waiting runner holds no snapshot. `pnpm db:online` uses the same function.
   - Test: `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits, and both end without an error". It fails on the code before (deadlock) and passes now.
   - A line at the end of `docs/DECISIONS.md`.
2. **Low, a missing test: what `dropInvalidIndex` must leave alone.** The one case there was proved only that the invalid index goes. New: "drops no valid index and no invalid one of another table or schema (T09FS05)". It passes on the code as it was.

No test was removed or loosened and no limit raised.

## Checked, no change needed

- **Lost work.** Every file both sides changed: the lines gone against each parent are those the other side removed itself, or belong to the resolutions named in the merge report. No file of either side is deleted. `tools/accept/suites.json` is main's.
- **Preview rule (configuration.md §8.3).** `resolve.ts` gives a preview the published data sources, kept by the published roles; as roles also by those roles as published. The draft's come only with both `config.edit.workflows` and `config.publish` in the published grants. `sourceOf` reads the published roles and grants anew and judges the body again with them; the preview's own `heldRoleIds` are not used. A preview's rows have no cache key. main's code for types, fields, roles, grants and views is unchanged, and so is `packages/server/test/contract/preview-rights.test.ts`, which passes.
- **F3-15.** The new expectation is right, not a loosened test. §8.3 of main says the data side is "exactly as for the same request without the header", and without the header this person gets those rows. The old 404 followed from the draft judging, which main ended. The cases around it became stricter (names and params in `config.resolved`; grants, roles and role lists only the draft has).
- **Builder help.** `data_source` needs `config.edit.workflows` and `datasources.core`, the same as `forbiddenOp` and `featureIssue`; the tests state the expected kinds on their own.
- **Contract text.** Against main only T09F's clauses and the new sentences on data sources are added; main's sentences are unchanged. The sha256 of the record line is that of the file, and the line names the clauses that changed.
- **Plan and briefs.** No requirement is taken out and no limit raised; cases were added. T09FS09 may now change `packages/records/src`, for the year 0000 only; its frozen tests and `docs/contracts` stay protected and the repair gets its own review.
- **`dropInvalidIndex`**, tried on the test database:

  | Situation | Result |
  | --- | --- |
  | valid index of that name | kept (same oid) |
  | invalid one of the same name in another schema or on another table | kept |
  | unique index over double values | fails at each run, never recorded |
  | a lock timeout at every attempt | ends after the set number of retries, not recorded |

  An environment already migrated is not touched, since recorded files are skipped.

## Noted, not changed

- Low: an index another session is building by hand under the same name on the same table counts as invalid. By reading the code: the drop waits for that session up to the lock timeout, and may then drop the finished index, which the file builds again at once.
- Low: a file whose index name is taken by an index of another table is recorded without its index (`if not exists` of PostgreSQL, as before); an index name written in capitals without quotes would not be found by `dropInvalidIndex`. No migration has either.
- Low: 1100 and 1101 have no `if not exists`; after a lock timeout they fail loudly until the invalid index is dropped by hand (known, `docs/DECISIONS.md` "T09FS05 (review)").

## Frozen files changed by the merge

- `docs/contracts/configuration.md`

This review changed no frozen file.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The migration tests (5 files) three times, the T09F, builder help, tenant table and API contract tests (8 files, 171 tests), `preview-rights.test.ts` with the contract tests of `packages/config` (367 tests): exit 0.
- `pnpm kpi:k1 --gate` was not repeated: no isolation or permissions code was changed here.
