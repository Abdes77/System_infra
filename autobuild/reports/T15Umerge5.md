STATUS: DONE

# T15U: merge of T15I faa02365d (M1) and of main 13d894911 (M2)

- M1 `755752d7f`: parents `a2212271a` (T15U) and `faa02365d` (T15I). Two merge bases: `5067f0a71` (main) and `757f40282` (T15I as merge 3 took it).
- M2 `daa95fc0f`: parents `755752d7f` and `13d894911` (main). Base `5067f0a71`. It also holds one repair that belongs to M1 (the catalog test, below), so **M1 alone is not a base to work on**.

The first half (M1, M2) was made by reading, editing and comparing, in a worktree of its own. **Nothing was installed, typechecked, migrated or tested in it; that was done in the second half, at the end of this file.** What did run: the checks that need no packages, and `biome check`
on the changed files (the program of the main checkout, only reading). Both are listed at the end.

## M1: conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/plan.json, state.json, steps/**, side/**, handoff/T15I | as on this branch. T15I's plan, state, step briefs (T15IS17b too), `steps/NEEDS.md`, `t15i-checks.mjs` (one word differs) and drafts stay out |
| autobuild/reports | T15I's 14 new reports came in (T15IS07, 09, 10, 12, 13, 15 with reviews; T15Imerge6 and 8) |
| autobuild/FINDINGS.md, FABLE_OWED.md | both sides. The row of T15IS06 stands once, in T15I's newer text ("done as required") |
| autobuild/kpi.json, docs/acceptance/suites.json | not T15I's readings (its K1 reading stands in its reports and in docs/KPI_LOG.md); M2 puts main's |
| docs/DECISIONS.md | T15I's section in T15I's text, then T15U's. The lines `2dfec6a9…` and `a96925a0…` of permissions.md were in both and stand once |
| docs/KPI_LOG.md | both |
| docs/OPEN_QUESTIONS.md | 102 questions; C15I-1 in T15I's newer text; C15U-1 to C15U-5; T15I's sentence that C15I-1 is open now names the five of T15U too |
| api-contract contract.test.ts, config features.ts | main's order, then `invoicing.core`, `finance.tax_provider` (T15I had put its key before two of main's) |
| db schema/tenant.ts, tenant-tables.test.ts, server-admin export-columns.ts | this branch's (T15I added no table) |
| i18n en.json, ar-XB.json, assistant/locales/en.json | T15I's texts, with this branch's `accountRef` |
| assistant/rules/invoicing.ts, card.ts | **T15I's.** `documents.post` is `always` with a card (merge 4 had `never`); credit and the three payment rows are new |
| invoicing/reaction.ts, events.ts, jobs.ts | T15I's. The function is `invoicingReact`; `invoicingReacts` is gone |
| server-admin crm-upgrade-today, crm-upgrade-quote-lines tests | T15I's: they pass the real `draftRev` as main's do; ours always sent 0 |
| server-admin restore/record-version.test.ts | this branch's: it holds both sides' cases |
| server assistant/grounds.test.ts | T15I's: stricter (it names the three typed tables) and it fills the payments |
| billing-stage/matrix.test.ts, isolation-inputs/types.ts, isolation/world.ts | both. The line's text is T15I's "service" |
| tools/contract-frozen.json | the hashes of the merged files |

## M2: conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/kpi.json, docs/acceptance/suites.json | main's, whole |
| autobuild/FINDINGS.md, docs/KPI_LOG.md | main's lines, then this branch's |
| docs/DECISIONS.md | main whole, then the sections T15I and T15U; three `- T15U merge 5` lines at the end |
| docs/OPEN_QUESTIONS.md | 103 questions: main's new C46-1 with our six |
| contract.test.ts, feature-keys.ts, features.ts | main's `intake.documents`, `assistant.share`, then our two; 111 keys, the same order in all three (compared) |
| db client-role.extras.json, tenant-tables.test.ts | both; counted from the merged manifest: 68 `restore`, 74 `keep`, 8 `guard`, 9 `transient`, 2 `counter`, 161 in all |
| i18n en.json, ar-XB.json, assistant/locales/en.json, card.ts | both |
| server/src/testing.ts, test/billing/support.ts | both comments (`finance.periods` once) |
| tools/seed/crm-seed.test.ts | both imports; main's undo block |
| tools/contract-frozen.json | the hashes of the merged files |

**Contract lines.** New merge lines for `permissions.md` (`ec89630e…`: 54828cf9 with 41d8bd72) and `tenancy.md` (`4eb2fc22…`: d1686e92 with 14235770). `records.md` is main's file. The line `a96925a0…` is a
change record now, because a merge line of main also names 5d1f92e1 as a parent; its review is `autobuild/reports/T15Umerge5.review.md`. **`frozen.mjs --reviewed` stays red until that review exists and names `docs/contracts/permissions.md`.** All it reports today is that missing file.
Compared word by word with main: permissions.md adds three importers with their sentences ("twelve" entries, 12 in the list), tenancy.md the two exceptions of §1.4.

## What slipped through without a conflict, found and repaired

1. `packages/config/src/feature-keys.ts` had `invoicing.core` twice after M1.
2. The three catalogs had the group `invoicing` twice (merge 4's titles and T15I's). T15I's stays; no key is there twice in any object.
3. `invoicing-upgrade.test.ts` (T15I) builds "the version before invoices" from a list that lacked T15US05's five customer fields; they would have been in the old version already. They are in the list now.
4. `packages/runtime/test/invoicing/invoicing.test.tsx` (T15I) reads every entry of `packages/server/src/invoicing` as a file: `us-tax` is a folder, so it would have thrown; and the four codes of `tax-transaction.ts` have no text.
   It reads files only now and leaves `tax-transaction.ts` out. A new case proves that nothing but that file uses `us-tax/`, and that no procedure uses either. The rest of the case, run by itself on the merged code: no code without a text, no text without a code.
5. `reactions.test.ts` had two groups `invoicing`; both sides' cases stand in one.

## Lists checked

- **Tables:** all 161 have a row factory; T15U's and T15I's have their export columns; no table is twice in the Drizzle schema; `client-role.extras.json` has 277 lines, none twice.
- **Migrations:** 276 files, no number twice. Main brings 3110 to 3114; this branch 1520, 1521, 1540 to 1544.
- **"Every statement names the tenant itself"** (T15I, part 15 case 8) also reads our `tax-waits.ts`: run by itself, 20 of 20 tables read, none open.
- **Imports:** a script looked up every named import of the changed files. Nothing of this branch's files names an export that is gone.
- **Main's new rules:** `region-sweeps` and `job-account` are green. **Undo blocks:** none is owed. `vitest.config.ts` finds the reason in each new file that changes something process-wide (`vi.mock`, `process.env.NODE_ENV`,
  `…ForTests(`, `registerInvoicingJobs(`), and such a file gets a process of its own; an undo block would only make it faster. By reading; `tools/test/vitest-projects.test.ts` has to confirm it.
- **`settles`** (main's new account): no job of T15U or T15I needs it.
- **Lines a side added that the result lacks**, by script for every file both sides changed (52 in M1, 53 in M2): the superseded texts, counts and titles named above, and readings of `kpi.json` and `suites.json`. Nothing had to be restored.

## What must still be run, in this order

(Written by the first half. Points 1 to 5 are done, see "Second half"; 6 and 7 are open.)

1. `pnpm install`; commit the lock file if it changes. It is main's with one entry of ours (`@erp/ledger` of packages/server).
2. `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate` twice, `--target test`, `--target split`; `pnpm check:migrations`; `pnpm seed:templates`.
3. `pnpm contract:record` (expected: nothing to record), `node tools/checks/frozen.mjs`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. These checks have not run here because they need the packages: imports, literal-text, feature-keys, quota-sites, contract, public-api, settings-docs, knowledge-door, json-types, ai-tasks, ai-catalogue, assistant-actions, experiments-imports, site-script, markers, selftest.
5. Tests by folder, first where the two tracks and main meet:
   - packages/db, config, i18n, api-contract, permissions, records/test/documents, jobs
   - packages/runtime, packages/blocks (T15I's hook; the repaired catalog test)
   - packages/server/test: invoicing, assistant, finance, isolation (regions.test.ts too), billing-stage, billing, export, procedures, inbox, record-jobs, jobs, share, regions, crm-*
   - packages/server-admin/test: invoicing-upgrade, crm-upgrade-*, restore, lifecycle, export-delete
   - tools/seed, tools/test, tools/checks; packages/intake
6. The full `pnpm verify`. From its report the **count baseline**: `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` (added tests only), then `--write`. The baseline in the tree is main's.
7. K1, K2 and K4 (five migrations), then the browser suites. K1's world is larger now (a US entity, a posted invoice, a payment).

## Where the next two steps meet this merge

Tried on this tree with `git apply --3way` and undone; nothing of it was taken in.

**T15US05a** (compared with the uncommitted files of the main checkout on 30 December):
- All of its code goes in without a conflict. In `invoicing/jobs.ts` plain `git apply` fails (the comment above `account` is T15I's now); with `--3way` it is clean.
- **DECISIONS.md and RUNBOOK.md conflict** (both ends): keep both.
- To read again, because main changed the same functions: `run.ts`, `decide` (main lets a job that `settles` run for a closed tenant; `without` is read further down, and a closed tenant is a doubt in `gate.ts`, so its jobs are queued; that fits);
  `drain.ts` and `lane.ts` (`build` still exists in both; `drainOnce` now serves only the databases of its region); `queue.ts` (main's part is the list of databases, ours the queue data).
- "Another build alive" (`liveBuilds`) is counted per tenant database, so each region judges for itself.
- KINB9: main took up the test again (TS7B, TVSP2). Measure anew after the merge; T15U-F2 stays open until then.

**T15US06**:
- **One conflict, in `calculate.ts`,** at the import of `load.ts` and in the body of `calculateInvoice`. T15I computes through `computeDocument` now (post.ts), which knows what a credit note credits; T15US06 still calls `computeInvoice(input)`. Keep T15I's reading and its check of what the caller may see, then:
  `byProvider = loaded.input.engine.name === 'provider'`; `unstoredIssues` with its policy; for the provider `providerFigures(ctx, { input: loaded.input, language: loaded.language }, deps)`; otherwise `computeDocument(…)` and `unknown(figures)`. The rest applies cleanly.
- `recalc.ts` also computes through `computeDocument`. A provider draft must still end there with its nets and without totals, or T15US11's note "T15US06 already writes the line nets" is untrue.
- **The catalog test turns red with this step, rightly.** `tax-provider-engine.ts` brings 11 codes without a text: `credit_not_ready`, `answer_mismatch`, `provider_unavailable`, `invalid_address`, `provider_not_registered`, `tax_date_out_of_range`, `provider_rejected`, `tax_provider_off`, `invoicing_not_upgraded`, `tax_facts_hidden`,
  `provider_account_missing`; `calculate.ts` adds `tax_waiting`. The codes of `us-tax/` become reachable too: `invalid_region`, `unknown_region`, `invalid_postal_code`, `unknown_tax_class`, `negative_line`, `amount_not_supported`, `quantity_not_supported`.
  "Owns" needs `packages/i18n/locales/{en,ar-XB}.json` (group `invoicing.issue`) and `packages/runtime/test/invoicing/invoicing.test.tsx`: read `us-tax/` as well, name the internal words (`not_registered`, `ask_first`, `tax_date_window`, `us_export`, …) in `NO_CODES`, and change the new case.
- `calculate.test.ts`: its one set-up change applies cleanly. T15I's newer tests (credit, payments) compare figures too: `taxPending` must stay absent for the engine `pack`, as the patch has it.

## Briefs that no longer match

- **T15US07**
  - "Built now, without T15I step 13", "Credit notes are not built" and "Left for the merge of T15IS13" are out of date: T15IS09, 10 and 13 are in. Once the output of `documents.post` is a union, `packages/runtime/src/data/invoicing.ts` hides it behind a cast (`as Promise<RecordRow>`), so no typecheck would say it.
    So the hook member `post` (packages/blocks/src/hooks.ts), the runtime, its type test and the texts of the new codes move from T15US11 into **this** step; packages/blocks, packages/runtime and packages/i18n leave "Do not change".
  - `preparePosting` and `post` compute through `computeDocument(types, header, source, loaded, inputOf)`; `customerOn` is read for an invoice only (`beside`), and `linesRead` compares the lines. The provider call goes between `loadInvoiceContext` and `computeDocument`. Credit notes of a provider company stay refused until T15US09.
  - `assertExpected`, `forPoster` and the comparison of `expectedTotal` exist and run before the change and in it. The handler already refuses a call of the assistant without `expectedTotal`.
  - The assistant's row of `documents.post` is `always` with a card, not `never`. A waiting answer must be said to the model as "not posted yet"; look at `about` and at `run.test.ts`, which expects a posted invoice.
  - system-importers.allow.json has **twelve** entries, not eleven.
- **T15US08**: twelve entries, not eleven. The sentence "Since T15IS06 it holds …" of permissions.md §6.2 is T15I's newer one, with credit notes and payments. `accounts.test.ts` has main's `settles`; `waits` is still right for the retry. The schedule runs per region by itself; never walk the tenants with `sweep_tenants`.
- **T15US09**
  - `credited` is read by `creditedInvoice` in **post.ts**, not in load.ts. `computeDocument` is the one place through which calculate, recalc and posting compute, so the provider's branch belongs there, before `computeInvoice`; `creditAmounts` is called in `decideCredit` of compute.ts.
  - `creditedInvoice` keeps one line per `posted_tax_code`. With `US_ST` at two rates the second would replace the first, so the provider's branch reads `CreditSource.lines` and `.taxes`, never `.credited`.
  - `preparePosting` refuses every engine but `pack` before it looks at the kind (`tax_engine_missing`); point 2 has to come before that.
  - The ship-to: the list `BUYER` has eight columns and neither `buyer_region` nor the other three of 1540. It serves the draft (`COPIED`) and the posting (the write of the header), so the additions go there; by reading, both pass over a column the type does not map (prove it with the older template). `creditIssues` compares country and VAT number only: add the region.
    `seesCopied` and `READ_OF_CREDIT` need the new columns as well, or a hidden region would be copied.
  - `documents.credit` has its assistant row; none is owed.
- **T15US10**: use `invoicingReact`. `invoicing.document.posted` is also sent for credit notes. `FOR_THE_JOB` in the catalog test names `tax-transaction.ts`; the codes of the new job file in `src/jobs` are not read there.
- **T15US11**: the hook, runtime and texts are T15US07's now; `useCalculation` and `quoteTax` stay here. `InvoicingCalculation` in hooks.ts needs `taxPending` and `jurisdictions`. The runtime keeps calculations in the cache and reads them again after each save (`calculationPrefix`), so `quoteTax` must be no query. The row `calculate` of the assistant is T15I's text now and must still change.
- **T15US12**: K1 cases 8 to 11 and K2 cases 4 to 6 are there. The world has `postedInvoiceId`, `invoicePaymentId` and `usEntityId`. Case 8 of T15I reads the SQL of every file in `src/invoicing`: each table of a new statement needs `tenant_id = $1::uuid`. A US payment case is not in the brief: add that `payments.list` of A never shows B's.
- **T15US13**: payments are written now, and `RETAINED_ON_DELETION` is still empty (T15U-F1, T15IS17b): a deletion keeps the US invoice and loses its payments until T15IS17b is built.
- **T15US14**: the role `finance` exists; `documents.credit` and the payments can be part of the walk (a paid US invoice).
- **T15US15**: the baseline of the counts is main's of 29 December. T15I is still to build T15IS16, 16b, 17, 17b, 18, 19 and 20, so its archive is not there. The regions add a second deployment: `Deploy:` names the tenant databases of both.
- **T15US16**: T15IS20 has not written its section yet. The two sentences "none of them is built" and "the tax provider (T15U) computes" stand in the merged docs/ARCHITECTURE.md; so does T15D's "No procedure posts a document yet" (merge 4's report).

## Commands

| Command | Result |
| --- | --- |
| `node tools/checks/frozen.mjs` | ok, 54 files |
| `node tools/checks/frozen.mjs --reviewed` | red for one reason: the review of this merge does not exist yet |
| region-sweeps, job-account, migrations, no-crm-code, layout, pins, db-access, auth-imports, no-eval, url-can-parse, staff-jobs, logical-css, design-colors, claude-md, ci-workflow, runbook, env-example, `pending --none`, e2e-gate, notify-only, egress-only, record-tables, log-tables, rollup-importers, connector-call-sources, `findings --report` | ok each |
| `biome check` on 57 files of M1, 41 of M2, and the repaired test | no error |
| the proofs of `waits_for` in plan.json for T15US06, 07, 08, 09, 11, 12 | each holds; T15US15 and T15US16 still wait |

Deviations: `t15i-checks.mjs` and `NEEDS.md` of T15I stayed out, so `checks retention` on this branch still names the step by its old number.

## Second half: T15US05a and main 287ac68c80 (30 December 2026)

- M3 `bfaf18254a`: the reviewed step T15US05a, `2283e0201f`, onto the branch that already held its code (`322bf4a2ca`, `e4038a52b9`).
- M4 `52ea255bf8`: main `287ac68c80` (TIMPVG and TIMPVM, repairs 16, TUI05). Base `13d894911`, 816 files; both sides changed 19 of them.

### M3

- `docs/DECISIONS.md`: the lines of T15US05a stand once, then the line on the gates (order 1031). `autobuild/state.json` and `T15US05a.review.md` are 2283e0201f's; `T15US05a.md` was the same on both sides.
- `packages/jobs` is byte for byte what git joins from M2 and 2283e0201f without a conflict. Beside the reviewed code it holds main's lines only: the account `settles`, the databases of a region, and the undo blocks of the tests.
- `settles` and `gated` meet in `run.ts` and `gate.ts`: a closed tenant is a doubt for the gate, so its job is queued and the runner decides. `gated` needs the account `records`, so no job is both.

### M4: conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/FABLE_OWED.md | both: T15I's rows, then the sections of TIMPVG and TIMPVM (behind them the rows would fall into TIMPVM's table) |
| autobuild/FINDINGS.md, docs/KPI_LOG.md, docs/DECISIONS.md | main's lines, then this branch's |
| api-contract contract.test.ts, config feature-keys.ts, features.ts | main's three `intake.*` keys, then `invoicing.core`, `finance.tax_provider`; the test's title names all |
| i18n en.json, ar-XB.json, init.ts, i18n.test.ts | both groups: `invoicing`, then `views` |
| runtime/src/data/cache.ts | main's `readAfterWrite`, and in it our line that reads the figures of an invoice again. So a write made offline refreshes them too when it lands; before the merge only `rereadType` did |
| tools/seed/index.mjs | our sentence on document tables, then main's workspace `nordic`. It is seeded through `seedCrmTenant`, so it gets no records of document tables either |

`kpi.json` and `suites.json` are main's. `pnpm-lock.yaml` is main's with our one entry; `pnpm install` changed nothing.

### What broke without a conflict

Nothing. Looked for by script: keys that stand twice in an object (all catalogs, kpi.json, suites.json, the frozen manifest: none); lines a side added that the result lacks, over the 19 files (only the lines rewritten in the
test's title and in `cache.ts`); migration numbers (276 files; `0646` is there twice in main itself, `0646_limits_text` and `0646_limits_zero`). The typecheck, `pnpm check` and the hand-kept lists in the tests found nothing more.

### Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | lock file unchanged |
| `pnpm db:setup`; `db:migrate` twice; `--target test`; `--target split` | 0 | 8, 0, 8 and 9 files applied to the databases that were there; 276 to a new `erp_test` |
| `pnpm check:migrations`, `pnpm seed:templates` | 0 | 276 files; template unchanged |
| `pnpm contract:record`, `frozen.mjs`, `frozen.mjs --reviewed` | 0 | nothing to record; 54 files, reviewed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0 | selftest 256 fixtures of 46 checks |

Tests, by `vitest run` on a new `erp_test`, one run after the other. **No test was red, none was changed, no limit was raised.**

| Run | Files | Tests |
| --- | --- | --- |
| packages/db, config, i18n, api-contract, api-contract-admin, permissions, jobs, records/test/documents, tax, ledger, country-packs, intake; tools/seed, test, checks | 537, 1 skipped | 42698, 3 skipped |
| packages/runtime, blocks, builder | 343 | 7498 |
| packages/server/test: invoicing, assistant, assistant-files, finance, billing-stage, billing, export, record-jobs, jobs, share, regions, permissions, money, crm-* | 175 | 4515, 1 skipped |
| packages/server/test/isolation | 89 | 4710 |
| packages/server/test/inbox | 62 | 925 |
| packages/server/test: procedures, intake, connectors | 238 | 9612 |
| packages/server-admin/test: invoicing-upgrade, crm-upgrade-*, restore, lifecycle, export-delete, boundary, contract | 62 | 773 |
| apps/client, apps/admin, packages/ui, api-contract, intake-files, server/test/workflows/check-draft-rights | 138 | 3309 |

- **KINB1: green.** 0 lost, 0 twice, 0 in a wrong tenant; to the stored record p95 1273 ms. Its tenants have `invoicing.core`, so its 150 runs of `invoicing.recalc` are right.
- **KINB9: green.** p95 5349 ms (target 8 s), 0 missing, 0 double. One run on a quiet machine, so it does not close T15U-F2, which is about a test that is red now and then.

**Count baseline.** `tools/test/count-baseline.json` is main's with the files of these runs written new (each by `count.mjs --write`, then joined by file): 3466 files, 152466 tests, 87 skipped. 132 files are new, 67 have other counts or titles,
many of them TUI05's, which main's baseline lacked. Compared again with each run: beside the files that were not in the run, no difference. GitHub's full run has to confirm it for the folders not run here.

### Still open

- The full `pnpm verify` (on GitHub), with the packages and folders not named above.
- K1, K2 and K4, the browser suites and `test:a11y`: not run here.
