# TPO11S02b: review

Two holes in the run over recorded answers and one gap in its tests; all repaired. No frozen contract file and no protected path was changed.

Verify: open, the session runs it on the final commit

## Found and changed

1. **Medium. A reader that believes every 2xx passed the whole run,** for each request outside `STATUS_ONLY`: a post answered by 202 counted as made. `TPO11-COMMON.md` section 1 names an unexpected 2xx as `unclear`, and section 3 says that the run tries the broken answers of section 1; the builder's report named the gap and left it to later steps. `run.ts` now also tries every good answer with 202 in place of its status. The brief lists 500, 503, 302 and 408 only, so this is stricter than its words. No brief and no page in the research file lets a reader believe a 202 (`comments.answer` takes 200 and 201). Tests: a body, an id in a header, a part.
2. **Medium. A reader that takes the id out of a cut body passed.** The run cut in the middle only, where the state behind the id is mostly gone. A reader that closes the missing bracket itself passed every case. "Half a body" now also tries the body without its last sign. Test added.
3. **Low.** With the second cut in place no test noticed when the cut in the middle was taken away. Test added.

The test `a delete or an upload that believes every 2xx` now expects the 202 case as well, because the run has one case more. No expectation was loosened. One line added at the end of `docs/DECISIONS.md`.

## Wrong readers of my own

Sixteen, in a temporary test file (removed), beside three right ones that pass. Before the repair 13 failed. "Any 2xx" for a look, "any 2xx" for a new post, and "repairs a cut body" passed. After it all 16 fail:

- id by a regular expression out of the text; any 2xx (look, new post, delete); a cut body repaired
- 401, 404 and 429 believed by the status alone; the id read before the status; 503 as `later`; 302 as good
- a missing id as `refused`, as an empty text, null as the text "null"
- a reader that throws at no JSON; the first member taken for the id

## Faults planted in `run.ts`

One after the other, 21 in all; the file was restored and compared byte for byte.

| Changed | First test that failed |
| --- | --- |
| cut near the end; only the first of several changes | `a body that lacks its last sign alone …` |
| cut in the middle | none at first; now `a body cut in the middle …` |
| 202; 503; null at a path of `needs` | `each thing the run looks for is a case of its own` |
| only `answer.json` for all changes | `a second good answer believed with status 500, or by half of it` |
| class not compared | `none in the place of an id believed …` |
| `ok` not looked at | `a missing id read as a good answer` |
| 422 left out; `STATUS_ONLY` with its own status; good headers beside a broken body; the token of `video.part`; `{}` refused for `video.finish` | `passes when all is right` |
| empty body of a 4xx left out | `an empty body, taken for more than unclear` |
| empty `needs` accepted | `an empty "needs" …` |
| good answer of a lost status; error of a lost status with a class | `a good answer recorded with 102 …`; `an error of status 102 recorded as more than unclear` |
| unknown member at the end only | `a reader that takes the first member for the id` |
| `secrets` not compared | `no secret named` |
| a path of `needs` that the answer does not hold | none, and none is possible: the unchanged good answer is then read as good, and the case fails all the same |

## Checked without a finding

- `KEYS`, `STATUS_ONLY`, `open.json` and `Recorded` against the brief. The least numbers hold: 34 for `STATUS_ONLY`, 37 with one path in `needs`, 10 for a notice.
- `recorded.test.ts`: a case is a test of its own, `open.json` is exact, no folder without a key.
- The statuses and "Must be there" lines of `docs/research/posting-linkedin.md` and the table of TPO11S03: no reader they ask for is refused by the run.
- No recorded file exists yet, so none was compared with a page, and no page of LinkedIn was opened: the step adds no fact. No operation of `PostWire` is added, so there are no callers to follow.
- No second copy inside the package. `readExact` repeats a few lines of `src/json.ts` on purpose: the judge must not take its reading from what it judges. No outside code was copied; `THIRD_PARTY.md` needs no row.

## For later steps

- The run does not try whole JSON that is no object (`null`, a list) beside a good status, nor a broken body beside a good header such as `x-restli-id`. `broken.test.ts` (TPO11S10) can hold both.

## Commands, after the last change

- `node autobuild/steps/tpo11-checks.mjs step TPO11S02b`: exit 0
- `node tools/verify.mjs --only typecheck`: exit 0; `--only lint`: exit 0; `--only check`: exit 0
- `pnpm test packages/posts-wire-linkedin`: exit 0, 6 files, 521 tests
- `node autobuild/steps/tpo11-checks.mjs kpi`: `0 of 30`; it says `failed`, as it does until all keys are built
- No full `pnpm verify` (`TPO11-COMMON.md` section 5).

Read: the brief, `TPO11-COMMON.md`, `TPO11S03.md`, the lines of the later briefs that name statuses, the step's files, `src/{request,read,json,constants}.ts`, `packages/posts/src/wire.ts`, "Errors" and the answers of "Requests" in the research page, and of track TPO10 (c0ec6800d) `run.ts` and the review of TPO10S02.
