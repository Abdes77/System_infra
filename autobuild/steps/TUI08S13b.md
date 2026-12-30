# TUI08S13b · A state from Stripe is never written over a newer one

Depends on: TUI08S13a. Ordered by the chain session on 24 December 2026 after the review of TUI08S12a and TUI08S12c. A small repair of server code; it builds no screen. It shares one full verify with TUI08S13c.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S13b-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S13b-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S13b-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S13b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S13b-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S13b and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S13b-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S13b-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S13b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

Whatever the order in which Stripe's messages arrive, a customer's subscription ends in the newest state Stripe named.

## The fault

An older `customer.subscription.updated` that arrives after a subscription was attached is believed until the newer one arrives (known limit of TUI08S12c; its test says so).

## Read

- packages/server/src/billing/{events,store,open-checkout}.ts, the clock and token functions of migrations 5980 and 5981, their tests and DECISIONS lines of TUI08S12c
- packages/server/test/billing/{webhooks,events-again}.test.ts

## Owns

- packages/server/src/billing/**; packages/server/test/billing/events-order.test.ts (new) and tests beside it; tools/stripe-mock additively
- only if needed ONE additive platform migration, the next free number after 5982, with its functions in packages/db/src and the wiring its tests ask for; docs/DECISIONS.md: lines `- TUI08S13b: ...`

## Do not change

- The signature check, permissions, what the step's `protect` list holds. An older test changes only if it asserts that an older event IS applied: then the chain session is told its file, title and assertion BEFORE, one DECISIONS line says what it said, why that was wrong and what it says now, and the reviewer judges exactly that. If the repair merely disturbs a test, the code is repaired, not the test.

## Interfaces

- Per subscription the time (`created`) and id of the last event applied are kept, in what exists if that holds them. An older event is recorded as received, marked "older, not applied", and answered as well received: never an error to Stripe.
- Where that cannot decide (equal times, no object in the event, a state that was read at the attach and not from an event), the subscription is read from Stripe once and what Stripe says now is applied. No Stripe call inside a database transaction.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `events-order.test.ts` has a named case each for: older after newer; older after the attach, before and after the newer one; equal times; an event without the object; two at the same moment in both orders; the older one marked and not applied again on redelivery; an ended subscription stays ended
- the new cases fail on the code before this step, or the report says which cannot and why
- the tests of billing, signup and stage that stood before pass; each changed older test stands in the report with the chain session's word

## Out of scope, only reported

- Changes of plan (TUI08S13c), refunds, the pages.
