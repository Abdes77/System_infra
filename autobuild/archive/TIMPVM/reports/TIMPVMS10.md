STATUS: DONE

# TIMPVMS10 · Repairs after the outside reading

Proven against the made-up mailbox only. Nothing was checked against Microsoft.

## What was built

**M1, wrong deletions** (`microsoft_contacts.ts`: `alive`, `stillGone`, `folderDoubt`, `folderGone`, `lookUp`, `oneGroup`)

- A 404 is believed only when the mailbox answered 200 after it on the same page, and the thing is then a 404 once more.
  A person or a group: 404, proof, 404 on one page. A folder: 404 and proof on one page, the same again on the next
  (`gone` in the place).
- Why more than the brief's proof: with the proof alone, a mailbox that comes back between the 404 and the proof still
  names a living person as deleted (fault F02 below).
- Proof: `import_home`. `/me` reads the directory; the default folder needs its id. `import_home` also holds while that
  id is unknown, and an empty address book answers it with `value: []`. If it names another default folder than the
  read's, another mailbox answers: `cursor_expired`.
- A 404 of the proof is `unavailable`: the cursor stays, the runner asks again for a day, then stops. Nobody is deleted
  and the read is not `done`. `not_found` would give up at once on a mailbox that is only moving. Any other failure of
  the proof is passed on as it is.
- The other ways to `deleted`:
  - A person who answers 200 in a folder outside the address book: left as it was, since the mailbox answered for that
    very person.
  - A person whose folder answers 404 for its name: now needs the folder's proof.
  - `@removed` without a lookup: there is none (`settle` puts every such row into the queue).
- `folder_gone`: yes, a dead mailbox could end `done` with a folder's people missing. Same proof now. Also for the
  folders above the listed ones, and for `group_gone` (a group missing from a full read would count as deleted).
- Pace: 3 calls of 4 s (was 2 of 6 s). **1,000 true deletions: 1,000 lookup calls on 500 pages before, 3,000 on 1,000
  pages after**, plus the 40 pages that report them; at least 5 minutes at 100 ms apart. A test counts 3 calls each for 40.

**Answers without content**

- A page of people without a link was `bad_answer` already. New: an empty 204 or 304 is `bad_answer` too, at the first
  request and after a token of changes ("nothing changed" before).
- Lists of folders and groups may end without a link (OData puts one there only when more follows), so `value: []` stays
  an empty list. An empty 204 or 304 is no list and is `bad_answer` there as well.
- An answer for a folder without `displayName` is `bad_answer`; before, its people came as if in the default folder.
- Left: an empty 204 or 304 to `import_home` in a whole read (the people name the folder), and a mailbox that answers
  nothing but empty 204 or 304 from the first request on. The kit's case `empty-body` demands that this ends `done`; it
  does, without rows, with `default_folder_unknown` and `changes_not_kept`.

**Proof of cleaning.** The old check, "`[secret]` stands somewhere", was met by the pages alone. Now, for each question:

| Question | Where the cleaned mark is counted |
| --- | --- |
| account | in what the source was told and in its label |
| objects | in what the source was told; its answer holds constant names only |
| fields | nobody is asked: no request, nothing told |
| page | in what the source was told and in every page with rows, contacts and groups |

The refresh token is also echoed in JSON `\u` escapes, which only the cleaning of the parsed answer finds. The connector's
test checks the mark for each operation by itself.

**Members never read, N3.** ARCHITECTURE has "Members of a contact that are never read" and "Answers without content"; its
"For TIMPVW" line and TIMPVM-F2 say that the caller keeps the account's id beside the mark and compares it before EVERY read.

## Done when

**1. Each repair has a test that is red without it.** Each fault was planted alone, the tests run, the file put back
(compared byte for byte). Tests are in `microsoft-harden.test.ts` unless named.

| Fault | Result |
| --- | --- |
| F01 a person's 404 believed at once | red, 10 (H15) |
| F02 proof, but no second question | red, 4 (H15) |
| F03 asked twice, but no proof | red, 15 (H15, H16) |
| F04 a 404 of the proof is `not_found` | red, 4 (H15) |
| F05 a 404 of the proof counts as alive | red, 4 (H15) |
| F06 the proof is `/me` | red, 11 (H15, H16) |
| F07 an empty 204 is a proof | red, 3 (H15, H16) |
| F08 another default folder is a proof | red, 1 (H15) |
| F09 `folder_gone` without proof | red, 2 (H15) |
| F10 a folder gone at its first 404 with proof | red, 2 (H15) |
| F11 a folder above passed over without proof | green at first; red, 1 (H15) after a test was added |
| F12 a 404 for the folder's name in a lookup believed at once | red, 2 (H15) |
| F13 `group_gone` without proof | red, 1 (H15) |
| F14 204 to the first page of people | red, 6 (H8, H16, microsoft-contacts) |
| F15 204 to a token of changes | red, 5 (H8, H16, microsoft-contacts) |
| F16 204 to the first request of a list of folders or groups | red, 6 (H8, H16, microsoft-contacts) |
| F17 a folder without `displayName` accepted | red, 4 (H16) |
| F18, F19, F20 `gone` kept in the next step, on the next page, after a lookup | green at first; red, 3, 1 and 1 (H15) after a test was added and one tightened |
| F21 `gone` accepted anywhere in a cursor | red, 1 (H15) |
| F22 a mailbox of nothing but 204 refused | red, 3 (kit `empty-body`, microsoft-contacts) |
| C1 `callConnector` does not clean its output again | red, 3 (H11 twice, microsoft-connector) |
| C2 `callConnector` cleans neither answer nor output | red, 4 (the same and the kit's `secrets`) |
| C3 the gate does not clean the body | red, 4 (the same) |
| C4 C2 and C3 together | red, 4 (the same) |

F01 to F10, F12 to F17, F21, F22 and C1 to C4 ran before those last changes to the tests; F11 and F18 to F20 after them.
`call.ts` and `packages/egress` were changed for C1 to C4 only and are as before (`git status` does not name them).

**2. A mailbox that answers 404 for a while at any request and lives again.** H15 starts an outage at every request in
turn of a whole read and of a read of changes: 1, 2 and 7 requests long with the default folder known, 1 and 4 long with
it empty at first. No living person is ever in `deleted`; a read that ends `done` gives exactly the mailbox; the others
stop with `not_found` or `cursor_expired`. A second test does it with pages of two people.

**3. KIMP20 to KIMP22** (`.tmp/intake-sources/microsoft_contacts.json`): 428 rows, 0 missing, 0 repeated (100 %);
badRequests 0, badBuilds 0; planted 2, found 0.

**4. The gate's commands**

- `pg_ctlcluster 16 main start`, `node tools/db/ensure.mjs`: `db ok`
- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: 36 files, 1,918 passed, exit 0
- `tsc --noEmit` of the four `microsoft-*` test files of connector, source, hardening and parts: exit 0
- `node tools/verify.mjs --only typecheck` beside `--only lint`: exit 0
- `node tools/verify.mjs --only check`: exit 0
- No full `pnpm verify`, as the brief says.

## Tests that were changed because they asserted the old reading

- `microsoft-contacts.test.ts`: "a 204/304 at the first request of a list: no rows of it" and "an empty answer to a token
  means nothing changed, and keeps the token" now expect `bad_answer`. "a folder without a token" is gone: it rested on a
  204 for a folder, now covered by the first of these; `changes_not_kept` stays covered by "tokens too long to keep".
- `microsoft-harden.test.ts`, H8 "an empty 204/304 at every place": the same change.
- Calls a page: at most `pace.maxCalls` (3) in place of 2. Deletions a page: 1 in place of 2 ("60 removed at once", H5).
- `microsoft-connector.test.ts`: the policy is 4,000 ms.

## Deviations:

- The brief allows `maxCalls` times `timeoutMs` up to 15,000; `SOURCE_LIMITS.pageMs` in `define.ts` (not to be changed)
  is 12,000, so 3 times 4,000. A single request now has 4 s, not 6: if Microsoft is slower than that, the page is tried
  again and the runner halves its size after two timeouts.
- The second question after the proof, `group_gone`, and the comparison of the default folder go beyond the brief's words.
- "Where a list may lawfully end without a link, leave it" was read for `value: []` only. An empty 204 or 304 to a list of
  folders or groups was accepted before and is `bad_answer` now: a read could end `done` with 87 people missing, unsaid.
- The fake was not changed: the outages are faults of the tests.

## Known, not closed

- A mailbox that goes away twice, exactly at both questions and not at the proof between them, still gives a wrong deletion.
- The access token echoed in JSON `\u` escapes still reaches a page (THREAT_MODEL, known limit 2; the place is
  `connectors/call.ts`, not to be changed here). The new test says so and leaves that one form out.
- H15 adds about 55 s and H16 about 25 s to `microsoft-harden.test.ts`.

Existing code (rule 14): no search; this is platform-specific. `@microsoft/microsoft-graph-types` 2.43.1 was unpacked in a
scratch folder to read the members of a contact; nothing was copied or installed.

Skipped: nothing new. The live test against Microsoft stays with the owner (HUMAN_TODO 12.TIMPVM-4).
