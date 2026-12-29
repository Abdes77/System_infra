STATUS: DONE

# TADBS03b: Fixtures: creating, changing, places, phone

Written: 330 fixture files for the fifteen operations under `packages/ads-wire-microsoft/test/fixtures/`, and five lines in
`docs/DECISIONS.md`. No file of `src`, no `fixtures.ts`, no fixture of TADBS03a was changed.

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures createCampaign createAdGroup createAd uploadImage createKeywords addNegativeKeywords setStatus setBudget setEndDay setBid setTargets readTargets setIntent createPhone attachPhone`: `tadb fixtures ok`.
- `node autobuild/checks/tadb-checks.mjs changed`: `tadb changed ok`.
- `pnpm test packages/ads-wire-microsoft`: 4 files, 1110 tests passed.
- `Rule 14:` and `Unconfirmed:` stand below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `tadb-checks.mjs scope`, `wire`: ok.
- Full `pnpm verify`, one run, no earlier red run:

Verify: exit 0
Verify time: 1540 s

## How the values were made and checked

- The expected values were written by hand into a scratch script that only writes the files; lists of 99 rows and more are loops.
  Shapes come from the research document. The JSON templates and addresses of the operations were compared with the copies of
  Microsoft's pages already in `.tmp/ms/` (for `setStatus`: the `PUT` of campaigns, ad groups and ads and the `DELETE` of keywords; for the
  other four only the address). Names and messages of error codes come from the copy of the error page; long messages are shortened. No page
  was fetched and no platform called.
- A throwaway implementation of the fifteen operations and a short `accountOf` were written from the briefs, outside the repository, and run
  through `runFixtures`: all 330 passed. Ten deliberate faults in it (dates kept by the campaign, a radius rounded down, the day
  2050-01-02, the wide intent read as `PeopleIn`, `{}` taken as done, a refused row with outcome `not_applied`, excluded places alone, a
  budget without `BudgetType`, an active campaign, miles) each made at least one fixture fail. It has the same author as the fixtures, so it finds slips,
  not a wrong reading.

## For the next steps

- Refusal codes and `field` values the briefs left open are fixed by the fixtures and listed in `docs/DECISIONS.md` (`bad_amount`,
  `too_few`, `too_many`, `placeholder`, `bad_url`, `bad_place`, `bad_phone`, `too_large`, `missing_field`).
- TADBS04: `toVendor` should refuse with `bad_amount`, so that one code stands for a wrong amount. No fixture covers a negative or broken amount.
- TADBS06: the brief can be read so that `{` in the `name` of a campaign or ad group is refused as well. No fixture says either.
- TADBS07: 1,000 ad groups under the body limit have no fixture (its brief asks for a test); 1,001 have one.
- TADBS08: no fixture shows a number whose national form starts with 0 (London), because the rules allow only 555-0100 to 555-0199. Also without a
  fixture: a place without `DisplayName`, a radius in an unknown unit, a row of a `Type` that is neither wanted nor excluded, an intent row that is not `Active`.

Rule 14: no search was needed: fixtures in this package's own format. Used: the loader of TADBS03a; `libphonenumber-js` (installed) only in the
throwaway check. No package was added and no file copied.

Deviations:

- Two files are large, because the format holds bytes only as base64: `uploadImage/build-76800-bytes.json` (206 kB) and `throws-76801-bytes.json` (103 kB).
  Their bytes are all 0xFF, no real picture.

Skipped: none.

Unconfirmed:

- `addNegativeKeywords/answer-errors-null.json`: No page says that null can stand in place of the list; msads 13.0.31 allows it. The ids decide.
- `addNegativeKeywords/answer-errors-with-a-gap.json`: Read by Index, not by place. The page does not say what the outer Code is when only words were refused; null and 0 both mean "no error here".
- `addNegativeKeywords/answer-outer-code-0.json`: The page does not say what the outer Code is when only words were refused; null and 0 both mean "no error here".
- `addNegativeKeywords/answer-outer-code-1100.json`: The code of the campaign is the error of every word. What the list of ids holds then is on no page.
- `addNegativeKeywords/answer-outer-code-and-own-error.json`: The code of the campaign is the error of every word. What the list of ids holds then is on no page. A word with an error of its own keeps it.
- `addNegativeKeywords/answer-outer-code-null.json`: The page does not say what the outer Code is when only words were refused; null and 0 both mean "no error here". The word is excluded already.
- `addNegativeKeywords/error-front-server.json`: No page shows the body of an answer that never reached the service. The words may be excluded all the same.
- `addNegativeKeywords/error-internal.json`: The words may be excluded all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `addNegativeKeywords/error-unknown-campaign.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `attachPhone/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `attachPhone/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `attachPhone/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `attachPhone/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `attachPhone/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createAd/error-front-server.json`: No page shows the body of an answer that never reached the service. The ad may exist all the same, and a repeat would make a second one.
- `createAd/error-internal.json`: The ad may exist all the same, and a repeat would make a second one. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createAd/error-unknown-ad-group.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createAdGroup/build-one-day.json`: Whether Microsoft takes an end on the day of the start: the text of code 1204 asks for a later one.
- `createAdGroup/error-front-server.json`: No page shows the body of an answer that never reached the service. The ad group may exist all the same.
- `createAdGroup/error-internal.json`: The ad group may exist all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createAdGroup/error-unknown-campaign.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createCampaign/answer-errors-missing.json`: No page says that the list can be missing; msads 13.0.31 allows it. The id decides, unlike after a change.
- `createCampaign/answer-errors-null.json`: No page says that null can stand in place of the list; msads 13.0.31 allows it. The id decides.
- `createCampaign/error-front-server.json`: No page shows the body of an answer that never reached the service. The campaign may exist all the same.
- `createCampaign/error-internal.json`: The campaign may exist all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createCampaign/error-political.json`: The campaign page gives the name, no page the number or the message.
- `createKeywords/answer-errors-in-another-order.json`: Whether the list can hold null or another order: most pages say that it holds only the errors.
- `createKeywords/answer-errors-null.json`: No page says that null can stand in place of the list; msads 13.0.31 allows it. The ids decide.
- `createKeywords/error-front-server.json`: No page shows the body of an answer that never reached the service. The keywords may exist all the same.
- `createKeywords/error-internal.json`: The keywords may exist all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createKeywords/error-unknown-ad-group.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createPhone/build.json`: The form of the number: the page shows ten digits for the US and names no rule. Our reading: the digits of the national way of writing.
- `createPhone/error-front-server.json`: No page shows the body of an answer that never reached the service. The number may be there all the same, and a repeat would make a second one.
- `createPhone/error-internal.json`: The number may be there all the same, and a repeat would make a second one. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `createPhone/error-number-refused-inside.json`: Whether the outer entry or the one inside names the error of a call extension.
- `readTargets/answer-location.json`: Our reading: wanted and excluded places come together, and Type of the row tells them apart. The page does not say it in so many words.
- `readTargets/answer-no-intent.json`: What the answer holds for a campaign without such a row: probably an empty list. No row means the wide intent.
- `readTargets/answer-no-location.json`: What the answer holds for a campaign without such a row: probably an empty list. No place means the whole world.
- `readTargets/answer-no-radius.json`: What the answer holds for a campaign without such a row: probably an empty list.
- `readTargets/error-front-server.json`: No page shows the body of an answer that never reached the service. Nothing is known about the places.
- `readTargets/error-internal.json`: Nothing is known about the places. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `readTargets/error-list-missing.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none".
- `readTargets/error-list-null.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none".
- `readTargets/error-no-such-row.json`: Whether 4526 can come for a campaign without such a row. It stays an error; it means "open to the world" as well.
- `readTargets/error-null-entry.json`: No page says what null in place of a list, or in it, means. Our reading: only [] is "none".
- `readTargets/error-unknown-campaign.json`: The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setBid/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setBid/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setBid/build-target-cost-to-max-conversions.json`: What becomes of an older TargetCpa that is left out: it probably stays and holds the bids down. The wire does not know the old strategy.
- `setBid/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `setBid/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `setBid/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setBudget/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setBudget/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setBudget/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `setBudget/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `setBudget/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setEndDay/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setEndDay/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setEndDay/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `setEndDay/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `setEndDay/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setEndDay/error-unknown-campaign.json`: The whole request was refused: nothing changed. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setIntent/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setIntent/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setIntent/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `setIntent/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `setIntent/error-inner-error.json`: The page puts the error of a row into the outer entry; here only the inner one names it.
- `setIntent/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setStatus/answer-list-of-null.json`: A list of nothing but null counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/answer-null.json`: null in place of the list counts as "no error". No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/answer-removed-null.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/answer-removed.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/answer.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/error-empty-body.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/error-empty-object.json`: {} without the list is not "done": the caller reads the object back. No page shows the answer of a change that went well (Open: answer of a change).
- `setStatus/error-front-server.json`: No page shows the body of an answer that never reached the service. The change may have been made all the same.
- `setStatus/error-internal.json`: The change may have been made all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setStatus/error-removed-empty-object.json`: No page shows the answer of a change that went well (Open: answer of a change).
- `setTargets/answer-errors-null.json`: No page says that null can stand in place of the list; msads 13.0.31 allows it. The ids decide.
- `setTargets/error-front-server.json`: No page shows the body of an answer that never reached the service. Some or all rows may be in force.
- `setTargets/error-inner-error.json`: The page puts the error of a row into the outer entry; here only the inner one names it. The other row is in force, so never a success with fewer places: outcome unknown (contract, design 14.1).
- `setTargets/error-internal.json`: Some or all rows may be in force. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `setTargets/error-there-already.json`: Which code says that a place is there already: 4517, 4521, 1043 and 807 are all possible.
- `setTargets/error-unknown-campaign.json`: The whole request was refused: nothing changed. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `uploadImage/build-76800-bytes.json`: Two pages disagree on the largest size: 102,400 characters of base64, which are 76,800 bytes, or 5 MB (Open: image size). It fits the gate's normal limit, so the request asks for no larger one.
- `uploadImage/error-format.json`: A refusal is a fault here. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `uploadImage/error-front-server.json`: No page shows the body of an answer that never reached the service. The picture may be there all the same.
- `uploadImage/error-internal.json`: The picture may be there all the same. The body is on the pages. Which HTTP status comes with which code is not (Open: status of refusals).
- `uploadImage/throws-76801-bytes.json`: Two pages disagree on the largest size: 102,400 characters of base64, which are 76,800 bytes, or 5 MB (Open: image size).
