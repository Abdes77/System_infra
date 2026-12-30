VERDICT: APPROVED

Independent review of T15I's merges 6 and 7, judged together at 369b71d94a against main c235e15c79 (merge 6: 69095828b2, d96691a599, 929c723e00, brought in by bc3fd7eec9; merge 7: 716d2830a1 with the repairs 5d48540099, brought in by 369b71d94a). The join is complete: nothing of either side is lost or doubled, and no change to the commits is needed before they go on. Two findings are proven by runs; neither holds up the merge, and the first is owed before anything calls the assistant's runner with `confirmed`. What is not proven here stands in its own section.

## Findings

1. **A posting without a total goes through the assistant's runner once it is told `confirmed`.**
   - Where: `packages/server/src/procedures/invoicing.ts` lines 76 to 78 (the handler of `post`), `packages/server/src/invoicing/post.ts` line 238 (`assertExpected` answers at once without a total), `packages/server/src/assistant/rules/invoicing.ts` lines 27 to 41 (the row).
   - Run (a test written for it on a real invoice of the isolation world, removed again): the card of a call without `expectedTotal` is `hidden`, for the owner and for a member whose role hides the field `total`. `runAction(ctx, 'invoicing.documents.post', { id, expectedVersion, commandId }, 'confirmed')` as that member answers `ok`, and the invoice is posted with the number INV-2026-000001.
   - So the sentence of hand-back 7, "a call without `expectedTotal` has no card, so it cannot be confirmed", is held by no code of this tree. It rests on the caller of `runAction`, which is not built (nothing under `packages/server/src` calls `runAction` or `cardOf`), on design part 46, D5 (a proposal whose card is hidden expires) and on `docs/contracts/permissions.md` §5.7.
   - Consequence: none today, no path reaches it. Once a caller exists, one fault there posts an invoice whose amount nobody saw, and a posting cannot be taken back.
   - Weight: should; owed before the first caller of `runAction` with `confirmed` is merged. It does not hold up this merge.
   - Smallest repair: the handler of `post` refuses a call with `context.toModel === true` and no `expectedTotal` (`VALIDATION`, path `expectedTotal`), with one case in `packages/server/test/assistant/run.test.ts` that sends such a call as `confirmed` to the real handler. The rows hand-back 7 plans for `payments.record` and `documents.credit` want the same.

2. **No test holds that the card of a posting reads the invoice with the caller's own rights.**
   - Where: `packages/server/src/assistant/names.ts` line 348 (the kind `invoice`); `packages/server/test/assistant/card.test.ts` lines 620 to 641.
   - Run: with the invoice read as the system in `names.ts`, `card.test.ts` stays green (39 of 39); only `packages/permissions/test/contract/system-importers.test.ts` turns red, because the fault needs the import. The case of the member who may not read invoices passes for another reason: the label of the kind is read through the caller's types.
   - The code itself is right. A second test written for it and removed again shows: a role with the kind, the company and the day of the invoice hidden gets a card with the buyer and the total only; a role with the buyer's name hidden gets no card.
   - Weight: low. Smallest repair: that case in `card.test.ts` (a role that reads invoices with `buyer_name` hidden gets `hidden`).

## The eight points

1. **Restore.** `packages/server-admin/src/restore/swap.ts` and all of `packages/records/src` (`links.ts`, `history.ts`, `documents.ts`, `rights.ts` among them) are byte-equal to main's, so the questions of hand-back 6 about the order under the lock and about `planOf` are main's own, reviewed there. T15I adds two entries to the manifest and one to `versions.ts`.
   - `invoicing_payments` is `guard`. A test written for it and removed again: a payment added after the check ends the run `failed`, `changed_since:invoicing_payments`, nothing applied, the payment still there. Every write of a member goes through `commitChange`, which holds the tenant's lock shared, so the swap's exclusive lock waits for it and `guardsChanged` then sees it.
   - `invoicing_settings` is `restore` with an empty form in `versions.ts` line 61: unchanged since merge 5, where it was judged; `record-version.test.ts` passes.
   - The restore folder: 235 of 235.
2. **`invoicing.recalc` as `account: 'records'`: right.**
   - Main's comparable jobs are `records` too (`packages/server/src/jobs/accounts.ts`: `formula.recompute`, `formula.recalc`, `records.links.apply`, `totals.sync`, "derived values stay true to the records"). As `waits` its event would stay open in the outbox while the account is shut; as `drops` a draft would keep wrong amounts for good.
   - A test written for it and removed again: in a `restricted` and in a `shut` account the job writes the figures of a draft (20000, 5000, 25000, one tax row), the invoice stays a draft without a number, VIES is not asked, no event stays open.
   - The feature `invoicing.core` still decides whether it runs at all (`recalc.test.ts`, "everything while the feature is off").
3. **Assistant rows.**
   - `documents.post` and `settings.set` are `always`: `runAction` answers `NOT_APPROVED` for `none` and for `permit`, also on the real invoice. So the assistant cannot post without the person's yes.
   - With a total named: another total is `CONFLICT` `stale_version` and the invoice stays a draft; for a member whose role hides `total`, a right and a wrong total both answer `hidden_field`.
   - With no total named: finding 1.
   - The card of a posting tells nothing the caller may not see (finding 2, second run). `documents.calculate` is `read` with grounds `overflow`; `settings.get` is `read` with grounds `none`, as main's `finance.tax.settings.get`.
   - `invoicingReact` answers for `rt_invoice` and `rt_invoice_line` only, which is what `recalcInvoices` acts on (`recalc.ts` lines 336 to 339).
4. **`export-columns.ts`.** Both lists equal the columns of the catalog (read with psql; `export-secrets.test.ts` green). No secret, no hash, no staff id: the bank accounts are the tenant's own, `created_by`, `voided_by` and `updated_by` are members. A test written for it and removed again exports a real archive: the tenant's payment and settings are in it, nothing of a second tenant's payment, settings, id or invoice id, and nothing of the two tables is left out. T15D's five tables are main's lines, unchanged, with main's own archive test (green).
5. **Lines follow the parent: no role of the template can change a line whose invoice it may not change.** The only invoices `sales` may not change are posted ones, and there the document guard of the record store refuses, not the role. A test written for it and removed again, as `sales`: a new line on a posted invoice (API and API key) and a line moved onto it (API and CSV upsert) answer `document_posted`; the `viewer` writes no line (`FORBIDDEN`); `sales` changes a colleague's draft and its line alike. A tenant that makes a role "own invoices only" must give the lines `via` with `action: 'update'` itself; the template has no such role.
6. **Registries and frozen files.**
   - Automatic deletion: main's `packages/server-admin/src/lifecycle/delete.ts` (equal main) now ends `posted_documents` for a tenant with a posted document, so point 7 of hand-back 6 is settled. A deletion by staff still keeps no invoice and no payment (`RETAINED_ON_DELETION` is empty): T15D's step S5a, as noted at merge 5; `t15i-checks.mjs retention` exits 1 with its two waiting lines.
   - Limits of 0: the invoicing code reads no stored limit (the job passes `limits: {}`).
   - Permission matrix, isolation inputs and jobs, table lists, client-role grants: all green, see "Ran".
   - Frozen contract files changed against main, each by its full path:
     - `docs/contracts/tenancy.md`: main's text plus one clause of §1.4 (`tenant.invoicing_payments`: `SELECT, INSERT, UPDATE` only). Right; the grants in the database agree. Hash a3c5af29..., line 15527 of `docs/DECISIONS.md`.
     - `docs/contracts/permissions.md`: main's text (with its new §5.7 and the `action` of a link rule) plus `post.ts` and `recalc.ts` in §6.1, "eleven" and their two sentences in §6.2. Right. Hash a96925a0..., merge line 15531 of 2dfec6a9... (ours) and 5d1f92e1... (main's).
     - `packages/permissions/test/contract/system-importers.allow.json` and `packages/permissions/test/contract/system-importers.test.ts`: ours of T15IS06 and T15IS08, eleven entries; main never changed them; lines 15510 and 15511; the test passes.
     - `tools/contract-frozen.json`: main's hashes and these four.
     - `docs/contracts/records.md` and `docs/contracts/configuration.md`: byte-equal to main's.
   - The words added to the two documents are exactly those of T15I before the merges (same word difference against 3e9fce74e and against c235e15c79). Each join was read word by word against both parents at 69095828b2 and 716d2830a1: a union, no sentence changed. The hashes at each commit are those the record lines name.
   - `node tools/checks/frozen.mjs`: ok, 54 files. `--reviewed` complains only that `autobuild/reports/T15Imerge6.review.md` does not exist: lines 15490, 15493, 15526 and 15527 of `docs/DECISIONS.md` name it, so this report belongs there.
7. **Tests changed by the merges: none weakened.**
   - `card.test.ts` lines 381 to 384: an amount of an input counts as shown when the card shows it as a money value. It widens nothing for other values, and a money row does show both parts.
   - `grounds.test.ts`: the assertion "every type is in the one record table" now names the three invoice tables and reads their rows too, so more is looked for.
   - `world.ts` "work" to "service": the old text was the beginning of the workflow's name, and the test looks for texts with `includes`.
   - `run.test.ts`: main's case over four paths, same assertions. `isolation-inputs/invoicing.ts`: the posting now sends the total. `recalc.test.ts`: `account` added. `tenant-tables.test.ts`, `contract.test.ts`, `billing-stage/matrix.test.ts`: counts and lists of both sides.
   - `crm-upgrade-quote-lines.test.ts`, `crm-upgrade-today.test.ts`: the template is sent in parts of `DRAFT_OPS_MAX`; no assertion changed.
   - `not-compared.test.ts` is main's.

## The join as a whole

- `git diff c235e15c79 369b71d94a` outside `autobuild/` is 125 files. Against T15I's own work before the merges (`git diff 3e9fce74e 897da37f13`, 102 files under `packages`, `tools`, `templates`, `apps`, `docs/contracts`):
  - 92 files carry exactly the same changed lines;
  - 8 differ in explained lines only: the counts in `tenant-tables.test.ts`, the title in `contract.test.ts`, `account` and the reaction in `jobs.ts`, the reaction in `events.ts`, the list of reads in `billing-stage/matrix.test.ts`, `recalc.test.ts`, `isolation-inputs/invoicing.ts`, one word in `world.ts`;
  - `tools/contract-frozen.json` differs by the hashes;
  - 19 are new for main's rules (assistant rows, names, card, reactions and their tests, both catalogs, `export-columns.ts`, the two upgrade tests);
  - `not-compared.test.ts` no longer differs from main.
- Documents: against main only additions (ARCHITECTURE 4 lines, DECISIONS 164, KPI_LOG 6), the heading of OPEN_QUESTIONS, and the two words of `docs/design/part-40.md` judged at merge 5.
- Every registry that names T15D's tables or `finance.periods.lock` was compared with those that name ours: nothing is missing but what the later drafts bring.

## Not proven here

- Full `pnpm verify`, K1 to K7, browser suites, split, legacy and replica variants: not run, as ordered.
- `deploy-build` and `selftest` of `pnpm check`: not run (the first cannot pass on a side port); the other 44 checks are ok.
- The rest of `packages/server` and `packages/server-admin`, and blocks, builder, runtime, ui and the apps: neither tests nor typecheck here.
- The makers' claims on migrations from an empty database and on `pnpm seed`: read, not repeated.
- That jobs started by the job's own record events (workflows, webhooks) ask the stage themselves: read in `accounts.ts`, not run.
- A CSV import that creates a line on a posted invoice: my probe failed on a missing price before it reached the guard, so it decides nothing; the API, the API key and the CSV upsert do.
- The later drafts on this head: not looked at.

## Ran

Checkout `/tmp/claude-0/s/480082591437/scratchpad/rev6` at 369b71d94a, cluster of port 5437, tests through `node autobuild/steps/t15i-checks.mjs side pnpm test <paths>`, one run at a time (the short written tests beside a long run). No time-out in any run.

| Run | Result |
|---|---|
| `packages/server/test/assistant`, `assistant-files`, `invoicing` | 1,817 passed, 1 skipped, 43 files |
| `packages/server-admin/test/restore` (`.env.test` at 5437 for the run) | 235 passed, 26 files |
| server: `crm-template`, `crm-invoice-reach`, `crm-quote-lines`, `finance`, isolation `part-15*`, `not-compared`, `client-role`, `assistant`, `billing-stage`, `jobs`, `export`, `record-jobs/publish-unique`, both `inbox` KPI files, `permissions/builder-grants` | 554 passed, 33 files |
| permissions matrix `part-15*` and `actions`, `packages/permissions/test/contract`, config `templates`, `crm-roles`, `field-options`, `access-rules`, server-admin `crm-upgrade*`, `lifecycle`, `export-delete`, `tools/seed`, `packages/records/test/owner`, db `client-role`, `rls-catalog`, `tenant-tables`, both invoicing table tests, intake `headers` and `plan`, `api-contract` | 6,035 passed, 73 files |
| isolation `procedures*.test.ts` for `invoicing.` and `finance.` | 237 passed |
| `export`, db table tests, `jobs/accounts`, isolation `jobs` and `part-15-invoicing`, matrix `part-15-invoicing`, permissions contract, `api-contract`, `billing-stage/matrix` (first group) | 1,043 passed, 1 red: `staff.tenant_restore.run` of isolation `jobs.test.ts`, the machine's reason (`pg_restore` went to port 5432); with `.env.test` at 5437 it and two more cases pass, 3 of 3 |
| `tsc --noEmit` of `packages/server`, `packages/server-admin`, `packages/api-contract` | 0 each |
| `biome lint` of the 16 files the merges changed | clean |
| 44 checks of `tools/checks/index.json`, each alone | ok |
| `frozen.mjs`; `frozen.mjs --reviewed` | ok; the one complaint above |
| `t15i-checks.mjs balance`; `retention` | 0; 1 (waiting lines of a later step) |

Tests written for a point and removed again (each in the checkout, beside the test it was made from):

| Test | Result |
|---|---|
| lines of a posted invoice as `sales`, `viewer`, API key and CSV | passed; answers in point 5 |
| the job in a `restricted` and a `shut` account | passed, 2 of 2 |
| a payment added between the check and the swap | passed: `changed_since:invoicing_payments` |
| the posting card under roles with hidden fields | passed; answers in finding 2 |
| a posting through `runAction` on a real invoice | answers in finding 1 and point 3 |
| a real archive with a payment and settings of two tenants | passed |

Faults planted, one at a time, each taken out and the tree found clean after it:

| Fault | Kind | Caught by |
|---|---|---|
| `account: 'records'` removed from the job | registration | `recalc.test.ts` "is registered once", `jobs/accounts.test.ts` "names every registered tenant job", and my account test (the job answers `again`, no figures) |
| `invoicing_payments` as `keep` in `tenant-tables.ts` | money | 2 cases of `tenant-tables.test.ts`; my swap test (the run ends `done`) |
| the invoice of the posting card read as the system | permissions | `system-importers.test.ts` only; `card.test.ts` green (finding 2) |
| `documents.post` as class `write` | permissions | `run.test.ts` 2 cases, `rules.test.ts` 1 case |
| a posting card without a total (no `tools.hide()`) | money | `card.test.ts` 1 case |
| row-level security off on `tenant.invoicing_settings` (test database) | isolation | 3 cases of `invoicing-settings-table.test.ts`, case 8 of isolation `part-15-invoicing.test.ts`, `rls-catalog.test.ts` |
| `import './invoicing.ts'` out of the assistant's rules | registration | check `assistant-actions` (4 procedures without a row), `rules.test.ts` 2 cases, `run.test.ts` 2 cases |
| `registerRecordReaction('invoicing.recalc', …)` out of all three files | registration | check `assistant-actions` (2 files), `reactions.test.ts` 23 cases (everything then counts as reacting) |
| `assertExpected` compares the currency only | money | 2 cases of `post.test.ts`, "the total the poster was shown" |
| `invoicing_payments` out of `export-columns.ts` | registration | `export-secrets.test.ts`, and my archive test |

What my runs touched outside the tree:

- The red case of the first group started one `pg_dump` of `erp_test` on port 5432 (the test's own program, from `.env.test`), which ended at once; its `pg_restore` found no scratch database there. Nothing was written on that cluster.
- The fault with row-level security off let the table test change and delete settings rows of other test tenants in my own `erp_test` on port 5437; security is on and forced again, read back for both tables.
- The fault with `keep` let one restore of a test tenant go through in that database.
- `.env.test` is as committed. The folders my runs made in the checkout (`apps/client/dist`, five under `.tmp`) are removed; `git status` is empty; no process of mine runs.

## Read

- `/tmp/claude-0/s/480082591437/scratchpad/merge6.handback.md`, `merge7.handback.md` (again at the end, after it changed), `autobuild/reports/T15Imerge5.review.md`.
- The differences of all 28 files that are new or changed against T15I's own work; the whole difference against main for `packages/server/src/assistant`, the assistant's tests, the registries (`tenant-tables.ts`, `features.ts`, both `index.ts` of contract and procedures, `jobs/index.ts`, `testing.ts`, `client-role.extras.json`, `actions-oracle.ts`), `templates/crm/objects/roles.json`, the two upgrade tests, the restore tests, `isolation-jobs/records.ts`, `isolation-inputs/*`, the documents.
- `packages/server/src/assistant/card.ts`, `run.ts`, `names.ts` (reader, lines 85 to 150 and 228 to 366), `reactions.ts`, `rules/invoicing.ts`, `rules/types.ts` (repeat), `locales/en.json` (difference).
- `packages/server/src/invoicing/jobs.ts`, `events.ts`, `reaction.ts`, `recalc.ts`, `context.ts`, `post.ts` (lines 225 to 312), `settings.ts` (the save); `packages/server/src/procedures/invoicing.ts`; `packages/api-contract/src/contract/invoicing.ts`, `schemas/invoicing.ts`.
- `packages/jobs/src/account.ts`, `packages/server/src/jobs/accounts.ts`; `packages/server/test/jobs/accounts.test.ts` (the stage).
- `packages/server-admin/src/restore/swap.ts` (head and lines 596 to 720), `replay.ts` (lines 250 to 375), `versions.ts`; `packages/server-admin/test/restore/swap.test.ts` (lines 1236 to 1397).
- `packages/server-admin/src/lifecycle/export-columns.ts`, `retained.ts`, `delete.ts` (head and `postedDocuments`); `packages/server-admin/test/lifecycle/export.test.ts` (the invoice case).
- `packages/records/src/store/documents.ts` (head), `document-state.ts`; `packages/db/migrations/tenant/1520_invoicing_payments.sql`; `packages/db/test/tenant-rows.ts` (the payment row).
- `packages/server/test/crm-invoice-reach.test.ts`, `invoicing/recalc.test.ts` (set-up and the cases named), `assistant/card.test.ts`, `grounds.test.ts` (how texts are looked for), `rules.test.ts` (the lists), `isolation/world.ts` (the invoice).
- `docs/contracts/permissions.md` §5.7, §6.1, §6.2; `docs/contracts/tenancy.md` §1.4; `tools/contract-frozen.json`; `docs/DECISIONS.md` lines 13372 to 13374 (F3) and 15486 to 15531; `docs/design/part-46.md` D5.
