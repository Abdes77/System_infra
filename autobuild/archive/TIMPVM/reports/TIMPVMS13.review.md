# TIMPVMS13 · Review

**Verdict: one serious fault, repaired.** With that repair the step does what its brief asks, within the limits under "What stays open".
Proven against made-up mailboxes only; nothing was checked against Microsoft. The reviewer did not see the step being built.

## Findings

**1. Serious: an account with more than 200 folders could never be read.** In a whole read the default folder is read before the walk of
folders. A person it names (as removed, or by a row that lacks a member) who answers from another folder was named as `deleted` and noted
(`out`), and a walk that then left folders out ended the read as `cursor_expired`. When the default folder names such a person in every
read, every read ends so. One person is enough, in a folder left out, in a listed one or in Deleted Items. Whether Microsoft does name
people so in a first read is not known.
- Shown: a new test was red on the committed code for both bounds (`cursor_expired`). In a mailbox with a change log whose first read also
  names everybody who ever left the folder, the committed code stopped 32 of 64 reads at 201 folders and 32 of 64 at 79 folders of 500
  characters; the repaired code stopped none.
- Repaired in `microsoft_contacts.ts` (`contactsPage`, `lookUp`) and `microsoft-contacts-parts.ts` (`hold`, `release`, the member `held`).
  Such a person waits in the place, without a further call. The page that ends the walk names all of them as `deleted` when the list is
  whole, and nobody when folders were left out. If a page says something of them before, that counts and they wait no longer.
- No folder left out: same rows, deletions, mark, notices, number of calls and pages as the committed code; only the page that names them
  is a later one. So "404 is deleted, and a person still there is a row" (outside "Owns"), which stopped the builder's first version,
  stays green and untouched.
- `held` takes 1,000 people and 10,000 characters (about 65 ids of 150). Whoever finds it full goes the old way (`out`).
- The builder's test "a deletion named before the walk ... read anew" asserted the faulty ending. It is replaced by one that expects the
  read to end `done` with only the 404 deleted; its other cases (every folder listed, a true 404, still in the default folder) are kept.

**2. Minor: documents.** ARCHITECTURE said that the read that starts anew "no longer meets that move", which is not certain. It now says what
the code does, with the limit of `held`. DECISIONS has a line `TIMPVMS13 (review)` that replaces the step's second one. NOTICES has a line:
do not start a whole read again without end (the file is 81 lines now).

## The questions asked

- **A living person in `deleted` of a read that ends `done`, with folders left out:** none found. People were moved into the folder left
  out, a listed one and the default one; whole reads and reads of changes, one folder over each bound, with the next read of changes after
  it. Moves came before the first and last 14 requests and before every 23rd between, not before every one. This is a test in H17 now.
- **At the bounds (200 folders; 78 of 500 characters):** 64 reads each, old and new code the same. With 5 folders: 360 reads, a move before
  every request, the same.
- **A proven 404** is still `deleted`, also when folders were left out.
- **The default folder with an empty list:** its id is then unknown, and whoever answers is a row, also one in Deleted Items (as documented).
- **`folder_gone`** (a folder's children, or its people, answer 404), with and without folders left out: right in both.
- **Outages** of 1 to 3 requests at each of the first 40 requests of a whole read with folders left out: 120 reads, nobody alive deleted.
  The report of the step had left this open. Not tried for reads of changes.

The comparison of old and new code, `folder_gone`, the empty default folder and the outages were scratch tests, since removed.

## Faults planted

One at a time, with H17 (without the four long tests of moves) and the tests of the parts file; both files put back and compared byte for byte.

| Fault | Red tests |
| --- | --- |
| F01 the walk does not note the cut; F02 the lookup ignores it | 10; 6 |
| F03 nobody is held (the committed behaviour) | 4 |
| F04 held people named although folders were left out; F05 never named | 3; 6 |
| F06 a later word does not release; F07 only a row does | 1; 1 |
| F08 a full `held` is not noted; F09 the walk passes over that note | 1; 1 |
| F10 people are held after the walk too; F11 `held` lost after the lookup | 9; 6 |
| F12 a true 404 is spared when folders were left out; F13 no bound of characters | 5; 2 |

## Commands, after the last change of code, tests and documents

- `pg_ctlcluster 16 main start`, `node tools/db/ensure.mjs`: running, `db ok`
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: exit 0, 38 files, 1,960 passed
- `tsc --noEmit` of the two changed test files: exit 0
- `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0; then `--only check`: exit 0
- KIMP20 to KIMP22 (`.tmp/intake-sources/microsoft_contacts.json`): 428 rows, 0 missing, 0 repeated; badRequests 0, badBuilds 0; planted 2, found 0

## What stays open

- When more people than `held` takes are named so in every whole read of an account with folders left out, it still ends as `cursor_expired`
  each time. ARCHITECTURE and NOTICES say so or say what the caller does.
- As the step's report says: a person truly moved to Deleted Items while folders were left out stays; a cursor saved by the old code after the
  limit lacks `cut`; a move into a folder made after the walk is `deleted` until the next read of changes.
- **For the orchestrator:** at about 03:19 UTC the reviewer stopped its own first test run with `pkill -f` on the command line of the gate's
  vitest run. That would also have stopped the same command in another worktree. None was running a minute later; if one of yours ended then
  without a reason, this is it. The runs here also share the local test database (global setup closes stale test tenants).

## Not run

The full `pnpm verify` (as the brief says), browser tests, any live check. The test run on the committed code was stopped, not finished.
