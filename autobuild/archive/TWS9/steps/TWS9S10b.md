# TWS9S10b · The documents that say what is built

## Outcome

Whoever works on this next (the shop of TWS10, invoices of part 15, the person who switches Stripe Connect on) finds what is built, how to use it, how to run it, and what is not verified. Only own sections and lines are added.

## Read

- autobuild/SPEC.md; `grep -hA8 -E '^(UI deferred|Not confirmed|Found|Seams|Deviations|For the chain session):' autobuild/reports/TWS9S*.md`, and autobuild/reports/TWS9S10.md in full; docs/DECISIONS.md, section "Final build, track TWS9"
- docs/ARCHITECTURE.md, section "Tenant payments (track TWS9)"; packages/server/src/tenant-payments/{index,types,seams,purposes,refunds,accept,look}.ts
- as models: docs/BUILD_REPORT.md "Final build, track TADT", docs/RUNBOOK.md "Legal entities and the default entity (track T14E)", docs/HOWTO.md "Add a tenant table", the last rows of autobuild/UI_DEFERRED.md; docs/HUMAN_TODO.md item 12.TWS9-1
- Since TWS9S16 only the seam `isActiveSiteAddress` (TWS1) is empty; where this brief says two seams, write what the code has.

## Owns

- added sections and lines in docs/ARCHITECTURE.md (its own section may be rewritten), docs/HOWTO.md, docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (under 12.TWS9-1), docs/DECISIONS.md and, allowed for this step, autobuild/UI_DEFERRED.md (a last section `### Track TWS9 (tenant payments), added by TWS9S10b`)

## Rules of this track

- No call to a real provider, no real key; no key, token or customer's address in a document or a report.
- Other tracks are built at the same time on other branches: add own lines and sections, change only what "Owns" names.
- Reports and DECISIONS lines of TWS9S01 to S08 describe an older shape where TWS9S11 to S15 changed it (`requested`, `payment_tokens`, `disputed` as a state, 22 hours): the code counts, and a "replaces" line in DECISIONS wins.
- Decisions: lines `- TWS9S10b: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md.


## What to write

- **ARCHITECTURE**, own section: the way of a payment from `preparePayment` to the handler, the states and the facts they follow from, "an event only says where to look", the order of looks, the pay address and its key, who is told, the two seams, keys of idempotency (account, payment id, refund id), lock order (payment first), the jobs and why their feature is `core`, tables and platform functions, what each process needs. Checked against the code, not against the briefs.
- **HOWTO** `## Take a payment for a module`: `definePaymentPurpose`, `preparePayment` inside the caller's own change, the six handlers (in the transaction, short, no outside call, may meet `paid` after `expired`, a negative sum in `refunded`, a sum that `differs` with its currency), the three refusals of `preparePayment` and that the same command gives the same address, `forgetPayer` for a person's erasure, `kind` of a line, refunds and `acceptPayment` through `assertMoneyActor`, a test with payments-rig.ts, prices include tax. A short true example that compiles in the head of the reader: names from the code.
- **RUNBOOK** `## Payments by a tenant's own customers (track TWS9)`: where the event address is (`https://app.<domain>/api/hooks/payments`, events of **connected accounts**, the list of event types), each alarm code and each notice to the admins with what it means and what to do, a payment that hangs, a refund that hangs, switching one tenant off and all (remove the key), what happens to running payments, how refunds go on then (`payments.refund` works while the feature is off and in a workspace that is read-only or shut; without the key, or when the tenant took the platform's access away (`account_closed`), in Stripe's dashboard, and in the first case the events bring them here), a tenant that removed the platform at Stripe (open payments end after a day), `SITES_SIGNING_KEY` changed (addresses given out go on; a repeated order gets `pay_key_missing` for at most an hour).
- **HUMAN_TODO** under 12.TWS9-1, lines "(from TWS9)": the exact event types for the endpoint (with `charge.refunded`); that the notices to the admins need the platform's mail (`RESEND_API_KEY`, `EMAIL_FROM`) in the worker; that `payments.tenant` stays off for every tenant until both seams of `seams.ts` hold the real functions and that change had its independent review; that the hosting's own request log shows paths, the pay token among them, and who may read it; the variables per project (TWS9S01b corrected the sentence of the item: check that both say the same); the command `pnpm test:live payments` with `LIVE_STRIPE_CONNECT_ACCOUNT` and its second run with `LIVE_STRIPE_CONNECT_SESSIONS`; every `Not confirmed:` point as a line to tick (minimum amounts, that Stripe accepts taking the losses for this platform, the event names for accounts made with Accounts v2, `identity.country`, the 403 `account_invalid` after access was revoked, onboarding pages for a restricted account, `payouts` of a new account, prices with tax inside in three countries, `amount_refunded` against the listed refunds).
- **BUILD_REPORT** `## Final build, track TWS9`: what was built step by step, KPI readings against targets, not verified, not built (screens), the `Deploy:` line. In its table of suites: a row for `kpi:payments`, and the results of the suites TWS9S10 ran again, as docs/acceptance/suites.json has them (these cells may change). The missing row for `kpi:ai` is an older fault of another track: leave it, name it under `For the chain session:`.
- **UI_DEFERRED**: the rows of the reports' `UI deferred:` lines, in the table form of the file.

Plain words, short sentences. Nothing is called done that a report calls not verified.

## Done when

- each section above exists once and names what the code has: the gate looks for `preparePayment`, `acceptPayment`, `payments.look`, `payments.daily`, `payments.refund.send`, `payments.tell`, `seams.ts`, `SITES_SIGNING_KEY`, `STRIPE_CONNECT_SECRET_KEY`, `KWS20`
- `node tools/checks/report.mjs --extras` names nothing but `kpi:ai`; `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0
- no line of another track was removed from a shared document, the result cells above apart
- no full `pnpm verify` in this step: `node tools/verify.mjs --only check` is the check (this replaces rule 7 of the builders and rule 4 of the reviewers here)
- the report has `For the chain session:`: what other tracks must know (TWS10: the names it calls, `receivedCurrency` beside `receivedMinor` for the sale it records, `/api/withdraw/*` in the list of private paths; TWS18 and TWS1: the one line each fills in `seams.ts`, with file and line; filling a line decides who may open an address and which addresses count as the tenant's own, so it is **never** done in the closing merge in passing: it is a step of its own (Opus, high), with tests through the real function and an independent review on Fable by an agent that did not see the work (`autobuild/COORDINATION.md` section 13, point 1), before `ready` when both are in `main` by then, else in the later of TWS18, TWS1 and this track; TWS18 builds `countDoor` and 4578 in new steps; part 15: the events)

## For the reviewer

You did not see the work. Follow the HOWTO section with the code open: does each name exist, and would the example work? Could somebody who is not a developer do 12.TWS9-1 from what is written? Is anything claimed that no report proves? TWS9S10 had no reviewer of its own: compare each line of its report with autobuild/kpi.json, docs/acceptance/suites.json and docs/KPI_LOG.md. Is something called passed that was not run? No full `pnpm verify`.

## Out of scope

- Code, tests, other tracks' sections.
