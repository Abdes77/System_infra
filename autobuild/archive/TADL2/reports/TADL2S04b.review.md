# TADL2S04b: review

Reviewed `f64d89233..27726903e` against the brief, Q41.1503, Q41.1504, Q41.1513 and LinkedIn's pages. The speaker
(`speaker.ts`, `speaker/say.ts`, `speaker/errors.ts`) and the check needed no change. The builder is right about
`cases/errors.json`; it is corrected. Two of the 25 new fixtures were changed.

`PT` is `packages/server/test/advertising/platforms/linkedin`, `FX` is `packages/ads-wire-linkedin/test/fixtures`.

## Found and changed

1. **Medium, wrong cases: `PT/cases/errors.json`.** The cases were wrong, not the wire.
   - *`uploadImage`.* The wire reads the status alone there, because no page shows the body of an error at an upload
     (the page of the pictures has a table of codes, no body). So its code is always the status: `BILLING_HOLD` is
     `invalid` `400`, a used-up day is `rate` `429`. More was wrong than the two places the builder's report names: every
     line with a code and all thirty operations, the line for 403, and `errors-16`. `errors-16` is corrected,
     `uploadImage` is out of eight lists for every operation and of `errors-46`, and it has its own cases, `errors-111` to
     `errors-121`.
   - *`NOT_FOUND` at `getObject` and `readState`* is the value null, as `wire.ts` types it. Both are out of `errors-46`.
   - No verdict of `onError` changes; TADL2S06a's tests pass with the new cases.
2. **Medium, a test that hid it: `PT/cases.test.ts`.** "names each answer as the real wire reads it" asked `setBudget` for
   every operation. It now asks each operation named in the case, with that operation's own request. The test of the
   verdicts looks for LinkedIn's code in the answer, no longer in what the wire reads.
3. **Low, doubles removed: `PT/cases/more-TADL2S04b.json`.** Cases 1 to 6 (`uploadImage`) stand in `errors.json` now. Left
   are 7 (null at `getObject` and `readState`) and 8 to 10 (several LinkedIn campaigns).
4. **Low, `PT/say.test.ts`.** The table of the codes no longer skips any pair of operation and code. The five operations of
   the manager are now also tried with `FIELD_VALUE_TOO_LOW` and `ACCESS_DENIED`, which were left out.
5. **Low, two new fixtures.**
   - `FX/setEndDay/error-several-code.json` had "Delete is allowed only in draft state" as the answer to a new end day,
     which cannot happen. It now has the page's 404, the case `more-TADL2S04b-9` needs.
   - `FX/listObjects/answer-ad-approved.json` left the token of the last page out; the page says it "will be null". It is
     null now. The older fixtures of ads leave it out, so both forms are covered.

`docs/DECISIONS.md` has two lines: the correction, with nothing left for TADL2S05; and what follows from it.

Changed after the full run: `PT/cases.test.ts`, `PT/say.test.ts`, `PT/cases/errors.json`, `PT/cases/more-TADL2S04b.json`,
the two fixtures above, `docs/DECISIONS.md`

No frozen contract file was changed, by the step or by this review. Nothing is copied, so `THIRD_PARTY.md` needs no row.

## The second look at the 25 fixtures

- **Expected values.** Worked out again by a script of my own that uses none of the wire's code: status words, review, amounts,
  the exclusive end, the token, class, code, field and outcome, by the tables of the pages and of the spec. All 25 as the
  builder had them were right. The script was not run again after the two changes above; for those the conformance test
  passes and I read the values by eye.
- **What the script cannot judge.** The texts that are the wire's own (such as "The answer with the objects is not JSON")
  are no vendor values.
- **Answers against the pages** (read as raw pages on 24 December 2026, `li-lms-2026-11`): `error-conditional` (the page's
  sample, member by member), `error-several-all` (its example 2), `error-version` (example 5), `error-conflict` and
  `error-not-found` (its table), `error-rate` (the text of 429), `answer-campaign-last` and `answer-campaign-next` (groups),
  `answer-ad-group` and `answer-ad-group-next` (LinkedIn campaigns), `answer-ad-draft`, `answer-ad-rejected` and
  `answer-ad-approved` (creatives). Names, types and quotes hold, but for the token in point 5.
- **`confirmed: false`.** The ones marked so are rightly so. On a bad token the page's only sample has `serviceErrorCode` 401
  and no `code`; the wire's class does not depend on it.

## Broken wires of my own

24 in a temporary test, since removed. The check of the speaker finds 23, each at its operation, among them: `removed` read as
`paused`, the end day a day late, daily and total budget exchanged, `DRAFT` read as `PAUSED`, the index of a refused result
off by one, an id over the safe range rounded, `ACTIVE` sent with a new end, a 404 of a change read as done.

The one it does not find is a 5xx read as `not_applied`: `checkSpeaker` looks at the form of an error and at a success, not at
the class. The table "every code of cases/errors.json" compares class, code, outcome and waiting time of the real wire
at every operation, so that mistake would be found there.

I also gave the speaker the expected value of every recorded `answer*` fixture. It says all of them so that the wire reads the
same, but for those the builder's report names as needing more than the value (`identityState`, a next page that is no number
of rows, results that were not sent) and three of `readState`, which my probe asked under the name `getObject`.

## For TADL2S05 and TADR

- A batch where one LinkedIn campaign has the new end and another is refused (example 3 of the page of errors) cannot be
  said: `say` takes one code. The binding sends `setRun` for each LinkedIn campaign and never `setEndDay`, so no run needs it.
- When TADR's `speaker-check.ts` takes the place of `fixture-check.ts`, keep the table of the codes in `say.test.ts`: only it
  holds class and outcome.

## Run

- `pnpm test packages/server/test/advertising/platforms/linkedin`: 6 files, 933 tests passed.
- `pnpm test packages/ads-wire-linkedin`: 31 files, 2034 tests passed.
- `tadl2-checks.mjs` `free`, `fixtures`, `scope`, `clean`, `casefiles`, `report`, `verified`, and `cases` for S04b and S06a: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Types of the tests, with a config below
  `.tmp/`: no error.
- The full `pnpm verify` was not run, by section 1 of the contract; the next step's full run covers the files above.
