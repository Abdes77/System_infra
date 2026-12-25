# TAB6S09b · The page meets the engine

## Outcome

The page "Tests of texts" works from the first word to the end of a test with the real engine, and a test made there has goals with the figures of companies that got this mail.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md; apps/admin/src/routes/text-tests/**; e2e/admin/text-tests.spec.ts; packages/server-admin/src/procedures/experiments-texts.ts
- packages/api-contract-admin/src/contract.ts, the group `experiments` as TAB3 left it (`start` with `confirm`, the detail of a refusal, `report`, `texts.goals`)

## Owns

- apps/admin/src/routes/text-tests/**; packages/i18n/locales/{en,ar-XB}.json (`admin.textTests`)
- apps/admin/test/text-tests.test.tsx, e2e/admin/text-tests.spec.ts: added cases

## Do not change

- The server: every procedure this page needs is there (TAB6S05a, S05b). One that is missing or wrong is a `STATUS: BLOCKED` with what is wrong.

## What is added

- The page asks `experiments.texts.goals({ group })` when a draft is saved and sends `goals` with `experiments.create`. When it fails the draft is made without them, and the page says that the expected figures are rough.
- A refusal of the start names its limit: `text_…` codes with the text of the fault, `text_words_never` with the sentence the page has for it since TAB6S09a ("The new wording holds a word or phrase that staff have forbidden."), any other with its code. `confirm` is never needed for this kind (`confirmsMissing: false`).
- The row of an open test shows from `experiments.report` of how many companies the result is known for each wording (`units`; it is known 30 days after the mail, and the report does not say how many got it, so the page does not say "sent to") and one sentence. State first: `waits`: "A better wording waits for your decision."; `watching`: "The new wording is in use and is being watched." Else by verdict: `too_early`: "Too early to say."; `winner`: "The new wording is better.", with `leadsDiffer`: "The new wording is better, but not on every figure."; `no_better`: "The new wording is not better."; `no_difference`: "No difference."; `undecided`: "The time is over without a clear answer."; `broken`: "The figures cannot be used." A verdict the page does not know: "No answer yet." Nothing more: the full report is another screen.

## The way in the browser

The one test of e2e/admin/text-tests.spec.ts goes on: write another subject for "trial ends soon", save, start, see it running, stop with a reason, see it ended. **It ends with no test open**, so that no other browser test gets other words, also when a step in the middle fails (a clean-up that always runs). At most 25 seconds in all.

## Done when

- `node autobuild/steps/tab6-checks.mjs browser 25 e2e/admin/text-tests.spec.ts` passes, with `scanBoth` on the list with a running test and on both dialogs
- `pnpm test --project browser apps/admin/test/text-tests.test.tsx` passes with the new cases: goals sent exactly, goals failing, each of the six verdicts, `leadsDiffer`, `waits`, `watching` and an unknown verdict, the refusals of a limit
- `pnpm test packages/i18n` passes
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report names the new pictures of the page and has `Verify:`, `Browser time:` and `Settled details:`

## For the reviewer

Is each sentence true for every verdict and state `experiments.report` can give, also while testing is switched off, "too early" above all? Is a refusal ever shown as something else, or lost? Does the browser test end with no test open in every case? **Read TAB6S06 too** (`git log --format=%h -E --grep='^TAB6S06: '`; packages/server/src/experiments/kinds/text-propose.ts), which had no review: is anything of a company, a mail that was sent or the staff's list in `facts`, does `shape` let a further member through, does `prepare` write, accept a fault or the words in use, or refuse the way back to the built-in words?

## Out of scope

- The full report, limits, modes, taking a winner back by hand (tracks TAB2 to TAB4).
