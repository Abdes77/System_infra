# TAB4S07c · The pages *Proposals of the AI* and *Results*

## Outcome

In the admin app staff see what the AI proposed and why, start or decline it, read in plain words what each test showed, and switch the AI on and off with its amount a month. docs/REQUIREMENTS.md section 23 and rule 16 of autobuild/RULES.md ask for the screens with the feature; they win over the spec, which says that no screen is built.

## Read

- autobuild/steps/TAB4-common.md; autobuild/RULES.md, rule 16
- packages/api-contract-admin/src/contract.ts: `experiments.proposals.*`, `experiments.ai.*`, `experiments.results`; packages/server-admin/src/procedures/experiment-proposals.ts for the refusals and their details
- apps/admin/src/routes/operations/{page.tsx,queries.ts,page.test.tsx} and apps/admin/src/routes/credits/{page,month}.tsx: a staff page, its states, its test against a stand-in of the API, a confirmation; apps/admin/src/router.tsx
- autobuild/designs/vanyre/BRIEF.md and mockups/{BlockDetail,BlockOverview,Components,DesignAdmin}.dc.html, for the look only; packages/ui/src
- e2e/README.md; e2e/admin/connectors.spec.ts, e2e/a11y/{admin.spec.ts,scan.ts}, e2e/db.ts (`seedFailedJob`)

## Blocks first (order 935, docs/REQUIREMENTS.md section 4.2, rule of CLAUDE.md)

The owner's rule of 25 December holds for this step. Look in this order, for each part of both pages, before you code it: (a) an existing block with its settings on a configured page; (b) the same block with one more setting; (c) a new general block, named for what it does, with settings, offered in the builder; (d) a hand-coded part only for what cannot be a block today. If a track of part 60 (module data as a source of blocks, a button that runs a module's operation, general blocks) is in this branch by now, use it. Staff-only code stays in the four staff packages. For each hand-coded page or part the report has one line `NOT FROM BLOCKS: <screen>: <reason>`; the reason names what the blocks lack. The file names under "Owns" give way where a block does the work; the behaviour under "Interfaces" and "Done when" does not.

## Owns

- apps/admin/src/routes/experiments/{proposals.tsx,results.tsx,queries.ts} and parts of them in that folder; two routes in router.tsx; their tests beside them
- their texts in packages/i18n/locales/en.json (`admin`, one group `aiTests`) and the test language by `pnpm i18n:test-language`
- e2e/a11y/ai-tests.spec.ts; one helper in e2e/db.ts that writes the rows this test needs

## Interfaces

- `/experiments/proposals`. On top *The AI may propose tests*: on or off, the amount a month, what this month has used; `experiments.manage` changes it (`ai.set` with the `rev` read), others read it. Below, the list: the platform's, or one company's after it was chosen by its id or its page; filter by state; "Load more". A row opens to: what is in use beside what is proposed (the content of a version as names and values, texts whole, never as raw JSON on one line), the AI's reason marked as the AI's words, how long a test would take (with `basis` `past`: "worked out from figures from before any test"), what it cost, the codes as sentences.
- **Start**: for `waits`, a dialog that shows the codes as sentences and the amounts of each version, and sends exactly what it shows. `CONFLICT` with `changed_since` or `limits_missing`: the dialog stays, says that it changed, shows the codes and amounts of the detail, and needs a new yes, which sends the detail's `rev` as `testRev`, its `proposalRev` as `rev` and its `testId`. Its `codes` may be empty while the amounts differ: a text of its own says so, the amounts are shown anew, and the yes sends `codes: []`. Every member of the detail is optional in the contract: without `amounts` the dialog cannot ask again, so it closes and the row is read again. `CONFLICT` with `started`: "This test has already been started", the dialog closes. Every other reason of a `CONFLICT` (`refused`, `declined`, `written`, `unanswered`, `open_test`, `rests`, `off`, a limit's code) is told as a sentence, the dialog closes and the row is read again. **For `too_few` the first call is no preview: it makes the draft.** So before it the page says, from the row, why the AI did not start it (it would take too long, or, `no_forecast`, there are no usable figures yet to work out how long) and that going on makes a draft that waits, and asks. After it the same dialog, which says that the draft is there and nothing runs; whoever cancels there is told that it goes on waiting, and the row has the new `rev`, so that it can be declined. **A company's proposal has no amounts to confirm**: the dialog says so and sends no `confirm`, which the contract refuses beside `tenantId`. **Decline** asks once.
- `/experiments/results`: of the platform or one company; a card a test with its name, state, day, the lines of `experiments.results` as they come, and *Why the AI proposed this*, apart from them. The pages write no figure and no sentence of a result themselves.
- Each page: loading, empty ("The AI has not proposed anything yet", and why that is so while it is off), error with "Try again", not allowed (no request is made without `experiments.read`). A code that has no text is shown as the code.
- Only parts of `@erp/ui` and tokens; amber marks what the AI wrote, as in the mock-ups; logical directions; at phone width a row becomes a card and nothing scrolls sideways; every control by keyboard, the focus goes into the dialog and back; what happens is said to a screen reader.
- **The shell is not changed** (order 88: track TUI01 only). When the list of menu entries that a module adds one line to is in this branch by now, add the line *AI tests*, for `experiments.read`. When it is not, the two pages link to each other, and the report has `Menu entry wanted:` for the track session to write on the board. No row in autobuild/UI_DEFERRED.md.

## Done when

- page tests with a stand-in of the API: each state of both pages; the dialog sends the proposal's `rev`, `testId`, `testRev` and the codes and amounts it shows; after `changed_since` it shows the new ones and sends those only after a new yes, also with no code and other amounts; a detail without `amounts` closes it; a company's `too_few` proposal from the first call to started, with a stand-in that refuses `confirm` beside `tenantId`; cancelled after the first call and then declined; a role that may only read sees no button; the amount refuses what the contract refuses; no text is missing in the catalog
- e2e/a11y/ai-tests.spec.ts, one sign-in, rows written by the helper with ids of its own: read a waiting price, decline a proposal by keyboard, switch the AI off and on again (as it was), read the results; `scanBoth` of both pages and of the open dialog; once at 390 px, nothing wider than the page. It needs nothing of another file and changes no plan
- it takes at most 60 seconds (order 112): `Browser seconds: <n>` in the report; `pnpm test:a11y` passes whole; `pnpm check:e2e-gate` or `node tools/checks/e2e-gate.mjs --reviewed` exits 0
- `pnpm test apps/admin packages/i18n` passes; `pnpm check` finds no colour, direction or text outside its place
- docs/DECISIONS.md: "the two pages of track TAB4 are built with their feature" (the gate's words), by which rule, and where their menu entry comes from
- the three phases and one full `pnpm verify` exit 0; the lines `Browser seconds:` and `Menu entry wanted:` (or `Menu entry wanted: none, added`)

## For the reviewer

Start the stack (`pnpm dev:stack`, and stop it), open both pages at 1,440 and 390 px and look: would a person who knows no statistics understand what they say yes to? Is every amount shown that is sent? Is anything of a company fetched before it was chosen? Could a hand-coded list, form or part have been an existing block, or one with one more setting? Is each `NOT FROM BLOCKS:` line there and true?

## Out of scope

- The list of tests, one test, the off switch for testing (rows of TAB1 in UI_DEFERRED.md); `experiments.decide`, `undo`, `applies.list`, `kinds.*` and `limits.*`, which exist now; a procedure or a field that is missing: a line `Findings:`.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests apps/admin packages/i18n`
- `node autobuild/steps/tab4-checks.mjs browser 60 e2e/a11y/ai-tests.spec.ts`
- `pnpm test:a11y`
- `node tools/checks/e2e-gate.mjs --reviewed`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'the two pages of track TAB4 are built with their feature'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S07c`
- `node autobuild/steps/tab4-checks.mjs report TAB4S07c 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Browser seconds:' 'Menu entry wanted:'`
