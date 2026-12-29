# TAB4S06a · What came out, in plain words

## Outcome

One pure function makes the sentences staff read about a test: what was tested, how many results were counted, the figure of each version, how sure that is, what was done or is asked, and why nothing could be decided. Every sentence comes from the catalog, every figure from the report, and each sentence is true in the case it is said in. The model writes none of it.

## Read

- autobuild/steps/TAB4-common.md
- **autobuild/steps/TAB4-result-texts.md**: what each field means, what may and may not be said, the rules R0 to R10. This is the specification; read it whole
- autobuild/steps/TAB4-result-catalog.json and autobuild/steps/TAB4-result-cases.json: the catalogue and 16 cases (`input`, `expected`)
- packages/server/src/experiments/{reading,row}.ts (`TestReport`, `TestRow`); packages/money/src/currencies.ts (`currencyDigits`), which `server-admin` may not import (.dependency-cruiser.cjs); packages/server-admin/src/fleet/text.ts: how a catalog is read here

## Owns

- packages/server-admin/src/experiments/{result-text.ts,locales/en.json}; packages/server-admin/test/experiments/{result-text.test.ts,result-cases.json}; the line of the catalog in the check of literal texts, if it asks for one
- packages/server/src/experiments/digits.ts: `minorDigits(currency: string): number` from `@erp/money`, exported by `@erp/server/experiments` (index.ts and the exact list in packages/server/test/experiments/kinds.test.ts), and nothing else there

## Interfaces

- `resultText(input: ResultInput, lang?: string): ResultLine[]`. The spec's `resultText(report, lang)` cannot work: a report has no name, goal, cap, currency, forecast, outcome code, drop code, nor who applied.
- `ResultInput { test: TestRow; report: TestReport; decided: TestReport | null; figures: readonly TotalRow[]; apply: { by: 'ai' | 'staff' | 'kind'; undone: boolean } | null; unit: 'person' | 'company' | 'visitor' | 'case' | 'try' }`, the shape of `input` in the cases. TAB4S06b fills it. `apply` null for a test that was applied means that nobody knows who did it: the text then says "Version B was put into use." (`done.applied`, a new key).
- `ResultLine { code: string; text: string }`: the key of the sentence and the sentence; joined with one space they are the text of the cases.
- `decided`: once a winner is in use the report covers only the watch. The figures told come from `decided` then, and from the stages of `figures` begun before `test.watchFrom`; the end that is told comes from the row.
- **Two sentences that would be untrue.** `why.undecided` ("The test ended without an answer") is chosen by `test.outcome === 'undecided'`, never by the verdict: a test that `waits` can turn `undecided` by late results and has not ended. `why.same` speaks of the versions still in the test; when one was dropped, a new key names those that remain ("Version C and version A differ by less than …"). Case 6 stays as it is; one exact case each.
- Filling is strict: a placeholder without a value, or a value nobody asked for, throws in a test and in use gives the sentence `done.unknown` with the code (a new key) and a report of an error with the code alone. `catalogText` leaves such a placeholder standing, so it is not used as it is. Plurals by `Intl.PluralRules`, numbers, money, lists by `Intl` in `lang`; unknown languages give English.
- A name and a goal's key are data: printed as they are, marks and braces in them too, never filled a second time.

## Done when

- result-text.test.ts tells the 16 cases, each a test of its own (copy the file beside the test: autobuild/steps/ is emptied with the track), each text equal to `expected` to the letter; a non-breaking space counts as a space
- **every key of the catalogue has a case.** The 16 reach 71 keys; TAB4-result-texts.md, section 6, lists those they do not. Write one small case for each, and for the new keys, with its exact text; a test walks the catalogue and fails for a key that no case has reached
- for the cases of measure `amount` and `share`, `report` and `decided` of the file equal what `reportFrom` answers for their figures, so that a case can never describe a report that does not exist (worked out so for all 16 at TAB2's head 15774e4fd: equal; reading.ts and packages/experiment-rules are the same in `main`). The test adds what a case leaves out of `ReadingInput`: `now` is `input.now`; `totals` are `figures`; `counts` is empty, for case 11 one entry of stage 1 with 200 units, `a` 140 and `b` 60; `own` is `{ waiting: 0, oldestWaiting: null, newest }`, `newest` a time on the day in `settledUntil`, null without one. For `decided`: the test as TAB4S06b says it, `now` = `watchFrom`, and only the stages **and totals** of stages begun before `watchFrom`
- no sentence says more than its report. Tests show: no winner named by a verdict that names none; no "95 % sure" or other chance that a version is better; `uncutLead` below zero gives `money.hidden`; both caps equal gives `money.same`; "before you decide" only in `waits`; a `broken` test shows no figure; an amount that is not 0 never reads 0; HUF, JPY and KWD with their own decimals
- the report prints all texts, one below the other, for the reviewer to read
- docs/DECISIONS.md: that neither docs/REQUIREMENTS.md section 17 nor an OWNER line fixes this wording, so four parts of the spec's two sentences were changed: "companies" (the unit is often a person), "counted in full" (it is a second, higher limit, sometimes the same one), "so nothing was changed" (staff may have put it into use: "so only staff can put version B into use"), "before you decide" (only while staff can decide); that both leads are shown wherever both exist; that "at this pace it would take 14 months" became "At the start the forecast was about 14 months to show a difference of 20%"
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

Read each text as a person who knows no statistics, and then against its report: is every sentence true, and does it say what is to be done? Look above all at the sentences outside the 16 cases.

## Out of scope

- Reading a test from the database (TAB4S06b), the page (TAB4S07c), a mail, other languages. "30 days" does not count time in which testing was switched off; leave the sentence and say nothing of it.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `node autobuild/steps/tab4-checks.mjs tests --count '40:packages/server-admin/test/experiments/result-text.test.ts' packages/server-admin/test/experiments/result-text.test.ts`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'so only staff can put version B into use'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S06a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S06a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
