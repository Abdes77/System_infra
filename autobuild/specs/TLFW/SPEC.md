# Spec of track TLFW: reading websites

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 3, 4.4 (Reading, Fit, A site that says no), 5 (Legal form, General address), 6.3, 8 (rows 3925, 3926), 9.4, 9.6. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfw`. Needs: TLFS, TLFG. Step ids `TLFWS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFW".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- In `main`: `packages/server/src/knowledge/crawl.ts` `crawlSlice(site, store: CrawlPageStore, { gate, policy, userAgent, signal?, limits? })` and `readPage`; `site.ts`
  `siteOf(raw)`, `sitePolicy(site)`. They name no table and take any site; robots rules are read per host (4xx: allowed, 5xx: blocked). They have no pause
  between pages. `@erp/knowledge`: `extractPage` (at most 12,000 characters, with the structured data of the page), `quoteIsOnPage`,
  `looksLikeInstruction`, `robotsRules`.
- `knowledge/model.ts` shows how a page is given to the model as data: inside a mark, angle brackets replaced, cut at 8,000 characters. Its helpers
  `neutral` and `cut` are not exported.
- A new AI task: recipe "Add an AI task" in `docs/HOWTO.md`; cases in `packages/server/test/ai-eval/cases/<task>/`; settings in `AI_TASK_SETTINGS`; a
  cheaper model needs a live report (`tools/checks/ai-tasks.mjs`).
- The tenant's daily allowance `countDaily` (200 AI requests) is for its people. This track does not use it: `mayCost` of the money port is its brake.

## Requirements

**Q39.601 The reader port, two jobs.** `registerFinderReader`. `finder.pages` fetches for at most 3 prospects a run; `finder.read` then asks the AI about at most 2 at once (an answer takes several seconds, and a slice has 14). States `found → reading → read`, `unreadable` or
`refused`. Killed: read again.

**Q39.602 Which pages.** The first page, then at most 3 whose address or link text says contact, about, services or legal notice, in five languages (the words are a
data file, `reading/data/page-words.json`: the check `no-crm-code` refuses "contact" in code and does not read `.json`). Never a login, a search, a basket, a file.

**Q39.603 Pause.** `finder_host_slot(host_hash, 2000)` before each request, over all tenants; more than 5 s to wait: this prospect later. Rows older than a day are removed.

**Q39.604 Who we are.** `VanyreFinderBot`, a name of its own in the user agent and for robots rules (`robotsRules` and `readPage` get the name as an optional argument; the knowledge crawl stays as it is), so that a site can refuse lead finding alone. Refused (401, 403, 429, a challenge page): `unreadable`; no second try while the prospect's row lives (28 days), no other
address, no browser.

**Q39.605 Without AI first.** From text and structured data: general e-mail addresses with page and day (evidence), telephone numbers, postal address, company
number, legal ending, languages. A named address is not kept, not even in the page text: it is replaced by a mark before anything is stored.

**Q39.606 The AI task `finder.read`.** `mayCost` with the purpose the port was called with (`work`, or `suggest`) before, `settle` after. One call per prospect: the pages as data, the plan's questions, and three fixed ones: does the page refuse advertising, what does
the business do in ten words, what legal form does it name. Answer: `yes`, `no` or `unknown`, each with a quote. Code keeps an answer only when `quoteIsOnPage` finds the quote; no quote: `unknown`. **A quote shows that the words stand
there, not that the answer follows from them**, so nothing that opens a door rests on an answer: the legal form read by the AI can only become stricter (`sole_trader`, `unknown`). Output with a person's name is cut to nothing.

**Q39.607 "No advertising".** A phrase of the list (five languages): `siteSaysNo`, state `refused`, and `recordStop(keys, 'site', null)`. A "yes" of the AI, **with or without a quote**: `siteSaysNo` and `refused` for this
tenant, no stop for others; when its quote is on the page, also `quietBusiness(keys, 12 months)` for all.

**Q39.608 Result.** `finder_prospects`: `email`, `phone`, `legal_form`, `evidence`, `answers`. Norway: `registerFormOf` when still unknown. Page text is
emptied in the same transaction.

**Q39.609 A page that gives orders.** `looksLikeInstruction`: the page is left out and noted. The task has no tool and can write nothing but its answer.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF6 | quotes on the page 100 %; right answers ≥ 90 %; names returned 0; on 100 stored sites | `node tools/kpi/finder-read.mjs` |
| Two requests to one host closer than 2 s, 20 workers | 0 | `pnpm test packages/server/test/finder/reading` |
| AI cost per prospect read | recorded; no target | the same command, `--cost` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

Script-only sites, paid lookups, other sources, people.

## Decisions taken by default

1. Four pages, not sixty: what a letter needs stands on them, and cost and load follow the number.
2. No shared cache of pages between tenants: 14 days between two approaches make it rare that two read the same site in one week.
3. The model stays the default until a live report shows that a cheaper one keeps KLF6.
4. If the check `automations-registered` of part 44 is in `main`, the task gets an exception there that names TLFV.

## Screens for later

None.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. No Fable step.

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFWS01 | 100 stored, invented sites with the right answers | test | `test/finder/sites/`; 15 of them hostile, 10 refusing advertising | Opus high | Opus high | KLF6 |
| TLFWS02 | Migrations 3925, 3926; the pause per host | build | `finder_host_slot`; 20 workers | Opus high | Opus high | Q39.603 |
| TLFWS03 | Which pages | build | `reading/pages.ts` | Sonnet medium | Opus high | Q39.602 |
| TLFWS04 | Reading with the crawler of `main` | build | `reading/fetch.ts`, own store; robots, refusals | Opus high | Opus high | Q39.601, Q39.604 |
| TLFWS05 | What needs no AI | build | `reading/plain.ts`; names removed before storing | Opus high | Opus high | Q39.605 |
| TLFWS06 | The task `finder.read`: prompt and settings | design | prompt, output shape, cases (permission, injection, canary, quality) | Opus high | Opus high | Q39.606, Q39.609 |
| TLFWS07 | The task in the run, cost | build | `reading/ask.ts`; `mayCost`, `settle` | Opus high | Opus high | Q39.606 |
| TLFWS08 | No advertising, legal form, result | build | `reading/finish.ts` | Sonnet medium | Opus high | Q39.607, Q39.608 |
| TLFWS09 | Hostile pages | harden | an agent that did not see the work writes 20 more | Opus high | Opus high | Q39.609 |
| TLFWS10 | KLF6 | test | `tools/kpi/finder-read.mjs` | Opus high | Opus high | KPIs |
| TLFWS11 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
