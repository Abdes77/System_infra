# Review of TINB4S08g (files from outside stop at the storage limit, and no customer's message is lost for it)

**Verdict: the step may ship with the repairs of this review, once the full verify is green on the final tree.** I changed product code, so that run is still owed. I did not run it: the session runs it once, after this review. No customer's message is lost, nothing crosses tenants, and a refusal tells an outsider nothing but yes or no.

Part one was blind: findings 1 to 10 were written from the brief, `TINB4-common.md`, `CLAUDE.md` and the diff, before `autobuild/reports/TINB4S08g.md` was opened. `autobuild/FINDINGS.md` and `autobuild/handoff/` were never opened. The builder's report then changed one thing: it names finding 1 itself, as a deviation. I judged it worth a repair. It also states the wrong bound of finding 4.

## Findings and repairs

Red lines are from the new cases run against the code before the repair. All cases are in `packages/server/test/inbox/inbound-storage.test.ts`.

| | Severity | What was wrong | Repair | Case, and how it was red |
| --- | --- | --- | --- | --- |
| 1 | medium | Where the limit only observes and is passed, a visitor's upload start took the workspace's lock and wrote its count over a second connection inside the locked change. A slow platform pool would have queued all starts | `inbox/storage.ts`, `inbox/widget/service.ts`: the lock only where the limit enforces, the count written after the change | "past a limit that only observes waits for no other start, and is counted once it is written": `expected 'waited' to be 200` |
| 2 | medium | A file refused for room was not marked until the whole message was done. A full workspace downloaded up to 10 files of 25 MiB in one run of 20 s; if that failed, each attempt began again, and after the last one the members had no note | `inbox/media.ts`: a refused file ends its run while others are still to fetch, as a stored one does (new audit action `inbox.media.no_room`) | "a run that fails on a later picture of a message fetches none again that there was no room for": `expected [ 2, 2, 1 ] to deeply equal [ 1, 2, 1 ]` |
| 3 | low | The media job read the limits again for each file | `inbox/media.ts`: once a run | "one run of the media job reads the limits once, whatever it looks at": `called 1 times, but got 2 times` |
| 4 | medium, documents | The stated bound was wrong: the unsent uploads of all visitors can pass the limit, not those of one session. The brief's own bound, for starts at the same moment, holds | `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` | "started while there was room is sent when other files took it since: ..." shows the figure; green from the start, no code changed |
| 5 | low to medium, by design | An upload that is never sent holds its room for other visitors until the sweep ends it | named in `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`, no code | none |
| 6 | low | When the limits could not be read on the last attempt of the media job, the file was gone and the members were not told | `inbox/media.ts`: on the last attempt it is a note; before that the run is tried again, as it was | "on the last attempt of the media job the message says that its file was not kept": `Error: no answer` |
| 7 | low, test | "Not fetched when there is room again" ran nothing after the limit was lifted | the case is two now; the second runs what the job left and another poll, and counts the requests | green before and after; red when a refused file is left to be tried again (mutation n) |
| 8 | low, test | Nothing showed that a message with a refused file is assessed | a case with the assess job | green from the start |
| 9 | low | The title "from somebody else" said more than is known: the mail may be the customer's, unproven | "Urgent message from an unconfirmed sender in {record}", and without the record's name | the title case |
| 10 | note | By trying sizes a visitor can learn the room left when it is under 25 MiB | none: any limit with a yes or no says this | none |

On 6, the email side needs no repair: the poll ends at that mail with its place kept, and the next poll takes it with its file, once, and the mail behind it ("an email waits in the mailbox, and the next poll takes it with its file, once", green from the start). Mail is late while the limits cannot be read, not lost.

## Mutations

Each was put in alone and taken out again; the files' checksums were compared afterwards. Every one turned at least one case red. The counts are failed cases of 44, but for the three marked, which ran one case.

| Changed | Failed |
| --- | --- |
| a. a visitor always has room | 7 |
| b. no lock, 10 runs | 1 in each of the 10 |
| b2. the lock also where the limits only observe | 1 |
| c. the unsent uploads left out of the sum | 1 |
| d. the bare runtime row for messages; for visitors | 5; 1 |
| e. the media job never refuses; the email code never refuses | 9; 4 |
| f. one byte asked for in place of the bytes that came | 6 |
| g. the limits read for a mail without a file | 1 |
| h. the first tenant's limits for all, in the jobs; for visitors (`isolation/inbox.test.ts`, its one case) | red; red |
| i. no text of its own; the text for any cause; none, in `calendars-flow.test.ts` (its one case) | 1; 1; red |
| j. a refused file does not end its run | 1 |
| k. the limits read for each file | 1 |
| l. the last attempt throws | 1 |
| m. a refused start is counted; an observed one is not | 1; 1 |
| n. a refused file is tried again for ever | 11 |

The isolation case had not been run against broken code by the builder; h does that.

## Commands, all on the final code

| Command | Exit | Result |
| --- | --- | --- |
| the new file, as the plan runs it | 0 | 44 passed, 0 failed, 0 skipped |
| its time | 0 | 9.9 s (at most 20), measured alone, not in a full verify |
| the existing suites of the plan | 0 | 136 files, 2,555 tests passed, 527 s |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 4,593 cases, 0 failed; wrote `autobuild/kpi.json` |
| `node tools/verify.mjs --only typecheck` | 0 | 42 s |
| `node tools/verify.mjs --only lint` | 0 | 17 s |
| `node tools/verify.mjs --only check` | 0 | 100 s |
| `pnpm test packages/server/test/kept-files packages/server/test/limits` | 0 | 19 files, 453 tests passed |

The plan's last check, the `Verify:` line in the builder's report, fails until the session's full run has ended.

## Also checked

- Every writer of files under `packages/server/src/inbox/**`: the widget, the media job, the email poll. None is missed.
- A declared size smaller than what is sent: the signed link fixes the length and `completeUpload` compares it.
- No inverse order of locks found by reading.
- `calendars-flow.test.ts`: one expectation names the new body; nothing was loosened. Nothing on the brief's "Do not change" list and no frozen contract file changed. No file was copied from elsewhere. No job's `account` changed.
- `autobuild/reports/TINB4S08g.md` is corrected where the repairs made it untrue.

## Open

- The full verify on the final tree.
- Findings 5 and 10 stay as they are, by design.
- That a full workspace really reaches the 20 s of a run with 10 large files (finding 2) was not measured; the repair is shown with a failed download in its place.
