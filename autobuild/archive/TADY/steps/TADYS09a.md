# TADYS09a · The budget: first charge, raise, lower

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS09a > .tmp/run-TADYS09a.out 2>&1 &   # log: .tmp/tady-TADYS09a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS09a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS09a packages/server/test/advertising/funds/set-budget.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

A tenant's budget can be set, raised and lowered. `amounts.ts` works out first charge and raise in UTC days, rounded up. `setBudget` checks in the order of contract section 9; **one transaction** voids what is
replaced, records the agreement and inserts the new charge, so nothing of an old, higher amount survives beside it; then Stripe is told, and only when it has answered is the saved card charged. When the replaced charge was paid meanwhile, `syncInvoice` has made the new one cheaper, and that one is charged. It answers with the amount and,
when the customer must do something, the page. The higher budget holds only when paid; a lower one at once. Two calls at the same moment, with the same or different budgets, leave one charge that can be paid.

## Read

- autobuild/SPEC.md: Q41.506, Q41.507, Q41.514, Q41.515
- autobuild/steps/TADY-contract.md sections 0 (items 7, 16, 17, 21), 6, 7 (stage 1), 8, 9
- packages/server/src/advertising/funds/ (book.ts, charges.ts, invoice.ts, attempt.ts, agreement.ts, fee.ts, customer.ts, stop.ts, deps.ts)
- packages/server/test/advertising/funds/support.ts

## Owns

- packages/server/src/advertising/funds/amounts.ts, set-budget.ts, index.ts
- packages/server/test/advertising/funds/amounts.test.ts, set-budget.test.ts, set-budget-race.test.ts

## Do not change

`invoice.ts`, `attempt.ts`, `sync.ts`, except a repair with a named test.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides the functions of contract section 8 except the renewal, and `setBudget(db, actor, input, deps?)` with the result type of `FundsPort.setBudget` (Q41.523).
- No rule about a paid void charge stands here: `setBudget` calls `settleVoid`, `syncInvoice`, and `attemptCharge` of the unpaid charge as it is read then.
- `chargeMinor`: media + fee + tax once the invoice is finalised, else media + fee; `paid` true when nothing had to be charged.
- A stopped tenant is made in tests by `windDown` (S07a); `stopFunds` comes in S11b.

## Done when

- `amounts.test.ts`: `amounts: first`, `amounts: raise` (also with next month paid at another budget), `amounts: calendar` (31, 30, 28 and 29 days, the last day, 10 and 9 days left, year end, one minor unit; never below the exact share, never a whole unit per part above it)
- `set-budget.test.ts`: `setBudget: refused` (each reason and error in order), `setBudget: first` (also covered by what was left: 0 charged, budget in force, event), `setBudget: raise and lower` (an unpaid raise replaced, an unpaid renewal voided, budget in force before and after payment, a raise under the floor; **100 in force, 300 renewed for January: lowered to 50, set to 100, set to 200: the budget in force on 28 December and on 1 January is never above what was asked last**), `setBudget: again after a stop`, `setBudget: a crash at each point`, `setBudget: paid while it was replaced` (100, then 200, then 300 with the first raise paid at each moment: in all the tenant pays what 300 costs; the webhook first; a third call in between; a crash after step 1 and Stripe silent in step 2: no charge is tried, the next call and the job end at the same sum)
- `set-budget-race.test.ts`: `setBudget: two at once` (the same budget; 100 and 200; each order; the first waiting at every `FundsPoint`: one payment, for the budget that holds), `setBudget: the job in between` (a renewal made at any moment of a lowering is never above the agreed budget)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS09a packages/server/test/advertising/funds/set-budget.test.ts` passes

## Out of scope

The port, summary and start-up (S09b); renewal (S10); stop and refund (S11a, S11b).

## Review

Recompute ten charges by hand; look for a charge above the agreed budget plus the rest of the month, and for a moment in which two charges of one tenant can both be paid.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS09a | second look at the amounts and at two calls at once (independent review done on Opus at high) | git log --oneline --grep '^TADYS09a' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS09a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
