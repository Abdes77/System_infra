# TAS9S07 review

Independent review of the whole track TAS9 (who reaches which file), by a reviewer who saw none of the work. Reviewer model: Fable, as `autobuild/plan.json` names it, so no row in `autobuild/FABLE_OWED.md`.

One problem found and repaired. No way was found to a byte, a line or a name that `files.download` or `files.pending` would not give at that moment.

## Problem found

**1. Low. The error of a refused statement carried every line of the file to `reportError` and to the caller.**

- Where: `keep` in `packages/server/src/assistant/files/store.ts`, the one statement of the track that is given text of a file (`lines` and `notices` as parameters).
- What: when the database refused that statement, its own error was passed on. The driver puts the statement's parameters on every error (`parameters`, `args`, not enumerable), so the error held all lines of the file; for a refused row the enumerable `detail` also quoted the start of the lines ("Failing row contains ..."). The error went to `reportError` and to whoever called `fileForModel`, `assistantFiles.add` or `assistantFiles.get`.
- Why the builder's case 8 did not see it: its "failing database" fails at the audit row, a statement that is given nothing of the file. The builder's second repair (page numbers and notices checked before storing) closed two ways to a refused row, not the path itself: a time-out of the statement, a deadlock, a lost connection or any other refusal still carried the lines.
- Why low and no `F-` entry: nothing wrote such an error anywhere. The default reporter sends name, message and stack only, and no code prints hidden members. Same reasoning as the builder's sibling repair. Brief item 8 ("no error given to `reportError`") was not met for this path, which is why it is repaired.
- Repair: `keep` now throws `ReadingNotStoredError`, which holds the SQLSTATE and the constraint's name and nothing else. `TransactionTimeoutError` is passed on as it is (it holds nothing of the statement). The transaction is rolled back as before, the row stays `waiting` and the next call tries again.
- Case: `TAS9 attack 8` got the file `statementFails` (the hash of the file's row is no hash, so `assistant_files_sha256_check` refuses the update). Before the repair the case failed: the reported and the thrown error held the marker in `parameters`, `args` and `detail`. After it both are `ReadingNotStoredError` naming the constraint, the marker is in neither, and the row is `waiting` without lines.
- Decision recorded in `docs/DECISIONS.md` (last line).

Files changed by this review: `packages/server/src/assistant/files/store.ts`, `packages/server/test/assistant-files/attacks.test.ts`, `docs/DECISIONS.md`. No frozen contract file changed, by the step or by the review. No file copied, so `THIRD_PARTY.md` needs no row.

## What was checked and found sound

- **As a colleague and as another tenant.** `REACHABLE` (uploader, no record, 24 hours, status) is part of every statement of `store.ts`, reads and writes. `attachmentForModel` reads nothing before `fileForDownload` of the record store gave the file, with the caller's own store, schema and policy: the same gate as `files.download`, and stricter in that every preview and every support session gets nothing. Probed by hand with 45 malformed ids (empty, no UUID, a quote, 10,000 characters, a line end after the id, upper case) in each of the four places and in `fileForModel`: all `NOT_FOUND`, no database error, `files.download` agrees each time; an upper-case id of the right file is found.
- **As the sender of a hostile file.** `<` and `>` of lines and names are replaced, the name loses quotes, control characters, direction marks, tag characters and both separators; no line can hold a line end after the step's repair (F-38), so only the server numbers a line. A line too long is split under the server's own numbers. Page numbers are whole numbers by the step's second repair, in both paths. One line always fits a slice, so `lines()` always moves on.
- **The two repairs of the step.** F-38 (`limits.ts`) and the reader's contract (`readers.ts`) are right and have their cases; `findings.json`, the lock and `docs/BUILD_REPORT.md` agree.
- **The nine cases.** Each asserts on the real request path, the real database and the real store (only counted), each with its control. Case 8 searches the tables of `tenant`, `jobs` and `feed`, which is where the test's job runner writes; the control shows the search finds the marker where it must be.
- **Pictures.** Never decoded; the copy is made anew at each call; a colour profile is kept as it is, which the brief of TAS9S02 asks for and its review recorded.
- **Duplicates (rule 15).** None. `csv-parse` is the installed package; `parseCsv` of `csv-import.ts` knows only commas (recorded in TAS9S03).

## Recorded, not changed

- **At rest longer than a day.** After 24 hours nobody reaches a row, but the daily job deletes it, so lines can lie in the table up to about 48 hours, and lines of a file a record took up to a day more. Design part 46 sets one daily job a tenant and `files.sweep` keeps the bytes themselves for the same time, so a faster job here would shorten nothing. Not a finding.
- **The name of the uploader's own infected file** is still told by `assistantFiles.get` after its bytes are gone, which `files.pending` no longer lists. The brief of TAS9S04 rules it; it is the uploader's own name and crosses no boundary.
- **For TAS2:** the question "did the same `sha256` come in the last 24 hours" must ask only the caller's own rows (`user_id`), else it tells one user what a colleague uploaded.
- **For TAS1:** the stop for all (`assistantMode()`) is still not in the tree, so the three procedures do not have it yet (already in the report of TAS9S04).
- The diff of the step also holds the note added to `autobuild/steps/TAS9S07.md` ("Note from the review of TAS9S05"); the step answered it with F-38.

## Commands run on the final code

- `pnpm test packages/server/test/assistant-files`: 8 files, 119 tests passed, nine titled `TAS9 attack`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/findings.mjs --closed TAS9S07`, `--schema`, `--report`: exit 0 each.
- `pnpm kpi:k1 --gate`, each on a fresh database with nothing beside it: exit 0 both times, `K1: 0 leaks (2527 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 228 of 228; tenant jobs covered 50 of 50)`. **Times: 250 s and 231 s.** The first is over the gate's 240 s; the review changed only an error path, so this is the container's drift the brief describes, and the gate can meet it.
- `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (13003 of 13003 matrix cases pass, 0 fail)`.
- The full `pnpm verify` was not run, as the brief says (TAS9S08 runs it on the final code).
