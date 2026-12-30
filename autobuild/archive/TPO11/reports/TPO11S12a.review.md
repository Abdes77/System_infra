# TPO11S12a, review

Verify: open, the session runs it on the final commit

Six findings: five repaired, one written down. All are in the small LinkedIn or its tests; `src` has no fault and is unchanged.

## Found and changed

| # | How serious | What | Repair |
| --- | --- | --- | --- |
| 1 | middle | A second removal of a **video** answered 404, not 204. The kind of its URN (`ugcPost`) was forgotten with the post, so its own URN was a strange one. The case of our own tried a text post alone, so the claim in the report held for that form only. | `test/rest/posts.ts` remembers every post there ever was. The case in `contract.test.ts` runs for all four forms. |
| 2 | middle | A **removal that comes late** (`acts_late`) showed at once: the look by the id said 404 while the post still stood there, and the look by the list ended in a thrown `Error` of the front. | The pretended network alone says what stands there now. Test for all four forms: found until the late act, gone after it. |
| 3 | middle | A **change that comes late** showed its new words at once in the list. | The words come from the network's answer, not from the look ahead. Test beside it. |
| 4 | small | The 404 for a post without comments was built, but the wire never met it: with the wire's reading of it taken away, neither `contract.test.ts` nor `test/rest` failed. | New case: an empty list for the post, 200 and empty under a comment, `unclear` under a comment that is gone. |
| 5 | small | "It knows each request of the wire" passed also when the front said "Invalid query parameters" or "Syntax exception". The recorded requests were asked more strictly. A missing picture (400) and a missing video (404) had no test. | Both are asked alike now; one test more. A comment in `named.ts` named a test file that does not exist. |
| 6 | small | One kindness was not named: `GET socialActions/<activity>/comments/<id>` is answered, although the page lists a share, a ugcPost and a comment there. No page says that an `activity` is refused (question `comment_one_activity`), and a notice names nothing else. | Stays; said at the place in `beside.ts`. |

1 to 3 matter most for TPO11S12b, whose histories look between a lost or late act and its effect. The shared cases ask only an hour later, so they could not see them.

Also changed: one line at the end of `docs/DECISIONS.md`. No protected path and no frozen contract file was changed, by the step or by me. `THIRD_PARTY.md` needs no row: nothing was copied.

## Is it kinder than LinkedIn's pages?

Statements of `docs/research/posting-linkedin.md` held against it:

| Statement | Holds |
| --- | --- |
| "Post deletions are idempotent" | not for a video; repaired (1) |
| a key in the path is encoded whole, the commas and brackets of a list stay plain | yes |
| an image upload needs the token, a part must not have it | yes |
| "The order needs to be the same as the order of parts" | yes |
| `READER` sees only what was published, `count` at most 100 | yes |
| "Shares with no actions … are not included" | yes |
| "Receive less than the `count` number of results in a page" | no, as the builder says; the recorded `look.list/answer-next.json` holds it |

## Do the wrapper or the keeping of faults hide anything?

I read both against `contract.ts`, `contract-beside.ts`, `sending.ts` and `network.ts`. The wrapper turns the eleven names alone, and its test compares every member. A fault handed on is used up by the very next request to the network, so none is left over for a later one. Nothing found.

## Left as it is

- After a change whose answer was lost, `lastModifiedAt` and `isEditedByAuthor` stay old. The wire sorts by `CREATED` and reads the second only of a post that failed.
- The rows of `notices` carry the time of the question, not of the event. The wire tells two changes of one comment apart by that time, so two edits of one comment would be read as one. The front has no `editComment`, so no case meets it. **For TPO11S12b:** whoever adds one has to give the rows their own times.

## Trials

22 changes to `src`, one after the other, each restored (`git status` shows no file of `src`). Run with `contract.test.ts` and `test/rest` alone:

| Changed | Tests that fell |
| --- | --- |
| missing id read as `refused` | 8 |
| `PUBLISH_REQUESTED` read as public | 6 |
| 201 read as `published` | 25 |
| a picture left out | 2 |
| last byte: of the last part; of every part | 31; 31 |
| a finish that believes half a body | 1 |
| 401 of a part as `sign_in` | 1 |
| next page one too far; no next page | 4; 1 |
| `READER` in place of `AUTHOR` | 6 |
| signs of the text not protected | 9 |
| alternative text of a thumbnail dropped | 1 |
| the older form of the author refused | 20 |
| a part with the token | 31 |
| 422 to a post as `refused` | 1 |
| `organization` in a role row not read | 2 |
| `WAITING_UPLOAD` as ready | 1 |
| 404 to a list of comments: always empty; never empty | 0; 0 before finding 4. With the new case, whole package: 8; 6 |
| a weak role hides a strong one; 409 as `refused` | 0; 0 here, 6; 24 in the whole package |

## Commands, on the final state

| Command | Exit |
| --- | --- |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S12a` | 0 |
| `node autobuild/steps/tpo11-checks.mjs kpi` | 0, 30 of 30 |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `pnpm test packages/posts-wire-linkedin` | 0, 4,300 tests, 9 s |

No full `pnpm verify` was run (`TPO11-COMMON.md`, section 5). `closed TPO11S10`, tried once before I began: exit 0.

Read: the brief, `TPO11-COMMON.md`, the diff, `src` in large part, the shared cases and the pretended network, the research page from "Common to every request" to "Pages that differ". No page of LinkedIn's was opened: the step changed no fact.
