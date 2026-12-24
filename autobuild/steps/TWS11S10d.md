# TWS11S10d · Screen: public pages, "Is this you?"

**Ruling** of the chain session, 24 December 2026 (board order 79): a screen is built with its feature. Exception to "this track builds no screen" in `TWS11-common.md`.
**Needs** TUI18 in `main`, `main` merged here, and S10c. The page is TUI18's `apps/client/src/views/settings/inbox-setup/knowledge/knowledge-page.tsx` with its `parts/` (`page-frame`, `form-drawer`, `field`, `use-send`, `error-text`, `query-state`, `conflict`): use them, make no second page and no copy. **Check again at the merge**: these names are those of 24 December 2026. Not there: `STATUS: BLOCKED`.

## Outcome

On the knowledge page, a part "Pages about you elsewhere" over `knowledge.publicPages.list|add|confirm|remove` (S07):

1. **Suggested pages**, each with its host and address and the question "Is this you?": "Yes, read this page" (`confirm`) and "No" (`remove`, after which it is not suggested again; the screen says so). Nothing is ever confirmed by opening, saving or a default, and there is no "confirm all".
2. **Confirmed pages**: reading, read (when) or failed (why, in words), and "Remove", with a confirmation that says what happens: the facts from it are archived, those a person edited stay.
3. **Add an address**: up to 300 characters; the refusals `knowledge_url_refused`, `knowledge_network_refused` (says that social networks and people registers are never read), `knowledge_own_website`, `knowledge_public_page_limit`. An address a person adds still needs its own yes, as S07 has it.
4. While a page is being read the part asks again as TUI18's website part does (its hook, no second one).

## For every screen of this step

- Only with the feature `knowledge.profile`: without it no part, no text and no call of it. Only for who holds the grant the procedures ask for (`customize`).
- Loading, empty, error with "Try again", a workspace that may only read; 1280 and 390 px; by keyboard and with a screen reader; the focus goes back to its opener.
- Texts from the catalog (`en.json`, then the test language), a refusal in our words chosen by code and path, an unknown code with the general sentence. Logical directions, design tokens.
- **What was read from the web is drawn as text, never as markup.** An address is opened only through the existing safe link (`isSafeHref` of `packages/blocks/src/blocks/text/markdown.ts`, or the shared part that stands on it at the merge), in a new tab without opener and referrer.
- What was typed survives a refusal; a double press sends once; `expectedVersion` always goes with a change, and a `CONFLICT` shows what is stored now.

## Read

- `autobuild/steps/TWS11-common.md`; TUI18's knowledge page, its `parts/` and tests, `e2e/channels.spec.ts`, `e2e/a11y/channels.spec.ts`; `packages/api-contract/src/contract/knowledge.ts`; the report and review of TWS11S07

## Owns

- a new part in the folder of the knowledge page and its place in the page; its catalog texts; component tests; one browser case

## Do not change

- anything else of TUI18's page; `packages/ui`, `packages/runtime`; the handlers and stores of S07; frozen contract tests; any time limit

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- the report has the line `Browser seconds: <n>`: what the browser cases of this step add, scan included; **at most 10**
- component tests: each state, each refusal, "No" removes and is not offered again, a page changed meanwhile (`CONFLICT`), 0 and 5 pages, no call before the yes
- one browser case in the spec file that covers the page (no new file: the time of `test:e2e` is nearly full), data made through the API and removed again, no request to the internet, every Playwright statement awaited; three passes in a row, its seconds in the report; the page's accessibility scan with the new part open

## For the reviewer

Run, do not only read. (1) Opened and saved untouched: nothing is written. (2) Does the server read a missing or empty value as "no limit" or as "yes" anywhere? (3) Can any path confirm a page without a person pressing yes for that one page? (4) Put `<img src=x onerror=…>`, `javascript:` and a right-to-left override character into every value that comes from the web: drawn as text, no link that runs. Plant faults and see a test fail.

## Out of scope

- Searching for pages (no provider is chosen).
