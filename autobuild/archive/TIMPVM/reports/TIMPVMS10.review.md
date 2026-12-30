# TIMPVMS10 · Independent review

Reviewed: `git diff e94c73b75 e6d1154ba`, read before the builder's report. Everything ran against the made-up mailbox;
nothing was checked against Microsoft.

## Verdict

**May go on, with the repairs below.** M1 holds: no single outage of 404, wherever it starts and however long it lasts,
names a living person as deleted. One hole was left in "answers without content" (finding 1, repaired) and one comparison
had no test (finding 2, repaired). Some sentences about what stays open were wrong (findings 3 and 4, corrected).

## Findings

1. **MEDIUM, repaired. A whole read could end `done` with the people of the default folder missing.** An empty 204/304 to
   the first two requests (`import_home` and the default folder's people) set the mailbox down as "silent"; when the third
   (the top list of folders) then had content, the read went on and never came back to the default folder. With a list
   `value: []` (a mailbox with the default folder only) that is `done` without a person. H16 sent the empty answer at one
   request at a time and could not see it. Shown by the new test, red without the repair (R1).
   Repair in `folderList`: silent so far and now an answer with content is `cursor_expired` (read anew; only the first
   page asks for that folder). Test: H16 "a mailbox that says something after two empty 204/304 answers".
2. **LOW, repaired (test only). `place.gone === folder` was not proven.** With "any folder noted as gone" in its place all
   of H15 stayed green, yet a person moved from a folder that is gone to a living one would be deleted after a single
   404 for the second. Test added: H15 "a 404 for one folder is no first 404 for another".
3. **MEDIUM, documents corrected; the behaviour stays (the kit, not to be changed, asks for it).** ARCHITECTURE said of
   the silent mailbox "neither hides anything". A mailbox whose first THREE answers are empty 204/304 and which lives right
   after ends `done` with everybody missing; only `default_folder_unknown` and `changes_not_kept` say so. Now in
   ARCHITECTURE ("Answers without content", "For TIMPVW") and in TIMPVM-F2: the caller takes nobody for deleted by it.
4. **LOW, documents corrected. "Known, not closed" was incomplete where the caller reads it.**
   - Two outages (404, proof answered, 404) still delete a living person. TIMPVM-F2 did not say so, and nothing said that
     only the next WHOLE read puts it right. A mailbox that answers 404 at random for long makes this less rare than
     "exactly at both questions" sounds.
   - `value: []` for the children of a folder in a read of changes: a person moved into a new folder there is named as
     deleted (seen in my runs) until the next read of changes. ARCHITECTURE spoke of the folders only.

## Design, judged

- **Second question after the proof: needed.** Without it (F02) a mailbox that comes back between the 404 and the proof
  deletes living people, and the brief's own "every request in turn" test is red.
- **3 calls of 4 s: right.** `SOURCE_LIMITS.pageMs` is 12,000, so the brief's 15,000 is refused by `defineIntakeSource`.
  Cost: a request that needs 4 to 6 s now times out. A page of people is halved after two timeouts; a list of folders or
  one large group cannot be made smaller and would stop as `unavailable` after a day. To be watched in the live check.
- **3,000 calls for 1,000 deletions** follows from the design; the test counts 3 for each of 40.
- **Empty 204/304 as `bad_answer`: right**, also for lists; the old token stays with the caller, so nothing is lost.
- **`unavailable` for a 404 of the proof: right**, checked in `run.ts` and `wait.ts`: same cursor, a day, then stopped.
- **A person who answers 200 outside the address book, without proof: accepted**; the mailbox answered for that person.
- `home` compared in the proof: a safe addition; for groups and an unknown default folder it cannot see another mailbox
  (the caller's comparison of the account covers that; F2 says so).

## Changed and removed old tests

All rightful, none weakened: the 204/304 cases assert the opposite because the brief asks for it; "a folder without a
token" rested on such a 204 and `changes_not_kept` keeps another test; calls a page follow `pace.maxCalls`; deletions a
page went from "at most 2" to exactly 1; the connector's secret test is stricter. H8 lost "folders of the mark not named
are `cursor_expired`" for a 204; the rule itself is still held by two other tests (G1).

## A mailbox that dies and comes back (own driver, scratch file, removed)

Whole read, read of changes and groups, default folder known, and empty and unlisted; a fault from every request on:
- 404, for 1, 2, 3, 4, 5, 6, 9 and 14 requests, pages of 100: 1,024 reads; and for 1, 2 and 4, pages of two: 399 reads.
  No living person deleted, nobody missing from a read that ended `done`.
- 204, 304, `{}`, 400, 403, 410, 503, for 1, 2, 3 and 5 requests, after the repair: only finding 3 is left.
- `value: []`, 1 to 14 requests: people of folders not listed are missing or, moved, deleted (finding 4). The brief
  leaves lists that may end without a link.

## Planted faults (one at a time, against the tests as they are now; each file restored and compared byte for byte)

- F01 to F22 of the builder's report, written anew: all red. C1 to C4 (cleaning off in `call.ts` and the gate): all red.
- C1 for one operation at a time (`import_account`, `import_groups`, `import_page`, `import_person`, `import_folder`,
  `import_group`): red each time, so each question has its own proof; `import_person` only in the connector's test.
- R1 my repair of finding 1 taken out: red, 2. G4 any folder counts as the one gone: green, red after the new test.
- G1 a missing folder of the mark not noticed; G2 a second person's 404 believed in the same page; G3 the second question
  answered 200 taken as gone; G5 a folder of the mark gone in a lookup; G6 `ahead` ignored: all red.
- The runs used a filter of the tests that concern the fault and stopped after a few failures, so the counts of red
  tests in the builder's table were not checked, only that each fault is red.

## Commands (after my last change)

- `pg_ctlcluster 16 main start`, `node tools/db/ensure.mjs`: ok
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: exit 0, 36 files, 1,921
  passed (1,918 before my three)
- `tsc --noEmit` of the four `microsoft-*` test files (contacts, parts, harden, connector): exit 0
- `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0 both; `--only check`: exit 0
- KIMP20 to KIMP22: 428 rows, 0 missing, 0 repeated; badRequests 0, badBuilds 0; planted 2, found 0
- Not run: the full `pnpm verify` (as the brief says) and the live check against Microsoft.

Changed: `microsoft_contacts.ts`, `microsoft-harden.test.ts`, `docs/ARCHITECTURE.md` (the track's section),
`docs/DECISIONS.md` (one line), TIMPVM-F2. `call.ts`, `packages/egress`, `connectors/oauth` and TIMPV1's files are as they
were. No file was copied, no frozen contract file changed.

## What stays open

- Two outages around the proof; the mailbox silent at its first three requests; `value: []` for folders that exist. All
  three are in ARCHITECTURE and TIMPVM-F2.
- LOW, older than this step, by reading only: a folder above the listed ones that answers 400 or 403 once is passed over
  without a second question; folders found only through it are then missing, and only `default_folder_unknown` says so.
- The access token in JSON `\u` escapes still reaches a page (THREAT_MODEL, known limit 2; `connectors/call.ts`).
