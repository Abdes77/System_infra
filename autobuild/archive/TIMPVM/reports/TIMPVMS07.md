STATUS: DONE

# TIMPVMS07: harden, the connector and the source `microsoft_contacts` read as an attacker would

Verify: exit 0 in 2957 s

Full run of the gate note (`taskset -c 0-2 pnpm verify`, after the hash line and the prune, nothing beside it): copy in `.tmp/ms-verify-TIMPVMS07.json`, begun 2026-12-23T23:17:38Z (last commit before it: 22:23:12Z); 73,522 tests, 73,471 passed, 0 failed, 0 todo, 51 pending (none under `intake/sources` or `connectors`). The seven shared files have the hashes taken before the run. One run; no second was needed.

## Done when

1. `## Looked at`, `## Findings`, `Known limits:` and `Open at high: 0`: below.
2. Tests, counted in the copy of the full run: `packages/server/test/intake/sources` 1,214 passed, 0 not passed; `packages/server/test/connectors` 263 passed, 0 not passed. Figures of the source (`.tmp/intake-sources/microsoft_contacts.json`): `missing` 0, `repeated` 0, `badRequests` 0, `badBuilds` 0, `found` 0 (`rows` 428, `requests` 679).
3. Describes of `microsoft-harden.test.ts`, 125 tests, all passed: H1 32, H2 15, H3 4, H4 6, H5 10, H6 5, H7 4, H8 15, H9 11, H10 9, H11 2, H12 2, H13 9, H14 1.
4. Three phases: `node tools/verify.mjs --only typecheck` and `--only lint` side by side: exit 0 and 0; `--only check`: exit 0, `pnpm check ok in 112.9 s`. `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS07.json` (the step's test file and the two others changed): exit 0.

## Looked at

All tests are in `packages/server/test/intake/sources/microsoft-harden.test.ts`, in the describe of the row.

| Row | What was tried | The test |
| --- | --- | --- |
| H1 | 28 links at every list the source reads: other hosts, ports, user names, `..`, other scripts, two tokens, encoded names, `%zz`, 100,000 characters, no text; 4 odd links that Microsoft might send | "... bad_answer at every list, and nobody is asked"; "... only the token is taken, and goes to our own address" |
| H2 | 12 hostile ids for a folder, a group and a person; ids that differ in case; `parentFolderId` that changes from row to row | "... is bad_answer and is not asked for" and three more. Finding 3 |
| H3 | Over 100 cursors changed by hand from every stage, marks, group cursors, 65,536 and 65,537 characters, tokens of another folder | four tests: `cursor_expired`, without a request where it is ours to see |
| H4 | 11 wrong values at each member of a person and a group, at ids, at `value`, at whole bodies; `__proto__` and the like as members | six tests |
| H5 | A loop, an endless tree, 5,000 folders, a list that grows, two tokens in turn with and without rows; pages of deletions | nine tests, and the case "FINDING TIMPVM-1" |
| H6 | 200 folders with ids of 180 and 500 characters, tokens of 2,000 and 8,192, a full queue; a page of 4,194,304 bytes with one person of 5,000 addresses, and one byte more | five tests; every cursor and mark held against 65,536 |
| H7 | Each of the 13 regular expressions of the connector, the source and `cells.ts` on 100,000 characters (over 70 texts), under 50 ms; 1,000 rows, 200 folders | four tests. Finding 1 |
| H8 | Folders moved, renamed, removed, new; people into and out of them; the default folder filled later: each at every stage of a whole read and of one of changes; every 404; `delta` as an id; every empty 204 and 304 | 15 tests. Findings 2, 4, 5 |
| H9 | Rows without each member in turn, with `null`, removed rows with members, 8 wrong lookups, a folder nobody knows | 11 tests. Finding 6 |
| H10 | `invalid_grant`, `interaction_required`, three refreshes in one read, a refresh token over the limit, 401 and 403 at every request of both reads, 404 at the first call | nine tests |
| H11 | Both tokens echoed in every text, link, id, name and error; pages, cursors, marks, notices, codes, records and log lines searched | two tests |
| H12 | Every operation with 40 or so hostile values under 15 input names; both reads watched for method, preferences and two at once | two tests |
| H13 | Each feature off; two mailboxes read in turn; a second connection; groups refused with six statuses | nine tests |
| H14 | Every text the vendor sent, in each form the brief names, in every cursor and mark of three reads; the search is shown to find a planted name | one test |

## Findings

All are repaired. For each repair the old code was put back and the named test failed.

| Nr | Severity | What | Repair | Test |
| --- | --- | --- | --- | --- |
| 1 | medium | A folder name as long as an answer was cleaned once for each row of the page. With 2,000,000 characters and 1,000 rows the old code did not get through the test in 400 s, and nothing else runs in that process meanwhile | `peopleMade` cuts the name once | H7 "a name as long as an answer is read once ..." |
| 2 | medium | A folder whose name answered 404 after an earlier page of its people was handed on was passed over as `folder_gone`. No token of it was kept, so those people stayed in the table for good | `cursor_expired` | H8 "a name that is gone after a page of its people was handed on ..." |
| 3 | medium | Rows of the default folder that name several folders made the first one the default. That folder was passed over as read, and its people were missing without a word | such rows teach nothing; `default_folder_unknown` says it | H2 "a parentFolderId that changes from row to row ..." |
| 4 | medium | As 2, but the person was handed on by a lookup, and the new folder went before its own people were read | the place remembers it (`ahead`): `cursor_expired` | H8 "a new folder that goes after a lookup ..." |
| 5 | low | `delta` was taken as an id, though the address then is a list; such a person could never be looked up later | no id, in any case: `bad_answer`, before a request | H2 "the name of a list ...", H8 "`delta` for an id ..." |
| 6 | medium | A looked-up person who answered without a usable folder was named as deleted | `bad_answer`, nobody deleted | H9 "a lookup that answers with a folder that is null ..." and three more |
| TIMPVM-1 | medium, **not repaired** | `packages/server/src/intake/sources/run.ts` lines 927 and 946 count a page that has only `deleted` as empty, so more than 6,000 in a row end a read of changes in `bad_answer`, although the vendor answered well. run.ts is not this track's | for the orchestrator: count a page as empty only when it has no `deleted` either | H5 "FINDING TIMPVM-1 ..." |

The case for TIMPVM-1 was asked for by the chain session while the step ran; it replaces the brief's sentence against such a test. It asserts today's behaviour, from a state with 5,998 empty pages behind it. The two pages before the limit hand on two deletions each. After the repair only its last expectation turns round (to `done`).

Open at high: 0

Known limits:

- TIMPVM-1, above. Until it is repaired a whole read is the way out.
- A token of the sign-in that the vendor sends back in `\u` escapes, base64 or pieces reaches a page (docs/THREAT_MODEL.md).
- An empty 204 or 304 to the first request of a list of folders is a list without rows, and no notice says so. In a whole read its folders come with the next read of changes; in a read of changes a folder of the mark that is missing gives `cursor_expired`.
- `too_many_folders` counts the folders left out of the page on which the limit was reached, not those never listed.
- When Microsoft ignores the page size asked for and reports more removed people on a page than the queue holds, the read stops with `too_large`.
- A cursor does not say whether it belongs to a whole read or to one of changes, so the caller must keep `since` the same for a whole read (for TIMPVW).
- A group is stored under the id in its own answer, also when another one was asked for (the brief of TIMPVMS05).
- Those of TIMPVMS06 (renamed folder, person in a folder made after the walk, Deleted Items while the default folder is unknown) stay.
- H7 measures time: each limit takes the best of up to six runs.

## Fake and test changes

- `fakes/microsoft.ts`: `moveFolder(id, parent)`, with a test in `microsoft-fake.test.ts`.
- `microsoft-contacts-parts.test.ts`: cases added for `learnHome`, `Delta` as an id and `ahead`, also in the largest place, whose limit is unchanged. No test was loosened.

Deviations:

- Finding 3 changes a rule of the brief of TIMPVMS04 ("the first usable `parentFolderId`"), and finding 4 adds the member `ahead` to the place. Both, with findings 2, 5 and 6, are in docs/DECISIONS.md.
- The connector file is unchanged: its id pattern still takes `delta`, which there is only another GET that reads.
- `microsoft-harden.test.ts` sets its own test time to 120 s, and 240 to 600 s for the tests that try every stage; no other limit was changed. The eight stage tests of H8 took about five minutes together when the file ran by itself.

## Existing code (rule 14)

Nothing searched: platform-specific code over our own connector, parts and kit. The search for secrets uses the existing `needles.ts`.

Skipped: none in this step; the live check is TIMPVMS08's. No screen (rule 16).
