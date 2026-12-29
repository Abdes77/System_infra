STATUS: DONE

# TPO12S03b: No throw after a sending, and the method belongs to the path

## What was built
- `src/request.ts`: each host's paths now name their methods (another method is a `TypeError`, "the method of a request does not belong to its path"; `del` of a place profile is refused). `post`/`patch` refuse a body that is null, undefined or no object. A query must be a plain object (prototype `Object.prototype` or null), and one that throws when read gets one fixed sentence. A body refuses `null` made of something else (a date that is none) and undefined, function or symbol in a list; an undefined member of an object is still left out.
- `src/post.ts`: no picture means `media.length === 0`, an entry that is no object is a `TypeError`; a day of the year 0000 is refused. `src/accounts.ts`: a title of blanks makes the page `unclear`.
- `test/recorded/run.ts`: the cases `no member of another kind makes it throw` and `Google's own errors are errors` (the six rows written out again, not imported), for every key.

## Done when
- request.test.ts: 6 allowed pairs written, all 14 others of the 5 paths x 4 methods refused, each point of item 2, no thrown text holds a planted word. `pnpm exec vitest run packages/posts-wire-google/test/request.test.ts` -> `Tests 143 passed (143)`.
- run.test.ts plants, with the full list of falling cases:
  - `[throws at a missing member]` -> `no member of another kind makes it throw`
  - `[throws at another kind]` -> `no member of another kind makes it throw`
  - `[reason as code]` (3 spellings) -> `Google's own errors are errors`
  - `[gone at any 404]` -> `Google's own errors are errors`
  - `Tests 176 passed (176)`.
- Item 5 has a test for each point (post.test.ts "a picture that was lost on the way", "the year 0000"; accounts.test.ts "makes the page unclear for the title").
- `docs/DECISIONS.md` has the line `- TPO12S03b: ...`.
- Gate: `node autobuild/steps/tpo12-checks.mjs step TPO12S03b` -> `ok`; `node tools/verify.mjs --only typecheck|lint|check` -> exit 0 (the 92 lint warnings are outside this package's `biome check`, which is clean).
- `pnpm test packages/posts-wire-google` -> 9 files, 1281 tests passed in 2 s. accounts.test.ts 80, account-of.test.ts 64, post.test.ts 171.
- Rule 14: nothing generic in this step.

## Seen red (fault planted in src, that test file run, file restored; 41 of 41 red)
- Item 4, accounts.test.ts: token dropped at an empty page (places; accounts); token read without `pageToken` (places; accounts); `lines.join` without a look. post.test.ts: `searchUrl` read without a look.
- Item 5: first undefined picture means none; year 0000 sent (post.test.ts); title of blanks taken (accounts.test.ts).
- Item 6, accounts.test.ts: token of accounts lost in the walk; 20 accounts with a token refused; `>=` in `accountsOf`; `>=` in `stepOf`; the 20th left out; `canOperateLocalPost` counts; no lines, no detail; `readFacts` ignores case.
- Item 6, post.test.ts: place by prefix; place by a part; offer loses its picture; event loses its picture; event's call button dropped; event without button gets one; address rewritten; something added to the link; text composed; text trimmed; code trimmed; language cut; blank heading/terms taken; thrown words holding heading/code/terms, days, alt, text; offer over by its first day; 403 with quota 0 read as `no_right`.
- Item 6, account-of.test.ts: flag `i`; any account; any place; lower-case hex; `+`.

## Deviations
- "Google's own errors are errors" has no exception for `ok: true`: no key in `requests.ts` reads one of these errors as a success today.
- A body also refuses a `null` that any other `toJSON` made (not only a date): it would be sent as null just the same.
- request.test.ts: existing cases that asked `PATCH` of the collection `localPosts` now ask it of one post, since the method belongs to the path. Same assertions.
- run.test.ts: two existing lists of falling cases (`[foreign word as code]`, "emptyIs does not excuse ...") and the list of case names now also hold the new cases that fall. Nothing is asked less than before.
- `node autobuild/steps/tpo12-checks.mjs verified TPO12S03` fails here only because `autobuild/reports/TPO12S03.verify.md` does not exist yet (the session writes it).
- No new fault was found in other files of `src/`.

For TPO1: `accountOf` answers null alike for the two addresses of `accounts` and for everything it does not know, so the gate sends a request without a place only when it built it with `accounts()` itself. Tokens that go round in a ring (a, b, a) are walked for ever, for only the token just used is refused: the caller of `accounts`, and TPO2 for the look, stop after a fixed number of steps and then say "not read to the end".

For TPO9: `checkPost` takes the day `0000-01-01`.

## Skipped
None.
