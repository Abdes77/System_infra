# Spec of track TFIN9: one invoice for several jobs, and many invoices at once

Part 53 (`docs/design/part-53.md`; read D20 to D21, D26, section 3 (TFIN9), 3.1, 4.0, 4.8 and 10.3). Several jobs of one customer go on one invoice and can be credited one by one; hundreds of invoices are dated, posted, sent and printed in one run that can be stopped. Needs: TFIN13 (draft sources, removing and crediting inside our change; brings T15I and T15Q), T15S, TBUY6 (the stop), TIP8 (the pages; only steps S08 and S09 use it). Migrations 5360 to 5364. Feature keys `invoicing.combine`, `invoicing.runs`. Branch `claude/final-build-tfin9`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- T15I: a draft invoice is a normal record create; `postInvoice(ctx, { id, expectedVersion, commandId })`; `creditInvoice` drafts a credit note with every line; numbers without gaps per legal entity and year. At most 1,000 lines.
- T15S: one stored PDF and e-invoice per posted document (`documentRenders`), sending by e-mail and Peppol with its own delivery rows.
- T15Q: `createDraftInChange`. TFIN13: `defineDraftSource`, `removeDraftInChange`, `creditInvoiceInChange`, `creditedLines`, `definePostingExtension`, `tools/checks/draft-sources.mjs`.
- The guard of invoice lines (T15D, `document_line_guard`) reads the old and the new parent: a line may move from one draft to another.
- TWRK2 (part 54): `billableWork` and `claimBilling`, asked for in the shape of design 10.3, "Asked of part 54"; its own way of billing one job uses the same claim.
- TRNT2 holds each billed period by a database key that names the draft; `moveBilled(c, { from, to, lines })` moves it, inside a change.
- `defineJob` slices, `{ again }`; pattern of a stoppable job with a cursor: `packages/server/src/limits/bulk.ts`.

## Reuse

Posting, sending and rendering of T15I and T15S, unchanged. `@cantoo/pdf-lib` 2.11.1 (MIT, checked on npm on 23 December 2026) joins PDFs; `pdf-lib` 1.17.1 (MIT) has had no release since 2022.

## Requirements

- **Q53.120 Billing sources.** `defineBillingSource` with `read`, `claim`, `release` (design 4.8); the claim names for every line of the job the invoice line it became; `invoicing.sources.draft` `{ items, commandId }` makes one draft, a heading line and the lines per job, the owners' claims and one row per job in `invoice_sources`, in one change. Items of one draft agree in legal entity, currency and customer, or, for a private person, in every buyer field.
- **Q53.121 Never billed twice.** The claim of the owner is the guard, on both ways: a test bills one job at once through the stand-in's ordinary way and through this track, 1,000 times: one draft, the other call gets `already_billed` with the invoice. The unique index on the active link is a second lock.
- **Q53.122 Combining drafts** (12.05). `invoicing.sources.combine` in **one transaction**, as the five steps of design 4.8: the oldest draft stays and the lines of the others are moved into it with their ids. Refusals: `not_draft`, `other_customer`, `other_entity`, `other_currency`, `other_delivery_day`, `header_differs` (names the fields; `header` settles them), `draft_has_files`, `too_many_lines`, `draft_not_movable`, `FORBIDDEN`. A test compares every field of every line before and after, own fields of the tenant included; a line with 10 % discount bills the same sum.
- **Q53.123 Internal jobs** never reach a customer's invoice (`internal_source`) (14.08).
- **Q53.124 Every owner of a draft is told**, through TFIN13's draft sources; a source that owns a draft and cannot move it stops the whole combination. Registered here: `sources`. Tested with those of TRNT2 (`recurring`, `moveBilled`), TFIN5 (`units`), TFIN6 (`advances`), TWRK2 (`work`), TSAL10 (`sales`) and `rental` of part 55, which refuses, or with their stand-ins where a track is not merged; each stand-in is a skipped test named `pending:<track>`, and the step of that track that registers its draft source owns the real pair, and its spec says so in that step's row: `tools/checks/pending-pairs.mjs` (TFIN13) fails when the track is in `main` and the test is still skipped.
- **Q53.125 Crediting one job** (12.05). `invoicing.sources.credit` `{ invoiceId, sources, commandId }` drafts a credit note with the lines of these jobs only. At posting, the extension `sources` adds up per line what is credited through its links: a job whose lines are **all credited in full** is `released` in the same transaction and its owner's `release` is called; a part credit, also one a person made from our draft, frees nothing. The other jobs stay billed. A full credit releases all.
- **Q53.126 Runs.** The job `invoicing.run` is `account: 'waits'` and asks before every invoice: a run started at 23:55 posts nothing more once the account is read-only, its remaining items stay `waiting` and go on when the account is open (test: 20 invoices, the stage changes after 7: 7 posted, 13 waiting, then 13). `invoicing.runs.start`, `.stop`, `.continue`, `.get`, `.items`; actions `set_date` (drafts only), `post`, `send`, `print`; at most 5,000 invoices. One invoice after another, each its own transaction with command id `<run>:<invoice>`. A refused invoice does not stop the run; its reason stands on its row. The person's rights are checked for every invoice. An invoice that waits for a tax provider (T15U) gets `waiting_tax`: the run ends, the row turns to `done` when the invoice is posted, with all extensions run.
- **Q53.127 Stop.** A stop takes effect after the invoice in work. A killed or repeated job posts nothing twice and leaves no gap in the numbers. `invoicing.runs` is the key of the stop for all tenants (TBUY6).
- **Q53.128 Printing.** The stored PDFs joined in files of at most 200 invoices, in the order of the list; the originals are unchanged; the file is deleted after 7 days.
- **Q53.129 `sourcesOf(ctx, sources)`** answers for a job: billed or not, on which invoice, released when.
- **Q53.130 Screens.** To invoice: finished jobs by customer, choose, one draft; drafts together, with the question which head counts; credit one job. Runs: choose, start, watch, stop, go on, what was refused and why. They are the pages `billing_to_invoice` and `billing_runs` of the module `billing`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN8 a run of 5,000 invoices, killed 20 times, stopped twice | each posted once, no gap in the numbers | `pnpm test packages/server/test/invoicing-runs/run.test.ts` |
| KFN12 combine over drafts with periods, advances, units and jobs; two at once; kills | every tie moved or nothing; no source billed twice | `pnpm test packages/server/test/invoicing-sources/combine.test.ts` |
| Combining 50 drafts with 1,000 lines | at most 2 s at p95 | printed by its test |
| Posting speed of a run | at least 5 invoices a second; other tenants' jobs wait at most 5 s longer; `run.test.ts` counts statements per invoice and that the job gives way, no time | measured by `node tools/kpi/finance.mjs --only runs` in the acceptance suite |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off. Posting costs one indexed read more.

## Independent review

S10, on Opus at high effort: this track makes drafts and calls T15I's posting; it moves no money itself. Its attack cases are 3, 7, 10 and 11 of design section 5.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/invoicing/sources.ts`. `packages/blocks/src/contract.ts`: the optional member `billing`, with a `- CONTRACT` line.

## Out of scope

What a job costs (TWRK2); billing periods (TRNT2); a combined invoice over two customers or legal entities; paper post; changing T15I's posting.

## Decisions taken by default

- Drafts of TRNT2 can be combined, because its period moves in the same change; if its hook is not registered, they are refused.
- Combining is one transaction, so there is no table of half-done combinations. 50 drafts and 1,000 lines are the limit.
- A part of a job (`part`) can be billed by itself, for example labour now and goods later.

## For the planner of the track

- If TWRK2 is merged with the old shape of `claimBilling`, an adapter in `packages/server/src/invoicing/sources.ts` maps the lines; the guard stays TWRK2's.

## What this track uses of part 48

The module `billing` (TIP8): its `module.json` if none of TRNT2, TRNT6, TFIN6 and TFIN11 has made it (then also its line in the three packs), else our lines in it; the pages `billing_to_invoice` and `billing_runs` in a file of its own in `objects/`, with the feature keys `invoicing.combine` and `invoicing.runs`. S01 to S07 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| To invoice: jobs, drafts together, credit one job | `invoicing.sources.*` | S08 |
| Invoice runs | `invoicing.runs.*` | S09 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02; S03; S04; S05; S06 (after S01); S07; S08; S09; S10; S11.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN9S01 | Tables and keys | build | 5360 to 5362, unique index, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.121, Q53.126 |
| TFIN9S02 | Moving lines between drafts | build | The comparison of the heads and the move of lines with their ids, every field compared. `pnpm test packages/server/test/invoicing-sources` | opus, high | opus, high | Q53.122 |
| TFIN9S03 | Billing sources | build | `defineBillingSource` with a stand-in job that has its own way of billing, `sources.draft`, claims, `sourcesOf`, two at once. The same suite | opus, high | opus, high | Q53.120, Q53.121, Q53.123, Q53.129 |
| TFIN9S04 | Combining, and telling every owner | build | `combine` with all draft sources or their stand-ins, KFN12. `combine.test.ts` | opus, high | opus, high | Q53.122, Q53.124 |
| TFIN9S05 | Crediting one job | build | `sources.credit`, the extension `sources`. `pnpm test packages/server/test/invoicing-sources` | opus, high | opus, high | Q53.125 |
| TFIN9S06 | Runs | build | Q53.126, Q53.127, KFN8. `run.test.ts` | opus, high | opus, high | Q53.126, Q53.127 |
| TFIN9S07 | Printing | build | Q53.128. `pnpm test packages/server/test/invoicing-runs` | sonnet, medium | opus, high | Q53.128 |
| TFIN9S08 | Screen: to invoice | build | Block `billing.combine`, page and menu line in the module `billing`; `composeStack(['billing'])`. One path in `e2e/billing.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.130, Q53.122, Q53.125 |
| TFIN9S09 | Screen: invoice runs | build | Block `billing.runs`, page and menu line in the module. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.130, Q53.126 |
| TFIN9S10 | Independent review | review | A source billed twice, a tie lost, a run that posts without the right; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN9S10` | opus, high | opus, high | all |
| TFIN9S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Let a module put its work on an invoice"), `docs/RUNBOOK.md` (stop a run) | sonnet, medium | sonnet, medium | all |
