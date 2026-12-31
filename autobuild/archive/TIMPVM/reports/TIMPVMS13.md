STATUS: DONE

# TIMPVMS13 · Nobody is named as deleted when folders were left out

Proven against made-up mailboxes only. Nothing was checked against Microsoft.

## What was built

`microsoft-contacts-parts.ts` (`addFolders`, the place) and `microsoft_contacts.ts` (`lookUp`, `folderList`).

- **`cut` in the place.** `addFolders` sets it when a folder did not fit, for either bound. It stays in the cursor to the end of that
  read. The mark holds nothing: the next read of changes walks the folders anew and finds it out by itself.
- **While `cut` is set, a person who answers 200 from a folder that is not listed is neither a row nor `deleted`.** The caller keeps
  them as last read. Not a row, because one in Deleted Items would come back as a contact. No further question, because no request is
  known that tells a folder left out from Deleted Items. A proven 404 is still `deleted`.
- **`out` in the place, for a whole read.** There the default folder is read before the walk, so a person looked up by then meets an
  empty list and is named as `deleted`, as before. The place notes it, and if the walk then leaves folders out, the read is
  `cursor_expired`: read anew. So no whole read with such a deletion ends `done`.
- **A folder made after the walk** (the brief's other question): left as written. The list is whole there, and sparing everybody from an
  unlisted folder would hide every true move to Deleted Items in ordinary reads.

ARCHITECTURE (the track's section), NOTICES.md (still 80 lines) and three `- TIMPVMS13:` lines in DECISIONS say the same.

## Done when

**1. A test for the wrong deletion, red without the repair.** `microsoft-harden.test.ts`, H17:

- One folder over the bound (201 folders; 79 folders with ids of 500 characters, over 40,000), a read of changes: people moved into the
  folder left out are reported by the default folder on two pages, by the first folder and by the last listed one. Only the 404s are
  `deleted`. The next read of changes, again too long, gives the same. With one folder less, the folder is read and its person is a row.
- The same for a whole read, with the people reported by the listed folders, after the walk.
- A whole read whose default folder reports them, before the walk: `cursor_expired`, no mark; a true 404 there goes on to `done`.
- Exactly at the bound (200; 78): moved to Deleted Items is `deleted`, as before. A cursor without the new members is still read.
- Through the gate against the made-up mailbox: 201 new folders, two reads of changes, then a whole read.
- `microsoft-contacts-parts.test.ts`: `cut` is kept through every step, for both bounds; damaged values are refused; the largest place fits.

**2. A true 404 is still `deleted` then:** asserted in the same tests (fault P03).
**3. KIMP20 to KIMP22** (`.tmp/intake-sources/microsoft_contacts.json`): 428 rows, 0 missing, 0 repeated (100 %); badRequests 0,
badBuilds 0; planted 2, found 0.
**4. The gate's commands, after the last change of code and tests:**
- `pg_ctlcluster 16 main start` (was running), `node tools/db/ensure.mjs`: `db ok`
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: exit 0, 38 files, 1,950 passed
- `tsc --noEmit` of the two changed test files: exit 0; `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0 both; then `--only check`: exit 0

## Faults planted

One at a time, with H17, H9, the lookups and the tests of the parts file; both files put back and compared byte for byte. All red.

| Fault | Red tests |
| --- | --- |
| P01 the walk does not note the cut | 7 |
| P02 the note is not looked at (the old behaviour) | 6 |
| P03 with folders left out a true 404 is no deletion | 5 |
| P04 spared also when nothing was left out | 14 |
| P05, P06, P07 `cut` lost at the next step, after a lookup, between two pages of a folder | 7, 5, 2 |
| P08, P09 only the first, only the others of a lookup page are spared | 4, 8 |
| P10 the walk passes over a deletion named before it | 2 |
| P11, P12, P13 `out` not noted, lost at the next step, lost between two pages | 2, 2, 1 |
| P14 a true 404 counts as `out`; P15 the bound of characters does not count as cut | 2; 3 |

## Deviations

- My first version let people looked up before the walk of a whole read wait until after it, which names nobody wrongly. The full run
  then had one red test, "404 is deleted, and a person still there is a row" (`microsoft-contacts.test.ts`, not in "Owns"), which holds
  the present behaviour with no folder left out. I took that version back for `out` and did not touch the test.
- So the outcome holds with one limit: **a page of a whole read can still name a living person as `deleted` before the walk**, but that
  read then stops as `cursor_expired`. It is harmless only while the caller removes nobody before `done` (NOTICES.md says so).

## What stays open

- A person truly moved to Deleted Items while folders were left out stays, and so does one deleted later in a folder left out, until a
  whole read without the notice (ARCHITECTURE, "Known limits").
- More than 6,000 pages in a row that find only such people stop the read as `bad_answer` (`EMPTY_PAGES` in `run.ts`). By reading, not tried.
- A cursor saved by the old code after the limit was met lacks `cut`; the rest of that one read goes as before.
- docs/BUILD_REPORT.md (TIMPVMS12's) says that this "is being repaired" in TIMPVMS13; that sentence can now say it is done.

## Not run

The full `pnpm verify` (as the brief says), browser tests, any live check. Outages of the mailbox (H15) were not combined with
folders left out. Existing code (rule 14): no search, this is platform-specific.
