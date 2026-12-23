STATUS: DONE

# TADLS07b · Bids, create campaign and create ad group

Verify: exit 0 in 1570 s (1423 test files, 51205 tests)

That is the third full run; the first two ended with exit 1 (see "The two red full runs").

Fable owed: TADLS07b: second look at createCampaign, createAdGroup and the bids (money: budget, end, bid)

Rule 14: no new search; platform glue only, on the helpers of TADLS04 and TADLS07 and the test generator `test/random.ts` (`mulberry32`). Nothing copied, no
package added.

Fixtures changed: none. All ten fixtures of the two operations are as TADLS03b left them, and the code passes them.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures createCampaign createAdGroup`: `tadl fixtures ok`; `notes createCampaign createAdGroup`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts create.test.ts create-generated.test.ts`: `KAD14 9 of 28`, `721 tests passed`, `tadl tests ok`
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; this report has `Fable owed:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node autobuild/steps/tadl-checks.mjs save TADLS07b`: the `Verify:` line above, `tadl save ok`

What proves the behaviour:

- `test/create.test.ts`: every row of the table of bids for all four goals, 15 wrong bids, six schedules (among them the last millisecond of the last day), and
  every refused input of the brief as a row.
- `test/create-generated.test.ts`: 2,000 plans, each built as a campaign and as an ad group (4,000 builds). A wrong plan is a right one with one or two of 20 named
  mistakes, so the test knows which of the two builds must throw and fails on a wrong throw too. All 20 occur; more than a third of the plans are right.
- Seven deliberate faults in the code, one at a time (`DRAFT` as `PAUSED`, the end a day early, an end equal to the start, the start without the clock,
  a dropped click limit, a wrong cost type, a missing political statement), each made at least one test fail. All were taken back.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) create-and-manage-campaigns, create-and-manage-campaign-groups, ad-budget-pricing-type-combinations,
campaign-objectives. For `DATE_TOO_EARLY` I read the copy of the error-responses page an earlier step had saved the same day.

## The two red full runs

Both failed on one test outside this track and nothing else: `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 1". It says that tenant B's rows changed, in
the first run in `tenant.record_index_v2`, in the second in `tenant.file_objects`. It passed in the full runs of TADLS02 to TADLS07, three times alone, and in the third
run, with no change to any code in between.

Cause: the test reads each table without `order by` and compares the joined text, so the same rows in another order count as a change. On the test database an
index scan and a sequential scan of `tenant.file_objects` give another order for 30 of 40 tenants. I did not catch the switch of plans inside a failing run, so that
last link is a conclusion. The file is outside this track and was not touched; entry `TADL-F1` in `autobuild/FINDINGS.md` has the repair (order the rows). Until
it is made, the next steps' full runs can fail on it as well.

## For the reviewer and later steps

- TADLS09: `bidFields(ctx, bid, 'leads' | 'other')` in `src/bids.ts`, and `moneyAboveZero(ctx, minor)` in `src/amounts.ts` for `setBudget`.
- **A start of today may be refused by LinkedIn.** The brief sends `ctx.now`; the request arrives a moment later and `DATE_TOO_EARLY` says "must be no earlier than".
  TADLS03b and its review said so too. A refusal is a 400 that creates nothing; both notes say it. The live check must try a start of today.
- Unconfirmed: `CAP_COST_AND_MAXIMIZE_LEADS` with `LEAD_GENERATION`, and status and id header of `createCampaign`. Both notes have `confirmed: false`.
- `createCampaign` does not look at the bid, the targeting or the categories, which stand on the ad group; `negativeKeywords` and `requestId` have no field at LinkedIn. The note
  says that the last two are not sent.

Deviations:

- `src/amounts.ts` (TADLS04) got one function, `moneyAboveZero`: the daily budget here, the bids and `setBudget` need the same rule.
- `createCampaign` also throws when `endDay` is over at the start and when `status` is not `paused`; both creates throw when `ctx.now` has no `Z`. Two lines in
  `docs/DECISIONS.md`.

Skipped: none. Nothing was sent to LinkedIn's API.
