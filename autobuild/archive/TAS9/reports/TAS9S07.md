STATUS: DONE

TAS9S07 "Independent review: who reaches which file": nine attacks in `packages/server/test/assistant-files/attacks.test.ts`, each with its control. No attack got a byte, a line or a name of a file to somebody who may not have it. Two defects were found and repaired.

Verify: exit 0 in 1710 s

Findings: two, both low. One is recorded as F-38, one is repaired without an entry.

1. **F-38 (low), case `TAS9 attack 2`.** A line of a file kept U+2028 and U+2029, so the sender could write what looks like a further line numbered by the server, inside the file's own `<file>` block. No block could be closed or opened and no access changed. `limitContent` (`limits.ts`) now makes each of the two a space. This decides the note from the review of TAS9S05. Before the repair the case failed with the line numbers 1, 2, 3, 4, 3, 4, 5, 6, 7.
2. **Low, no entry, case `TAS9 attack 8` and one in `readers.test.ts`.** A file reader that gives a page number the table refuses made PostgreSQL's check fail, and the error object handed to `reportError` quoted the row with the start of the lines. The case failed on this before the repair. No reader of today gives such content, and the default reporter sends only the message, so nothing leaked in practice; that is why it has no `F-` number. It matters for the readers TAS12 adds. `readContent` (`readers.ts`) now answers `damaged` for page numbers that are no whole numbers from 0 and for notices over 1,000 bytes as JSON.

Done when:

1. `pnpm test packages/server/test/assistant-files`: `Test Files 8 passed (8)`, `Tests 119 passed (119)`, nine of them titled `TAS9 attack 1` to `9`.
2. `node tools/checks/findings.mjs --closed TAS9S07`, `--schema`, `--report`: exit 0 each.
3. `pnpm kpi:k1 --gate`: the last run, on a fresh database, exit 0 in 208 s, `K1: 0 leaks (2527 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 228 of 228; tenant jobs covered 50 of 50)`. **One earlier run was red**, see below.
   `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (13003 of 13003 matrix cases pass, 0 fail …)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Full `pnpm verify`: `VERIFY-END exit 0 in 1710 s`, 1,585 test files and 62,454 tests passed, 26 files and 48 tests skipped (`.tmp/tas9/verify-TAS9S07.log`). No code was changed after it.

K1, all runs on the final code, each on a fresh database with nothing beside it:

| Run | Command | Time | Result |
|---|---|---|---|
| 1 | `kpi:k1 --gate` | not measured | exit 0, 0 leaks |
| 2 | `kpi:k1 --gate` | 201.6 s | **exit 1**: 2527 cases, 0 failed, but `1 test files failed to run` |
| 3 to 7 | the same suite by `vitest run` | 229, 222, 240, 224, 210 s | exit 0, 47 files and 2527 tests passed each |
| 8 | `kpi:k1 --gate` | 208 s | exit 0, 0 leaks |

Which file failed in run 2, and why, is not known: the KPI tool deletes its report, and runs 3 to 7, made to catch it, all passed. The database log shows no deadlock, timeout or lost connection at that time. `autobuild/reports/TAS9S04.review.md` records the same symptom on the base without this track, so it was probably there before; that is not proven. The gate can meet it again, and run 5 stood at the limit of 240 s.

What each case shows:

- 1: tenant B and a colleague get the same answer for the id as for an unknown one from `add`, `get`, `remove` and `fileForModel`, before and after the owner handed the file over; no row changes.
- 2: a text, a CSV and a two-page document with hostile lines and name, inside a prompt with marks of its own: one closed block per page, the same for sender and colleague.
- 3: role taken away, field hidden by a new published version, file out of the field, record deleted: refused at the next call, nothing read. `files.download` was asked beside it for the first three and agrees.
- 4: the uploader's file on a record they can no longer read: refused by `fileForModel`, `get`, `add`, `attachmentForModel` and `files.download`, although the assistant's row with its lines still exists.
- 5: over 200 mixes of type, record, field and file of four places, one in tenant B: all `NOT_FOUND`, no object read.
- 6: support session, four sorts of preview (as roles included), either feature missing: nothing.
- 7: nine pictures that lie about kind or size are refused or named as what they are; 10 of the 40 marked photos come out byte for byte as the clean original.
- 8: a marker in name, text, CSV cell and photo, through eleven files (damaged, throwing, slow, broken reader, failing store, failing database, infected), refused calls, and the job failing and running. After the upload it stands only in `assistant_files.lines` of the uploader, and those are empty after the job once a record holds the file. Tables of the schemas `tenant`, `jobs` and `feed` were searched, and console, streams, reported and thrown errors in full depth.
- 9: a call killed before storing and one failing after its update leave the row `waiting` and write no event; two at once store one reading.

For the reviewer and later steps:

- **A context is a snapshot.** Role and hidden fields come from the `TenantContext` of the request. Case 3 builds a new one for each request, with the role cache off; the normal cache holds roles up to 30 s. A long turn of the assistant that keeps one context keeps the roles of its start, as every other call in that request does. The record and its field value are read anew at each call.
- **At rest, not reachable:** after 24 hours nobody reaches a row, but it is deleted by a daily job, so lines can stay in the table up to about 48 hours, and lines of a file a record took up to a day more. `files.sweep` has the same rhythm for the bytes. The brief of TAS9S04 sets it; not changed.
- An uploader is still told the name of their own infected file after its bytes are gone, which `files.pending` would not list. This is the rule of TAS9S04.

Deviations:

- "Too slow" in case 8 is made by moving the clock the reader is measured with, not by waiting 8 seconds. A failing database is an audit row that is refused after the update; a killed call is a pre-commit check that throws.
- Case 8 uploads by SQL, as the other tests of the track do, so the marker's place before the comparison is known.
- Two cases were added to `packages/server/test/assistant-files/readers.test.ts` for the two repairs. No existing test was changed.

Skipped: none.

Rule 14: no search was needed, this is platform-specific code; no package added, no file copied.

Rule 16: no screen built, nothing for `autobuild/UI_DEFERRED.md`.
