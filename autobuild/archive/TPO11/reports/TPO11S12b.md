STATUS: DONE

TPO11S12b "Histories: faults, kills, refusals nobody can read". New: `packages/posts-wire-linkedin/test/pretended.test.ts` (736 tests) and `test/rest/hostile.ts` (the hostile texts, moved out of `test/little.test.ts`). One fault of `src` was found and repaired, and one of the small LinkedIn.

Verify: open, the session runs it on the final commit

## Commands

| Command | Exit |
| --- | --- |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S12b` | 0 |
| `node autobuild/steps/tpo11-checks.mjs kpi` | 0, `TPO11-K1 recorded answers: 30 of 30 (100 %)` |
| `nice -n 19 pnpm test packages/posts-wire-linkedin` | 0, 25 files, 5,044 tests, 28 s beside the full run of S12a (limit 60 s); `pretended.test.ts` alone about 22 s |
| `nice -n 19 pnpm typecheck` | 0 |
| `nice -n 19 pnpm lint` | 0 |
| `node tools/checks/{layout,pins,licences,imports,no-eval,literal-text,no-crm-code,claude-md}.mjs` | 0 each |
| `node autobuild/steps/tpo11-checks.mjs closed TPO11S12a` | **1, "the full verify is still going"**, at my last try too |

**Not run:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full run of TPO11S12a is going, so the light form of `TPO11-COMMON.md` section 4 stands in their place. The gate has to wait for that run.

## Done when

**1. Histories and doubled posts.** Doubled posts: **0** in 16,342 runs of the caller. Counted with a scratch copy of the test file that has a counter in `history()`, deleted since. The numbers hold the few runs a test makes to know when to stop, or to set up its post.

| Part | words | article | picture | pictures | video | Doubled |
| --- | --- | --- | --- | --- | --- | --- |
| no trouble, a kill after every call | 6 | 10 | 10 | 14 | 19 | 0 |
| one trouble at every call, a kill after every call | 288 | 1,336 | 1,336 | 3,088 | 6,217 | 0 |
| a readable 404, 409, 422; a request that came twice; a person sends again | 46 | 74 | 74 | 102 | 134 | 0 |
| a trouble at the sending, then another at every call after it | 812 | - | - | - | 812 | 0 |
| acts 2, 30, 180 minutes later; taken and then failed | 49 | 77 | 77 | 105 | 133 | 0 |
| other posts with the same words | 10 | 10 | 10 | 10 | 10 | 0 |
| more than one page of posts | 38 | 10 | 10 | 10 | 10 | 0 |
| what arrives | 200 | 200 | 200 | 200 | 200 | 0 |
| change, removal, comments, figures (one post made for each case) | 79 | 79 | 79 | 79 | 79 | 0 |

The second row by fault, doubled 0 in each:

| Fault | words | article | picture | pictures | video |
| --- | --- | --- | --- | --- | --- |
| `lost_before`, `server_before`: each | 15 | 63 | 63 | 143 | 286 |
| `lost_after`, `acts_late`, `server_after`, `unreadable_after`: each | 12 | 60 | 60 | 140 | 284 |
| `late` | 11 | 55 | 55 | 131 | 264 |
| `twice` | 11 | 55 | 55 | 131 | 271 |
| `rate` | 13 | 61 | 61 | 141 | 263 |
| `sign_in` | 13 | 61 | 61 | 141 | 291 |
| 401, 403, 404, 409, 422, 429 without a body, after the act: each | 12 | 60 | 60 | 140 | 284 |
| the same six before it: each | 15 | 63 | 63 | 143 | 286 |

With one trouble the tests ask for more than "no wrong end": what stands there is always found as `published`, only a sending nobody carried out ends `unsure`, and a second sending happens after `rate` and `sign_in` alone.

**2. Planted faults.** Each put into `src` alone, then `pretended.test.ts` alone was run, then restored (`diff -r` against a copy: no difference).

| Fault | Fell | A case that fell |
| --- | --- | --- |
| a readable 404 to a post as `not_found` | 23 | `words: a readable 404, after the act: looked for, and never sent again` (2 posts stand there) |
| a 422 to a post as `refused` | 26 | `words: a readable 422, after the act: looked for, and never sent again` (`refused`, and it stands there) |
| a 500 as `later` | 28 | `words: server_before` (sent a second time) |
| a 401 without a body as `sign_in` | 33 | `words: 401 without a body, after the act` (2 posts stand there) |

Thirteen more fell too: 409 as `refused` (31), 429 without a body as `later` (33), 403 without a body as `refused` (51), 404 to a removal as `not_found` (5), a 201 as `published` (116), half a body to a sending as `refused` (11), no second page of the list (38), a failed post as public (5), `PUBLISH_REQUESTED` as public (11), the link repaired below (4), an alternative text dropped (3), no second page of answers (15), a 404 to an answer as `not_found` (33).

**3. Faults found.**

- **`src/look.ts`, repaired.** A link that holds another one in the clear (`https://a.example/?to=https://b.example/&c=<code>`) was named by a look as the inner address alone. Now the outer one is named. No end of a sending was wrong by it, for the caller looks for the code in the link. Six rows and one long text beside it in `test/look.test.ts`.
- **The small LinkedIn, repaired.** It gave the wide hashtag sign back as `\＃`, which the grammar of the research page does not have. `test/rest/little.ts` now writes `{hashtag|＃|word}` and refuses the other; two cases in `front.test.ts`.

## What else the brief names, and where

- The caller: `live()`. What it keeps goes through JSON; a kill throws away everything else. `settle` of `lost.ts` alone says what counts as found; that file is unchanged.
- Known target, old post, second unknown post with the same words: "other posts with the same words". Every page read and each id once: "more posts than one page of the list holds", with new posts coming in between two pages.
- 51 answers with ours the last, the first and in between; answers by `list` with `under`, each read over two pages.
- A removal twice; one with a second token without the right (`refused`, `no_right`, still standing).
- Figures of a post with none: 0 for all six.

## Left as it is

- A person who posts the very same words on the page by hand within two minutes, while our own sending never arrived, would be taken for ours where the post has no code. Design section 6 decides so; there is no test that asks for it.
- The gate before a sending is the sender's and says yes here at once. The end of the 24 hours of an upload is not played: a target that late is `held` by the design.

Deviations:
- `test/little.test.ts` and `test/look.test.ts` are not under "Owns". The first only imports its texts from `test/rest/hostile.ts` now, the second has the tests of the repair.
- A look that nobody answered is handed to `settle` as a 504 without a body, for `settle` wants an answer; the wire reads both as no move.
- No new file under `test/recorded/`: the repair is about a customer's address in a text, no form of an answer, so it has tests of its own.

Rule 14: nothing generic in this step; `fast-check`, which was there, makes the texts.

Skipped: none. Nothing was sent to LinkedIn.

Plan changes needed: none
