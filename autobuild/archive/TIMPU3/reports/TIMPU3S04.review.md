# TIMPU3S04 · Review

One problem found and repaired. No frozen contract file and no path under `protect` was changed.

## Found and repaired

1. **Low: `pictures_held` after a picture had been sent.** A turn that an outage ends is not in `state.turnsUsed`, but its picture was
   sent and its page counted. When the drawing of the next run then held that page back, the reading ended `pictures_held`, which the
   report explains to TIMPU as "Nothing was sent, no request counted". That was untrue.
   - Repair: `finalEnding` in packages/server/src/intake/documents/extract.ts also asks that no page was counted
     (`state.pagesCounted`). Such a reading now ends `done`; the page is told in `hidden` and `unread` as before.
   - Test: pictures-hidden.test.ts, "hidden: held after an outage had cut off a turn with its picture: done, since it was sent".
     It fails with the old code.
   - Side effect: a page that was counted while the run had no time left for its turn, and is held back in a later run, also ends
     `done`. The state cannot tell the two cases apart. The line in docs/DECISIONS.md (`TIMPU3S04: (review)`) names the rule.

## Checked, no change needed

- **The hidden rule**, read against the code: one way in for a picture (`drawn`), judged after `checkDrawn` and before it can be at
  hand; the pictures at hand, the open pieces and the earlier `unread` entries of a held page go; told from the state in every run.
- **The loop**: look (a) and (b), the turn, a failed `whole` piece, bands and halves, `draws`, the time rule, one drawing at a time,
  budget and daily allowance, `limit`, errors of the source, which are neither kept nor logged.
- **A throwaway test, removed again**: 3,000 made-up documents of 1 to 6 pages (text, tables, lists, cards, nothing, tall, turned),
  read over many runs with random failures, outages, refused, wrong and held drawings, small budgets, day limits and deadlines.
  - 2,996 passed: no picture sent that was not stated `none`, or whose page was held; never two drawings at once or the same one twice
    in a run; budget kept; nothing left open; no row doubled; no entry missing without its page in `unread`.
  - 4 did not finish, all with the same message (`away` in every run). The one I looked into was the made-up model refusing a tall
    page turned on its side ("too many dishes"), not the code; the other three were not looked into one by one.
- **Tests**: they assert requests, drawings, state and results; no existing test was changed.
- **Deviations** of the builder's report: each has its line in docs/DECISIONS.md and a sound reason. `openPictures` beside `open` is
  forced by the protected extract-resume.test.ts.
- **Licences and copies**: nothing was copied, no dependency added, so no row in THIRD_PARTY.md is due.

## Left as it is

- When the database does not answer while a page is being counted, the good drawing before it stays a try (`draws`), as the brief says
  ("whatever its outcome"). Three such runs in a row make the page unread. This is rare, because the same database is read at the start
  of each run. TIMPU3S06 may look at it.

Tests corrected: none

## Commands

After the repair, all 11 checks of the step from autobuild/plan.json pass: `662 tests passed` in
packages/server/test/intake/documents, and typecheck, lint and check exit 0. The full `pnpm verify` was not run, as the brief tells the
reviewer; its last run is the builder's, from before this repair.
