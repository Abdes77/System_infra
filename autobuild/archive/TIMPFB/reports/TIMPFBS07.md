STATUS: DONE

# TIMPFBS07: Harden, independent security review and repairs

One medium and one low fault were found in `packages/server/src/kept-files` and repaired; six guards that no test held now have one. My findings were written down before I read any report of TIMPFBS01 to S06.

Verify: exit 0 in 1436 s

`.tmp/verify-TIMPFBS07.log` is the reviewer's run, after the reviewer changed `fetch-link.ts` and its test: it starts with `start 1797940987` and ends in `exit 0`; 1439 test files passed, 26 skipped; 52340 tests passed, 48 skipped. None of the skipped ones is in this track's six test files (`cases green` and `tests` refuse a skipped one). The reviewer's run before it ended in `exit 1` with one failure outside this track; see `autobuild/reports/TIMPFBS07.review.md`. The builder's own run (1662 s) had passed at the first try. Nothing under `packages/` changed after the last run began.

Verdict: approve

FABLE_OWED: | TIMPFB | TIMPFBS07 | independent review (section 12) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TIMPFBS07'`; `packages/server/src/kept-files/` |

The orchestrator has to write that line into `autobuild/FABLE_OWED.md`; this step may not.

## Findings:

1. **Medium, repaired: other bytes under a clean file.** `keepBytes` took the hash from the caller's array and read the same array again for the write, several database calls later. A caller that reuses its buffer (a zip reader, a pool) could so have a late second call write bytes nobody scanned under a file that was already `clean`, released and claimed. That broke the claim "only a call whose hash is the row's ever writes". It needs a caller that reuses its buffer and two overlapping calls for one file; nothing calls `keepBytes` yet.
   Repair: a copy before the first `await` (`packages/server/src/kept-files/keep.ts:167`).
   Test: `keep.test.ts:610`. With the old source its "before write" case fails (the wrong bytes were written). The "before file.keep.start" case also passes on the old source, because the call is `taken` there; it is a control.
2. **Low, repaired: `/allowed/..;/other` passed the path prefix.** To the URL parser `..;` is a name; a server that cuts path parameters off first (Tomcat and similar) reads it as "one up".
   Repair: a path part that begins with `.;` or `..;` is refused under a `pathPrefix` (`fetch-link.ts:28`). A `;` elsewhere stays allowed.
   Tests: `fetch-link.test.ts`, three "... with a parameter" cases from line 289, and the control at :222. On the old source all three failed. The second then had another address, which my repair did not refuse because the parser itself resolves it; I corrected that address, and its final form was not run on the old source.
3. **Low, tests only: guards no test held.** Undoing them one at a time left all tests green: person in step 4 of `keepBytes`, person and kind in the verdict of `scanKept`, person and kind in the second read of `dropKept`, `deleted_at` in `takeBack`. The code was right. New tests: `keep.test.ts` (:541 to :544, :761, :883) and case 77a "a released file the sweep deleted". Undone again, each of the six now fails a test.
4. **Low, tests only:** no test had a compressed body (added, `fetch-link.test.ts:392`), and the world's `keptFileId` of B was not in the calls of cases 60 and 77b (added).

## Reviewed:

Paths without a folder are in `packages/server/src/kept-files/`. "Undone" means the guard was taken out, tests were run, and the file was put back (checksums compared).

1. **Unscanned bytes under `clean`, and late removal.** Finding 1; otherwise holds. Size and hash are set by the insert only; step 2 (`keep.ts:175`) compares both; a delayed write after an infected verdict removes its own bytes (:233). A store without a hash is read and hashed (:241). The opposite does not happen: the late removal needs a row that is deleted, `infected` or `failed`, and none of these ever goes back to a usable file. Undone: hash, person, kind, status, `deleted_at`, removing always, never removing; all fail tests.
2. **Queries.** Every update names workspace, person and kind itself: `attach.ts:31`, `:68`; `keep.ts:219`, `:292`, `:337`, `:369`. The read at :89 names the workspace only; person and kind are checked in code after it and again in the update. The sum of `storage.ts:21` is per workspace by design. Finding 3 closed the test gaps. The person and kind in the last update of a removal (:292) were read, not undone.
3. **`created_at > scanned_at`.** Held against every writer of the two columns: hand upload (created before its scan), print output and `attachStart` (`scanned_at` null), `scanKept`, `releaseForAttach`. `scanned_at < now()` keeps the sign true when a release began before the verdict it sees. A file a record once held keeps its `record_id`. No file wrongly taken or missed, provided the clock of the database does not go back.
4. **By hand.** `files.*` (`procedures/files.ts`), claims and reads through a record (`packages/records/src/store/attachments.ts:88`, `:202`), CSV, print images (through `fileForDownload`) and `readFile` (kind `logo`) all name a kind and leave `intake_file` out. No other place reads the object store for a tenant's user; portal and knowledge do not touch it. The staff export takes every file that is not deleted, kept ones too: it is the whole archive of a workspace, audited, and the same for every kind.
5. **`fetchLink` address.** The parsed form is compared and called. Tried: capitals, trailing dot, punycode, full-width, percent-encoded host, IPv6, decimal, octal and hex numbers, empty host list, prefix edges, encodings. Finding 2. The policy holds the one matched host (`fetch-link.ts:116`). Refusal tests count requests, lookups and gate calls. Undone: exact host, port, user name, password, redirects, one-host policy, parsed form, status; all fail tests.
6. **Address in errors.** The parse error is dropped, and another error becomes a new one without cause, also when `egress()` itself throws (it is called inside the `try`). Error reporting is the project's own (`middleware/report.ts`) and records no outgoing calls. Audit rows and events of the kept files hold no address. Undone: passing the cause on fails case 80.
7. **Words and size.** All 17 codes map to the right word, and a new code fails the type check. The gate sends no `accept-encoding` and unpacks nothing, so `maxBytes` holds for the bytes returned; it stops at the first chunk over the limit.
8. **`storageLeft`.** Reads the real sum each time; limits of another workspace throw (`storage.ts:45`). Two parallel jobs can each see the same room, because it is a check and not a reservation: see below.
9. **Do the tests prove their titles?** 47 single faults, one at a time: 39 failed a test at once, 8 did not. Six are finding 3. The other two change nothing a call can show: `detached_at` in the release (a detached file keeps its `record_id`) and the size in `scanKept` (the hash covers it).
10. **Workspace B.** Cases 60, 75, 77a and 77b use a real file of B (row and bytes), made for each test because the control changes it, and each control shows the same call succeeding in B. `keptFileId` of the world is now also in the calls of 60 and 77b. It does not fit 77a (it is no attachment); in 75 a file of its own is used.

## Done when

- `Reviewed:`, `Findings:` and `Verdict:` are above, and so is the `FABLE_OWED:` line.
- Every finding of medium severity or more (one) is repaired; its test failed on the old source.
- `node autobuild/steps/timpfb-checks.mjs cases green all`: `cases green all (199 tests): ok`, exit 0.
- `node autobuild/steps/timpfb-checks.mjs tests` on the five files: `tests (251 tests of 5 files): ok` (249 before the review), exit 0.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2703 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 224 of 224; tenant jobs covered 49 of 49)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each. `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0.

Rule 14: no search and no copied file; the repairs are two small changes in platform-specific code. No dependency added.

## For the import (TIMPF), no fault of this track

- `storageLeft` reserves nothing. Keep first and ask with `add` 0 afterwards, or let one job at a time store files, when the limit must hold exactly.
- When a `keepBytes` ends in an error or is cut after its file was dropped, call `dropKept` for the id again: bytes may be left under the deleted row. They are never served.
- With `FAKE_EGRESS_DIR` set (local development), the fake gate writes the full address into its folder.

Deviations:
- The design's list for a `pathPrefix` does not name `..;`; adding it is one line in `docs/DECISIONS.md`, together with the copy in `keepBytes`.
- `packages/server/test/isolation/kept-files.test.ts` changed (stricter only, labels as they are), so `timpfb-checks.mjs frozen`, which compares it with TIMPFBS02, should no longer pass. It is not a check of this step and was not run.
- The builder's full verify took 1662 s and the reviewer's 1436 s, above the 1150 to 1370 s the brief expects.

Skipped: none.
