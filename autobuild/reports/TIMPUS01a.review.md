# Review of TIMPUS01a

No changes needed.

The range named in the prompt also holds a merge of `main` and one repair of `ads-wire-google`. Reviewed was the step's own commit, `32792fd786`.

## Problems found

None that this step has to repair. Four notes for later steps, all low:

1. **For TIMPUS01b (checks at the port) and TIMPUS03a: very small numbers of a lying reader or a hostile PDF.** A `jsonb` prints `1e-300` as 302 characters. Shown by a scratch test (not kept):
   - 20,000 lines with `1e-300` in each box are 2.1 MB of JSON and 88 kB as stored, but 26 MB of text each time they are read. 500,000 such lines would be about 650 MB in one `documentWithParts` (worked out, not run). A check of "0 to 1" lets these numbers through, and `boxOf` of `@erp/intake-docs` does not round. The port should round the fractions of a box (six decimals are far finer than a pixel).
   - A `resume` within 16,384 bytes with 100 such numbers passes `saveDocument` and is then refused by the check of `4050` (`23514`), not with `too_large`. The real reader cannot get there: it rounds the measures it keeps to two decimals (`rounded`, `pdf/table-pages.ts`). For any other `resume` TIMPUS03a should end the source with a code, not the run. The sentences in `4050` and `docs/DECISIONS.md` that the text is at most half as much again hold only without such numbers.
   - A `resume` of 8,000 lists in each other ends in a `RangeError` of `JSON.stringify`, before anything is written.
2. **The comment on `intake_documents.resume` says too little.** It names "names and columns of tables", but a `resume` also holds whole lines of text that wait at the end of a page (`waiting`, `held`, `edge` in `pdf/resume.ts`). It is marked as personal data possible, and it is deleted everywhere the rest is. Not changed: `4050` is applied in the local databases by its checksum. The next migration of this track can set the comment right.
3. **`beginDocument` does not look at the state of the source.** A source that `failed` would get a document again. Nothing calls it yet; TIMPUS03a should call it only for an `uploaded` source, inside the commit that holds the project.
4. **`tools/test/count-baseline.json` still holds the three old test titles**, as the builder's report says. No check of this step reads it; `count.mjs --compare` would name them as missing.

## What was checked

- Brief, `TIMPU-common.md`, `CORRECTIONS.md` 5 to 9, 12 and 18, and the briefs that use the tables next (TIMPUS03a whole, the others by name).
- **Tables:** keys, indexes, checks with null and JSON `null`, `tenant_fn.protect`, kind `transient`, no column `version`, comments, drizzle schema equal to the migration, `read_as` with its check and its line in `export-columns.ts`. The migration is additive.
- **Isolation:** every statement of `document-store.ts` names tenant, source and project; `addPart` and `beginDocument` take the ids from the row they stand on. Tests with another project and another workspace look at the rows afterwards.
- **Deletion:** every place in production code that deletes a source or changes its state. `removeSource`, `discard`, `failSource`, the sweep (unused, removed, orphaned), `markStagingStale` and `intake.stop` take both tables. `dropUploads` does not need to: it deletes only sources whose upload never ended. The lock on the project comes first in each.
- **Restore:** `read_as` stays, the rows go, another tenant's rows are unchanged; both ways of starting a restore are tested.
- **Store:** the replacing of NUL and half surrogate pairs with escaped backslashes, limits, the race of two states, a document deleted between two slices, order of the parts. Tried besides: extreme numbers, deep nesting, `__proto__` as a name in `objects` (stored as an ordinary name).
- **Honest tests:** no test was loosened; the changed counts and titles follow the two tables; nothing is mocked but the store of the bytes that has to fail.
- **Report:** `Reuse:`, `Fits:` and `Measured:` are there; the deviations are in `docs/DECISIONS.md`; the finding on `markStagingStale` is written. No frozen contract file changed, nothing was copied, no forbidden path is in the step's commit.
- **Runs:** the whole `pnpm verify` of the builder ended with exit 0 (`.tmp/timpu-verify-TIMPUS01a.run.json`; 146,927 tests, none failed), and the step's test files I looked up in it (`document-store`, `sweep`, `restore/intake`, `intake-tables`) passed whole. As `TIMPU-common.md` says, neither it nor the gate's commands were run again, since no code changed. The scratch test was removed.
