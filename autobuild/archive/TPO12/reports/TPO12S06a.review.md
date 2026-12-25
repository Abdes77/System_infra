# TPO12S06a: review

Three faults, all in the tests and the small Google, none in `src/`. All three are repaired.

## Found and changed

1. **Should be fixed: half a body of a refused request ended the test with a false sentence.** With the fault `unreadable_after`, a request that the pretended network refuses (a text too long, a look or a change of a post that is not there, a token of another company) made `test/pretended/google.ts` throw "the small Google has lost something of its own". The places of a foreign account came as a cut 403 instead of 200. Now half a body comes with status 200, as from the pretended network. Test: `half a body comes also where the request was refused, and the wire reads it as unclear` (seven requests).
2. **Should be fixed: nothing held what the small Google says of time and of refusals.** Each of these changes left every test of the package green: `PROCESSING` told as `LIVE`; `listedAfterMs` ignored with the oldest first; a 500 with another word. TPO12S06a2 builds its histories on the first two. New tests: `a post is in work for 7 minutes and in the list after one` (both orders, by id and in the list, to the millisecond) and `a refusal comes in the form of Google, with its own word` (401, 403, 404, 429 with `retry-after`, 500).
3. **Small: `readMask` is required, and no test asked for it.** Three requests more in `[strict] another name in the query`: one place and a list of places without a mask, and a mask with an unknown field.

Changed files: `packages/posts-wire-google/test/pretended/google.ts`, `packages/posts-wire-google/test/pretended.test.ts`. No test was loosened, no protected path and no frozen contract file was changed.

## Left as it is

- The builder's report names one limit: a post still `PROCESSING` whose removal acts late cannot be told. I saw the look by id stop the test; that the list with the newest first does so too I only read in the code.
- One limit is not in that report: with the oldest first, the list shows the new words of a post in work before its late change was made. No case here and no history in the brief of TPO12S06a2 changes a post, so neither is met. Whoever adds one has to solve it first.
- The small Google does not look at `secrets`, `account` and `uploadOf` of a request. `secrets: []` in `src/request.ts` falls in five other test files; the other two were not tried.
- `PROCESSING` read as public in `src/post.ts` falls in four other test files, but in no shared case of the `[7 minutes]` stage. The caller of TPO12S06a2 judges that.

## Code changed on purpose

One at a time, the whole package run each time, each restored (`git diff` compared before and after).

| change | fell in |
| --- | --- |
| a create in work read as published | `[refused text]`, `post`, `recorded`, `wire` |
| `PROCESSING` read as public | `look`, `post`, `recorded`, `wire` |
| `REJECTED` in a look read as `not_yet` | `[refused text]`, `look`, `recorded` |
| a post of another place taken | `change`, `look`, `post` |
| the look by id does not compare the post | `look` |
| 404 read as `refused` | `a removed post is gone` (both stages) and seven more files |
| 403 read as `not_found` | `accounts`, `change`, `errors`, `look`, `post`, `recorded` |
| a change not proved by its words | `change`, `recorded`, `wire` |
| any 200 is a done removal | `answers beside the sending that say nothing` (both stages), `change`, `recorded`, `wire` |
| `createTime` not read; the clock read instead | `look`, `recorded` |
| the token of the accounts lost after the places | `every account is found` (both stages), `[places]`, `accounts` |
| the name of a place not compared | `accounts` |
| `retry-after` read as milliseconds | `errors` |
| no secret named | `accounts`, `post`, `recorded`, `request`, `run` |
| code of an offer not sent; picture not sent | `an offer arrives as one`; `the files arrive`; `post`, `recorded` |
| no `updateMask` | 23 of `pretended`, `change`, `recorded` |
| small Google: no mask needed | `[strict] another name in the query` |
| small Google: page token of any list taken | `[strict] another name in the query`, `[two companies]` |
| small Google: language kept by number | `[language]` |
| small Google: a refused text stands | `[refused text]` |
| small Google: any parent taken | `[strict] a parent…`, `[two companies]` |
| small Google: `listedAfterMs` ignored; `PROCESSING` as `LIVE`; 500 with another word | **nothing at first**, now the new tests |
| small Google: `retry-after` dropped; half of a refusal lost | the new tests |

## The questions of the brief

- **Kinder than the research page?** Five statements tried: the mask is required; a page of posts is at most 100; `CALL` has no address; a schedule needs all four fields; an offer or event needs `event`. All are held, the first one by a test only since this review.
- **Does it import anything of `src`?** No: `@erp/posts` and `@erp/posts/stand-in` alone.
- **Does it tell more after a lost answer than Google could?** No. Nothing comes back, a 500 names no id, and kinds are read from `standing` by id.
- **Research page.** I opened the four pages of the new facts and the guide with the mode `page`: each new quote stands there word for word. Path, `readMask` and date of `### place` agree. `place/request.json` and `answer.json` say what the section says; `error-404.json` stays `false`, as its row.
- **A second copy?** None found.

## Ran

- `tpo12-checks.mjs kpi`: `11 of 11 (100 %)`. `facts`, `step TPO12S06a` and `verified TPO12S05`: ok. The last one was red for the builder; the file is there now.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/posts-wire-google`: 13 files, 1,847 tests, 3.3 s. `test/pretended.test.ts` has 201.
- No full `pnpm verify` (common file, section 5): the session runs it on the build commit. My changes are covered by the run of the next step.

## Read

The brief and the common file; the brief of TPO12S06a2; the whole diff; `docs/research/posting-google.md`; all of `src/` but `json.ts`, `time.ts`, `constants.ts`, `account-of.ts` and the end of `request.ts`; the files of `test/recorded/place`; of `packages/posts/src/stand-in`: `network.ts`, and parts of `read.ts`, `judge.ts`, `sending.ts` and `form.ts`.
