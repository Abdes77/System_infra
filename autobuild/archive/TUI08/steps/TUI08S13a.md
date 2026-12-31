# TUI08S13a · Server: the preview of a plan change says what Stripe charges now, in every currency

Depends on: TUI08S12c. A repair of existing server code (track T06C), ordered by the chain session on 24 December 2026; the page of TUI08S13 does not reach main without it. It builds no screen.
Requirements: QU08.9, QU08.18. The checks of the gate, each under ten minutes: `pnpm test packages/server/test/billing packages/server/test/billing-stage packages/api-contract packages/money tools/stripe-mock`; `pnpm test packages/server/test/billing/change-preview.test.ts packages/server/test/billing/stripe-currency.test.ts`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S13a-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S13a-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S13a-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S13a-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S13a-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S13a and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S13a-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S13a-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S13a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

Before a customer confirms, the server says exactly what Stripe charges at the change and what it charges next, never the same charge twice, never "0 now" when a year is due now.

## The fault (read from the code, the premise is NOT proven)

`previewChange` (packages/server/src/billing/stripe.ts) counts only proration lines as due now. When a change moves to a price of another interval, Stripe is believed to start a new period at once and to invoice it now; that line is no proration, so the preview would answer "due now 0" and put the amount under "next".

## Prove the premise first

- Read Stripe's own documentation (docs.stripe.com): the preview of an invoice for a change of the price's interval, the reset of the billing cycle anchor, which lines are prorations and which the new period's, `always_invoice` against `create_prorations`; and the page on currencies (zero-decimal, three-decimal, the special cases). The report cites page and sentence for each rule. Requests to the outside name nothing of this project.
- A test-mode key of Stripe is used only if this environment already holds one (docs/ACCOUNTS.md), only to READ or to ask a preview of objects that exist there, never to create, change or pay anything, never in live mode, and it is never printed. Where that is not possible the fixtures are built from the documentation, and a line "verify against Stripe's test mode" goes to the hosted checks in docs/HUMAN_TODO.md, marked as Claude's work.
- If the documentation contradicts the premise: change nothing in the sums, say so in the report with the citation, and do the rest.

## Owns

- packages/server/src/billing/{stripe,change}.ts and a new file for the currencies, the `preview`, `change` and `plans` handlers in procedures/billing.ts, additive fields and refusals in packages/api-contract/src/contract/billing.ts
- the two new test files and tests beside them; tools/stripe-mock additively; docs/ARCHITECTURE.md where a test asks for it; docs/DECISIONS.md: lines `- TUI08S13a: ...` at the end

## Do not change

- Who may call the procedures, the signature check, `packages/money`, `apps/`, how a change is prorated (which behaviour Stripe is asked for) unless the proof shows that the preview and the change are asked for differently: then the preview follows the change. What the step's `protect` list holds.

## Rules

- Due now: every line whose period starts at the change, less the credits; never below 0 as a charge, a credit is said as a credit. Next: the next period's amount with ITS date. One charge is never in both.
- What the preview asks Stripe is what the change will do (the same behaviour, the same second).
- A preview that cannot be computed is a refusal with a name, never an amount of 0.
- `billing.change` takes, additively, the amount due now and its currency as the customer saw them. When what Stripe would charge now differs, nothing is changed and the refusal is `amount_changed`. Without the field it works as before (older clients).
- Amounts cross the border to Stripe in one place: a table of the currencies whose minor units differ between Stripe and `@erp/money`, with the page cited, used wherever an amount comes from or goes to Stripe in the billing code. The report lists exactly where `packages/money` and Stripe's page differ (HUF, ISK, UGX, TWD and whatever else is there).

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `change-preview.test.ts` has a named case each for: month to year, year to month, more seats, fewer seats, a dearer and a cheaper plan of the same interval, a change in a trial, a change while past due, tax not in the price, a preview Stripe refuses or that has no lines, the amount changed between preview and confirm (nothing is sent to Stripe), the same amount (one change)
- `stripe-currency.test.ts` has a case per listed currency in both directions, and one that no currency `@erp/money` knows is missing from the comparison
- month to year fails on the code before this step, or the report says why not
- the billing and self-service tests that stood before pass unchanged; no live call is made in a test

## Out of scope

- The page (TUI08S13), the customer portal, refunds, taxes.
