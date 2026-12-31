# TWS11S10e · Screen: the questions to the business

**Ruling** of the chain session, 24 December 2026 (board order 79): a screen is built with its feature. Exception to "this track builds no screen" in `TWS11-common.md`.
**Needs** TUI18 in `main`, `main` merged here, and S10c. The page is TUI18's `apps/client/src/views/settings/inbox-setup/knowledge/knowledge-page.tsx` with its `parts/` (`page-frame`, `form-drawer`, `field`, `use-send`, `error-text`, `query-state`, `conflict`): use them, make no second page and no copy. **Check again at the merge**: these names are those of 24 December 2026. Not there: `STATUS: BLOCKED`.

## Outcome

On the knowledge page, first among its parts while a question is open: "A few questions about your business" over `knowledge.questions.list|answer` (S08).

1. At most five at once, in the order the server gives, and how many are open. The words of each are `knowledge.question.<key>` of the catalog (namespace `knowledge`; the page's other texts are in `channels`).
2. **Choices**, when pages differ: each value in words (hours as days and times, an address as lines), none chosen beforehand, and "Something else" with a field of the right shape. Without choices: the field alone.
3. **"Does not apply"** sends `null`; it is a button of its own, never what an empty field means: an empty field is refused on the screen and nothing is sent.
4. A refusal at `answer` stands at the field. `CONFLICT` (a person wrote the value meanwhile): the screen says so and shows the list anew; it never says "saved".
5. After an answer the next question takes the focus, the facts and the profile are read again; with none left the part goes away and says so once to a screen reader.

## For every screen of this step

- Only with the feature `knowledge.profile`: without it no part, no text and no call of it. Only for who holds the grant the procedures ask for (`customize`).
- Loading, empty, error with "Try again", a workspace that may only read; 1280 and 390 px; by keyboard and with a screen reader; the focus goes back to its opener.
- Texts from the catalog (`en.json`, then the test language), a refusal in our words chosen by code and path, an unknown code with the general sentence. Logical directions, design tokens.
- **What was read from the web is drawn as text, never as markup.** An address is opened only when it is `https:`, by `httpsAddress` of `FactList.tsx`, moved into `parts/` (if no step before did) and used from both places, in a new tab without opener and referrer.
- What was typed survives a refusal; a double press sends once; `expectedVersion` always goes with a change, and a `CONFLICT` shows what is stored now.

## Read

- `autobuild/steps/TWS11-common.md`; TUI18's knowledge page, its `parts/` and tests, `e2e/channels.spec.ts`, `e2e/a11y/channels.spec.ts`; `packages/api-contract/src/contract/knowledge.ts`; the report and review of TWS11S08; the question keys: `QUESTION_KEYS` stands in `packages/server/src/knowledge/questions.ts`, which client code does not import. The client takes them from the contract, `contract.knowledge.questions.list['~orpc'].outputSchema` (`contract` of `@erp/api-contract`), then `.shape.questions.element.shape.key.options` (`knowledgeQuestionKeySchema` itself is not exported by the package); `packages/server/test/procedures/knowledge-questions.test.ts` keeps it equal to `QUESTION_KEYS`

## Owns

- a new part in the folder of the knowledge page and its place in the page; its catalog texts; component tests; one browser case

## Do not change

- anything else of TUI18's page (but the move of `httpsAddress`); `packages/ui`, `packages/runtime`; the handlers and stores of S08; frozen contract tests; any time limit

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- the report has the line `Browser seconds: <n>`: what the browser cases of this step add, scan included; **at most 10**
- component tests: every question key (from the contract, see Read) has its words and a field that the server accepts (each answer sent through the contract's own schema); choices of each shape; empty field, "does not apply", refusal, `CONFLICT`
- one browser case in the spec file that covers the page (no new file: the time of `test:e2e` is nearly full) (acme has `knowledge.crawl` and `knowledge.profile` in the browser tests since S10c: `tools/e2e/reset.mjs`), data made through the API and removed again, no request to the internet (the file fake of `e2e/egress.ts`), every Playwright statement awaited; three passes in a row, its seconds in the report; the page's accessibility scan with the new part open
- the report has the line `NOT FROM BLOCKS: knowledge page, <this part>: <reason>`. The reason today: it is a part of TUI18's hand-coded page (part 60, section 11, row TUI18: R-B, converted by TBLK12), and no block in main shows a module's own data. Look first whether that still holds: `ls packages/blocks/src/blocks`. No new block and no settings form is made here.

## For the reviewer

Run, do not only read. (1) Opened and saved untouched: nothing is written. (2) Does the server read a missing or empty value as "no limit" or as "yes" anywhere? (3) Can an untouched or empty form answer or skip a question? (4) Put `<img src=x onerror=…>`, `javascript:` and a right-to-left override character into every value that comes from the web: drawn as text, no link that runs. Plant faults and see a test fail.

## Out of scope

- Asking questions of other modules; the automation (TWS4).
