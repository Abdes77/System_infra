APPROVED AFTER REPAIR

Independent review of the tenth merge of main into track TS10B: commit 8c4b64f58b, parents be071484de (the track) and 07ecfa14fa (main). The reviewer did not make the merge. Frozen contract reviewed: `docs/contracts/tenancy.md`.

## What was tried

1. **Nothing lost.** `git show --remerge-diff`, and for the files both sides changed a count of lines: base + the track's change + main's change against the result. Counted so: both registers (FINDINGS, DECISIONS), RUNBOOK, HOWTO, ARCHITECTURE, BUILD_REPORT, KPI_LOG, `tenancy.md`, `en.json`, the source files of records, server and server-admin that both changed, and their tests (33 files). Every line is there, but for the two CONTRACT records and the RUNBOOK sentence that the maker changed on purpose. The conflicts in `apply.ts`, `mirror.ts`, `typemoves.mjs`, `typemoves.test.ts`, `procedure-errors.ts`, `dispatch-role.test.ts` and the manifest were read by hand: no case, assertion or check is gone.
2. **Contract.** The texts of `docs/contracts/tenancy.md` behind the hashes 9cc16777, 14235770, 7e2d538e, 057e429e, 15fb0c21 and 2066c94d were taken from git and compared. The merged file is main's with the track's words in §4.1 (`tx.storage.types`), §8.4 (a type prepared again, `max_tables_per_database`) and §9, and the track's with main's clauses. What it says agrees with the code read.
3. **The generated phase** (`apply.ts` and `vacuum.ts` whole, `mirror.ts` whole, `replay.ts` in part), each phase on a database of the environment, one only the registry knows, one not reached and one with another id.
4. **`pnpm db:typemoves`**, `status` and `revert`, with `revert.ts` whole.
5. **What did not conflict:** main's SQL on catalogs and record tables, the removal of a database (`create.ts`), the isolation probe, `versions.ts`, guards 3012 to 3016, main's changes of the job runner, the lifecycle and the restore, and the new `catch` blocks of the server.

## The two older CONTRACT records

What the maker wrote is true: 14235770 and 057e429e are parents of merge lines of both sides, and `recordLineErrors` of `tools/checks/frozen.mjs` lets a hash be a parent once. Main's two lines cannot change, so the track's must. Leaving them as they were would need a looser check, which is refused. Turning such a line into a change record with its old parents named is what this file already does (the fourth merge of this track, and records of TS7B and others). So it stays. Repaired: the record of the fifth merge named §9 alone; the track's side also brought §2.5, §4.1 and §8.4. The record of the ninth merge is right: against 057e429e the merged text differs in §4.1, §8.4 and §9 only, so §2.5 was the same.

## Found and repaired

- **F1, high: `revert` could write into a database that is not the workspace's.** A sealed URL can be replaced by one of another database. The phase compares the database's own id; the command did not, and the migrator's handle does not either (§4.1). Where the other database held the workspace's older placement and rows, the type was reverted there and that state went to the platform row. Now `sealedUrl` (`packages/db/src/migrate-targets.ts`) opens the database, compares the id and refuses; `revert` asks it before the first write, and `mirrorAsMigrator` takes the URL from it. Test: "writes nothing in a database of the registry that holds another id or none, nor its state on the platform row" (`packages/records/test/move/revert.test.ts`), red first (exit 0, records moved).
- **F2, low: `revert` could print the host of a sealed URL.** The codes of a connection were matched without an underscore, so `EAI_AGAIN` and `ERR_TLS_CERT_ALTNAME_INVALID`, whose messages name the host, went out as the driver said them. Test in `tools/db/typemoves.test.ts`, red first.
- **F3, a test that was missing:** that the vacuum runs in a database only the registry knows was decided and not held by a test. Case added in `packages/db/test/generated/registry.slow.test.ts`, also that nothing is vacuumed while the id is another one; red with the call of the vacuum taken out.
- **F4, low: the dialog that attaches a printed file** says "Saving is paused for a few seconds" while a type is moving (`print:files.refusal.moving`). Test in `apps/client/test/outputs/outputs.test.tsx`, red first.
- Words: the sentence on `replay.ts` in DECISIONS, the RUNBOOK on `revert`.

## Looked at and found in order

- The phase makes, compares and vacuums nothing in a registry database before the id is compared, under the lock. Two runs wait for one another at that lock; every later transaction and lone statement compares the backend that holds it. Connections are closed in `finally`.
- For a registry database only ids, fixed sentences and codes are said. The phase sets no type `ready` or `moved`: it makes `created`, and the vacuum writes no placement.
- `revert` can be used by whoever holds the migrator's URLs (and the key ring for a registry database). If it stops before the end the type stays `reverting` and the next call goes on. If it stops between the two databases the type is `reverted` and the platform row is old; a second call refuses, and the watch job reports every placement changed in the last seven days, so its next run repairs the row.

## Left open

- Low, older than the merge: `revert --target <t>` lays the target's variables over the process environment, so a `MIGRATOR_TENANT_DATABASE_URL_<ID>` left in the shell still counts for `revertType`, while the look before it knows the target's alone. Read, not run.
- `generated/replay.ts` does not reach a database only the registry knows (main's decision). No product code calls it yet.

## Run

On a PostgreSQL server of this review's own, in a network and mount namespace of its own, with databases `erp_rvw10_*` and without the global setup. `max(applied_at)` and the row count of `meta.schema_migrations` in `erp_moved_tenant`, `erp_multi_a` and `erp_test` of the shared server were the same before and after (176, 176 and 309 rows). The server is stopped and its data deleted.

| Command | Exit | Result |
|---|---|---|
| `packages/records/test/move`, `packages/db/test/generated`, `restore`, `migrate` and `write-path/exports.test.ts`, `tools/db/typemoves.test.ts`, `apps/client/test/outputs`, `packages/i18n/test`, with the slow ones | 0 | 793 passed |
| `packages/server/test/isolation` | 0 | 5,024 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 | |
| `node tools/checks/frozen.mjs --reviewed` | 0 | with this report |

## Not verified

The full `pnpm verify`, the browser suites, `pnpm test:moved`, `pnpm test:split`, the rest of the server and server-admin suites. The comparison of schemas after different orders of the migrations is the maker's and was not run again. Of main's 670 commits only what item 5 names was read. Read in part only: `recordTypeMoves.run` (to the start of a run) and `recordTypeMoves.watch` (which placements it reports), `isolation-probe.ts`, and main's changes of `restore/neon.ts`. No TLS error and no stop between the two databases was made to happen; those two rest on the unit case and on reading.
