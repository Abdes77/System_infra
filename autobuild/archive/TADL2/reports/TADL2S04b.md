STATUS: DONE

# TADL2S04b: the speaker answers

`PT` is `packages/server/test/advertising/platforms/linkedin`; the new fixtures are under `packages/ads-wire-linkedin/test/fixtures`.

## Done when

1. **Every kind of answer and error has the member names and types of a fixture; no operation is left out.** `PT/say.test.ts`, "in the form of a fixture, and the wire reads what was given, but for lost.json": `checkSpeaker(subject)` gives `[]` over all 35 operations (28 and 7). An answer is held to the recorded answers of the same operation, status and kind of object: nothing that none of them has, everything that all of them have. An error must have all of one single `error*` fixture. An operation without a value or without an error is a problem (tested).
2. **The round trip for every operation.** The same test: the real wire builds, the speaker hears it as the input, says the value, and the wire reads the value back, but for the 16 paths of `lost.json`. Each path that is left out is found; a path that is said, that is in no value or that comes back as it was given is found too.
3. **Each of the four faults is found, and so are two broken speakers.** `PT/wire-faults.ts` has each of the four twice, in the request and in the answer; "the check finds a mistake of the wire" finds all eight, with no problem at another operation. Broken speakers: a number as text, a missing operation, and six more.
4. **Every code of `cases/errors.json` can be said, and the wire reads it as the class the case names**, with the exceptions under "For the reviewer". "every code of cases/errors.json" compares class, code, outcome and waiting time for each code at each operation of its cases: 19 codes. The class `policy` and the wire's own refusals have no answer of LinkedIn in the cases, so no code; an unknown code throws.
5. **Tests.** `pnpm test packages/server/test/advertising/platforms/linkedin`: 6 files, 934 tests passed. `pnpm test packages/ads-wire-linkedin`: 31 files, 2034 tests passed.
6. **Gate.** `tadl2-checks.mjs free`, `fixtures TADL2S04b`, `scope`, `clean`, `cases TADL2S04b`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `report` and `verified` read this file, so the builder did not run them.

Verify: exit 0 in 1441.2 s

The one full `pnpm verify`, after the last change of code, tests, fixtures and `docs/DECISIONS.md`: 1585 test files passed, 26 skipped; 63580 tests passed, 48 skipped. Only this report was written after it.

Types in tests: checked with a config below `.tmp/` that extends the server's and includes the folder: no error.

Rule 14: no search. The speaker must be our own reading of LinkedIn's answers, apart from the wire's code. Used: `@erp/money` (decimals of a currency) and Node's `JSON.rawJSON` (ids over the safe range). Nothing copied, no dependency added.

Pages opened: on 24 December 2026, `li-lms-2026-11`: `error-responses`, `versioning`, and under `integrations/ads/account-structure/` `create-and-manage-creatives`, `create-and-manage-campaign-groups` and `create-and-manage-campaigns` (its last 2,329 characters were not read); and `shared/api-guide/concepts/error-handling`. For the other forms the source is the recorded fixtures.

Provides: test code only
- `PT/speaker.ts`: `linkedinSpeaker(traits?: Traits): LinkedInSpeaker` (a `Speaker` with `counted(): ReadonlyMap<string, number>`), `SAME_REQUEST`, the type `Traits` (`uploadRedirect`, `batchNamesNothing`, `repeatCountsTwice`, `currencyOf`)
- `PT/speaker/say.ts`: `sayValue(heard: Heard, value: unknown, traits: Traits): WireResponse`
- `PT/speaker/errors.ts`: `sayError(heard, code, { batchNamesNothing? }): WireResponse`; `codeOf({ status, code, message, retryAfter }): string`, the code for an answer of `cases/errors.json`
- `PT/speaker/restli.ts`, added: `urnOf`, `longOf`, `bareAnswer`, `textAnswer`, `jsonAnswer`
- `PT/fixture-check.ts`, added: `Subject.answers?: Answers`, `Given`, `AnyOperation`, `answerFixtures(folder, 'answer' | 'error')`, `formProblems(answer, recorded): string[]`
- `PT/wire-faults.ts`: `FAULTS: readonly Fault[]` (eight; `plant(real)` gives the broken operation)
- `PT/lost.json`, `PT/cases/more-TADL2S04b.json` (10 cases), 25 new fixtures: 10 `answer-*`, 15 `error-*`

For TADR: what its frame must know
- `say` is asked under `Heard.operation`, so a request of `readState` gets the value of `getObject`; it also takes `readState` and `manager.findAccounts` by their own names.
- A `WireObject` may carry `linkedin: { word, startAt, endAt }`, also in a list; the word and the schedule then come from it alone.
- `manager.identityState`: a value other than `none` must carry `linkedin: { identityId, memberId }`, because the request names neither and the wire compares both.
- The currency of an account stands in no `Heard` and no `WireObject`: the trait `currencyOf(accountId)` gives it, USD without it. With the wrong one the wire reads every budget as null.
- `nextCursor` of `listIdentities`, `listLeadForms` and `listLeads` must be the number of rows before the next page. For `readFigures` it is lost.
- `say` throws for what LinkedIn has no words for: a daily budget or a review of a group, a shared budget, a closed account that can be paid from, a member that is missing or unknown, an id other than the request's after a change.
- `lost.json` `{ operation: [path] }` has the paths of `unheard.json`; for the lost id of `setEndDay` the simulated platform cannot know the group.
- Codes beside LinkedIn's own: `408`, `500` to `599`, `401`, `426`, `TOO_MANY_REQUESTS minute`, `TOO_MANY_REQUESTS day`, `unreadable`. `401` is said at seven operations only and `INVALID_REQUEST` at `deleteDraft` only; elsewhere they throw.
- `repeatCountsTwice` cannot be seen in an answer; `counted()` shows it, by `<conversionId> <key>`.

Deviations: from the brief
- `speaker/restli.ts` of S04a got five helpers that write an answer, because `say.ts` and `errors.ts` both need them and the import rule of S04a lets a file of `speaker/` import only that one. `lost.json` is new and not under "Owns"; the brief names it.
- `linkedinSpeaker` returns a `Speaker` with one more member, `counted`, and has a fourth trait, `currencyOf`.
- The part for `say` in `checkSpeaker` runs when `Subject.answers` is given. `hear.test.ts` was not changed and leaves it out.
- The texts of the errors are LinkedIn's where a page has them, so some differ from the messages in `cases/errors.json`.

For the reviewer:
- Two places of `cases/errors.json` do not hold with the real wire, and that file was left alone: `uploadImage` reads the status only (so `BILLING_HOLD` there is `invalid` and a used-up day is `rate`), and `NOT_FOUND` at `getObject` and `readState` is the value null. `more-TADL2S04b.json` has what the wire reads, the test skips these pairs in the first table and checks them in the second, and `docs/DECISIONS.md` has the line for S05.
- A refused `setEndDay` of several LinkedIn campaigns is read with `outcome` `unknown`, not `not_applied` as in the cases; the cases are compared at the request for one.
- The `expected` of the 25 new fixtures was written by running the real wire and then read by eye, so for them the conformance test repeats the wire's own reading. The `response` parts come from the pages, or are `confirmed: false` (11 of the 15 errors; each `note` says what).
- Not confirmed by any page: a 5xx or 408 without a body, `retry-after`, the code of a 429 and of a bad token, a create without an id, a 200 that is no JSON, a redirected upload, the status 200 of a refused batch.
- In lists LinkedIn also gives members we do not say (targeting, audit stamps); the recorded fixtures leave them out too.

Skipped: none. Nothing was sent to LinkedIn.

Size: 0 + 2281 (test code, new and added lines; JSON not counted). Over the estimate of 770: 35 answers are each written member by member.
