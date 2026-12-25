STATUS: DONE

The slow part was repaired in the source, without a bound on the number of errors: every error still counts.
`googleAds.linkCampaignAssets`, the case that failed, takes 48 ms instead of 172 ms.

Verify: exit 0 in 1720 s
Under load: 20 of 20

One full run of verify, after the last change to code and tests. After it only the wording of the TADGS15c line in
`docs/DECISIONS.md` was made exact; `--only typecheck`, `--only lint` and `--only check` ran again after that, each exit 0.

## Done when

- **`pnpm test packages/ads-wire-google` passes; the 200 ms, the sizes and every old expectation are as they were.**
  `Test Files 35 passed (35)`, `Tests 3020 passed (3020)`. The test diff only adds; its one removed line is the import in
  `test/time.test.ts`, which got a name more.
- **The table before and after, and `Under load: 20 of 20`.** Below.
- **The conformance test still prints the line.** `KAD14 33 of 33 operations (100 %)`, `Tests 175 passed (175)`.
- **`pnpm verify` ran to its end.** `Verify: exit 0 in 1720 s`; `Test Files 1532 passed | 26 skipped`,
  `Tests 60593 passed | 48 skipped`.

## The measurement

Plain node 22, 4 CPUs, idle, each case in its own process. Milliseconds; the median of three processes, each figure taken by
itself, so a row need not add up. "Best" is the best of seven calls, "first" the first call of the process. "x2" means the body
was parsed twice.

| Case of the test | Before: best (`JSON.parse` / rest) | After: best (`JSON.parse` / rest) | Before: first | After: first |
| --- | --- | --- | --- | --- |
| `sendResults`, `{}` | 128 (52 / 76) | 69 (47 / 19) | 162 | 116 |
| `createKeywords`, `{}` | 89 (38 / 51) | 54 (41 / 14) | 120 | 115 |
| `createKeywords`, errors with a place | 34 (6 / 28) | 28 (6 / 22) | 100 | 83 |
| `googleAds.linkCampaignAssets`, `{}` | 172 (98 x2 / 73) | 48 (36 / 12) | 236 | 94 |
| `getAccount`, one long message | 4 (2 x2 / 2) | 2 (1 / 1) | 6 | 4 |
| `listLeads`, 10,000 leads | 140 (6 / 136) | 42 (6 / 34) | 244 | 89 |

This container is slower than the one in the brief: `JSON.parse` of the 350,000 `{}` alone takes 47 to 53 ms here (32 ms there).
What is left of the `{}` cases is mostly that, so a first call in a new process still takes 94 to 116 ms.

Where the rest went:

- An answer with another status than 2xx was parsed twice: in `operation.ts` and again in `errorOf`.
- The list of errors was copied twice (`filter`, `flatMap`) before anything was read, and then one result was made per error.
- "Is the link there already" read all errors a second time, although the deciding error had already said no.
- `listLeads`: `formatToParts` of the time zone, twice for each lead.

What was done:

- `errorOf` takes the JSON that is parsed already.
- Lists are copied only when they hold something that is no object, or when there are several lists.
- Errors with none of the members we read share one result, also `{"a":1}` and not only `{}`.
- `isOnlyLinkThere` stops when the deciding error is not "already exists". It is one of those the function would read, so the answer is the same.
- `failureOf` finds the deciding error without a place directly, without building a second list.
- `src/time.ts` reads the formatter's text, and asks once per hour of UTC.

## Equality with the old code

The old code came from git (`HEAD`) into the scratch space; nothing of it is committed.

- Seed 41607, 20,000 generated answers, and seed 7, another 20,000: all classes, several errors, partial failures, broken shapes.
  Each went through `parse` of one of 32 operations and through `errorOf` and `failuresOf`: all equal. The first seed gave 4,856
  answers that are ok and errors of every class.
- 14 huge answers of 1 MiB (the six of the test and eight relatives): all equal.
- 316,695 times in all 418 zones, among them every half hour around each clock change of 2024 to 2027 and years from 1 to 9999: all equal.
- **One inner difference, not visible in any `parse`:** `violationsOf` gives only the first of the violations that say nothing.
  They are alike and name no event. The generator compared the set of errors and the deciding one. The new test for this is the
  only new case of `attacks.test.ts` and `errors.test.ts` that fails on the old code.
- The step of one hour rests on this: no zone changes its clock and back within one hour. Read for all 418 zones at every ten
  minutes from 1970 to 2039: 256 million hours, none does. Outside those years it is an assumption, tested only by the generated times.

## Under load

`node tools/test/under-load.mjs --runs 20 --file packages/ads-wire-google/test/attacks.test.ts --name 'attack: a huge answer holds the server up'`

1. After the first repair: **19 of 20**, so the repair was not enough. A second, diagnostic run beside my own measuring gave 10 of 12.
   `listLeads` and the `{}` lists were nearest the limit (up to 179 ms). The hour step and the early exit for `{}` came from this.
2. On the repaired code: `20/20 passed, max 2067 ms, median 1357 ms`. The lint phase of that load ended early on an unformatted import of mine.
3. After formatting, alone in the container: `20/20 passed, max 3427 ms, median 1647 ms`. This is the result that counts.

The maximum and median are the whole test, not one call. The limit is still a time, so a machine much busier than this load could still pass it.

## New tests

- `test/attacks.test.ts`, "in a huge answer the last error counts as much as the first": 100,000 errors and the telling one last,
  for `createKeywords`, `addNegativeKeywords`, `linkCampaignAssets` (alone and with `partialFailure`) and `sendResults`. No entry is
  lost, nothing reads as success, and the outcome is `unknown` where there is no ground for `not_applied`.
- `test/errors.test.ts`, "entries that say nothing": four cases, one with 300,000 lists.
- `test/time.test.ts`: one reader for many times, with clock changes inside an hour of UTC (Lord Howe Island, New York 1883).

Deviations:

- Two files outside "Owns" were changed. `src/operation.ts`, one line: it passes the parsed JSON on, and without it the second parse
  stays. `src/time.ts`: "Do" 2 asks for a repair of every case over 80 ms outside `JSON.parse`, and `listLeads` was at 136 ms.
- `src/keywords.ts` and `src/read.ts` needed no change.
- There is no bound, so there are no tests "at the bound and one over it"; the test with the telling error last stands in their place.
- The line TADG-F1 was a table row and is now in the list form of the lines around it, as the brief asks.
- Existing code (rule 14): not searched; the step repairs platform code and adds no generic piece.

Open, not repaired: `sendResults` still parses a refused answer twice when Google names no single event at fault, for example a huge
Google Ads failure instead of a Data Manager error. That is in `src/results.ts` and nearly all `JSON.parse`.

Skipped: none. The step has no live check.
