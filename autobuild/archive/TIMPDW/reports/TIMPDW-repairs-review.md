# Independent review: TIMPDW, "repairs after the review of 526fcebe"

Reviewed `git diff HEAD~1 HEAD` at bdfa61a63 (parent 526fcebe4), 23 December 2026, by an agent that did
not see the work. Nothing was repaired here.

**Verdict: PASS.** No must-fix defect. Five minor findings.

## Findings, all minor

1. **A malformed document that holds both forms is still answered as no use.**
   `packages/server/src/connectors/uses.ts`:228-240 (`entriesOfStored`): the branch for `objects` wins
   before the marker is looked at. Probe: published `{ schemaVersion: 2, stored: 'rows', objects: [] }`
   with an entry row whose data source names the connection. The loader refuses it; `connectionUses`
   answers `[]`. Older than this commit, and no code writes such a document (`ROWS_MARKER` is a
   constant), so only damaged data can do it. It does contradict the comment there ("Any other form ...
   is refused") and "It throws for a configuration it cannot read" in `docs/BUILD_REPORT.md`. By
   reading, any other extra top-level member beside `objects` is ignored in the same way.
2. **`docs/BUILD_REPORT.md`:4465 is too absolute.** "Two lines of one import that change the same record
   at the same version conflict with each other". Probe: true when they give a changed field different
   values, and also when they change different columns while the second still carries the old value of
   the first. Not true when the second agrees with what the first wrote: `A/lead` then `A/won`, and two
   identical lines, are both written (updated 2, version 3). That is `mergePlan` of
   `packages/records/src/store/merge.ts`.
3. **`docs/BUILD_REPORT.md`:4467, "about 80 to 100 ms", was not reproduced and names no source.**
   Measured here: 31 to 58 ms (12 calls each; 0 and 60 data sources; storage 1 and 2). The advice that
   follows from it (not once per row of a list) still holds.
4. **`docs/BUILD_REPORT.md`:4443 now points at nothing.** It names `autobuild/FABLE_OWED.md` for the
   review of TIMPDWS04, and this commit removed both TIMPDW lines from that file.
5. **One guard has no test.** `uses.ts`:235, `if (row.entry !== null)`: with the check made for null rows
   too, all 66 tests stay green. The code is right (it does as `entriesOf` of `@erp/config`), shown by a
   probe with a null row of format 99.

One thing the next track may want beside "keeps its own command ids": `tenant.command_log` holds only
the rows that were written, and is swept after 14 days (`COMMAND_LOG_DAYS`). A line refused after the
100th error shows only by its absence, without a reason.

## The findings S1 to S6

| | Repair | Judged |
| --- | --- | --- |
| S1 | document and entry row of an unknown format throw | right and complete |
| S2 | a count that is no whole number of 0 or more throws, naming the kind only | right and complete |
| S3 | a line with a fourth member is `invalid_row` | right and complete |
| S4 | HOWTO: where to register, and when the registry is complete | true |
| S5 | a line in FINDINGS | true |
| S6 | the comment names `out_of_range`; an id that is no UUID throws; a line in FINDINGS | true |

## What was checked

**`connectionUses`** (probe file, since deleted; published and draft unless said otherwise):

- `schemaVersion` 99, 3, 0, 2.5, null, missing and `"2"`: throws in the whole form, for a healthy entry
  and for one of a later shape. For the rows marker too (in the draft with the store's own error "the
  open draft is not stored as rows").
- Entry row `format` 99 and 3: throws. Format 1 and 2, healthy: counted.
- A null row of format 2, a null row of format 99 and a tombstone, beside a healthy entry: 1. Beside a
  broken one as well: 2. Neither throws.
- A pinned template of each of those unknown formats: throws.
- A draft whose base version is of format 99, or is missing: storage 2 throws. Storage 1 answers `[]`,
  which is right: such a draft holds every entry itself, so nothing of it stays unread.
- Counts NaN, undefined, null, -1, 1.5, 2^53, 3n, true, `[]` and an object with `valueOf`: throw. 0 and
  -0: no use.
- Ids undefined, null, 5, a UUID with a line break, a UUID in braces: throw.
- Healthy workspaces in storage 1 and 2, with an open draft and after a removal in it, count as before.
  A workspace without a configuration answers `[]` (U-12). The new checks sit only on the path taken
  when the loader refuses, so a readable configuration cannot newly throw through them.
- An entry in a format this build knows, but with a member it does not know, is still `[]`. That is the
  documented rule (judged by `connectionKey` wherever it stands); a later shape has to raise the format.

**The import line** (probe file, since deleted):

- `Version`, `version ` (with a space), `__proto__` (object, null and number), `constructor`, `toString`,
  an empty name, `commandid`, `Cells`: each `invalid_row`, record untouched. Nothing is created in
  `upsert` or `create`. A blank line with such a member is `invalid_row` too, as with a `version`.
- `null`, `5`, `[]`, `"x"`, `{}` as lines: `invalid_row`, no throw.
- A crash after the third write, then a second run, with a misspelt line among good ones: created 1,
  updated 3, failed 1, every row written once.
- Who stores lines: `writeImport` (`packages/server/src/imports/start.ts`) holds the only insert in
  product code, called by `importStart` and by the firing of a schedule. Both forms that code has had
  (f8b8dac0e, 1c0df51ff) store `{ commandId, cells }`, so lines queued by an earlier build behave as
  before. Restore code only deletes chunks. Every test that plants lines, `packages/db`,
  `server-admin`, isolation and jobs included, uses those members, and `version` in the version tests.

**The tests, each repair undone in turn, then restored:**

| Undone or broken | Red |
| --- | --- |
| format check of the document | U-29 published and draft, storage 1 |
| format check of the entry row | U-29 published and draft, storage 2 |
| only the current format known | U-29 format 1 (both storages), U-09 |
| check of the count | U-31, 8 of 8 |
| an id that is no UUID answers `[]` | U-13 |
| check of the members | IV-15 (it created a record) |
| `lockActive` ignores status and `next_row` | IV-16 |
| `writeImport` stores a `version` | IVC-09 |
| `importCsv` writes at version 1 | IVC-08 |

- IV-16, IVC-08, IVC-09 and U-30 are green on the parent's code by design (the review asked for them as
  missing tests), so the last three rows break the code they guard instead. U-30 was not proven red by a
  sound mutation: the one tried broke 14 tests at once and says nothing about it.
- IV-16 is really concurrent: 33 writes to the store in each of 6 probe rounds (three runs times 11 rows,
  the most there can be; the test asks for more than 11). The file ran five times: 36 of 36 each time.
- No assertion was weakened. U-13 changed on purpose and still holds the upper-case id; the other edits
  of existing test code add a parameter `format` whose default is the old value.

**Runs, all green:** `pnpm test` on `connectors/uses.test.ts` (66), `csv` (100), `import-schedules` (151),
`isolation/connection-uses.test.ts` (3), `isolation/import-version.test.ts` (5),
`isolation/limits.test.ts` (11), `limits/import-job.test.ts` (17), `limits/import-start.test.ts` (9), all
under `packages/server/test`, and `packages/server-admin/test/restore/imports.test.ts` (2). `biome check`
on the five changed code files and `tsc --noEmit` in `packages/server`: clean.

**The documents.** `docs/HOWTO.md`, the two lines of `docs/DECISIONS.md` and the two of
`autobuild/FINDINGS.md`: true. `docs/BUILD_REPORT.md`: true but for findings 2, 3 and 4.

## Not checked

`pnpm verify`, KPIs and browser tests (not allowed here); the slow import test; the split-database run;
IV-16 on a machine under load; whether the kept copy of the stronger model's review matches what that
reviewer wrote.
