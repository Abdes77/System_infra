# TADYS08 · The agreement, tries, and a failure that is no debt

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS08 > .tmp/run-TADYS08.out 2>&1 &   # log: .tmp/tady-TADYS08.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS08.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS08 packages/server/test/advertising/funds/attempt.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

A charge is tried by plan and never becomes a debt. `attemptCharge` (contract section 6) claims a try by its own lease, carries the invoice, pays, syncs, and on a failure stores the
code, plans the next try, writes `advertising.funds.failed` and tells the administrators once: declined card, the bank asks for confirmation, no card, no usable
tax address, or trouble at Stripe. `agreement.ts` records that a person agreed to later charges, to which percentage and to which budget, and
`chargeableFee` gives the lower of the agreed and the current percentage. Three notification kinds exist, with texts that say that advertising stops when
the money runs out and that nothing is owed. A failed charge changes neither the subscription nor the workspace nor another invoice.

## Read

- autobuild/SPEC.md: Q41.507, Q41.517, Q41.525
- autobuild/steps/TADY-contract.md sections 0 (items 1, 2, 4, 15), 5, 6, 15
- packages/server/src/advertising/funds/charges.ts, invoice.ts, sync.ts, deps.ts, book.ts
- packages/server/src/notifications/kinds.ts lines 25 to 110, notify.ts lines 28 to 60, text.ts, render.ts lines 55 to 175 (author text)
- packages/server/src/tenant-admins.ts; packages/server/src/inbox/ (how `tenantAdmins` and `notify` are used together: `grep -rn "tenantAdmins(" packages/server/src`)
- docs.stripe.com/error-codes.md saved to `.tmp`, `grep` for the codes named in Q41.517 and contract section 15

## Owns

- packages/server/src/advertising/funds/agreement.ts, failure.ts, attempt.ts, tell.ts, index.ts, locales/en.json
- packages/server/src/notifications/kinds.ts (three kinds at the end), notifications/locales/en.json (their texts)
- packages/server/test/advertising/funds/agreement.test.ts, attempt.test.ts, tell.test.ts, support.ts (additions)

## Do not change

`billing/**`; `notifications/render.ts`, `text.ts`, `notify.ts`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `recordAgreement(tx, actor, { feeBp, budgetMinor }, now)` (throws `agreement_missing` without `actor.userId`), `chargeableFee(funding, currentBp): number | null` (null without an
  agreement or a fee), `chargeErrorOf`, `nextTry`, `attemptCharge`, `tellFunds(db, kind, charge, deps)`.
- Kinds: `advertising.funds.renewed` (`authorText: true`; media, fee and tax apart, by `Intl.NumberFormat`), `.payment_failed`, `.action_needed`; feature `advertising.funds`, defaults
  `{ inbox: true, email: 'instant', push: false }`. `dedupeKey`: `ads-funds:<kind>:<chargeId>:<tries>` for the failures, `ads-funds:renewed:<month>` for the renewal. No address of a page in a notification.
- A paid charge of purpose `renewal` tells `renewed`; the other purposes tell nothing on success (the person is in front of the page).
- Recipients come from `tenantAdmins(tenantId, deps.auth)`, read before the transaction.

## Done when

- `agreement.test.ts`: `agreement` (recorded with person, time, percentage, budget and an audit row; refused without a person; a higher fee waits, a lower one holds)
- `attempt.test.ts`: `attempt: paid`, `attempt: each failure` (the five codes, state, `next_at`, link, event, one message each, nothing on a repeat), `attempt: address corrected` (within 24 hours: paid), `attempt: plan of tries` (every date of Q41.517 for the three purposes, over a year end and February), `attempt: lease` (two at once: one try, one payment; a person asks the day after a decline: tried at once although `next_at` is later; asked during an attempt: answered, not tried; the loser never writes over `paid` or `void`), `attempt: refused` (a charge above the agreed budget, a tenant without `renew`, any charge while another void of the tenant is unsettled; tried after it is settled), `attempt: a draft made anew` (the first try ends as `stripe`, the next one is paid), `attempt: never a debt` (subscription state, stage, other invoices unchanged; no text holds a word for owing except to say that nothing is owed)
- `tell.test.ts`: `tell: renewed` (media, fee and tax apart, in the currency of the charge; one message per month and person, also after a repeat)
- `packages/server/test/notifications/kinds.test.ts` passes unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS08 packages/server/test/advertising/funds/attempt.test.ts` passes

## Out of scope

Amounts and `setBudget` (S09a); the job that calls due tries (S10).

## Review

Look for a second charge without a claim, for a card tried again after the bank asked for confirmation, and for a message that could be read as a demand for money.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS08 | second look at consent (agreement, lower fee) and at the plan of tries (independent review done on Opus at high) | git log --oneline --grep '^TADYS08' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS08:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
