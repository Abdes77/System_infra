# TS10B.merge5: merge of origin/main (79c123d8e2) into claude/final-build-ts10b-e-a

Merge commit `1853c52e2b` (parents `91d9e828e9`, `79c123d8e2`; merge base `3e7bada168`; about 1,700 files, among them TS7B (regions), TAS5 (shared
screens), TWS9-F1 (refunds of closed workspaces), TIMPVG/VH/VM and the keeper's work on the test runs). All ten conflicts are resolved with both behaviours kept.
Then `06fd462e85` (briefs, plan, hand-over), `f256967e48`, `1d3898c333` and `a3367b6120` (tests), and the commit with this report. No new migration, and no product code beyond the
merge itself.

## The conflicted files

| File | How it was resolved |
|---|---|
| `packages/records/src/testing.ts` | Main's new `insertRawRecords` and our placed `insertRawRecord` share one writer, `writeRawRows`. It asks the places of the values and the table inside the transaction; main built the statements before it, where nothing knows where a type lives. No index entries for a moved type. |
| `packages/db/src/testing.ts` | Our repeat in `purgeTenant` over main's kept connections (`withKeptConn`). |
| `packages/server/src/middleware/procedure-errors.ts` | Imports of both; `retryRefusal` and main's `WRONG_REGION_ERROR`; the comment names both. |
| `docs/contracts/tenancy.md` §4.1 | Our sentence on `tx.storage.types` and main's on the region guard. |
| `packages/records/test/index-fill.test.ts`, `packages/server/test/assistant/run.test.ts`, `packages/server-admin/test/restore/other-tenants.test.ts` | Imports of both. |
| `docs/DECISIONS.md`, `autobuild/FINDINGS.md` | Both sides. By line against both parents, over the shared documents and the source files both sides changed: only the record line below and one rewritten comment differ. |
| `tools/contract-frozen.json` | `pnpm contract:record`. |

`autobuild/kpi.json` and `docs/acceptance/suites.json` are main's; the run files of this track are unchanged by the merge.

## Conflicts git did not see

| Found | Repair |
|---|---|
| Main's merge line for `tenancy.md` names main's file `3c7bd473...`, as our line of the fourth merge did; a hash can be a merge parent once. | Our line for `5fc2406a...` is a change line now, with the review its merge had (`TS10Bmerge4.review.md`), as was done before. |
| `packages/records/test/raw-records.test.ts` (new in main): its index case expects entries, which a moved type does not have. | That case has tenants with `placement: 'shared'`; the other cases run on the moved type. |
| `packages/server/test/isolation/regions.test.ts` (new in main) makes tenants in databases of its own, without the generated table of a moved run. | `placement: 'shared'`, as in `registry-worker.test.ts`. |
| The scan of the record writers in `test/move/refused.test.ts` names each writer; the raw insert now stands in `writeRawRows`. | The name in the list and in the one exemption, same reason (a test helper). The exemption also covers `insertRawRecords` now. |

Looked at, nothing to repair:

- **Readers and writers.** A search of main's changes for record tables, `storage ===` and calls of the store: no new product code reads or writes record rows past the store. The shared screens
  read through the store's lists and write `tenant.shared_screens` alone. `kept-tables.ts` and the refunds touch no record type that can move.
- **`RECORD_TYPE_MOVING`.** The new `catch` blocks (`share/{copy,page,send,store}.ts`, `jobs/run.ts` `overtaken`) stand around no write of a record. The runner still queues a refused job again without an attempt.
- **Restore.** `shared_screens` and `shared_screen_opens` are in main's manifest as `keep`, and in `export-columns.ts`; `rule.test.ts` passes, so 3815 needs no successor.
- **Migrations.** Main brings 0646, 3110 to 3114, 4534 and 4640: no name is taken twice. None was edited, neither main's nor 3302 and 3811 to 3815.
- **Procedures.** Main's new ones carry their own rule rows and isolation inputs; this track added none.
- **Regions.** `region-sweeps` passes over this track's code. The region guard stands before a pool is opened, so before our placements are read.

## For later steps (in the briefs now, not built)

| What | Step |
|---|---|
| Tests on record rows name their table through the helpers; `OWN_TABLES` for lists of the catalog | TS10BS20 to 30 (but 28a), 33a |
| A type of its own in the isolation world, never `ids.sharedTypeId` | TS10BS26, 27, 30 |
| Account `records`, not main's new `settles`; loops by region | TS10BS26, 27 |
| The region guard beside the prologue | TS10BS19 |
| Two titles more, in brief and check: fields in columns beside `extra`; generated queries against the scan | TS10BS30 |
| Measured times: `test:moved` 618 and 761 s, `test:legacy` 669 s | TS10BS32, 32a |
| The merges since this one | TS10BS33a |
| Each step needs one green full verify (board order 1031), GitHub's run counts | all |

`node autobuild/ab.mjs validate`: no errors (`PLAN_REVIEW.md`, "Round thirteen").

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm install`; `pnpm db:setup`; `pnpm db:migrate`; `--target test`; `--target moved --no-generated` | 0 | 8 files each |
| `node tools/verify.mjs --only typecheck`, `lint` on the final code | 0, 0 | |
| `node tools/verify.mjs --only check` | 0 | on the final code |
| `ERP_CONTRACT=1 pnpm test` on `packages/{db,records,jobs,api-contract,i18n,server,server-admin}` and `tools/db`, on the merge commit | **1** | 1,820 files and 46,710 tests passed, 1 test failed (the scan above), 85 skipped; 3,420 s |
| that file and `raw-records.test.ts`, after the repair | 0 | 23 passed |
| `pnpm test:moved`, first whole run | **1** | 26,199 passed; `regions.test.ts` failed in its set-up |
| `regions.test.ts` after the repair, moved and ordinary | 0, 0 | 23 passed each (the first try, `1d3898c333`, put the option too early and did not work) |
| `pnpm test:moved`, whole, on `a3367b6120` | 0 | 26,215 passed, 4 skipped, then 1,810 with every field indexed; 548 s; proof accepted by `ts10b-proof.mjs moved` |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files match and are reviewed |

The wide run was not repeated after its one red test; since then only two test files changed (`refused.test.ts`, `regions.test.ts`).

## Not done

- A full `pnpm verify`: the session runs it after this merge.
- An independent review of the merge: `tenant-db.ts` holds main's region guard and our placements, joined by git without a conflict. TS10BS19 examines it; its brief says so.
- `pnpm test:legacy`, `test:split`, `test:contract:indexed`, browser suites, KPIs. No deploy, no hosted database, no pull request.
