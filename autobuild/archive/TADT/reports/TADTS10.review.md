# TADTS10 review · Daily figures

One way in which spending went missing without an error, and two small ones beside it. All three are repaired.

## Found and changed

1. **Must (correctness): a list that shrinks between two pages.** TikTok sorts nothing and gives pages by number. When rows go away after
   page 1 was read, others move up to page 1 and are never read. Tried on the step's code: 1,003 rows, one of page 1 gone, page 2 read as
   good, and the spending of row 1,001 was missing. With four rows gone, page 2 lay past the end and read as a good, empty last page.
   No id came twice, so the sign that `WIRE_NOTES` gives the caller did not show either.
   Now the cursor is `page:<page>:<rows>`, with the `total_number` of the page before, and a page that counts fewer rows is `unknown`
   (`answer_incomplete`, `list`). More rows than before are accepted: those that move down come twice, which the caller sees, and
   refusing them would stop the reading of a large account on every morning on which its ads start.
2. **Minor: a stated `page_size` above the 1,000 asked for** made the check for missing rows on a last page pass with rows missing. It is
   `unknown` now.
3. **Minor: a `spend` such as `-0.0001`** was rounded up to 0, against the step's own decision that a negative one is unreadable. It is
   an error now.
4. **Note added, no code.** Doc 1751443967255553 says that metrics "that have no consumption" are written as `-`. If TikTok does that with
   `spend` in a row without spending, every answer with such a row is refused. The brief asks for exactly this, and it is the safe side;
   doc 1738864850353154 speaks of `0` there. It stands in `WIRE_NOTES` and in the TADT-5 line of `docs/HUMAN_TODO.md` as not confirmed.

Files: `src/figures.ts`, `src/notes.ts` (readFigures); `test/figures.test.ts` (three tests added, one more unreadable spending, the
cursors of the walk pinned, the refused cursors in the new form); new fixture `error-list-shrank.json`; the new cursor in
`answer-two-pages-1`, `answer-two-pages-2`, `build-ad-groups` and `error-other-page`; two lines `TADTS10 review:` in `docs/DECISIONS.md`;
one sentence in `docs/HUMAN_TODO.md`. No frozen contract file changed.

## Checked

- TikTok's pages, compared with the fixtures and the code: 1740302848100353, 1751443975608321, 1751443967255553, 1751443956638721,
  1738864850353154, 1738864894606337, 1785880454546433 and the reporting rows of 1854103649826817. The names and meanings of the six metrics
  are right: `spend` is the total with credit, `billed_cost` leaves credit out, `onsite_form` and `form` are the TikTok and the website
  forms, `total_complete_payment_rate` is "Purchase value (website)". Right as well: the four data levels, `ad_id_v2`, the three status
  filters and their default `STATUS_NOT_DELETE`, `filter_value` as text, 30 days with both ends included, 1,000 rows, the header.
- The account level has no filter; the page does not say in so many words that removed objects are in its sum. The note says so.
- Rounding, `-` in each metric, a missing `spend`, days outside the range, foreign and malformed ids, rows that come twice, the header on
  every level, the change to `src/paging.ts` (it only gives back one more value).
- Nothing was copied, no secret, no scope of another step.

## Left as it is

- What the wire cannot see and the builder's report names for the chain session holds: Promote and Branded Mission below the account level,
  GMV Max on no level, accounts of 20,000 ads and more.
- Rows that change places while their number stays the same cannot be seen from one page. The caller must read again when an id and
  day comes on two pages, as `WIRE_NOTES` says.

## Commands

- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: exit 0.
- `pnpm test packages/ads-wire-tiktok`: 34 files, 1,584 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The plan's checks for this step: exit 0, except the one that reads the builder's report and full verify, which I did not run.
- The full `pnpm verify` was not run after these changes, as the brief says ("For the reviewer"); TADTS15 runs it. The `Verify:` line in
  the builder's report is about the code before this review.
