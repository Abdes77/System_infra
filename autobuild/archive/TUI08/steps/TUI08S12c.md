# TUI08S12c · Server: a signup is never charged twice, and a failed payment event is applied again

Depends on: TUI08S12a. A repair of existing server code, ordered by the chain session on 24 December 2026. It goes to main in the same pull request as TUI08S12a, never after it. It builds no screen.
Requirements: QU08.9, QU08.18. It is sign-up code: an independent review that did not see the work is a condition of CLAUDE.md, with a line in `autobuild/FABLE_OWED.md` (TUI08S18).
The checks of the gate, each under ten minutes: `pnpm test packages/server/test/billing packages/server/test/billing-stage packages/server/test/signup packages/api-contract packages/db/test/platform`; `pnpm test packages/server/test/billing/signup-checkout-once.test.ts packages/server/test/billing/events-again.test.ts`; `pnpm test:e2e e2e/signup.spec.ts`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S12c-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S12c-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S12c-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S12c-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S12c-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S12c and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S12c-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S12c-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S12c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

One signup pays for one subscription, whatever is clicked and however often. A message from Stripe that could not be applied is applied when Stripe sends it again, and none has a second effect when it comes twice.

## The faults (read from the code by the builder of TUI08S12a, not reproduced)

- For a refused card-less trial every `signup.status` call makes a new Checkout session without a key; two paid sessions of one signup would both be saved as current.
- An event's id is recorded before the event is applied, so Stripe's redelivery after a failure is skipped. TUI08S12a repaired this for the sessions of `billing.checkout` only.
First write the tests that show both.

## Read

- What TUI08S12a built: packages/server/src/billing/{open-checkout,checkout,events,webhook,store}.ts, its migration and tests, its DECISIONS lines
- packages/server/src/procedures/signup.ts, packages/api-contract/src/contract/signup.ts, the provisioning a paid signup starts, the platform functions around `signup` and the recorded events
- packages/server/test/{billing,signup,billing-stage}; tools/stripe-mock; docs/HOWTO.md "Add a migration"

## Owns

- packages/server/src/billing/**, the checkout and status parts of packages/server/src/procedures/signup.ts, the additive answer in packages/api-contract/src/contract/signup.ts
- one additive migration under packages/db/migrations/platform (numbers 5900 to 5999, not one another branch uses) with its functions in packages/db/src, only if needed; the wiring its tests ask for (isolation inputs, client-role list, THREAT_MODEL, the alert's text)
- the two new test files and tests beside them; tools/stripe-mock additively; docs/ARCHITECTURE.md where a test asks for it; docs/DECISIONS.md: lines `- TUI08S12c: ...` at the end

## Do not change

- The signature check of the events, who may call a procedure, any permission, the code step of a trial, sign-in: if one must change, `STATUS: BLOCKED` with the reason.
- `apps/` (the page's words for the new answer belong to TUI08S14). An applied migration is never edited. What the step's `protect` list holds.

## Part 1, the signup's checkout

- At most one open session per signup, by the same means as TUI08S12a: kept id, the same terms give the same session back, other terms expire it first, a key on the create call, no database lock held while Stripe is asked.
- Paid and the event not yet here: no new session; `signup.status` says that the payment is being processed. Additive in the contract; a client that does not know the answer goes on waiting as before.
- Two paid sessions of one signup are never both current: the second is cancelled at once with the `billing_duplicate` trace of TUI08S12a. The report says which the subject is, the signup or the workspace it became, and why. No automatic refund. Nothing is provisioned twice.

- Left by the review of TUI08S12a: two `unpaid` subscriptions of one workspace paid at the same instant must not both become current; the loser is cancelled with the trace.

## Part 2, every kind of event

- List every kind the handler takes (checkout completed and paid later, for both flows; subscription updated and deleted; invoice paid and failed; whatever else is there) in one table in the report: what applying it does, what a second application would do, how it is made harmless, the test.
- Then either record and apply in ONE transaction, or record as received and mark applied afterwards, a redelivery applying what is not marked. Say which and why. No Stripe call inside a database transaction unless you show why that is safe.
- Nothing has a second effect: no second mail, audit row of a change of state, provisioning, cancel. An old event that arrives late does not turn a newer state back.
- Rows recorded before this release count as applied: no old event is applied again after the release.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `signup-checkout-once.test.ts` has a named case each for: status asked twice, one after the other and at the same moment; paid but no event yet; an expired session; Stripe failing between expire and create; two paid sessions, in either order of their events; another signup is never touched
- `events-again.test.ts` has for EVERY kind of the table: delivered twice, one effect; the first try fails, delivered again, applied once; delivered twice at the same moment
- the new cases fail on the code before this step, or the report says which cannot and why
- the tests of signup, billing and provisioning that stood before, and `e2e/signup.spec.ts`, pass unchanged; no expectation is loosened, no live call is made
- nothing secret, no card data and no address of a person in a log, an audit row or the trace

## Out of scope, only reported

- The customer portal, changes of plan, refunds, the pages.
