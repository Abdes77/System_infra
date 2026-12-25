# Review of TPO12S06b

Three faults in `src/` and two gaps in tests, all repaired. No protected path and no frozen contract file was changed, by the step or by me.

## Findings

1. **Serious, done: `readLook` could throw, new with this step.** `linkOf` made a pattern of `t.linkCode`. A code that is missing or no text threw a `TypeError` of the engine, and a huge one a `SyntaxError` with the code in its message. Before the step none of them threw. Now a code that is no text counts as none, and a pattern is made only of a code that stands in an address (at most 2,048 signs). Test: look, "never throws for a plan whose code is ..." (4 cases).
2. **Serious, done: a 404 to a request that is not ours still read as `not_found`.** The step repaired `errorOf(r, sent)` for a 200 only. `packages/posts/src/wire.ts` says that `not_found` after a removal means it is gone, so a `DELETE` at another address, a `sent` of null or a method such as `PUT` answered 404 counted as a post taken away. Now `unclear`, `unreadable`. Every other error is handed on as before, whatever `sent` is. Test: change, "never takes a 404 for a post that is gone when sent is ..." (7 cases). Line in `docs/DECISIONS.md`.
3. **Minor, done: `readPublish` threw for a plan that is null**, where `readLook` gives `unclear`. Test: wire, "is unclear, and never throws, when a plan has lost its account after a sending".
4. **Minor, done: two mistakes no test noticed**, found by planting them: a code that is a number and stands in the address, and a letter of another alphabet directly before the code. Both are cases in the look test now; both were seen red.

Seen and left:

- The builder's deviation on a foreign `externalId` holds: a builder knows the place from the channel alone, and the request names the foreign place, never ours.
- `isId` is exported for tests alone. The seam test counts a use by a test as a use, so it does not show such an export.
- An encoded sign before the code (`%3Dc0de77`) ends in a letter or digit, so that address does not count as holding the code "as a whole". That is the brief's rule, and it matters only when the other address holds the code inside a longer word.

For TPO2: two points of earlier reports are missing in this step's list. Whether 100 long posts fit the default limit of 1,048,576 bytes for an answer was not measured. No page says when Google fetches the picture, and `SendMedia.url` is open for one hour (`picture_fetch`).

## My own requests and answers

44, by a script outside the repository, against the wire as the step left it; after the repairs I ran it again and looked at those of findings 1 and 2. Those that found something are findings 1 to 3. The others ended as they should:

- Removal: address with a fragment, with a line break; status `NaN` and `'200'`.
- Change: request body null, and as bytes; answer with `summary` twice.
- Look: body with `__proto__`, with a byte order mark, with `localPosts` twice, with `error: null`; `name` as a list; `account` as a text; `externalId` undefined; codes `''`, `[`, `\`, `-`, half a character.
- Publish: `name` with `/../9` behind; body and headers null; an id that is an object with `toString`.
- `accountOf`: `POST` to a post, `PATCH` to a profile, a query member twice, a host in capitals, a tab, a backslash.
- Builders: a step `../../locations/88` (stays encoded in the query); a post id with a blank behind; an account whose ids are inherited.

## Mistakes planted, one at a time

27 places, on the repaired code, without `caller.test.ts` and `pretended.test.ts`. 25 red at once, 2 green (finding 4), red after the new cases. In brackets a test that failed.

- `errors.ts`, 7: the 404 of finding 2 let through; any address for a removal; any method (change, "what a second reading found"); the place not compared after a change (change, "another place in the answer"); 500 as a refusal (accounts, "reads 500 INTERNAL"); 404 as `refused` (accounts, "reads 404 NOT_FOUND"); `error: null` as success (broken, "the list of accounts")
- `look.ts`, 9: code of another type; no address that holds the code inside a word; letters of ASCII only before; digits only behind (look, "what a second reading found"); any text as a place (look, "whose place is none of ours"); an unreadable entry skipped (broken, "the look by list"); another post by id (broken, "the look by id"); a token that cannot be used (look, "the token is the one just used"); an unknown state as public (whole, "a state is read the same")
- `post.ts`, 4: account read without `at` (wire, "has lost its account"); place not compared (broken, "publish"); an offer that is over (whole, "differ on an offer that is over"); a button for an offer (whole, "say the same of all 128 combinations")
- `accounts.ts`, 3: any place in `readFacts` (broken, "the facts"); an unreadable place skipped, a blank title taken (broken, "the list of places")
- `account-of.ts`, 3: pattern open at its end; `account` not compared (broken, "accountOf"); `uploadOf` ignored (whole, "does not believe the member account or uploadOf")
- `read.ts`, 1: inherited members taken by `at` (read, "at")

My first run of this ended at its time limit with a mistake still in `account-of.ts`. The file was restored from the step's commit; after the last run every file of `src` was compared byte for byte with the copy taken before.

## What was run, after the last change of code

- `node autobuild/steps/tpo12-checks.mjs verified TPO12S06a2`, `step TPO12S06b`, `facts`: ok. `kpi`: `11 of 11 (100 %)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `npx vitest run packages/posts-wire-google`: 16 files, 2,127 tests passed, 20 s (2,115 before).
- No full `pnpm verify`, as section 5 of the common file says. **I changed code in `src`: the run of the next step covers it.**

## What was read

The brief, the common file, the briefs of TPO12S07 and TPO12S08 (no change needed); the step's diff; all of `src`; `whole.test.ts`, `broken.test.ts` and the additions to the other tests whole; the relevant part of `packages/posts/src/wire.ts`; the builder's report and the hand-over lines of the earlier ones. The step changed no recorded file, so none was compared with the research page again. No second copy found; no file was copied from elsewhere.
