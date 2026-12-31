# Review of TIMPVJS08

No fault was found in the behaviour of the sign-in entry, the connector or the source. One test was missing and one silent loss was not written down; both are added. Nothing was checked against Jobber itself: every answer came from the made-up Jobber.

## Found

1. **Low, fixed: no test held the cursor of the question `users` together.** Row J2 names `total` and `seen` changed by hand, but its test tries them on the cursor of parents only. With `refine(holds)` taken off `userPlace`, all 309 tests of `jobber-harden` and `jobber-connector` and all 244 of `jobber.test.ts` still passed. A changed cursor could then hide or invent `rows_fewer`. The source itself was right. Added: `J2 a cursor of a list, of users or of fields changed by hand is refused without a call`. It is red with that fault, and with the same fault in `readPlace`.
2. **Low, a known limit the report does not name; test and comment added.** One definition that goes and one that joins between the same two pages of `fields` keep the sum. An untouched definition behind our place is then left out, without `cursor_expired` or a notice. The report says this of rows only. Its values count as `custom_value_unplaced`, unless another definition has the same name and kind: then they fall into that column. Test: `J6 one definition that goes and one that joins in one gap hide another (known limit)`. One line was added to the comment of `fields`. **For TIMPVJS10:** this belongs among the known limits.
3. **Note, not changed: `order_unsure` compares rows within one page only.** At size 1, or with pages that are each sorted but do not follow one another, a read of changes of jobs lost changed ones without a word (tried: 0 of 36 came, no notice). It needs a Jobber that ignores the sort (F14). The report's sentence "only within the pages that are read" can be read as if pages were compared with each other. **For TIMPVJS10** too.
4. **Note, not changed: R1 says "any list, a nested one too".** `tags`, `assignedUsers` and `jobs` of an invoice are not held to 100. The reason stands in `docs/DECISIONS.md`, but not under "Deviations" of the report. I agree with it: 5,000 tags gave one long cell, while a refusal would cost the whole page.

## Code files changed

- packages/server/test/intake/sources/jobber-harden.test.ts (two tests)
- packages/server/src/intake/sources/jobber.ts (one line of a comment, no code)

Also completed: the row TIMPVJS08 in `autobuild/FABLE_OWED.md`; the commits are the orchestrator's to add. The step changed no frozen contract file, and neither did I.

## Tried

- **60 planted faults, one at a time,** in copies outside the working tree, deleted since: 21 in the connector, 39 in the source. 59 turned a test red as the step was built; the last is finding 1 and is red now. Among them: each check of R1 to R3 taken out, the error list ignored, the queue without its limit, each comparison of sums, the stop of jobs, the state of a user, and the source's own ends of 200 and 1,000 pages.
- **Inputs the rules were not written for,** in a throwaway test, deleted since: definitions swapped in one gap; jobs in rising order at sizes 50, 7, 2 and 1, and sorted by page only; 5,000 tags and 5,000 addresses; `since` in the year 0, beyond 9999, at the lowest date and as no time at all; one user twice on a page with two states; users without a name or an id. What came out is in findings 2 to 4; the rest behaved as described. An impossible `since` throws in the source, which the runner turns into a code; only our own caller can give one.
- **Who can call, by reading:** every caller of `callConnector`. The data source and the scheduled import are refused for want of `rows`. The test button sends the fixed input of `current_account`, and an answer it refuses has no status, so it is no success. The workflow step is open until TIMPVH, as the report says.
- **The sign-in entry, by reading and through its tests:** both addresses and the one host are fixed, there are no settings and no secret a person can paste, PKCE is sent and no scope is, and the client secret goes in the body only.
- **Each row J1 to J16** was held against the tests it names. Apart from finding 1 they show the attack.

## Shared code

The lines named for P1, P3, P4, P5, P6, P14 and P15 were read and say what the report says; for P8 I read `call.ts` only. I did not run those cases again. P1 at high is right: one wrong client secret of ours would sign out every customer of that vendor until each signs in again.

## Commands, after the changes

- `timpvj-checks.mjs tests TIMPVJS08`, `harden`, `types TIMPVJS08`, `figures`: ok.
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`: 37 files, 2164 tests passed, none failed.
- `verify.mjs --only typecheck` with `--only lint`: exit 0. `verify.mjs --only check`: ok.
- `timpvj-checks.mjs full TIMPVJS08`: failed before this report existed, only because the two files above were changed after the run began. It accepts files this report names by their whole path. It was not run again, since writing this report is the last action.
- `pnpm verify` was not run whole again: the brief leaves that to TIMPVJS09. The whole run on record (exit 0 in 2945 s) does not hold the two new tests.
