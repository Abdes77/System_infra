# TUI08S12a · Server: a workspace is never charged twice for one checkout

Depends on: TUI08S01, TUI08S02. A repair of existing server code (track T06C), ordered by the chain session on 24 December 2026; TUI08S12 is not built before it. It builds no screen.
Requirements: QU08.9, QU08.18. The checks of the gate, each under ten minutes: `pnpm test packages/server/test/billing packages/server/test/billing-stage packages/server/test/signup packages/api-contract packages/db/test/platform`; `pnpm test packages/server/test/billing/checkout-once.test.ts`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S12a-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S12a-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S12a-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S12a-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S12a-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S12a and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S12a-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S12a-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S12a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

However a customer clicks, in however many tabs, one workspace pays for one subscription. If a second payment gets through all the same, it is cancelled at once and staff can see it.

## The fault (read from the code on 24 December 2026, not reproduced)

`createTenantCheckout` (packages/server/src/billing/checkout.ts) refuses only when a current subscription is already stored: it does not look for an open session and sends no idempotency key. `attachTenantCheckout` (events.ts) keeps one subscription; the other is logged as ignored and goes on charging in Stripe. First write a test that shows it.

## Read

- packages/server/src/billing/{checkout,events,self-service}.ts and what they import; packages/server/src/procedures/billing.ts; packages/api-contract/src/contract/billing.ts
- packages/db/migrations/platform/0641, 0642 and 0645 (`attachSubscription`, the lock per tenant), packages/db/src/platform-api.ts
- packages/server/test/billing/{support,checkout-tenant,webhooks,stripe-calls}.test.ts and support.ts (the faked Stripe); tools/stripe-mock (read only)
- docs/HOWTO.md "Add a migration" (the numbers of part 59) and its rules for platform functions; docs/design/part-06.md 4.3
- how staff see things that went wrong today: the platform audit rows and the alerts, if there are any

## Owns

- packages/server/src/billing/** (checkout, events and a new file for the open session), the `checkout` handler in procedures/billing.ts, the refusal in packages/api-contract/src/contract/billing.ts (additive)
- one additive migration under packages/db/migrations/platform with its functions in packages/db/src, only if the design needs it
- packages/server/test/billing/checkout-once.test.ts (new) and the billing tests beside it; tests of the migration
- docs/ARCHITECTURE.md where a test asks for it; docs/HUMAN_TODO.md: one line, "a double payment is cancelled by itself and refunded by staff by hand", as an open point for the owner; docs/DECISIONS.md: lines `- TUI08S12a: ...` at the end

## Do not change

- Who may call `billing.checkout`, any permission, the signature check of the events: if one of them must change, `STATUS: BLOCKED` with the reason.
- The checkout of a signup (`createCheckout`): look whether it has the same fault and say so in the report, change nothing there. `apps/`. Allowed as wiring: `packages/server-admin/src/fleet/locales/en.json` (the alert's text) and `tools/stripe-mock` (the route that expires a session).
- What the step's `protect` list holds. An applied migration is never edited.

## Part 1, prevention (the main thing)

- At most one open Checkout session per workspace, also for one that has no Stripe customer yet (a session made by e-mail cannot be found by customer). Either the workspace's customer is made first and every session belongs to it, or the open session's id is kept for the workspace through the platform's own functions. Take the one with fewer moving parts and write in docs/DECISIONS.md why.
- An open session is expired at Stripe before a new one is made, or the same one is given back when plan and seats are the same: choose and say which.
- A session already complete whose event has not arrived: refused with a named reason the page can show ("your payment is being processed"), never a second session. The reason is additive in the contract; older clients keep working.
- The create call carries an idempotency key, so two requests in the same moment make one session. The key must not give back an expired or other session later.
- Two servers and two requests at once: the rule holds under a lock per workspace or an equal guarantee, and no lock is held in the database while Stripe is asked, unless you show why that is safe.

## Part 2, the net

- `attachTenantCheckout` cancels at once a paid subscription it does not keep, only when the reason is "the tenant has another current subscription", at both places where that is found. Never for another reason: another tenant's subscription or customer is not ours to cancel.
- It writes an audit row and leaves a trace staff can see and act on, naming the workspace, both subscription ids and the paid invoice. No automatic refund.
- If the cancel fails at Stripe it is tried again (the event's retry or the outbox), and the trace says "not cancelled yet" until it is. An event that comes twice cancels once and leaves one trace.
- The report names the trace: its kind, table or event, and its fields, for the track that builds the alerts screen.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `checkout-once.test.ts`, with the faked Stripe and no live call, has a named case each for: two tabs, one after the other; two requests at the same moment; paid but the event not yet here; an expired session; Stripe failing between expire and create (the next try works, nothing is lost); a workspace without a customer and one with; another plan or other seats the second time; a workspace of another tenant is never touched
- named cases for the net: a second paid subscription is cancelled once, the audit row and the trace are there; the cancel fails and is made good later; every other "ignored" reason cancels nothing; the first subscription is never cancelled, whichever event comes first
- each case of the first list fails on the code before this step, or the report says which cannot and why
- the tests of billing, signup and self-service that stood before pass unchanged; no existing expectation is loosened
- nothing secret and no card data in a log, an audit row or the trace

## Out of scope

- Refunds, the page (TUI08S12), the staff's alerts screen, the customer portal.
