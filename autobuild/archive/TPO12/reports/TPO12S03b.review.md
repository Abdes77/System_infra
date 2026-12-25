# Review of TPO12S03b

Three findings, all in tests, all repaired. No fault found in `src/`; no file of `src/` and no protected path was changed.

## Findings

1. **Should be fixed, done: the two new cases of the recorded run were hardly held by tests.** `run.test.ts` planted only broad faults, so parts of the cases could be removed from `test/recorded/run.ts` and all 1,281 tests stayed green. Unseen were: five of the six rows of `GOOGLE_ERRORS` (all but 404); each of the seven other kinds, one at a time; members deeper than the top level and those in lists; every good answer but `answer.json`; the check of class, code and wait, and the one for "neither good nor an error", in `no member of another kind makes it throw`; the search for Google's words in `Google's own errors are errors`. TPO12S05 relies on these cases. Added to `run.test.ts`, each with the full list of falling cases:
   - a reader that throws at one kind alone (7), deep in a list, and at another good answer
   - a reader that answers another kind with a foreign code, a foreign class, a wait that is not on `later`, or neither good nor an error
   - a reader that takes one row alone for done (6)
   - a reader that hands on Google's message, reason or metadata beside a right error (3)
2. **Minor, done: a picture that is null or a text.** With the look at null taken out of `mediaOf`, the engine's own TypeError ("Cannot read properties of null") passed the test, which asked only for a `TypeError`. `post.test.ts` now asks for the fixed sentence for undefined, null and a text.
3. **Minor, report only: a wrong count.** The builder's report says "6 allowed pairs written, all 14 others refused". The map has 8 allowed pairs and 12 refused ones (GET at all five paths, POST at `localPosts`, PATCH and DELETE at one post). The brief's text describes these 8, though its "Done when" says 6. Code and test follow the text and are right.

## For TPO12S05 (no change made)

- `patch` writes `{}` for a body whose only member is undefined (the brief keeps this) and for a `Map`, which the type `object` lets through. With `updateMask=summary` that may empty a post's text. `edit` must refuse a `text` that is no text before it calls `patch`.
- For `remove`, whose good answer is `{}`, the case `no member of another kind makes it throw` has no member to change and so asks nothing. `answer.json with unknown members is unclear` is what covers that reader.

## What was run

- `node autobuild/steps/tpo12-checks.mjs verified TPO12S03`: ok. `step TPO12S03b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after my changes.
- `pnpm test packages/posts-wire-google`: 9 files, 1,306 tests passed in 2 s (1,281 before).
- No full `pnpm verify`, as section 5 of the common file says; the session's run was going on in its own worktree. My changes to the tests are covered by the run of the next step.

## Mistakes planted, one at a time, each file restored after it

`git diff` shows no change in `src/` or in `run.ts`.

- `test/recorded/run.ts`, 20 places: the 18 of finding 1 were seen by nobody and are now red. Row 404 and the check of the error in `Google's own errors are errors` were red before.
- `src/request.ts`, red: a query without a prototype refused, a query of any prototype taken, no check for null, a symbol in a list, `patch` and `post` without the look at the body, DELETE of a place, POST of accounts, PATCH of `localPosts`. Green: the `typeof` in `bodied`; `bodyText` refuses the same input with the same words, so nothing changes.
- `src/post.ts`, red: another class for `place_gone`, `RECURRING` not public, the place not compared, the text composed, the link tidied, the code trimmed, and null as a picture (after finding 2). Green: the year 0 of the last day alone; such a day is before the first one or both are of the year 0, so it is refused either way.
- `src/accounts.ts`, red: `hasVoiceOfMerchant` other than true, a title of blanks, another place in `readFacts`, the token of accounts lost, `>=` in both places, an empty page as the end.
- `src/account-of.ts`, red: a member given twice, the flag `i`. `src/errors.ts`, red: the quota of 0 compared loosely.

## Wrong readers of my own, put through the run

A right reader for each of the look, the change and the removal passes. Every wrong one falls:

- Look by list: `callToAction.url` read without a look, `summary.normalize()` without a look, a 404 as an empty list, a 403 as an empty list.
- Change: `summary.trim()` without a look, the name not read, Google's message as the code.
- Removal: a 403 as done, any object under 200 as done, an empty body as done.

The temporary test file for this is deleted.

## Old run against new run

The diff of `run.ts` only adds: two cases, two helpers and two tables. No earlier case changed. In `run.test.ts` two lists of falling cases and the list of names grew. In `request.test.ts` four calls moved from PATCH of `localPosts` to PATCH of one post, with the same assertions.

No recorded file changed in this step. The six rows in `run.ts` agree with `## Errors` of `docs/research/posting-google.md`. No second copy of existing code, nothing copied from elsewhere, no frozen contract file changed.

## Files read

The brief, `TPO12-COMMON.md`, `TPO12S05.md`; `src/{request,accounts,post,errors,account-of,json,read,time}.ts`; `test/recorded/{run,requests}.ts`, `test/recorded.test.ts`, `post.offer/answer.json`; the step's diff of the five test files and of `docs/DECISIONS.md`, and parts of `run.test.ts` and `request.test.ts` around it; `PostWire` in `packages/posts/src/wire.ts`; `## Errors` of the research page.
