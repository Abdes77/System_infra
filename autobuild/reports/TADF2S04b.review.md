# Review of TADF2S04b

One problem found and repaired. No frozen file was changed.

## Found and changed

1. **Medium: a fault in reading an error passed the check.** `checkSpeaker` compared the class, code, outcome and wait of an error, but neither its message
   nor the field Meta blames. A wire that reads `message`, `error_data` or `blame_field_specs` under another name gave no finding, at 34 of the 37 operations.
   `speaker-faults.test.ts` did not show it because it left the error fixtures out, and the report does not say so (it says "none passes" of the places "one of
   an answer that the wire reads").
   - `speaker-check.ts`: the field is compared with the fixture's, the message with what the speaker said (Meta changes its texts).
   - `speaker/errors.ts`, `speaker.ts`: `Said` takes an optional `field`, written as `blame_field_specs`, or as text that holds JSON where Meta's page
     shows it so. Without it nothing changes. `speaker/results.ts` passes it on too.
   - `speaker-faults.test.ts`: faults are planted in error answers as well, with the recorded headers. With the two new comparisons taken out, 34 of its
     tests fail; with them all pass.
   - `speaker-manager.test.ts`: five cases for the blamed field, said and read.
   - One line at the end of `docs/DECISIONS.md`.
   - **For TADR, point 8 of the report** is outdated in its last sentence: the check does need `field?: string | null` beside `retryAfterMs` in the failed result.

## Is the speaker anywhere kinder than Meta?

Meta's pages were opened again on 25 December 2026. Errors without a fixture, said by the speaker and read by the wire, against their page:

- `4/1504022` and `613/5044001` (rate limits of the Marketing API), `-2/2490547` and `2/1504043` (error codes of Insights), `80001` with a wait of 19 minutes
  (rate limits of the Graph API, whose example has the same members and the same text), `200/5258005`, `100/3858258` and `2238055` (error reference), `3018`
  (insights of the account): numbers, form and class agree. `613/5044001`, `3018` and `-2/2490547` have a general text instead of Meta's; only numbers count.
- `2/1504043` takes over `is_transient` from code 2, which no page shows. It hides nothing: `2/1504038` is said without the mark and is a row of the cases.

Answers:

- A new account: the six members and their types are those of the page's return type; its three members about a "soft desc challenge" are left out, and the wire reads none.
- Asking for a customer's Page: the guide says it is agreed "right away" with the right, else `PENDING`. As built.
- The Pages of customers: `data` and `paging`, as on the reference; `summary` comes only when asked for.
- The two European names: the same three members as the page's example, `id` with `act_` before it.
- A hidden Instagram account: an id when made, "an empty response" for none; the empty list is one reading of that and stands under `Not confirmed:`.
- Spending by country: `country` is a text beside `date_start` and `date_stop`. What stands there for an unknown country is on no page, as reported.

Nothing kinder was found beyond point 1.

## Also checked

- Every settled point of the brief against the code: what is refused for a new account, both names or none, the lists cut at 100 with `next`, `breakdowns` exactly
  `country`, the statuses, the wait in minutes, and `dayBegins` for days on which the clock changes, at midnight too.
- The diff of the check: no rule was lost. The exemption for errors without a code of Meta became narrower; what is left out now is `list_truncated`, which a
  probe covers, and the count of `sendResults`, which is checked by its value.
- The changed test on `unreadable` is right: `cases/errors.json` has rows for it, and three other words still cannot be said.
- Eight faults planted in the speaker itself (another business, a list not cut, other tasks, a long name, a day outside the range, no `id`, the status of 190,
  the unit of the wait): each makes at least one test fail.
- No secret, no copied file, nothing outside the step's paths.

## Commands, after the changes

- `tadf2-checks.mjs tests` with the three test files: `ok` (502 tests, run before the five new cases and the change of `results.ts`; both are in the next run)
- `pnpm test packages/server/test/advertising/platforms/meta`: 14 files, 3329 passed
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04b`: `ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- The full `pnpm verify` was not run again: `TADF2-common.md`, section 3, asks a reviewer for it only after changes of code outside `P`, `PT` and the wire
  package, and all changes of code are in `PT`.
