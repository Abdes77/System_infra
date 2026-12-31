# Review of TADL2S06a: the pure rules (money)

By an agent that did not see the work. Two problems found and repaired; nothing serious was wrong.

## Found and changed

1. **Medium (money). `underRefusal` let a daily budget of 0 through when both sides said 0.** Only null was refused. Our creates never write a 0, and a structure read could bring one that a person set into our row; the guard would then see a start without cost. Q41.1508, 4 names a 0 as "without limit", to be refused. Now `changed_outside`, for all three kinds of start. No page was found that says LinkedIn returns a 0, so this is a precaution. Cases `more-TADL2S06a-26` to `-29`.
2. **Low. `runRefusal` took a day that is not in the calendar.** `Date.parse` reads 2027-02-30 as 2 March, so the answer was null, against the step's own line in `docs/DECISIONS.md` ("a day that cannot be read is refused"). Nothing could have been sent: the wire's `setRun` throws. Now `end_day_over`. Case `more-TADL2S06a-30`, and five unreadable days in the sweep of `rules.test.ts`.

One line in `docs/DECISIONS.md` says both. The file of new cases now holds 26 for S06a and 4 for S11 (the builder's report says 21 and 4).

Changed after the full run: `packages/server/src/advertising/platforms/linkedin/start.ts`, `packages/server/src/advertising/platforms/linkedin/end-days.ts`, `packages/server/test/advertising/platforms/linkedin/rules.test.ts`, `packages/server/test/advertising/platforms/linkedin/cases/more-TADL2S06a.json`, `docs/DECISIONS.md`

## Checked, no change needed

- Start table and bids: I wrote my own tables from Q41.1588, Q41.1589 and Q41.1592 with the settled reading, in a script outside the repository. 260 comparisons, none different.
- Raising list, errors verdict and `live.json` against the brief, the spec and the wire; the tests compare with the real `wire`, `linkedinAds` and `WIRE_NOTES`.
- Tests: bids go through the real `createAdGroup` and `setBid`; none asserts nothing, none mocks what it claims to prove.
- No frozen contract file changed, nothing copied, no dependency, no secret, no clock, no vendor URN.

## An input that starts something a person paused

None that the brief does not settle. Three for the reviewers of S11 and S18, by reading only:
- `COMPLETED` with `pausedBy` set: the later end is sent without a status, as cases `end-days-79` and `-80` want. No page says whether LinkedIn starts it by the end alone, and the live check does not ask it (Q41.1599).
- `ACTIVE`, paused by our row, its end still ahead: the end may be moved. LinkedIn runs it already.
- `startOf` sees LinkedIn's word only, as Q41.1589 wants. A LinkedIn campaign that says `DRAFT` while its row has `paused_by` would be started with its group. S11 should make sure that a pause of a draft cannot leave that pair, or refuse it.

Also for S10, and already in the builder's report: an old `start_day` entry can lie before today, so the end has to be compared with today too.

## Commands, after the last change to code and tests

- `pnpm test packages/server/test/advertising/platforms/linkedin`: 4 files, 569 tests passed. The run before it was red by my own new cases (two requirements in `from`, where one is allowed); I corrected the cases.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `tadl2-checks.mjs` `free`, `cases TADL2S06a`, `scope`: ok. `report` and `verified` were not run.
- Types of the test folder, with a config below `.tmp/`, removed again: exit 0.
- No full `pnpm verify`, as contract section 1 says.
