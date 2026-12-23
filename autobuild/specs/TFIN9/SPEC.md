# Spec of track TFIN9: one invoice for several jobs, and many invoices at once

Part 53 (`docs/design/part-53.md`; read D20 to D21, D26, section 3 (TFIN9), 4.0, 4.8 and 10.3). Several jobs of one customer go on one invoice and can be credited one by one; hundreds of invoices are dated, posted, sent and printed in one run that can be stopped. Needs: T15I, T15S. Migrations 5360 to 5364. Feature keys `invoicing.combine`, `invoicing.runs`. Branch `claude/final-build-tfin9`. **Nothing here needs part 48**; the track stays held by the owner's order 61.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. No screen is built. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- T15I: a draft invoice is a normal record create; `postInvoice(ctx, { id, expectedVersion, commandId })`; `creditInvoice` drafts a credit note with every line; numbers without gaps per legal entity and year. At most 1,000 lines.
- T15S: one stored PDF and e-invoice per posted document (`documentRenders`), sending by e-mail and Peppol with its own delivery rows.
- `packages/server/src/invoicing/draft.ts`, **shared with part 55**: `createInvoiceDraftInChange(c, { kind, creditsId?, customerId, legalEntityId, currency, issueDate, deliveryDate?, orderReference?, lines })` → `{ id, lineIds, events }`, designed by TRNT2. If it is there, it is used as it is. If not, S02 writes it word for word from `docs/design/part-55.md` section 4, and TRNT2 uses it.
- TRNT2 holds each billed period by a database key that names the draft; `moveBilled(c, { from, to, lines })` moves it, inside a change.
- `packages/server/src/invoicing/posting-extensions.ts`: if missing, S02 writes it word for word from design 4.0.
- `defineJob` slices, `{ again }`; pattern of a stoppable job with a cursor: `packages/server/src/limits/bulk.ts`.

## Reuse

Posting, sending and rendering of T15I and T15S, unchanged. `@cantoo/pdf-lib` 2.11.1 (MIT, checked on npm on 23 December 2026) joins PDFs; `pdf-lib` 1.17.1 (MIT) has had no release since 2022.

## Requirements

- **Q53.120 Billing sources.** `defineBillingSource` (design 4.8); `invoicing.sources.draft` `{ items, commandId }` makes one draft, a heading line and the lines per job, and one row per job in `invoice_sources`, in one change.
- **Q53.121 Never billed twice.** The unique index on the active link; two people billing the same job at once: one gets `already_billed` with the invoice.
- **Q53.122 Combining drafts** (12.05). `invoicing.sources.combine` in **one transaction**, as the four steps of design 4.8. Refusals: `not_draft`, `other_customer`, `other_entity`, `other_currency`, `too_many_lines`, `draft_not_movable`, `FORBIDDEN`. Attachments, account codes, tax codes and the notes of the old drafts are kept on the new one. Nothing of the old drafts stays active.
- **Q53.123 Internal jobs** never reach a customer's invoice (`internal_source`) (14.08).
- **Q53.124 Every owner of a draft is told.** `defineDraftSource` in `packages/server/src/invoicing/draft-sources.ts`; a source that owns a draft and cannot move it stops the whole combination. Registered here: `sources`; for TRNT2 `recurring`, whose `moved` calls `moveBilled` in the same change, so that no billed period looks like "draft deleted"; for TFIN5 `units`; for TFIN6 `advances`. For a track that is not merged yet, its entry is written by whichever of the two comes second, with a test. `tools/checks/draft-sources.mjs` with a self-test finds tenant tables that name an invoice and are neither registered nor listed with a reason.
- **Q53.125 Crediting one job** (12.05). `invoicing.sources.credit` `{ invoiceId, sources, commandId }` drafts a credit note with the lines of these jobs only. When it is posted, their links become `released` in the same transaction (extension `sources`); the jobs exist unchanged, can be billed again, and the other jobs stay billed. A full credit releases all.
- **Q53.126 Runs.** `invoicing.runs.start`, `.stop`, `.continue`, `.get`, `.items`; actions `set_date` (drafts only), `post`, `send`, `print`; at most 5,000 invoices. One invoice after another, each its own transaction with command id `<run>:<invoice>`. A refused invoice does not stop the run; its reason stands on its row. The person's rights are checked for every invoice.
- **Q53.127 Stop.** A stop takes effect after the invoice in work. A killed or repeated job posts nothing twice and leaves no gap in the numbers. `invoicing.runs` is the key of the stop for all tenants (`platform.module_stops`, `docs/design/part-55.md` D27: used if there, else brought exactly so, platform migration 5364).
- **Q53.128 Printing.** The stored PDFs joined in files of at most 200 invoices, in the order of the list; the originals are unchanged; the file is deleted after 7 days.
- **Q53.129 `sourcesOf(ctx, sources)`** answers for a job: billed or not, on which invoice, released when.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN8 a run of 5,000 invoices, killed 20 times, stopped twice | each posted once, no gap in the numbers | `pnpm test packages/server/test/invoicing-runs/run.test.ts` |
| KFN12 combine over drafts with periods, advances, units and jobs; two at once; kills | every tie moved or nothing; no source billed twice | `pnpm test packages/server/test/invoicing-sources/combine.test.ts` |
| Combining 50 drafts with 1,000 lines | at most 2 s at p95 | printed by its test |
| Posting speed of a run | at least 5 invoices a second on the CI machine; other tenants' jobs wait at most 5 s longer | `run.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off. Posting costs one indexed read more.

## Independent review

S08, on Opus at high effort: this track makes drafts and calls T15I's posting; it moves no money itself. Its attack cases are 3, 7, 9 and 10 of design section 5.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/invoicing/sources.ts`, and `packages/server/src/invoicing/draft.ts` if this track writes it.

## Out of scope

What a job costs (TWRK2); billing periods (TRNT2); a combined invoice over two customers or legal entities; paper post; changing T15I's posting.

## Decisions taken by default

- Drafts of TRNT2 can be combined, because its period moves in the same change; if its hook is not registered, they are refused.
- Combining is one transaction, so there is no table of half-done combinations. 50 drafts and 1,000 lines are the limit.
- A part of a job (`part`) can be billed by itself, for example labour now and goods later.

## Assumptions about part 48 used here

None.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Member: choose finished jobs of a customer, see the draft; put drafts together | `invoicing.sources.draft`, `.combine` |
| Member: credit one job of an invoice | `invoicing.sources.credit` |
| Member: choose invoices, start a run, watch it, stop it, see what was refused | `invoicing.runs.*` |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02; S03; S04; S05; S06 (after S02); S07; S08; S09.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN9S01 | Tables and keys | build | 5360 to 5362, unique index, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.121, Q53.126 |
| TFIN9S02 | Drafts by code | build | `draft.ts` (or the use of TRNT2's), `removeInvoiceDraftInChange`, `posting-extensions.ts` if missing. `pnpm test packages/server/test/invoicing-sources` | opus, high | opus, high | Q53.120, Q53.122 |
| TFIN9S03 | Billing sources | build | `defineBillingSource` with a stand-in job, `sources.draft`, `sourcesOf`, two at once. The same suite | opus, high | opus, high | Q53.120, Q53.121, Q53.123, Q53.129 |
| TFIN9S04 | Combining, and telling every owner | build | `draft-sources.ts`, the check with its self-test, `combine`; `recurring` tested against TRNT2 or its stand-in. `combine.test.ts`, `pnpm check:selftest` | opus, high | opus, high | Q53.122, Q53.124 |
| TFIN9S05 | Crediting one job | build | `sources.credit`, the extension `sources`. `pnpm test packages/server/test/invoicing-sources` | opus, high | opus, high | Q53.125 |
| TFIN9S06 | Runs | build | Q53.126, Q53.127, KFN8. `run.test.ts` | opus, high | opus, high | Q53.126, Q53.127 |
| TFIN9S07 | Printing | build | Q53.128. `pnpm test packages/server/test/invoicing-runs` | sonnet, medium | opus, high | Q53.128 |
| TFIN9S08 | Independent review | review | A source billed twice, a tie lost, a run that posts without the right; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN9S08` | opus, high | opus, high | all |
| TFIN9S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Let a module put its work on an invoice", "Tell invoicing that your module owns a draft"), `docs/RUNBOOK.md` (stop a run) | sonnet, medium | sonnet, medium | all |
