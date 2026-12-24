# TIMPVMS06 · The source `microsoft_contacts`: what changed, and looking people up

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`. The repository's typecheck does not cover test files, so run the gate's `tsc` line for yours too.

When all of that passes, run the full verify **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. One CPU stays free, and old test tenants go first:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/microsoft.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/ms-verify-TIMPVMS06.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/ms-verify-TIMPVMS06.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite (at least 63,000 tests), none failed, this step's tests in it (with it the tests of TIMPVMS04 and TIMPVMS05), begun after the first line above and after the last commit of the step before, and the shared files unchanged since: if one of them changes, all of this is run again.
If only tests outside the track fail, by time or load, repeat the last two commands **once**, and name every outside test that failed, and both runs, in the report. A second failure is reported, not repeated. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
connectors/registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

After a whole read only what changed is read, and nobody who moved to another folder is reported as deleted. The kit proves the finished source (KIMP20 to KIMP22), against our own fake only.

## Read

- **From TIMPVMS04, as built.** Read lines 20 to 40 of autobuild/reports/TIMPVMS04.md and "For TIMPVMS05 and TIMPVMS06" of autobuild/reports/TIMPVMS04.review.md: change a place only by spreading it (its extra member `w` is the walk's own); `markOf` gives a value, turned into text by the caller, and `'none' in mark` means `changes_not_kept`; `queue` drops what is no id without a word, so check the ids first (`bad_answer`); a read of changes starts with `token: null` and an empty `folders`, never with the old tokens copied into the place
- **From TIMPVMS05, as built.** Read the sections "For TIMPVMS06" of autobuild/reports/TIMPVMS05.md and autobuild/reports/TIMPVMS05.review.md: `settle` runs before an id twice on a page is reduced to its last row, so a row and a removal of one id on one page both reach it
- autobuild/SPEC.md Q40.259 to Q40.261; docs/design/part-40-sources-review.md section 1 (V1, V7, V8)
- packages/server/src/intake/sources/microsoft_contacts.ts, microsoft-contacts-parts.ts, define.ts, and run.ts lines 600 to 655 and 860 to 960; packages/server/src/connectors/types/microsoft.ts
- packages/server/test/intake/sources/microsoft-contacts.test.ts and fakes/microsoft.ts; kit.ts lines 78 to 185, 1474 to 1534 (`mark`, `expired-mark`, `deleted`) and 2183 to the end

## Owns

- packages/server/src/intake/sources/microsoft_contacts.ts; packages/server/test/intake/sources/microsoft-contacts.test.ts; `- TIMPVMS06:` lines in docs/DECISIONS.md
- repairs in microsoft-contacts-parts.ts (`Part changes:`), connectors/types/microsoft.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report

## Do not change

Files of track TIMPV1 (kit, cases, runner, cells, both registry tests), intake/sources/index.ts. A fault there goes into the report, with file and line.

## Interfaces

**Why a lookup.** Microsoft says of one that was moved the same as of one that was deleted, and the folders' tokens are taken at different moments: a person moved from the default folder, already read, to `Kunder`, not yet read, comes as a row from `Kunder`; the next read of changes gets `@removed` from the default folder and nothing from `Kunder`,
whose token is younger than the move. So no `@removed` is believed before the person was asked for.

**`settle`**, in every read. Into the place's `q` go the ids of a page that came with `@removed`, those that are row and removed on one page, and those whose rows are not whole (Microsoft sends "at least the updated properties", so members may lack). The other rows are handed on. An id that is no id for `import_person` is `bad_answer`; a queue over its limit is `too_large`.
While `q` is not empty, the next page is a lookup and nothing else; the read is over only when `q` is empty, and only then comes the mark. One lookup page, at most two calls:

1. `import_person` for the first id. 404: the id goes into `deleted`. 200: the answer must have that id and be whole, else `bad_answer`. `parentFolderId` is `home`: a row, `folder` `null`. It is a folder of the list: a row with the name from `import_folder`. Any other folder: `deleted`, for an item in Deleted Items may still answer (an inference, not confirmed).
   While `home` is `null` and the folder is not in the list: a row, `folder` `null`, since it may be the default one
2. If only one call was used, the second id, if it needs no name; one that does stays first in `q`

- `deleted` may name an id that an earlier page gave as a row: the interface allows it (run.ts checks `deleted` page by page), and it is right, for the lookup came later. **The caller must let the later word win**; "the row wins" (TIMPVW, Q40.340) would keep a person deleted during a read. Say so in the head of the file and in the report under `For TIMPVW:`
- Before the walk of a whole read is done, a person moved to a folder not yet found is `deleted` first and a row later, when that folder is read: right by the same rule

**Changes** (`q.since.mark`). The mark is read again on every page out of `q.since`, never copied into the cursor. It must be one of ours, else `cursor_expired` without a request; so is `none`: everything has to be read anew.
The order is `next(place, true, stop)`: the walk first, made every time, since a new folder has no other sign; then the default folder, then the others. If the mark's `home` is `null`, the first page asks `import_home` before the top list. A token with `me` goes back to `/me/contacts/delta`, also when `home` is known by now.

- When the walk ends, a folder of the mark that is neither in the list nor `home` is gone: `cursor_expired`, for nobody says which people were in it. Nothing was handed on by then
- A folder of the mark starts with its token, a new one from the start. **A folder of the mark that answers 404 at any stage**, its children, its people or its name, is `cursor_expired` too; `folder_gone` is only for folders the mark does not have
- A page asks for at most 25 rows (`Math.min(q.size, 25)`), so that `q` fits into the cursor
- An empty 204 or 304 to a request with `delta_token` means that nothing changed: no rows, and the token that was sent is kept in the place and the mark, so that nothing is lost if it was a mistake. With `skip_token` it stays `bad_answer`
- A delta link with the token just sent ends the folder like any other
- `default_folder_unknown` and `too_many_folders` are said here too

### Own tests

Each a describe of that name, with `microsoftWorld(...)`; those of TIMPVMS05 stay:

- `changes`: every kind in `change`, a new folder, a renamed one, an empty round, `sameDeltaLink()`, `emptyChanges()` (the next read still brings the change), rows that are not whole (they come whole), a default folder that was empty at first and filled later, with `defaultListed` true and false
- `moved`: from the default folder into another and back, between two others, into a new folder; each before the read, between two pages of it at every stage, and between two reads: after the next read of changes the caller's table, kept by "the later word wins", equals the mailbox, stopped after each page in between; `binPerson` ends in `deleted`
- `lookups`: 404, whole, not whole, another id, row and removed on one page, `repeatRow`, 60 removed at once, the queue over its limit (`too_large`, then smaller pages), 429 in the middle
- `lost state`: 410 and 400 `syncStateNotFound`, a folder of the mark that is removed before the walk and at every stage after it, a mark of another version, `none`

## Done when

- `sourceCases(microsoftContacts, microsoftFake)` takes the place of `kit cases` and passes with every case id of cases.ts and cases-extra.ts; `.tmp/intake-sources/microsoft_contacts.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0, and the report quotes KIMP20 to KIMP22
- every describe of "Own tests" is there and passes, and so do those of TIMPVMS05
- the three phases pass; last, the full run of the gate note

## Out of scope

New objects or columns. Known limits, one decisions line each: people who did not change keep the old name of a renamed folder in `folder` until the next whole read; a person moved during the read into a folder made after the walk is `deleted` until the next read of changes; while the default folder is unknown, a person moved to Deleted Items stays.
