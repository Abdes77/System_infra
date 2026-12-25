STATUS: DONE

# TADRS01d: cases first (capacity, and the facts about money)

232 new cases: `limit.json` 64, `places.json` 37 (165 calls and changes of a route), `live-file.json` 52, `claim.json` 78 (57 of them changes), and one in `errors.json`. **No case has been played by product code**: the rules do not exist yet (TADRS02a, 09, 10, 11a, 11b). What is proven is the form, the coverage, and, for the changes, what the kernel says.

## Done when

1. **Both tests read every file and refuse an unknown member; every sentence has a case, and the tests name them.** `CT/cases.test.ts` and `PS/facts-cases.test.ts` have a table `SENTENCES`: requirement, sentence, cases; a further test finds a case that no sentence names. Two sentences of Q41.2212 have no case, see "Deviations". Result of `C quick PS/ CT/`: typecheck, lint, check exit 0, all tests passed.
2. **The kernel is asked**: each of the 16 changes of `claim.json` runs through `guardChanges` with `stopped: true`. What passes there has a row `lowers` that passes; what does not has both other rows. Every change could be given to it; none lacks an object. One answer differs from the core's word on purpose: `end_day_between_two_ad_groups`, which the kernel lets pass because it knows only the campaign's latest day; its only row is null and waits.
3. **`C types`**, **`C free`**, **`C scope TADRS01d`**: ok. **`C verified TADRS01d`**: ok.
4. **Full verify** (`C start`, `C wait`): exit 0 after 2,855 s, first run; 2,490 test files passed and 34 skipped, 110,983 tests passed and 63 skipped. This step skips none.

Verify: exit 0

Rule 14: nothing generic in this step

A second opinion: throw-away scripts outside the repository, written from the text of the requirements, worked out `places.json` (answers, numbers waiting, rows), the limits of `limit.json`, and the answers of `live-file.json`; no case differed. I wrote both sides, so this finds slips and not a misreading: the review's play with pencil and paper is still needed.

Corrected:

- `pause_transient`, `pause_unknown` (ruling TADR-E1): `looked` became `repeated`; the pause leaves exactly twice before the clock moves (was `some`); a read is still asked for; no alarm `pause_failed`. Their `about` says so.
- New, because no file had bound 2: `pause_in_doubt_that_is_wanted_no_more` in `errors.json`. A stop in doubt, then staff let the account go on within the minute: no pause leaves after that, and the campaign runs.
- No other case changed (`git diff` of `errors.json` shows these three only).

Provides:

- `PS/facts-cases.ts`: `liveFileCases()`, `claimCases()`, `parseLiveFileCases(text)`, `parseClaimCases(text)`; types `LiveFileCase`, `ClaimCase`, `ChangeCase`, `CaseAction`, `Effect`; `EFFECTS`, `LEFT_OUT`; `readTable(file, text, schema, problemsOf)`, `head`, `instant`, `platformWord`
- `CT/cases.ts`: `limitCases()`, `placesCases()`, `parseLimitCases(text)`, `parsePlacesCases(text)`; types `LimitCase`, `PlacesCase`, `PlaceCall`
- `claim.json` has five sorts of rows by `what`: `change` (facts open; what `heldByFacts` is asked: `action`, `effect`), `facts`, `stopping`, `deposit`, `alerts`
- `limit.json`: `stored` left out means that nothing is stored; `broken` is in no order
- `places.json`: `take`, `free`, and `lives` and `ends` of a route; `passes` is `tenant` or `off`, and both mean `p_passes` true; `rows` where given is every row left
- `PS/cases.ts`: the end word `repeated`, the alarm `pause_failed`; `looked` is refused for a pause. TADRS06d plays both

Not clear in the spec:

- **How long the id of a point may be.** The brief says "at most 80", and "41 characters are refused in every text but `apiVersion`". Both hold only up to 40, so 41 is refused: an id could hide a token.
- **The number `waiting`.** Q41.2210 does not define it. Taken as: rows in the state `waiting` at the platform seen in the last 36 hours, after the call, the caller's own included; given with `taken` too, because the task `capacity_full` ends when nobody waits.
- **Whose route stands for a place.** Taken as the same tenant's only: a place counts beside another tenant's route for the same account, until it is given back.
- **Back after more than 36 hours.** Q41.2211 says that a row keeps its turn for 36 hours, Q41.2210 that `asked_at` never moves. The case follows the second: it is the oldest again.
- **Not in any case**, because no text answers it: two that asked at the very same instant; the turn of somebody whose hold ended and who must wait then; a renewal with a shorter hold than the running one; `moneyFactsHold` in a local environment without a binding; a deposit in doubt that the platform does not have; `checkedOn` null beside `everPassed` true.
- **A stored `null`** in the capacity setting is taken as broken, never as 0. For `forms`, whose default is none at most platforms, there is no case.
- **At Google the kernel calls some nearer end days a raise** (tried: on the 1st, from the 26th to the 23rd; probably because an end day that moves starts the month's allowance anew). The rows take the word as it is handed in; the days of the table are ones the kernel lets pass.

Deviations:

- **Two sentences of Q41.2212 have no case**: that a change goes through `managedSettings.set` with its audit row, and that a tenant or platform with its keys off never gets here. A table of answers cannot hold them; a comment in `CT/cases.test.ts` names them, and both stand under "Done when" of TADRS11a.
- **About 870 added lines of code and tests**, above the guide of 770; the JSON comes on top.
- A higher budget and a later end day have no row `lowers`: the core never says it of them. The four words of both kinds are held by the lower budget and the nearer end day.
- The changes use `changeOf` and `createOf` of `packages/ads/test/guard-inputs.ts` by relative path.
- The JSON was written with throw-away scripts from values typed by hand.

For the screens: none

Skipped: none
