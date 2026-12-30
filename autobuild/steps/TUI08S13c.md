# TUI08S13c · A plan change never overwrites what happened meanwhile

Depends on: TUI08S13a, TUI08S13b. Ordered by the chain session on 24 December 2026 after the review of TUI08S12a and TUI08S12c. A small repair of server code and one text on the page. It shares one full verify with TUI08S13b.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S13c-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S13c-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S13c-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S13c-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S13c-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S13c and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S13c-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S13c-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S13c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

When a subscription changes at the same moment as a customer changes plan or seats, nothing is overwritten, Stripe and the platform say the same, and the customer hears "changed meanwhile, look again".

## The fault

`billing.change` writes the subscription and the plan without looking whether the row changed since it was read: a cancellation in the same instant can be overwritten.

## Read

- packages/server/src/billing/{change,store,stripe,events}.ts and packages/server/src/procedures/billing.ts; the save under the tenant's lock of migration 5981; the lines of TUI08S13a and TUI08S13b in docs/DECISIONS.md
- packages/server/test/billing/{self-service,change-preview}.test.ts; apps/client/src/views/billing (the refusals)

## Owns

- packages/server/src/billing/**, the change in packages/server/src/procedures/billing.ts, one additive refusal in packages/api-contract/src/contract/billing.ts; packages/server/test/billing/change-race.test.ts (new) and tests beside it; tools/stripe-mock additively
- the text of the refusal on the page (apps/client/src/views/billing) with its component test and both catalogs; docs/DECISIONS.md: lines `- TUI08S13c: ...`
- only if needed ONE additive platform migration, the next free number

## Do not change

- Who may change a plan, feature keys, the amounts (all by the shared table, nothing rounded anew), what the step's `protect` list holds.

## Interfaces

- First describe in the report the order of today: what is read, when Stripe is asked, what is saved when. If the call to Stripe comes before the save, order it so that a refused save cannot leave Stripe changed and the platform not, nor the reverse, also when the server dies in between: what Stripe says decides, and its event brings the platform to it.
- The save is conditional on the state that was read, in the transaction that writes. The row changed meanwhile: nothing is sent to Stripe a second time and the caller hears a plain conflict (`changed_meanwhile`).
- If this is more than one small step: STOP with the description.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `change-race.test.ts` has a named case each for: a cancellation and a change racing, in both orders; two changes at once; the row changed between the reading and the save; Stripe refusing; the server dying between Stripe and the save; no second call to Stripe after a refusal
- the page shows the refusal and new figures; the new cases fail on the code before this step, or the report says which cannot and why
- the tests of billing and the page that stood before pass; no expectation is loosened

## Out of scope, only reported

- The customer portal, refunds.
