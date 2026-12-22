STATUS: DONE

TIMPDWS04, "Harden: independent review". The version on an import line held against every attack; nothing was changed in the two import files. `connectionUses` missed two kinds of stored use; both are repaired in `packages/server/src/connectors/uses.ts`, each with cases that fail without the repair.

T09F: 89c6063d036a2ac0038fbdcf1cb3daad64cb2143, not in main; it no longer changes only `parseCsv`. In `csv-import.ts` it now adds the match field (`matchFieldOf`, `matchValueOf`, `findMatch`, `holdsValues`, `RowMatch`), rewrites the signature and the first lines of `writeRow` and passes `found` through `writeCommandRow` and `rowsToCreate`; in `records-import.ts` it adds `match_field_id`, `linesByMatch`, `overtaken` and a new `catch` branch. Our lines are not clear of it any more, see "For S05" below.

Verify: exit 0 in 1666 s

One full `pnpm verify` of this tree after the last change of code and tests, the first run: `Test Files 1447 passed | 26 skipped (1473)`, `Tests 52095 passed | 48 skipped (52143)`. After it only `docs/KPI_LOG.md`, `autobuild/kpi.json` and this report were written.

| TIMPDW | TIMPDWS04 | second look at the version on an import line and at connectionUses (done on Opus at high) | autobuild/reports/TIMPDWS04.md, packages/server/src/jobs/records-import.ts, packages/server/src/procedures/csv-import.ts, packages/server/src/connectors/uses.ts |

## Attacks

"New case" is a case added in this step; "by hand" is a throwaway test file that was run once and deleted; "read" means read in the code, not run.

- A1: read, every changed statement. Each added condition of the job is behind `line.version !== undefined`; without the member `lineOf` keeps the same cells, `writeRow` skips the new guard and passes `existing.version` as before. The path of today is taken. T06C's import tests pass unedited.
- A2: `store.create` is reached only without a record, and the guard before it throws for any version, in `create`, `upsert` and the dry run (IV-02, IV-05, IV-06, IV-12). New case IV-12: the record is deleted, or gets another owner, right after the importer read it; the store answers `NotFoundError`, nothing is created.
- A3: new cases IV-04: `1.0` is version 1 and is written, `1e2` is version 100 and is `conflict`; a good version beside a cell that is no text, `cells: null`, a bad or a missing command id is `invalid_row`. Zero, negative, fraction, text, null, boolean, list, object and an unsafe number are `invalid_row` (IV-04 of S01). Not repaired: a fraction nearer to a whole number than JavaScript can tell (`0.99999999999999999999`) would read as 1; no server code can write one, and it can still only merge or be refused.
- A4: new case IVC-03: one row refused, one written, a crash; then the refused record is deleted and the written one edited in the same field. The next run writes the row once, keeps the person's edit, tells one `not_found` and counts 2 updated. By hand: three runs of one import at the same moment, 8 rows: 8 updated, each record one version further, no error. Deleted and hidden between runs: IVC-04.
- A5: read only for the type: both imports end `failed`, `forbidden`, with and without a version (by hand; IIC-01 for a role that also creates). "Changes only their own": `forbidden` for no version, an old one, a newer one and 2147483648 alike (by hand). Read-only field in the file: dropped by the store in both, the stored value stays (by hand). Hidden field, new case IVC-02: refused in the header alike, and an edit of it since shows in no answer. A version never wrote or told more.
- A6: II-01: B's id with B's true version is `not_found`, nothing created in A, B's fingerprint unchanged. New case IV-03: the id of a record of another type in the same workspace is `not_found` too.
- A7: read. The only insert into `tenant.import_chunks` outside tests is `importStart`, whose lines are built as `{ commandId: newId(), cells }`; its input is `typeId`, `mode`, `csv`, and an extra `version` is dropped (IVC-06). The restore copies the workspace's own snapshot, then ends every open import and deletes its chunks (`stopImports`). No caller from outside can bring in a version.
- A8: new case IV-11: an unreadable record and an id that names nothing answer `not_found` for versions 1, 2 and 2147483648 alike. `conflict` and `out_of_range` come only after the importer's own read found the record, and name no field changed by others and no value.
- A9: read: every query of `uses.ts` names the tenant of the handle, on both sides of the join with the runs; no tenant id comes from the caller. The two reads through the loader and the new `getStoredDraft` use the same tenant. UI-01 and UI-02 cover published, draft, runs and rows; the fallback's three queries were read, not run across two workspaces.
- A10: the answer holds `kind` and `count` only (U-15); `uses.ts` writes no log line. Its own errors are fixed texts. Errors of the loader that pass through hold no name, body or connection id, but two of them name an object id or a template id (`config entry <id> does not hold its own object`, `template version <id>@<n> is missing`), see "For S05".
- A11: two misses found and repaired (F1, F2). Tried and right: both storages, a draft on a base the published version has left, the same id twice, upper case, a tombstone, open runs of an old definition, a workflow in published, draft and runs counted once. An unreadable document, a missing version and a storage 2 row that holds another object throw, never "no use". `callConnector` is the only step type that names a connection.
- A12: `procedures/connections.ts` is unchanged against `main`; U-18 removes a connection in use with today's answer. `uses.ts` loads alone in a fresh process and `connectors/index.ts` with it in every suite, so there is no circle that stops the start. A kind defined twice throws while the module loads (U-14).

## Findings

- F1, medium, repaired. A patch entry of a workflow that applies no more (its template workflow is gone, or the patched body fails the format) was left out without a word: the loader keeps the body below, and `getDraft` drops the patch. A workflow that names the connection only there was answered as "no use", while a broken whole body was counted. `loadedObjects` now also judges such patches by their text (`stalePatches`; for the draft from `getStoredDraft`). Tests: `uses.test.ts`, "a patch that applies no more", U-08 (published) and U-09 (draft).
- F2, low, repaired. In the fallback for a configuration the loader refuses, a stored entry whose kind is missing or unknown was skipped, so something unreadable read as "no use". It is now judged whole, by its text; entries of other known kinds stay out. The store does not write such entries itself; a rollback of the code to a release before a new kind can meet them. Tests: `uses.test.ts`, "an entry of no known kind", U-08 and U-09 in storage 1 and 2.

With the old `uses.ts` put back, all six new cases fail with `expected [] to deeply equal [ { kind: 'workflow', count: … } ]` (`Tests 6 failed | 32 passed (38)`); with the repair the file passes (`38 passed`). This was run after the full verify; the file was then restored byte for byte (`cmp`).

No finding in the two import files, and none that needs a repair in a file outside the track.

## Done when

- `node autobuild/steps/timpdw-checks.mjs version green`: `timpdw version green: ok` (`KLOST: 500 cases, seed 20261222, 0 edits lost, 0 records created`). `uses kept`: `timpdw uses kept: ok`.
- `pnpm test packages/server/test/csv packages/server/test/connectors packages/server/test/limits`: `Test Files 31 passed (31)`, `Tests 432 passed (432)`.
- `untouched` and `small`: `ok`, run again after the KPIs.
- The three readings, each `--gate` with exit 0. The start of K1 and K2 is `autobuild/kpi.json` before S01's commit:

| KPI | At the start | Now |
| --- | --- | --- |
| K1 | 0 leaks, 2,439 cases; 93 of 93 tables, 212 of 212 procedures, 49 of 49 jobs | 0 leaks, 2,517 cases; 96 of 96 tables, 225 of 225 procedures, 49 of 49 jobs |
| K2 | 100 %, 12,974 cases | 100 %, 13,003 cases |
| K3 | list p95 47.7 ms, grouped total 553.3 ms | list p95 65.9 ms, grouped total 808.6 ms; at target (300 ms, 1,000 ms) |

- `node tools/kpi/k3-ready.mjs` after K3: `ready (3003 of 3003 index fields ready …)`, exit 0. K3 is slower than at the start. The track changes no file of the list path and the brief calls such a difference noise of the machine; I ran it once, alone, and did not look for another cause.
- `node autobuild/steps/timpdw-checks.mjs report TIMPDWS04` on the draft of this file: `ok`.

## For S05

- **The merge with T09F will conflict.** A trial merge (`git merge-tree`, nothing written) conflicts in `records-import.ts` in the header comment only, and in `csv-import.ts` in the comment and the first lines of `writeRow`. Whoever merges second keeps both parameter types (`version` in `row`, `RowMatch` in `options`), T09F's `let existing` block, and puts `if (row.version !== undefined && !existing) throw new NotFoundError();` right after that block, before `if (options.dry)`; `expectedVersion: row.version ?? existing.version` stays. Then the four test files of this track and T09F's import tests must run.
- T09F's kind `data_source` and its schedules still need their registration in `uses.ts` (S03's report). An unknown kind now counts as a workflow only where its text holds the connection's id, so a source that names it by key is not found that way.
- For TIMPD: the caller of `connectionUses` must not pass on the text of an error it throws, only that it failed (A10).

Deviations: some new cases prove an attack that was already held, not a repair; they carry existing ids. `docs/DECISIONS.md` has one `- TIMPDWS04:` line. Existing code (rule 14): nothing generic to search for. UI: none.

Skipped: none.
