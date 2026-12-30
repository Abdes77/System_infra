STATUS: DONE

TPREP1S02 "The tables". The draft `autobuild/failed/TPREP1S02-ahead.patch` was applied with `git apply --exclude='autobuild/*'`, read against the brief and run for the first time. It needed two repairs: one test whose result depended on the query plan (below, "Repairs"), and one wrong sentence in the comment of `5004`. The SQL statements of the draft are unchanged.

Verify: exit 0 in 6600 s

Test tenants: before 1782, after 181

Red run: test-1, run 1, exit 1, tree 6cdef969d1c81670: apps/client/test/shared-list.test.tsx > own shares > asks once at a visit, and once more at the next, whatever was loaded before

The full verify was not green in one go. In run 1 ten of the eleven parts were green and `test-1` was red with the one test above; run 2 repeated only `test-1`, on the same tree `6cdef969d1c81670`, and it exited 0 in 744 s. "the 8 reports hold all 3344 test files, each once."

The red test expected 3 calls of the list and got 4 (`shared-list.test.tsx:393`). This step changes nothing under `apps/`. Probable cause, inferred from reading the code and not proven: `loadData` in `apps/client/src/views/settings/shared.tsx:73` removes the earlier query only when it is `type: 'inactive'`; when the page left a moment before still holds it, the visit fetches both cached pages again, 2 + 2 = 4. That code is main's (TAS5S28). It was not changed, and the test can go red again until its owner looks at it.

## Done when

- **The named tests pass.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test <the five paths of the brief and the eight further ones it lists>'` on the final code: `exit 0 in 393 s`. Tests passed per path, counted in the full verify's report, none skipped or failed: `checklists-tables` 39, `tenant-tables` 9, `isolation/tables` 664, `export-secrets` 13, `server-admin/test/restore` 268 in 29 files, `sql-isolation` 38, `contract/client-role` 26, `isolation/client-role` 1, `isolation/lifecycle` 17, `purge` 6, `restore/functions` 22, `base-tables` 10, `export-delete` 39 in 4 files.
- **As the app and as staff nothing closed changes.** `packages/db/test/checklists-tables.test.ts`, each case as `erp_client` and as `erp_admin` in every tenant database: "a published version" (change, take back, delete, with and without the mark of a removal), "a locked checklist" (does not change or go; answers, photos and history not changed, added to or deleted; nothing moved to it or from it; `report_file_id` and `small_file_id` once and alone).
- **`restore_swap` with the raise, and `purge_tenant`.** `packages/server-admin/test/restore/checklists.test.ts`: swap and `raiseVersions` in one change of the staff role over a published version and a locked checklist with answers, history and photos; every row is back, the versions are above all there were, the history keeps its numbers, the rows are as closed as before; after `purge_tenant` none of the nine tables holds a row of the company. `purge_tenant` also in `checklists-tables.test.ts`, with a second company left untouched.
- **A lock and a save at once.** Four cases with sessions of their own that are seen waiting in `pg_blocking_pids`, no sleep: the lock first (11 writes wait, all are refused), a lock given up (all pass), the save first (the lock waits and closes over the answer, a later one is refused), two saves that write the answer before the number (no deadlock).
- **`pnpm db:migrate` twice.** First `ok, 9 file(s) applied`, then `ok, 0 file(s) applied`, `generated ok, 0 applied, 0 failed`, exit 0.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** exit 0 in 106 s, 32 s and 102 s in the `both` run, and again as parts of the full verify. squawk has read the nine migrations with `--only check`.
- **Test count.** `count.mjs --compare` first named two tests as lost: they are the two titles of `tenant-tables.test.ts` that hold the counts, now 75 keep in all, and 73 restore, 70 keep. Nothing else was lost. Then `--write` from `.tmp/TPREP1S02-verify.json`: 3344 files, 147062 tests; `--compare` afterwards exit 0. The new baseline also takes in tests that came with the merge of main, which are not this step's.

## Repairs

- **"a statement that changes the tenant while it runs gets past no trigger"** passed at first and then failed every time: `delete … where checklist_id = $1 and set_config('app.tenant_id', …) is not null` answered `ok` in place of `23503`. No row was removed. Read row by row, PostgreSQL evaluates `set_config` before the condition of row security (seen with `explain`), so the statement finds none of the company's rows; by the index the rows are found first and the trigger refuses. The test now sets the plan: by the index the exact code is asked for; row by row either the code or a statement that finds nothing; and after every single statement, in both plans, all rows of the company must be the same (before, only once at the end). An insert that changes the tenant was added to the cases.
- **The comment of `5004`** said that no app role has USAGE on `tenant_fn`; it is `erp_client` that has none, `erp_admin` has it.
- For that comment the nine new tables, their three functions and their rows in `meta.schema_migrations` were removed from the five local databases that had them (`erp_dev`, `erp_test`, `erp_multi_a`, `erp_multi_b`, `erp_moved_tenant`) and migrated again. They held only test rows, and the files were not committed.

## What later steps must respect

- **Take the checklist's row first** (`for update`, or the raise of its version), then answers, photos or history. The trigger takes that row `for no key update`; who writes a part first and the checklist later can wait in a circle with others.
- `locked_at`, `locked_by_type` and `locked_by_id` are set together, and only on a `complete` checklist. `complete` needs `completed_at`; a draft has neither `completed_at` nor `completed_by` (reopening empties both). `completed_by` may be null: completed through a link.
- `report_file_id` only on a locked checklist, once from null, in an update of its own: not together with `version`. The same for `small_file_id` on a locked one. Setting a photo aside after the lock is refused.
- `checklist_answers.version` has no default: write the new number of `checklists.version`. A JSON null as `value` is refused; write SQL null.
- A person or a link, never both: `answered_by` or `link_id`, `added_by` or `link_id`.
- A removal sets the mark `erp.checklist_removal` = `on` for its transaction and deletes in the order subjects, answers, history, photos, reports, checklist: no foreign key cascades. S06 adds its tables to `REMOVALS` with its first literal delete.
- A template has one draft at most. Publishing sets `number`, `sha256` and `published_at` in one update.
- `preparation_erasures.at` is part of the key and defaults to `now()`, the start of the transaction: the same key twice in one transaction is `23505` (S10).

## Decisions

Decision: TPREP1S02: a refusal of the triggers is SQLSTATE `P0001` with the code as the whole message, `CHECKLIST_VERSION_PUBLISHED` or `CHECKLIST_LOCKED`, as the document guards do, so that the server can tell them apart without reading a sentence.
Decision: TPREP1S02: a part whose checklist the trigger cannot see is refused with `23503` `CHECKLIST_MISSING`, also when the statement hid it by changing `app.tenant_id`; an update that gives a row another tenant is `42501`, compared on the two rows only (pattern `1515`).
Decision: TPREP1S02: the guard of answers, photos and history locks the checklist's row `for no key update`: a lock under way waits for it and the other way round, which `for key share` does not give, and two saves do not deadlock on the raise of the version, which `for share` would allow.
Decision: TPREP1S02: the mark `erp.checklist_removal` = `on` lets rows be deleted, never updated or added, and never lets a published version go.
Decision: TPREP1S02: no foreign key of these tables cascades or sets null, because such a query runs as the owner, whom the triggers let pass.
Decision: TPREP1S02: `checklist_reports.checklist_version` (not null) is added, because a report is served again only for the checklist's present version; it is not called `version`, which a restore raises.
Decision: TPREP1S02: neither app role may update `checklist_answer_history` (the right is revoked), since its rows are only added and go with their checklist.

Deviations: `checklist_reports.checklist_version` is a column the brief's list does not have (decision above; the brief asked to judge it). `tools/test/count-baseline.json` was written, as the common page asks. Otherwise none.

Skipped: none.

Existing code: nothing was searched for; the step is tables, triggers and tests of this platform, patterned on `0250`, `1510` and `1515`.

No server or test process of this step is running.
