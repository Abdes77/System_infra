# TPO10S01b: review

Four problems found and corrected in `docs/research/posting-meta.md`; one line added at the end of `docs/DECISIONS.md`. No code, so no test. No class and no code of ours in the table was changed.

## Found and changed

1. **Medium. 100/33 was given words its page does not say.** The row quoted "does not exist, cannot be loaded due to missing permissions, or does not support this operation" as the full text of 100/33. The page (access verification) shows it with code 100 and names no subcode; the only page with 100/33 (ads error reference) has "Unsupported post request." and a missing right. Row, "Pages that differ" and "Pages read" now say which page has what, that joining the two is our reading, and that the text without the subcode is row `100` (`refused`, `invalid`).
2. **Medium, a post could be doubled.** The page said `not_found` "drops the draft and begins anew" without a limit. That holds while preparing and at the first sending only. As the answer to a look or to a second publishing it proves nothing about the first one (`docs/DECISIONS.md`, TPO9S04: "no move"). This now stands above the table, also for an error `refused` that answers a look.
3. **Low. Codes "without a row".** The list said that all of them are `unclear`, but 17/2446079, 100/2207035 to 2207037, 100/9050 to 9064 and 10/9053 fall under rows that say "any" (`later`, `refused`). Corrected. 105 was missing, 372 and 373 stand on no page, 152 and 194 belong to user accounts and not to the page node.
4. **Low. Left out:** the v27 changelog names an error without its code for `is_ai_generated` at a post that cannot be changed so; the handling page reads the type `OAuthException` as a dead sign-in, while Meta's samples carry that type with 36000, 32, -1, 100 and 803 (only the code decides). Both added. Pages added to the rows 104, 459, 613, 1705.

## Checked

- **Pages fetched again by me on 2026-12-24:** error handling, rate limiting, Pages error codes, Instagram error codes, `page/photos`, the Reels guide, `page/video_reels`, `page-post`, `page/feed`, comment. F8 again gave only its title. The other pages (ads error reference, troubleshooting, access verification, orders, page, `subscribed_apps`, user accounts and permissions, insights, the lists of comments, `page/videos`, v27 changelog and announcement, Instagram media and publishing) were read in the builder's copies of the same day.
- **Rows compared:** all 68 of "Error codes" against the pages they name; the 34 of "Pages that differ". A script looked up every quotation of both sections in the fetched pages; the only pieces not found are our own words.
- **`later` (4, 17, 32, 613, 80001, 80002, 9/2207042, 9007/2207027):** the pages say that requests over the limit fail, that the maximum was reached, that the media is not ready. Holds.
- **`not_found` (803, 100/33, -2/2207020):** holds for the request that was answered, with point 2 as its limit; on a `DELETE` 803 and 100/33 are `refused`.
- **The differences from `TPO10S03.md`** in the builder's report (803 on a `DELETE`, `upload`, 104, 483, the codes of figures) follow from the pages.
- **Live check:** 58 questions (43 live tool, 15 by hand). Each of the 13 sections with `Confirmed: no`, each Meta point of design 3.4 and each point the brief lists has its question.
- **`For TPO9:`** compared with both rule files: right.

## For later steps

- TPO10S03: cases for 100 with this text and no subcode, with and without a `DELETE`.
- TPO10S08 and TPO2: an error `refused` or `not_found` in answer to a look is not `draft_gone` and not the state `refused`.

## Commands, after the last change

- `node autobuild/steps/tpo10-checks.mjs judged`: `tpo10 judged : ok`.
- `node tools/verify.mjs --only check`: `verify: ok in 73.0 s`.
- No full `pnpm verify`: no code changed, as the brief says.

No frozen contract file was changed and no file was copied.
