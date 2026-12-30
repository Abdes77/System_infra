STATUS: DONE

# TPO10S08c: The look: whose post, and in how much time

Verify: exit 0

(`pnpm verify`, run once, whole, on the finished work: `verify: ok in 2876.2 s`, `TPO10-EXIT 0`. No file but this report was changed afterwards.)

## Done when

All tests below are in `packages/posts-wire-meta/test`. `node autobuild/steps/tpo10-checks.mjs step TPO10S08c` printed `tpo10 step TPO10S08c: ok`; `pnpm test packages/posts-wire-meta` printed `Tests 2231 passed (2231)`.

| Item | Proof |
| --- | --- |
| `-2/2207020` with a `DELETE` at both wires, without one, with `is_transient` | `change.test.ts`, two new rows (a change and a removal at both wires); `errors.test.ts`, the row of the table and the new line under `is_transient` |
| Every row of the table of `ours`; `from` and `application` missing, `{}`, as number and text, unreadable; `appId` null; a tagged post | `facebook/look.test.ts`, "whose post: ..." (19 tests); each row runs through every form of both members |
| Recorded `answer-visitor.json` beside `answer.json` with `from` | `test/recorded/fb.look.feed/`: a visitor's copy is false, a post `4002_9005` of the Page 4002 that tags ours is null |
| The guard knows the new list, the old one is null | `account-of.test.ts`, "of the feed: the list that asked for no author is none of ours any more" |
| Two looks at Instagram, each under 1 s | `instagram/look.test.ts`, "a run of marks holds nothing up": 1 MiB of alternating marks 0.08 s; 5,000 entries beside 2,200 marks 0.02 s; besides, 1 MiB in runs of 254 marks 0.1 s |
| A caption without its `@`, a letter in two parts | `instagram/look.test.ts`, both directions |
| `readJson` against the function as it was | `read.test.ts`, "20,000 texts give what they gave before" (seed 20261225); it also asserts that over 2,000 numbers in them needed a repair |
| An id of 1 MiB of digits, a wait of 500 digits, 40 and 41 digits | `errors.test.ts`, "an id of 1 MiB of digits is unclear at once", "a number of 500 digits is a day at once"; `read.test.ts`, "a whole number of 40 digits keeps them" |
| 100,000 whole nestings | `errors.test.ts`: every recorded reader, alone, beside `success: true`, and in place of each member of its good answer; `errorOf` of both wires at 200, 400, 429, 500 |
| A body is parsed once, with and without an error | `errors.test.ts`, "... is parsed once", each recorded key but `ig.remove`, the short way and the long one |
| Old tests change only so | the row of `-2/2207020`, the list of fields in `facebook/look.test.ts` and `request.json`; reasons in `docs/DECISIONS.md`. None removed |
| The gate's commands exit 0 | step check `ok`; `verify.mjs --only typecheck`, `lint` and `check` each `verify: ok` |

1 MiB of small values: 19 ms the short way, about 280 ms the long way (measured here).

To test the tests, 18 changes were made to `src` one after the other, and each made at least one test fail: the length and the start in the pattern of numbers, the power, the 40 digits (39, 41, no limit), the row's `onDelete`, the second parse, four of `isOurs`, four of the caption, the list of fields. All were restored.

## For TPO2

Each is a line in `docs/DECISIONS.md`, which also names the older line it replaces or completes.

1. Facebook: the machine takes only a candidate with `ours: true` (other than TPO9S04). One true wins over any null; two true are none. A fitting one with null is a suggestion to the person, neither changed nor deleted until taken. `SendPlan.appId` is never null for Meta, and the look goes out with the Page's token.
2. Instagram after `isPublic`: a single fitting candidate is taken only at the last look (other than TPO9S04, more than TPO10S08); none or two then: `published` without an id.
3. *Send it again* always looks once more first. While that look cannot be read, nothing goes out and the choice is not offered. "We could not look" is a message of its own.
4. A post without text and link: null is the same as `''`, and only `ours: true` is found, so at Instagram never one from the list. A candidate whose `at` is null never fits.
5. Where an earlier sending has no known end, `keptUntil` drops no container (other than its comment in `wire.ts`): only `EXPIRED`, and then the list read once more without a fit, lets a new one be made. This is the one exception from "never anew" of TPO10S08, and narrows `draft_gone` is `not_sent` of TPO9S04 and the new beginnings of TPO10S07 and S07b. Pictures at Facebook are uploaded anew past `keptUntil`, after the look of line 3.
6. Before every second step `prepare` runs until it is null (other than TPO9S04, `not_public`): a Reel that came to `unsure` from `preparing` has no `ready`, and `publish` is then a `TypeError`.

Deviations:

- The pattern that looks for 256 marks in a row asks only where a run begins, other than in `composed` of `@erp/posts`; the answer is the same. With the pattern as it is there, a caption of 1 MiB in runs of 255 marks took 1.7 s.
- A removal at Instagram is still parsed twice: `errorOfInstagram` in `src/instagram/change.ts` reads `deleted_id` for itself. It has no reader, that file is not this step's, and its answer is a few bytes. The test on parsing once leaves out `ig.remove` for that reason.
- An `application` that is there without a readable id counts as missing, as before; the brief's table does not name the case.
- `docs/research/posting-meta.md`: the three pages of `fb.look.feed` were opened again on 25 December 2026, so its day is that one; under "Not confirmed" the shape of `from` was added. The page's sentence on whose posts stand in the feed was put in too.

Finding for TPO9 (`packages/posts/src/text.ts`, not changed here): `MANY_MARKS` in `composed` begins anew at each mark, so a text of 1 MiB in runs of 255 marks takes nearly 2 s there; `(?:^|\P{M})` before it gives the same answer in linear time.

Seen and left: by the table, a post of ours on a Page of the new kind would come out as `ours: false` if Meta named no `application` and a `from.id` that is neither the Page's id nor the first number of the post's id. No page shows such a post; `fb_feed_fields` and `fb_post_id_page` on the live list ask for it.

Skipped: none. The live questions stay on the list of `docs/research/posting-meta.md`; no key was added or renamed.

Rule 14: nothing generic in this step.
