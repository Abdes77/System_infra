# TWS11S10c · The tick box: this website belongs to my company

Ruling of the chain session, 24 December 2026 (board order 79): a screen is built with its feature. S05c built the refusal; without this box a workspace with `knowledge.profile` cannot add a website by the screen. This step is the exception to "this track builds no screen" in `TWS11-common.md`.

**Needs** TUI18 (S11, S12, S21) in `main` and `main` merged into this branch: (names of 24 December 2026: **check again at the merge**) the knowledge page is `apps/client/src/views/settings/inbox-setup/knowledge/knowledge-page.tsx`, the website part `WebsiteSource.tsx` and `use-source.ts` there. Not there: `STATUS: BLOCKED`; build no page of your own.

## Outcome

1. **Adding a website**, only with the feature `knowledge.profile`: under the address a tick box, "This website and its pictures belong to my company" (a sentence says why it is asked). It is **off** when the form opens, and off again after a website was removed. `knowledge.sources.add` gets `own: true` only when it is ticked; unticked, the call goes without `own` and the server's refusal (`knowledge_confirm_own` at path `own`) is shown as our text at the box, with the focus on it. What was typed stays.
2. **Reading again** a website whose `confirmedAt` is null (also one that ended `failed` with `knowledge_confirm_own`): the same box beside "Read the site now", `knowledge.sources.crawl` with `own: true` only when ticked. A confirmed website shows that it is confirmed and since when, and no box.
3. **Without the feature** nothing of it is shown, and no call carries `own`.
4. **Administrators only**, as the procedures say (grant `customize`): who may not change the source sees no box and no hint of one.
5. **The server** takes only `true`: a missing `own` is refused with `knowledge_confirm_own` (422), every other value by the contract (400). `packages/server/test/knowledge/confirm.test.ts` shows it for `add` with a missing `own` and `false`, and for `crawl` with a missing one. Add there: `null`, `'true'` and `1` for `add`; `false`, `null`, `'true'` and `1` for `crawl`; nothing is written and no reading of the day is counted.
6. Text in `packages/i18n/locales/en.json` beside the page's own keys, then the test language; every language the catalog has. Logical directions, design tokens, the shared checkbox of `packages/ui`. New words: `website_source.failure.knowledge_confirm_own`, `website_source.failure.own_site` (S09) and `website_source.refused.knowledge_confirm_own`, each also in `FAILURES` or `REFUSALS` of `WebsiteSource.tsx`; the exact list `codes` in `knowledge-website.test.tsx` gets the two failures.

## Read

- `autobuild/steps/TWS11-common.md`; TUI18's `WebsiteSource.tsx`, `use-source.ts`, their tests and its browser test of the page; the report and review of TWS11S05c; `packages/api-contract/src/contract/knowledge.ts` (`sources`); `docs/HOWTO.md` on forms and browser tests

## Owns

- the box in TUI18's website part and its catalog texts; `tools/e2e/reset.mjs`: `workspaceFeatures('acme', ['knowledge.crawl', 'knowledge.profile'])` beside the lines for gallery and globex (61, 62), since acme has neither, a feature switched on inside a test arrives up to 30 s later, and the seed stays as it is; the sentence on acme in `e2e/README.md`; `e2e/egress.ts`: `headers?: Record<string, string>` on `FakeAnswer`, where a case needs a page that is really read (without `content-type: text/html` it ends as `not_html`); cases in the page's component test; **one** browser case in the spec file TUI18 has for this page (no new file: the time of `test:e2e` is nearly full); the server cases of item 5

## Do not change

- anything else of TUI18's page; `packages/ui`, `packages/blocks`, `packages/runtime`; `sources.ts`, the contract, the procedures; frozen contract tests; any time limit

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- the report has the line `Browser seconds: <n>`: what the browser cases of this step add, scan included; **at most 10**
- the form questions, each as a test: opened and saved untouched the box is off and the server refuses with nothing written; a tick is sent once, also on a double press; a member without the grant sees no box; feature off: no box, no `own` in any call
- the browser case: without the tick the refusal's text is read at the box; with it the website is added and the reading starts; also with right-to-left text. Nothing leaves the machine: the stack's outgoing gate is the file fake, whose answers a test sets with `setAnswers` of `e2e/egress.ts` and takes out again. Use a host of its own per run (`unique()`), as a site is read three times a day at most, and remove the website at the end: acme can have only one. Every Playwright statement is awaited. It passes three times in a row and its seconds stand in the report
- the page's accessibility scan passes with the box
- the report has the line `NOT FROM BLOCKS: knowledge page, <this part>: <reason>`. The reason today: it is a part of TUI18's hand-coded page (part 60, section 11, row TUI18: R-B, converted by TBLK12), and no block in main shows a module's own data. Look first whether that still holds: `ls packages/blocks/src/blocks`. No new block and no settings form is made here.

## For the reviewer

Answer from a run, not by reading: (1) untouched, is the box off, and does the server read a missing `own` as false? (2) does anyone but an administrator see it? (3) is every text from the catalog, in both directions? Plant faults (box on at the start, `own` always sent, the old tick kept after removing a website) and see a test fail.

## Out of scope

- The other screens of this track.
