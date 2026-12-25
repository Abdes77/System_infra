# TPO10S08c: review

Two small problems and one untested limit, all repaired. No fault was found in `src`; no file of `src` was changed.

## Found and changed

1. **Medium: a line for TPO2 did not say what it replaces.** The line on `keptUntil` ("only `EXPIRED` lets a new one be made, after the list was read once more") named TPO9S04's `draft_gone` in answer to a look, but not TPO9S04's lines on `not_found` while `preparing` ("the draft is gone, begin anew") and while `sending` ("the draft is dropped"). `readState` at Instagram answers `EXPIRED` with `not_found`, `draft_gone`, also with `sentAt` set, and `prepare` now runs before every second step. A caller that follows the older line would make a second container without reading the list. One line added at the end of `docs/DECISIONS.md`.
   **For TPO2:** it belongs to line 5 of the step's report.
2. **Low: a limit no test held.** `MAY_LOSE` in `src/json.ts` with `{0,13}` instead of `{0,14}` passed every test. A number of 15 digits with a power (`123456789012345e-400`) would then be 0 and no longer null. Row added in `test/read.test.ts`.
3. **Low: a note that no longer holds.** `request.json`, `answer.json` and `answer-more.json` of `fb.look.feed` spoke of "its two expansions"; the list has three. Now "its expansions", as in the research page.

## Seen and left

- `ours: true` for a stranger is possible in one case, and the brief's table wants it so: the post of another customer's Page, written by our app, that names this Page, if Meta leaves out `from`. Its id would begin with another number, which the table leaves open for Pages of the new kind. `fb_feed_fields` and `fb_post_id_page` on the live list decide it.
- `ours: false` for our own post: only the case the builder's report names (a Page of the new kind, no `application`, a third number in `from.id`).
- `composed` at Instagram: a caption of 4 MiB of letters with 256 marks behind them makes the engine's pattern give up; `readAnswer` catches it and the page is `unclear`. 1 MiB works (0.09 s). A caption has at most 2,200 signs, and `composed` of `@erp/posts` has the same pattern, so nothing was changed.
- The pattern with 255 instead of 256 marks passes the tests; it gives the same answers, so there is nothing to test.
- The two deviations in the code (where a run of marks begins; `ig.remove` parsed twice) are right as described.

## Run

- `node autobuild/steps/tpo10-checks.mjs step TPO10S08c`: ok, before and after the changes.
- `pnpm test packages/posts-wire-meta`: 2,231 passed before, 2,232 after.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, before and after. The `Verify:` line stands in the builder's report.
- No full `pnpm verify`, as `TPO10-COMMON.md` section 5 says: no code file outside the package was changed.

## Places changed to test the tests (each restored; `git diff` shows no change in `src`)

| Place | Change | First test that failed |
| --- | --- | --- |
| `errors.ts` | `-2/2207020` without `onDelete` | `change.test.ts`, "-2/2207020: a change and a removal" |
| `errors.ts` | an unreadable 429 is `later` | `errors.test.ts`, "a 429 whose body cannot be read is unclear" |
| `errors.ts` | `readAnswer` parses twice | `errors.test.ts`, "accounts is parsed once" |
| `errors.ts` | `success: "false"` believed | `errors.test.ts`, "does not believe a success that says no" |
| `json.ts` | 41 digits | `read.test.ts`, "a whole number of 40 digits keeps them" |
| `json.ts` | 17 digits instead of 16 | `read.test.ts`, "keeps every digit of a whole number beyond the safe ones" |
| `json.ts` | no `-` before a number | `read.test.ts`, "is null for -3001.00000000000000001" |
| `json.ts` | a space only, no other white space | `read.test.ts`, "20,000 texts give what they gave before" |
| `json.ts` | 14 digits before a power | none; now `read.test.ts`, "123456789012345e-400" |
| `facebook/look.ts` | another app is null | `facebook/look.test.ts`, "gives a post by its code in the link" |
| `facebook/look.ts` | our app with another author is true; is false | `facebook/look.test.ts`, "our app, another author" (both) |
| `facebook/look.ts` | a missing `from` counts as another author | `recorded.test.ts`, `answer-more.json` |
| `facebook/look.ts` | the first number of the id not asked | `recorded.test.ts`, `answer-visitor.json` |
| `facebook/look.ts` | the second number counts too | `facebook/look.test.ts`, "the second number of an id is no author" |
| `instagram/look.ts` | pieces of 4,096 marks | `instagram/look.test.ts`, "a caption of 1 MiB of marks, in one run" |
| `instagram/look.ts` | no NFC | `instagram/look.test.ts`, "a letter composed here, in two parts there" |
| `instagram/look.ts` | the caption not in its plain form | `instagram/look.test.ts`, "the same with other white space" |
| `instagram/look.ts` | our text made plain for each entry | `instagram/look.test.ts`, "5,000 entries beside a text of 2,200 marks" |
| `account-of.ts` | the list without `from{id}` | `account-of.test.ts`, "of the feed: the list that asked for no author" |

## Read

- The brief, `TPO10-COMMON.md`, the whole diff; `src/{errors,json,read}.ts`, `src/{facebook,instagram}/look.ts`, `src/instagram/change.ts`, parts of `src/account-of.ts`, `src/facebook/reel.ts` and `src/instagram/post.ts`; `composed` of `packages/posts/src/text.ts`, `SendPlan`, `Prepared` and `LookPost` of `wire.ts`; every line "for TPO2" of `docs/DECISIONS.md`; `docs/design/part-58.md` lines 218 to 229.
- The recorded files of `fb.look.feed` against their section of `docs/research/posting-meta.md`: same shape, page and `confirmed`; the day of `request.json`, `answer.json` and `answer-visitor.json` is the section's, `answer-more.json` keeps 24 December.
- Meta's page on the Page feed, fetched anew: the three sentences quoted stand there word for word.
- No frozen contract file and no protected path was changed. Nothing was copied from elsewhere.
