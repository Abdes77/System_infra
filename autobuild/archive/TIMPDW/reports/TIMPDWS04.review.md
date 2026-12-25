One gap in the tests found and closed; no fault found in the code, and no source file changed.

Verify: exit 0 in 1590 s

One full `pnpm verify` of this tree after the last change of code and tests: `Tests 52096 passed | 48 skipped (52144)`.

## Found and changed

1. **Half of repair F1 had no test** (low: the code was right). `stalePatches` in
   `packages/server/src/connectors/uses.ts` also takes patches with the issue `kind_changed` (the object
   below is of another kind), as the report and `docs/DECISIONS.md` say, but every case planted a
   `stale_patch`. With the `kind_changed` half taken out, the 38 cases of the step still passed. New case in
   `packages/server/test/connectors/uses.test.ts`, "a patch that applies no more", `U-08 U-09 counts the
   patch whose object below is of another kind, published and in the draft`: without that half it fails with
   `expected [] to deeply equal [ { kind: 'workflow', count: 1 } ]`, with it the file passes (39).

## Checked without a finding

- `uses.ts` against the loader, both stores and the stack rules: a patch must have a `base` by format, so a
  patch that does not apply always gives `stale_patch` or `kind_changed`; the issue list has no upper limit;
  the draft's patches are judged on the draft's own pins; a draft row and its base version are null together
  (a check of the table); `running`, `waiting` and `paused` are all the open run statuses.
- `getStoredDraft` runs on the handle of the workspace; its refusal of a broken draft ends in the fallback
  that reads what is stored. The answer still holds kinds and numbers only.
- The two import files are unchanged in this step. Read against the store: a line without `version` keeps
  today's path; with one, a record that is missing or not readable is `NotFoundError` before any create, and
  the store merges or refuses under the row lock. A clash names only fields the importer sent and may write.
- `importStart` is the only insert into `tenant.import_chunks` in the source; the restore ends open imports
  and deletes their chunks.
- The new import cases (IV-03, IV-04, IV-11, IV-12, IVC-02, IVC-03) assert the stored record and the answer,
  not only that nothing was thrown. Read, not mutated.
- T09F has moved to `51220d571`; its two import files are the same as at the commit the report names, so
  the note for S05 on the merge conflict still fits. I did not repeat the trial merge.
- No frozen contract file changed, no file copied, no dependency, no secret.

## Not proven by a case

- F1 for a patch over a live template workflow whose patched body fails the format, which the report names,
  was read only: no template here holds a workflow. It gives the same `stale_patch` code as the tested case.

## Commands run

- `version green`, `uses kept`, `untouched`, `small` of `timpdw-checks.mjs`: ok, after the verify.
- `pnpm test packages/server/test/csv packages/server/test/connectors packages/server/test/limits`:
  `Test Files 31 passed (31)`, `Tests 433 passed (433)`.
- `node autobuild/steps/timpdw-checks.mjs report TIMPDWS04` with this file in place: ok.
- K1, K2 and K3 were not run, as the brief says; the gate runs them. The uncommitted changes of
  `autobuild/state.json`, `docs/KPI_LOG.md` and `docs/acceptance/k3-vs-base.json` were there before this
  review and are not mine.
